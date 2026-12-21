// ==================== PARTICIPANT PORTAL CONTROLLER ====================
// Mobile-first PWA controller: Christmas Exchange + Family Birthdays Calendar +
// Cooperacha / Surprise Reservations + Anti-Duplicate & Email OTP Profile Manager.

const AVATARS = ['🎅', '🤶', '🧑‍🎄', '⛄', '🦌', '🎄', '🐧', '🎁', '⭐', '🔔', '❄️', '🍪'];
const MEMBER_SESSION_KEY = 'intercambio_member_session_v3';

const params = new URLSearchParams(window.location.search);
let urlMemberId = DataValidator.sanitizeId(params.get('id')) || null;

let cloudData = null;
let memberId = null;
let memberInfo = null;
let maxGifts = 5;
let extraAllowed = 0;
let wishlistItems = [];
let isLocked = false;
let receiverPurchased = false;
let selectedAvatar = AVATARS[0];

// UI & Navigation state
let activeSection = 'mylist';
let authMode = 'landing';
let giftSheetContext = 'christmas'; // 'christmas' | 'birthday'
let editingGiftIndex = -1;
let isMatchRevealed = false;
let activeThread = 'santa';
let myMessages = [];
let santaTargetMessages = [];
let gifteeTargetMessages = [];
let eventsBound = false;

// Birthdays state
let activeBdaySubTab = 'calendar'; // 'calendar' | 'mine'
let calViewYear = new Date().getFullYear();
let calViewMonth = new Date().getMonth() + 1; // 1..12
let myBirthdayWishlist = [];
let myBirthdayQuestions = [];
let viewingBdayMemberId = null;
let viewingBdayCycleYear = null;
let viewingBdayWishlist = [];
let viewingBdayClaims = {};
let viewingBdayQuestions = [];
let activeClaimGiftId = null;
let isSurprisePoolClaim = false;

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  i18n.setLang(localStorage.getItem('intercambio_lang') || 'es');
  syncLangButtons();
  i18n.applyToDom();
  createSnowflakes();
  bindShellEvents();

  document.getElementById('authTitle').textContent = i18n.t('loading');

  cloudData = await CloudStorage.load();
  if (!cloudData || !cloudData.families) {
    renderFatalError(i18n.t('err_no_data'));
    return;
  }
  ensureBirthdayContainers();

  const eventName = cloudData.config?.eventName || i18n.t('auth_welcome_tag');
  document.getElementById('authEventBadge').textContent = eventName;
  maxGifts = Number(cloudData.config?.maxGifts) || 5;

  const initialHash = (window.location.hash || '').replace('#', '');
  if (['mylist', 'result', 'birthdays', 'messages'].includes(initialHash)) {
    activeSection = initialHash;
  }

  // 1. Direct link ?id=...
  if (urlMemberId) {
    const found = findMember(urlMemberId);
    if (!found) {
      renderFatalError(i18n.t('err_not_found'));
      return;
    }
    const savedSession = loadSavedMemberSession();
    if (savedSession?.memberId === urlMemberId && found.password) {
      await enterDashboard(found);
      return;
    }
    memberId = urlMemberId;
    memberInfo = found;
    wishlistItems = cloneItems(cloudData.wishlists?.[memberId] || []);
    showAuthForDirectMember();
    return;
  }

  // 2. Auto-login from saved device session
  const saved = loadSavedMemberSession();
  if (saved?.memberId) {
    const found = findMember(saved.memberId);
    if (found && found.password) {
      await enterDashboard(found);
      return;
    }
    clearSavedMemberSession();
  }

  // 3. Landing
  showLanding();
});

window.addEventListener('pwa:online', async () => {
  if (!memberId) return;
  const fresh = await CloudStorage.load();
  if (fresh && fresh.families) {
    cloudData = fresh;
    ensureBirthdayContainers();
    const updated = findMember(memberId);
    if (updated) memberInfo = updated;
    wishlistItems = cloneItems(cloudData.wishlists?.[memberId] || wishlistItems);
    await refreshMemberDynamicData();
    renderAllDashboardViews();
  }
});

function ensureBirthdayContainers() {
  if (!cloudData) return;
  cloudData.birthdays = cloudData.birthdays || {};
  cloudData.birthdayWishlists = cloudData.birthdayWishlists || {};
  cloudData.birthdayQuestions = cloudData.birthdayQuestions || {};
}

// ==================== SESSION HELPERS ====================
function loadSavedMemberSession() {
  try {
    return JSON.parse(localStorage.getItem(MEMBER_SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

function saveMemberSession(id) {
  localStorage.setItem(
    MEMBER_SESSION_KEY,
    JSON.stringify({ memberId: id, savedAt: new Date().toISOString() })
  );
}

function clearSavedMemberSession() {
  localStorage.removeItem(MEMBER_SESSION_KEY);
}

// ==================== THEME & LANGUAGE ====================
function initTheme() {
  const saved = localStorage.getItem('intercambio_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  syncThemeIcons(saved);
  if (typeof PWA !== 'undefined') PWA.syncThemeColor(saved);
}

function toggleTheme() {
  const curr = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const next = curr === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('intercambio_theme', next);
  syncThemeIcons(next);
  if (typeof PWA !== 'undefined') PWA.syncThemeColor(next);
}

function syncThemeIcons(theme) {
  const iconHtml = theme === 'dark' ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
  ['authThemeBtn', 'headerThemeBtn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.innerHTML = iconHtml;
  });
}

function toggleLang() {
  i18n.setLang(i18n.current === 'es' ? 'en' : 'es');
  syncLangButtons();
  i18n.applyToDom();
  if (typeof PWA !== 'undefined') PWA.refreshTranslations();

  if (!document.getElementById('authOverlay').classList.contains('hidden')) {
    if (authMode === 'landing') showLanding();
    else if (authMode === 'login') showLoginForm();
    else if (authMode === 'register') showRegisterForm();
    else if (authMode === 'direct') showAuthForDirectMember();
  } else {
    renderAllDashboardViews();
  }
}

function syncLangButtons() {
  const label = i18n.current.toUpperCase();
  ['authLangBtn', 'headerLangBtn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.textContent = label;
  });
}

// ==================== STATIC SHELL EVENTS ====================
function bindShellEvents() {
  if (eventsBound) return;
  eventsBound = true;

  document.getElementById('authLangBtn').addEventListener('click', toggleLang);
  document.getElementById('headerLangBtn').addEventListener('click', toggleLang);
  document.getElementById('authThemeBtn').addEventListener('click', toggleTheme);
  document.getElementById('headerThemeBtn').addEventListener('click', toggleTheme);

  // Account & Email OTP Manager
  document.getElementById('authManageEmailBtn').addEventListener('click', () => openEmailOtpManager(''));
  document.getElementById('switchUserPill').addEventListener('click', openAccountMenuSheet);
  document.getElementById('closeAccountSheet').addEventListener('click', closeAccountSheet);
  document.getElementById('accountSheetOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'accountSheetOverlay') closeAccountSheet();
  });

  // Main Navigation (4 tabs)
  document.querySelectorAll('#appNav .nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.section));
  });

  // Shared Gift Bottom Sheet (Christmas + Birthday)
  document.getElementById('openAddGiftBtn').addEventListener('click', () => openGiftSheet('christmas', -1));
  document.getElementById('openAddBdayGiftBtn').addEventListener('click', () => openGiftSheet('birthday', -1));
  document.getElementById('closeGiftSheet').addEventListener('click', closeGiftSheet);
  document.getElementById('cancelGiftSheet').addEventListener('click', closeGiftSheet);
  document.getElementById('giftSheetOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'giftSheetOverlay') closeGiftSheet();
  });
  document.getElementById('giftImageInput').addEventListener('input', updateSheetImagePreview);
  document.getElementById('giftSheetForm').addEventListener('submit', handleSaveGiftFromSheet);
  document.getElementById('requestExtraBtn').addEventListener('click', handleRequestExtra);

  // Tab 2: Anti-spoiler & Mark Purchased
  document.getElementById('spoilerCoverBtn').addEventListener('click', () => {
    isMatchRevealed = true;
    syncSpoilerVisibility();
  });
  document.getElementById('hideSpoilerBtn').addEventListener('click', () => {
    isMatchRevealed = false;
    syncSpoilerVisibility();
  });
  document.getElementById('markPurchasedBtn').addEventListener('click', handleMarkPurchased);

  // Tab 3: Birthdays Module
  document.querySelectorAll('[data-bday-sub]').forEach((btn) => {
    btn.addEventListener('click', () => switchBdaySubTab(btn.dataset.bdaySub));
  });
  document.getElementById('calPrevMonth').addEventListener('click', () => changeCalendarMonth(-1));
  document.getElementById('calNextMonth').addEventListener('click', () => changeCalendarMonth(1));
  document.getElementById('myBirthdayDateForm').addEventListener('submit', handleSaveMyBirthdayDate);

  // Relative Birthday Detail Sheet
  document.getElementById('closeBdayDetailSheet').addEventListener('click', closeRelativeBirthdaySheet);
  document.getElementById('bdayDetailSheetOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'bdayDetailSheetOverlay') closeRelativeBirthdaySheet();
  });
  document.getElementById('sendBdayReminderBtn').addEventListener('click', handleSendBirthdayReminderEmail);
  document.getElementById('startSurprisePoolBtn').addEventListener('click', () => openSurprisePoolSheet());
  document.getElementById('otherBdayQaForm').addEventListener('submit', handleAskBirthdayQuestion);

  // Claim / Cooperacha Coordinator Sheet
  document.getElementById('closeBdayClaimSheet').addEventListener('click', closeClaimSheet);
  document.getElementById('cancelBdayClaimSheet').addEventListener('click', closeClaimSheet);
  document.getElementById('bdayClaimSheetOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'bdayClaimSheetOverlay') closeClaimSheet();
  });
  document.getElementById('bdayClaimForm').addEventListener('submit', handleSaveBirthdayClaim);

  // Tab 4: Anonymous Messages
  document.querySelectorAll('#messages .thread-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeThread = tab.dataset.thread;
      renderMessagesSection();
    });
  });
  document.getElementById('chatComposerForm').addEventListener('submit', handleSendChatMessage);
}

function switchSection(sectionId) {
  if (!['mylist', 'result', 'birthdays', 'messages'].includes(sectionId)) return;

  if (activeSection === 'result' && sectionId !== 'result') {
    isMatchRevealed = false;
    syncSpoilerVisibility();
  }

  activeSection = sectionId;
  document.querySelectorAll('#appNav .nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.section === sectionId);
  });
  document.querySelectorAll('#appContent .section').forEach((s) => {
    s.classList.toggle('active', s.id === sectionId);
  });

  if (sectionId === 'messages') {
    markMessagesSeen();
    renderMessagesSection();
  } else if (sectionId === 'birthdays') {
    renderBirthdaysSection();
  }
}

// ==================== AUTH & ANTI-DUPLICATE REGISTRATION ====================
function findMember(id) {
  for (const f of cloudData?.families || []) {
    const m = (f.members || []).find((x) => x.id === id);
    if (m) return { ...m, familyId: f.id, familyName: f.name };
  }
  return null;
}

function getAllRegisteredMembers() {
  return (cloudData?.families || []).flatMap((f) =>
    (f.members || [])
      .filter((m) => m.name && m.name.trim())
      .map((m) => ({ ...m, familyId: f.id, familyName: f.name }))
  );
}

function hideAuthError() {
  document.getElementById('authError')?.classList.add('hidden');
}

function showAuthError(msg) {
  const el = document.getElementById('authError');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
}

function showLanding() {
  authMode = 'landing';
  hideAuthError();
  const eventTitle = cloudData.config?.eventName || i18n.t('auth_welcome_tag');
  document.getElementById('authTitle').textContent = eventTitle;
  document.getElementById('authSubtitle').textContent = '';

  document.getElementById('authContent').innerHTML = `
    <div style="display:flex;flex-direction:column;gap:0.65rem;margin-top:0.5rem;">
      <button type="button" class="btn btn-primary btn-block" id="btnGoLogin">
        <i class="fas fa-right-to-bracket"></i>
        <span>${esc(i18n.t('already_registered'))}</span>
      </button>
      <button type="button" class="btn btn-festive btn-block" id="btnGoRegister" data-requires-online="true">
        <i class="fas fa-user-plus"></i>
        <span>${esc(i18n.t('register'))}</span>
      </button>
    </div>
  `;

  document.getElementById('btnGoLogin').addEventListener('click', showLoginForm);
  document.getElementById('btnGoRegister').addEventListener('click', showRegisterForm);
}

function showLoginForm(preselectId = '') {
  const membersWithPw = getAllRegisteredMembers().filter((m) => m.password);
  if (!membersWithPw.length) {
    showAuthError(i18n.t('err_no_members'));
    return;
  }

  authMode = 'login';
  hideAuthError();
  document.getElementById('authTitle').textContent = i18n.t('login_title');
  document.getElementById('authSubtitle').textContent = i18n.t('login_subtitle');

  const optionsHtml = (cloudData.families || [])
    .map((f) => {
      const opts = (f.members || [])
        .filter((m) => m.password && m.name?.trim())
        .map(
          (m) =>
            `<option value="${esc(m.id)}" ${m.id === preselectId ? 'selected' : ''}>${esc(m.avatar || '🎅')} ${esc(m.name)}</option>`
        )
        .join('');
      return opts ? `<optgroup label="${esc(f.name)}">${opts}</optgroup>` : '';
    })
    .join('');

  document.getElementById('authContent').innerHTML = `
    <form id="loginForm" autocomplete="on">
      <div class="form-group">
        <select id="loginSelect" required>
          <option value="">${esc(i18n.t('select_name'))}</option>
          ${optionsHtml}
        </select>
      </div>
      <div class="form-group">
        <input type="password" id="loginPassword" placeholder="${esc(i18n.t('password'))}" required>
      </div>
      <button type="submit" class="btn btn-festive btn-block">
        <i class="fas fa-unlock"></i>
        <span>${esc(i18n.t('enter'))}</span>
      </button>
    </form>
    <p style="color:var(--text-muted);font-size:0.78rem;margin-top:0.85rem;">${esc(i18n.t('forgot_pw_hint'))}</p>
    <button type="button" class="btn btn-secondary btn-sm" id="backFromLogin" style="margin-top:0.75rem;">
      <i class="fas fa-arrow-left"></i>
      <span>${esc(i18n.t('back'))}</span>
    </button>
  `;

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = DataValidator.sanitizeId(document.getElementById('loginSelect').value);
    const pwCheck = DataValidator.validatePassword(document.getElementById('loginPassword').value, { isNew: false });
    if (!id) return showAuthError(i18n.t('err_select_name'));
    if (!pwCheck.valid) return showAuthError(i18n.t('err_enter_pw'));
    const info = findMember(id);
    if (!info || info.password !== pwCheck.value) return showAuthError(i18n.t('err_wrong_pw'));
    await enterDashboard(info);
  });

  document.getElementById('backFromLogin').addEventListener('click', showLanding);
}

function showRegisterForm() {
  const families = (cloudData.families || []).filter((f) => f.name?.trim());
  if (!families.length) {
    showAuthError(i18n.t('err_no_families'));
    return;
  }

  authMode = 'register';
  hideAuthError();
  document.getElementById('authTitle').textContent = i18n.t('register_title');
  document.getElementById('authSubtitle').textContent = i18n.t('register_subtitle');

  document.getElementById('authContent').innerHTML = `
    <form id="registerForm" autocomplete="off">
      <div class="form-group">
        <label for="regFamily">${esc(i18n.t('your_family'))}</label>
        <select id="regFamily" required>
          <option value="">${esc(i18n.t('select'))}</option>
          ${families.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label for="regName">${esc(i18n.t('your_name'))}</label>
        <input type="text" id="regName" maxlength="30" placeholder="${esc(i18n.t('name_placeholder'))}" required>
      </div>
      <div class="form-group">
        <label for="regEmail">${esc(i18n.t('your_email'))}</label>
        <input type="email" id="regEmail" placeholder="${esc(i18n.t('email_placeholder'))}">
      </div>
      <div class="form-group">
        <label>${esc(i18n.t('pick_avatar'))}</label>
        <div class="avatar-picker" id="avatarPicker"></div>
      </div>
      <div class="form-group">
        <label for="regPassword">${esc(i18n.t('create_password'))}</label>
        <input type="password" id="regPassword" placeholder="${esc(i18n.t('create_pw_placeholder'))}" required>
      </div>
      <button type="submit" class="btn btn-festive btn-block" id="regSubmitBtn" data-requires-online="true">
        <i class="fas fa-star"></i>
        <span>${esc(i18n.t('register_btn'))}</span>
      </button>
    </form>
    <button type="button" class="btn btn-secondary btn-sm" id="backFromRegister" style="margin-top:0.85rem;">
      <i class="fas fa-arrow-left"></i>
      <span>${esc(i18n.t('back'))}</span>
    </button>
  `;

  buildAvatarPicker('avatarPicker');
  document.getElementById('registerForm').addEventListener('submit', handleRegisterSubmit);
  document.getElementById('backFromRegister').addEventListener('click', showLanding);
}

async function handleRegisterSubmit(e) {
  e.preventDefault();
  if (!navigator.onLine) return showAuthError(i18n.t('offline_action_blocked'));

  const familyId = DataValidator.sanitizeId(document.getElementById('regFamily').value);
  const nameCheck = DataValidator.validatePersonName(document.getElementById('regName').value);
  const emailCheck = DataValidator.validateEmail(document.getElementById('regEmail').value, { required: false });
  const pwCheck = DataValidator.validatePassword(document.getElementById('regPassword').value, { isNew: true });

  if (!familyId) return showAuthError(i18n.t('err_select_family'));
  if (!nameCheck.valid) return showAuthError(i18n.t(nameCheck.errorKey));
  if (!emailCheck.valid) return showAuthError(i18n.t(emailCheck.errorKey));
  if (!pwCheck.valid) return showAuthError(i18n.t(pwCheck.errorKey));

  const name = nameCheck.value;
  const email = emailCheck.value;
  const pw = pwCheck.value;

  const family = (cloudData.families || []).find((f) => f.id === familyId);
  if (!family) return showAuthError(i18n.t('err_family_not_found'));

  // Smart conflict & anti-duplicate check
  const conflicts = BirthdayHelpers.checkRegistrationConflicts(cloudData.families, familyId, name, email);

  // 1. Exact duplicate already active in the same family
  if (conflicts.exactFamilyDup) {
    showAuthError(i18n.t('err_dup_name', { name }));
    return;
  }

  // 2. Pre-created Admin slot without password -> claim it instead of creating a 2nd entry!
  if (conflicts.claimableSlot) {
    const activateExisting = await askChoiceDialog({
      title: i18n.t('dup_claim_slot_title'),
      text: i18n.t('dup_claim_slot_desc', { name: conflicts.claimableSlot.name, family: family.name }),
      confirmText: i18n.t('dup_claim_slot_confirm'),
      cancelText: i18n.t('cancel')
    });
    if (!activateExisting) return;

    const btn = document.getElementById('regSubmitBtn');
    btn.disabled = true;
    const updatedSlot = {
      id: conflicts.claimableSlot.id,
      name: conflicts.claimableSlot.name,
      email: email || conflicts.claimableSlot.email || '',
      password: pw,
      avatar: DataValidator.sanitizeAvatar(selectedAvatar)
    };
    const ok = await CloudStorage.saveMember(family.id, updatedSlot);
    btn.disabled = false;
    if (!ok) return showAuthError(i18n.t('save_error'));

    const localMember = family.members.find((m) => m.id === updatedSlot.id);
    if (localMember) Object.assign(localMember, updatedSlot);
    await enterDashboard({ ...updatedSlot, familyId: family.id, familyName: family.name });
    return;
  }

  // 3. Same email or similar name found -> warn user before creating a second profile!
  if (conflicts.hasWarning) {
    const matches = [...conflicts.sameEmailMembers, ...conflicts.similarNameMembers];
    const uniqueMatches = Array.from(new Map(matches.map((m) => [m.id, m])).values());
    const listStr = uniqueMatches.map((m) => `${m.avatar || '🎅'} ${m.name} (${m.familyName})`).join(', ');

    if (typeof Swal !== 'undefined') {
      const choice = await Swal.fire({
        title: i18n.t('dup_warning_title'),
        text: i18n.t('dup_warning_desc', { list: listStr }),
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#2d936c',
        cancelButtonColor: '#b57917',
        confirmButtonText: i18n.t('dup_go_login_btn'),
        cancelButtonText: i18n.t('dup_continue_child_btn'),
        background: 'var(--bg-card)',
        color: 'var(--text-primary)'
      });
      if (choice.isConfirmed) {
        showLoginForm(uniqueMatches[0]?.id || '');
        return;
      }
      if (choice.dismiss !== Swal.DismissReason.cancel) {
        return;
      }
    }
  }

  const btn = document.getElementById('regSubmitBtn');
  btn.disabled = true;

  const newId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const newMember = {
    id: newId,
    name,
    email,
    password: pw,
    avatar: DataValidator.sanitizeAvatar(selectedAvatar)
  };

  family.members = family.members || [];
  family.members.push(newMember);
  const saved = await CloudStorage.saveMember(family.id, newMember);
  btn.disabled = false;

  if (!saved) {
    family.members.pop();
    showAuthError(i18n.t('save_error'));
    return;
  }

  await enterDashboard({ ...newMember, familyId: family.id, familyName: family.name });
}

function showAuthForDirectMember() {
  authMode = 'direct';
  hideAuthError();

  if (memberInfo.password) {
    document.getElementById('authTitle').textContent = i18n.t('welcome_back', { name: memberInfo.name });
    document.getElementById('authSubtitle').textContent = i18n.t('enter_password');
    document.getElementById('authContent').innerHTML = `
      <form id="directLoginForm">
        <div class="form-group">
          <input type="password" id="directPassword" placeholder="${esc(i18n.t('password'))}" required style="text-align:center;">
        </div>
        <button type="submit" class="btn btn-festive btn-block">${esc(i18n.t('enter'))}</button>
      </form>
      <button type="button" class="btn btn-secondary btn-sm" id="switchFromDirect" style="margin-top:0.85rem;">
        <i class="fas fa-users"></i>
        <span>${esc(i18n.t('switch_user'))}</span>
      </button>
    `;
    document.getElementById('directLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = document.getElementById('directPassword').value;
      if (pw === memberInfo.password) {
        await enterDashboard(memberInfo);
      } else {
        showAuthError(i18n.t('err_wrong_pw'));
      }
    });
    document.getElementById('switchFromDirect').addEventListener('click', () => {
      urlMemberId = null;
      history.replaceState(null, '', window.location.pathname);
      showLanding();
    });
  } else {
    document.getElementById('authTitle').textContent = i18n.t('hi_name', { name: memberInfo.name });
    document.getElementById('authSubtitle').textContent = i18n.t('setup_account');
    document.getElementById('authContent').innerHTML = `
      <form id="directSetupForm">
        <div class="form-group">
          <label>${esc(i18n.t('pick_avatar'))}</label>
          <div class="avatar-picker" id="avatarPicker"></div>
        </div>
        <div class="form-group">
          <input type="password" id="directPassword" placeholder="${esc(i18n.t('create_pw_placeholder'))}" required style="text-align:center;">
        </div>
        <button type="submit" class="btn btn-festive btn-block" id="directSetupBtn" data-requires-online="true">
          ${esc(i18n.t('register_btn'))}
        </button>
      </form>
    `;
    buildAvatarPicker('avatarPicker', memberInfo.avatar);
    document.getElementById('directSetupForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!navigator.onLine) return showAuthError(i18n.t('offline_action_blocked'));
      const pwCheck = DataValidator.validatePassword(document.getElementById('directPassword').value, { isNew: true });
      if (!pwCheck.valid) return showAuthError(i18n.t(pwCheck.errorKey));
      const pw = pwCheck.value;

      const btn = document.getElementById('directSetupBtn');
      btn.disabled = true;
      const avatar = DataValidator.sanitizeAvatar(selectedAvatar);
      const ok = await CloudStorage.saveMember(memberInfo.familyId, {
        id: memberInfo.id,
        password: pw,
        avatar
      });
      btn.disabled = false;
      if (!ok) return showAuthError(i18n.t('save_error'));

      for (const f of cloudData.families || []) {
        const m = (f.members || []).find((x) => x.id === memberInfo.id);
        if (m) {
          m.password = pw;
          m.avatar = avatar;
          break;
        }
      }
      memberInfo.password = pw;
      memberInfo.avatar = avatar;
      await enterDashboard(memberInfo);
    });
  }
}

function buildAvatarPicker(containerId, initialEmoji) {
  const c = document.getElementById(containerId);
  if (!c) return;
  c.innerHTML = '';
  selectedAvatar = initialEmoji && AVATARS.includes(initialEmoji) ? initialEmoji : AVATARS[0];
  AVATARS.forEach((emoji) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'avatar-option' + (emoji === selectedAvatar ? ' selected' : '');
    btn.textContent = emoji;
    btn.addEventListener('click', () => {
      c.querySelectorAll('.avatar-option').forEach((el) => el.classList.remove('selected'));
      btn.classList.add('selected');
      selectedAvatar = emoji;
    });
    c.appendChild(btn);
  });
}

// ==================== ACCOUNT MENU & EMAIL OTP PROFILE MANAGER ====================
function closeAccountSheet() {
  document.getElementById('accountSheetOverlay').classList.add('hidden');
}

function openAccountMenuSheet() {
  if (!memberInfo) return;
  const overlay = document.getElementById('accountSheetOverlay');
  document.getElementById('accountSheetTitle').textContent = memberInfo.name;

  const hasEmail = Boolean(memberInfo.email?.trim());
  const verifiedAlready = hasEmail && BirthdayHelpers.isEmailVerified(memberInfo.email);

  document.getElementById('accountSheetBody').innerHTML = `
    <div class="profile-manage-card">
      <div style="display:flex;align-items:center;gap:0.75rem;">
        <span style="font-size:2rem;">${esc(memberInfo.avatar || '🎅')}</span>
        <div>
          <strong style="font-size:1rem;">${esc(memberInfo.name)}</strong>
          <div style="font-size:0.82rem;color:var(--text-secondary);">
            ${esc(memberInfo.familyName)}${hasEmail ? ` · ${esc(memberInfo.email)}` : ''}
          </div>
        </div>
      </div>
    </div>

    <div style="display:flex;flex-direction:column;gap:0.6rem;margin-top:0.85rem;">
      <button type="button" class="btn btn-secondary btn-block" id="btnOpenOtpFromAccount" data-requires-online="true">
        <i class="fas fa-user-gear"></i>
        <span>${esc(i18n.t('manage_by_email_btn'))} ${verifiedAlready ? '✓' : ''}</span>
      </button>
      <button type="button" class="btn btn-danger btn-block" id="btnSignOutAccount">
        <i class="fas fa-right-from-bracket"></i>
        <span>${esc(i18n.t('switch_user'))} / ${esc(i18n.t('logout'))}</span>
      </button>
    </div>
  `;

  overlay.classList.remove('hidden');

  document.getElementById('btnOpenOtpFromAccount').addEventListener('click', () => {
    openEmailOtpManager(memberInfo.email || '');
  });
  document.getElementById('btnSignOutAccount').addEventListener('click', () => {
    closeAccountSheet();
    performSignOut();
  });
}

function performSignOut() {
  clearSavedMemberSession();
  memberId = null;
  memberInfo = null;
  isMatchRevealed = false;
  urlMemberId = null;
  if (window.location.search) {
    history.replaceState(null, '', window.location.pathname);
  }
  document.getElementById('appHeader').classList.add('hidden');
  document.getElementById('appNav').classList.add('hidden');
  document.getElementById('appContent').classList.add('hidden');
  document.getElementById('authOverlay').classList.remove('hidden');
  showLanding();
}

function openEmailOtpManager(prefillEmail = '') {
  const overlay = document.getElementById('accountSheetOverlay');
  document.getElementById('accountSheetTitle').textContent = i18n.t('otp_sheet_title');
  overlay.classList.remove('hidden');

  const normPrefill = BirthdayHelpers.normalizeEmail(prefillEmail);
  if (normPrefill && BirthdayHelpers.isEmailVerified(normPrefill)) {
    renderVerifiedEmailProfiles(normPrefill);
    return;
  }

  document.getElementById('accountSheetBody').innerHTML = `
    <p style="font-size:0.86rem;color:var(--text-secondary);margin-bottom:0.95rem;">
      ${esc(i18n.t('otp_step1_desc'))}
    </p>
    <form id="otpRequestForm" autocomplete="on">
      <div class="form-group">
        <label for="otpEmailInput">${esc(i18n.t('email'))}</label>
        <input type="email" id="otpEmailInput" value="${esc(prefillEmail)}" placeholder="${esc(i18n.t('email_placeholder'))}" required>
      </div>
      <button type="submit" class="btn btn-primary btn-block" id="otpSendBtn" data-requires-online="true">
        <i class="fas fa-paper-plane"></i>
        <span>${esc(i18n.t('otp_send_code_btn'))}</span>
      </button>
    </form>
  `;

  document.getElementById('otpRequestForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
    const emailCheck = DataValidator.validateEmail(document.getElementById('otpEmailInput').value, { required: true });
    if (!emailCheck.valid) return toast(i18n.t(emailCheck.errorKey), 'error');
    const emailNorm = emailCheck.value;
    const matching = getAllRegisteredMembers().filter(
      (m) => BirthdayHelpers.normalizeEmail(m.email) === emailNorm
    );
    if (!matching.length) {
      return toast(i18n.t('otp_email_not_found'), 'error');
    }

    if (BirthdayHelpers.isEmailVerified(emailNorm)) {
      renderVerifiedEmailProfiles(emailNorm);
      return;
    }

    const cfg = cloudData?.config || {};
    if (!cfg.emailjsPublicKey || !cfg.emailjsServiceId || !cfg.emailjsTemplateId || typeof emailjs === 'undefined') {
      return toast(i18n.t('otp_emailjs_missing'), 'error');
    }

    const btn = document.getElementById('otpSendBtn');
    btn.disabled = true;
    const code = BirthdayHelpers.issueOtp(emailNorm);

    try {
      emailjs.init(cfg.emailjsPublicKey);
      const isEs = i18n.current === 'es';
      const subject = (isEs ? '🔐 Código de verificación: ' : '🔐 Verification code: ') + code;
      const body =
        '<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:480px;margin:0 auto;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">' +
        '<div style="background:linear-gradient(135deg,#142821,#0b1411);padding:20px;text-align:center;">' +
        '<h2 style="color:#f5d592;margin:0;">' + esc(cfg.eventName || 'Intercambio Familiar') + '</h2></div>' +
        '<div style="padding:24px;background:#ffffff;text-align:center;">' +
        '<p style="color:#4e6158;font-size:15px;">' +
        (isEs ? 'Tu código para administrar los perfiles vinculados a tu correo es:' : 'Your code to manage profiles linked to your email is:') +
        '</p>' +
        '<div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#182620;background:#faf7f2;padding:14px 20px;border-radius:12px;border:1px solid #e6b86a;margin:16px 0;">' +
        esc(code) +
        '</div>' +
        '<p style="color:#7b8c84;font-size:12px;">' +
        (isEs ? 'Válido por 10 minutos.' : 'Valid for 10 minutes.') +
        '</p></div></div>';

      await emailjs.send(cfg.emailjsServiceId, cfg.emailjsTemplateId, {
        to_email: matching[0].email.trim(),
        email_subject: subject,
        email_body: body
      });
      toast(i18n.t('otp_code_sent_toast'), 'success');
      renderOtpCodeVerifyStep(emailNorm);
    } catch (err) {
      console.error('OTP email error:', err);
      btn.disabled = false;
      toast(i18n.t('save_error'), 'error');
    }
  });
}

function renderOtpCodeVerifyStep(emailNorm) {
  document.getElementById('accountSheetBody').innerHTML = `
    <form id="otpVerifyForm" autocomplete="off">
      <div class="form-group">
        <label for="otpCodeInput">${esc(i18n.t('otp_enter_code_label', { email: emailNorm }))}</label>
        <input type="text" id="otpCodeInput" class="otp-code-input" inputmode="numeric" maxlength="6" placeholder="000000" required>
      </div>
      <button type="submit" class="btn btn-festive btn-block">
        <i class="fas fa-check"></i>
        <span>${esc(i18n.t('otp_verify_btn'))}</span>
      </button>
    </form>
  `;
  const otpInputEl = document.getElementById('otpCodeInput');
  otpInputEl?.addEventListener('input', () => {
    otpInputEl.value = otpInputEl.value.replace(/\D/g, '').slice(0, 6);
  });
  setTimeout(() => otpInputEl?.focus(), 60);

  document.getElementById('otpVerifyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const otpCheck = DataValidator.validateOtpCode(document.getElementById('otpCodeInput').value);
    if (!otpCheck.valid) {
      toast(i18n.t(otpCheck.errorKey), 'error');
      return;
    }
    const res = BirthdayHelpers.verifyOtp(emailNorm, otpCheck.value);
    if (!res.ok) {
      toast(i18n.t('otp_wrong_code'), 'error');
      return;
    }
    renderVerifiedEmailProfiles(emailNorm);
  });
}

function renderVerifiedEmailProfiles(emailNorm) {
  const profiles = getAllRegisteredMembers().filter(
    (m) => BirthdayHelpers.normalizeEmail(m.email) === emailNorm
  );

  if (!profiles.length) {
    document.getElementById('accountSheetBody').innerHTML = `<p>${esc(i18n.t('otp_email_not_found'))}</p>`;
    return;
  }

  const multiple = profiles.length > 1;

  document.getElementById('accountSheetBody').innerHTML = `
    <p style="font-size:0.84rem;color:var(--text-secondary);margin-bottom:0.8rem;">
      <i class="fas fa-circle-check" style="color:var(--accent-green);"></i>
      ${esc(i18n.t('otp_profiles_found', { email: emailNorm }))}
    </p>
    <div id="otpProfilesContainer">
      ${profiles
        .map((p) => {
          const isCurrent = p.id === memberId;
          const otherOptions = profiles
            .filter((o) => o.id !== p.id)
            .map((o) => `<option value="${esc(o.id)}">${esc(o.name)} (${esc(o.familyName)})</option>`)
            .join('');

          return `
            <div class="profile-manage-card">
              <div class="profile-manage-top">
                <div>
                  <strong>${esc(p.avatar || '🎅')} ${esc(p.name)}</strong>
                  ${isCurrent ? `<span class="chip chip-green" style="padding:0.12rem 0.5rem;font-size:0.7rem;">Activo</span>` : ''}
                  <div style="font-size:0.78rem;color:var(--text-secondary);">${esc(p.familyName)}</div>
                </div>
                <div style="display:flex;gap:0.35rem;">
                  ${
                    !isCurrent
                      ? `<button type="button" class="btn btn-primary btn-sm" data-otp-switch="${esc(p.id)}">
                           <i class="fas fa-right-to-bracket"></i> ${esc(i18n.t('otp_enter_profile_btn'))}
                         </button>`
                      : ''
                  }
                  <button type="button" class="icon-btn" data-otp-pw="${esc(p.id)}" title="${esc(i18n.t('member_reset_pw_title'))}">
                    <i class="fas fa-key"></i>
                  </button>
                </div>
              </div>
              ${
                multiple
                  ? `
                    <div style="margin-top:0.65rem;padding-top:0.55rem;border-top:1px solid var(--border-subtle);display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;">
                      <span style="font-size:0.75rem;color:var(--text-muted);">${esc(i18n.t('otp_merge_into_label'))}</span>
                      <select data-merge-target-for="${esc(p.id)}" style="flex:1;min-width:120px;padding:0.3rem 0.5rem;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text-primary);font-size:0.78rem;">
                        ${otherOptions}
                      </select>
                      <button type="button" class="btn btn-danger btn-sm" data-otp-merge="${esc(p.id)}">
                        <i class="fas fa-code-merge"></i>
                      </button>
                    </div>
                  `
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  // Bind Switch into profile
  document.querySelectorAll('[data-otp-switch]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = findMember(btn.dataset.otpSwitch);
      if (!target) return;
      closeAccountSheet();
      await enterDashboard(target);
    });
  });

  // Bind Reset Password
  document.querySelectorAll('[data-otp-pw]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = findMember(btn.dataset.otpPw);
      if (!target) return;
      const newPw = window.prompt(i18n.t('otp_reset_pw_prompt', { name: target.name }));
      if (newPw === null) return;
      const pwCheck = DataValidator.validatePassword(newPw, { isNew: true });
      if (!pwCheck.valid) return toast(i18n.t(pwCheck.errorKey), 'error');
      const ok = await CloudStorage.saveMember(target.familyId, {
        id: target.id,
        password: pwCheck.value
      });
      if (!ok) return toast(i18n.t('save_error'), 'error');
      for (const f of cloudData.families || []) {
        const m = (f.members || []).find((x) => x.id === target.id);
        if (m) m.password = pwCheck.value;
      }
      toast(i18n.t('otp_pw_updated'), 'success');
    });
  });

  // Bind Merge Duplicate
  document.querySelectorAll('[data-otp-merge]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const dupId = btn.dataset.otpMerge;
      const sel = document.querySelector(`[data-merge-target-for="${dupId}"]`);
      const keepId = sel?.value;
      const dupInfo = findMember(dupId);
      const keepInfo = findMember(keepId);
      if (!dupInfo || !keepInfo) return;

      const confirmed = await askConfirm(
        i18n.t('otp_merge_confirm', { dup: dupInfo.name, keep: keepInfo.name })
      );
      if (!confirmed) return;

      btn.disabled = true;
      const result = await CloudStorage.mergeMembers(keepId, dupId, { allowRemapDraw: false });
      btn.disabled = false;

      if (!result.ok) {
        const msg =
          result.reason === 'in_active_draw' ? i18n.t('otp_in_active_draw_err') : i18n.t('save_error');
        toast(msg, 'error');
        return;
      }

      cloudData = await CloudStorage.load();
      ensureBirthdayContainers();
      toast(i18n.t('otp_merge_done'), 'success');

      if (memberId === dupId) {
        const nextActive = findMember(keepId);
        if (nextActive) await enterDashboard(nextActive);
      } else if (memberId) {
        memberInfo = findMember(memberId) || memberInfo;
        renderAllDashboardViews();
      }
      renderVerifiedEmailProfiles(emailNorm);
    });
  });
}

// ==================== DASHBOARD LIFECYCLE ====================
async function enterDashboard(info) {
  memberId = info.id;
  memberInfo = info;
  wishlistItems = cloneItems(cloudData.wishlists?.[memberId] || []);
  myBirthdayWishlist = cloneItems(cloudData.birthdayWishlists?.[memberId] || []);
  myBirthdayQuestions = cloneItems(cloudData.birthdayQuestions?.[memberId] || []);
  isMatchRevealed = false;
  saveMemberSession(memberId);

  document.getElementById('authOverlay').classList.add('hidden');
  document.getElementById('appHeader').classList.remove('hidden');
  document.getElementById('appNav').classList.remove('hidden');
  document.getElementById('appContent').classList.remove('hidden');

  await refreshMemberDynamicData();
  renderAllDashboardViews();
  switchSection(activeSection);
}

async function refreshMemberDynamicData() {
  const myMatch = getMyMatchPair();
  const myGiver = getMyGiverPair();

  const tasks = [
    CloudStorage.loadPurchased(memberId),
    CloudStorage.loadExtraAllowed(memberId),
    CloudStorage.loadMessages(memberId),
    CloudStorage.loadBirthdays(),
    CloudStorage.loadBirthdayWishlist(memberId),
    CloudStorage.loadBirthdayQuestions(memberId)
  ];

  if (myMatch) {
    tasks.push(CloudStorage.loadPurchased(myMatch.receiverId));
    tasks.push(CloudStorage.loadMessages(myMatch.receiverId));
  } else {
    tasks.push(Promise.resolve(false), Promise.resolve([]));
  }

  if (myGiver && myGiver.giverId !== myMatch?.receiverId) {
    tasks.push(CloudStorage.loadMessages(myGiver.giverId));
  } else {
    tasks.push(Promise.resolve(null));
  }

  const [
    lockedVal,
    extraVal,
    ownMsgs,
    allBdays,
    ownBdayList,
    ownBdayQa,
    matchPurchasedVal,
    matchMsgs,
    giverMsgs
  ] = await Promise.all(tasks);

  isLocked = Boolean(lockedVal);
  extraAllowed = Number(extraVal) || 0;
  myMessages = ownMsgs || [];
  cloudData.birthdays = allBdays || cloudData.birthdays || {};
  myBirthdayWishlist = ownBdayList || [];
  cloudData.birthdayWishlists[memberId] = cloneItems(myBirthdayWishlist);
  myBirthdayQuestions = ownBdayQa || [];
  cloudData.birthdayQuestions[memberId] = cloneItems(myBirthdayQuestions);

  receiverPurchased = Boolean(matchPurchasedVal);
  gifteeTargetMessages = matchMsgs || [];
  santaTargetMessages = giverMsgs === null ? gifteeTargetMessages : (giverMsgs || []);
}

function renderAllDashboardViews() {
  if (!memberInfo) return;
  i18n.applyToDom();

  const eventName = cloudData.config?.eventName || i18n.t('auth_welcome_tag');
  document.getElementById('headerEvent').textContent = eventName;
  document.getElementById('headerFamilySub').textContent = memberInfo.familyName || '';
  document.getElementById('userAvatar').textContent = memberInfo.avatar || '🎅';
  document.getElementById('userName').textContent = memberInfo.name;

  const emailPart = memberInfo.email ? ` · ${memberInfo.email}` : '';
  document.getElementById('memberMetaLine').textContent = `${memberInfo.name} (${memberInfo.familyName})${emailPart}`;

  const budget = cloudData.config?.budget?.trim();
  ['budgetChip', 'matchBudgetChip'].forEach((chipId, idx) => {
    const chip = document.getElementById(chipId);
    const txt = document.getElementById(idx === 0 ? 'budgetText' : 'matchBudgetText');
    if (budget) {
      chip.classList.remove('hidden');
      txt.textContent = `${i18n.t('budget_label')}: ${budget}`;
    } else {
      chip.classList.add('hidden');
    }
  });

  renderWishlistSection();
  renderMatchSection();
  renderBirthdaysSection();
  renderMessagesSection();
  updateUnreadMessagesBadge();
  updateBirthdayNavBadge();
}

// ==================== TAB 1: CHRISTMAS WISHLIST & SHARED BOTTOM SHEET ====================
function getEffectiveMaxGifts() {
  return maxGifts + extraAllowed;
}

function renderWishlistSection() {
  const effectiveMax = getEffectiveMaxGifts();
  const count = wishlistItems.length;

  document.getElementById('giftsCounterChip').innerHTML =
    `<i class="fas fa-star"></i> ${esc(i18n.t('gifts_counter', { count, max: effectiveMax }))}`;

  document.getElementById('lockedBanner').classList.toggle('hidden', !isLocked);

  const canAddMore = count < effectiveMax && (!isLocked || extraAllowed > 0);
  document.getElementById('openAddGiftBtn').classList.toggle('hidden', !canAddMore);

  const showExtraRequest = isLocked || count >= effectiveMax;
  document.getElementById('requestExtraBtn').classList.toggle('hidden', !showExtraRequest);

  const container = document.getElementById('wishlistItems');
  if (!count) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon"><i class="fas fa-wand-magic-sparkles"></i></div>
        <h3>${esc(i18n.t('list_empty_title'))}</h3>
        <p>${esc(i18n.t('list_empty_desc'))}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = wishlistItems
    .map((item, idx) => renderCompactGiftCardHtml(item, idx, !isLocked, 'christmas'))
    .join('');

  bindGiftCardActions(container, 'christmas');
}

function renderCompactGiftCardHtml(item, idx, editable) {
  const safeImg = DataValidator.sanitizeUrlForRender(item.imageUrl);
  const safeLink = DataValidator.sanitizeUrlForRender(item.link);
  const thumbHtml = safeImg
    ? `<img src="${esc(safeImg)}" alt="" onerror="this.parentElement.innerHTML='<i class=\\'fas fa-gift\\'></i>'">`
    : `<i class="fas fa-gift"></i>`;

  const actionsHtml = editable
    ? `
      <div class="gift-actions">
        <button type="button" class="icon-btn" data-edit-idx="${idx}" data-requires-online="true" title="${esc(i18n.t('edit'))}">
          <i class="fas fa-pen"></i>
        </button>
        <button type="button" class="icon-btn btn-danger" data-del-idx="${idx}" data-requires-online="true" title="${esc(i18n.t('delete'))}">
          <i class="fas fa-trash"></i>
        </button>
      </div>
    `
    : '';

  return `
    <article class="gift-card">
      <div class="gift-thumb">${thumbHtml}</div>
      <div class="gift-body">
        <div class="gift-title">${esc(item.title || i18n.t('gift_n', { n: idx + 1 }))}</div>
        ${item.description ? `<p class="gift-desc">${esc(item.description)}</p>` : ''}
        ${item.notes ? `<p class="gift-notes">“${esc(item.notes)}”</p>` : ''}
        <div style="display:flex;gap:0.4rem;flex-wrap:wrap;align-items:center;">
          ${
            safeLink
              ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" class="gift-link-pill">
                   <i class="fas fa-arrow-up-right-from-square"></i>
                   <span>${esc(i18n.t('view_link'))}</span>
                 </a>`
              : ''
          }
        </div>
      </div>
      ${actionsHtml}
    </article>
  `;
}

function bindGiftCardActions(container, context) {
  container.querySelectorAll('[data-edit-idx]').forEach((btn) => {
    btn.addEventListener('click', () => openGiftSheet(context, Number(btn.dataset.editIdx)));
  });
  container.querySelectorAll('[data-del-idx]').forEach((btn) => {
    btn.addEventListener('click', () => handleDeleteGift(context, Number(btn.dataset.delIdx)));
  });
}

function openGiftSheet(context, index = -1) {
  if (!navigator.onLine) {
    toast(i18n.t('offline_action_blocked'), 'error');
    return;
  }
  giftSheetContext = context;
  editingGiftIndex = index;

  const sourceList = context === 'birthday' ? myBirthdayWishlist : wishlistItems;
  const item =
    index >= 0
      ? sourceList[index]
      : { title: '', description: '', link: '', imageUrl: '', notes: '' };

  document.getElementById('giftSheetTitle').textContent =
    index >= 0 ? i18n.t('gift_modal_edit') : i18n.t('gift_modal_add');
  document.getElementById('giftTitleInput').value = item.title || '';
  document.getElementById('giftDescInput').value = item.description || '';
  document.getElementById('giftLinkInput').value = item.link || '';
  document.getElementById('giftImageInput').value = item.imageUrl || '';
  document.getElementById('giftNotesInput').value = item.notes || '';

  // Contextual notes label & placeholder (no "amigo secreto" wording on Birthdays!)
  const notesLabelEl = document.getElementById('giftNotesLabel');
  const notesInputEl = document.getElementById('giftNotesInput');
  if (context === 'birthday') {
    notesLabelEl.textContent = i18n.t('bday_gift_notes_label');
    notesInputEl.placeholder = i18n.t('bday_gift_notes_placeholder');
  } else {
    notesLabelEl.textContent = i18n.t('gift_notes_label');
    notesInputEl.placeholder = i18n.t('gift_notes_placeholder');
  }

  updateSheetImagePreview();
  document.getElementById('giftSheetOverlay').classList.remove('hidden');
  setTimeout(() => document.getElementById('giftTitleInput').focus(), 80);
}

function closeGiftSheet() {
  document.getElementById('giftSheetOverlay').classList.add('hidden');
  editingGiftIndex = -1;
}

function updateSheetImagePreview() {
  const urlCheck = DataValidator.validateHttpUrl(document.getElementById('giftImageInput').value);
  const row = document.getElementById('giftPreviewRow');
  const img = document.getElementById('giftPreviewImg');
  if (!urlCheck.valid || !urlCheck.value) {
    row.classList.add('hidden');
    img.removeAttribute('src');
    return;
  }
  img.onload = () => row.classList.remove('hidden');
  img.onerror = () => row.classList.add('hidden');
  img.src = urlCheck.value;
}

async function handleSaveGiftFromSheet(e) {
  e.preventDefault();
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');

  const isBday = giftSheetContext === 'birthday';
  const sourceList = isBday ? myBirthdayWishlist : wishlistItems;
  const existingId = editingGiftIndex >= 0 ? sourceList[editingGiftIndex]?.id : null;

  const giftCheck = DataValidator.validateGiftItem(
    {
      ...(existingId ? { id: existingId } : {}),
      title: document.getElementById('giftTitleInput').value,
      description: document.getElementById('giftDescInput').value,
      link: document.getElementById('giftLinkInput').value,
      imageUrl: document.getElementById('giftImageInput').value,
      notes: document.getElementById('giftNotesInput').value
    },
    { isBirthday: isBday }
  );

  if (!giftCheck.valid) {
    return toast(i18n.t(giftCheck.errorKey), 'error');
  }
  const giftObj = giftCheck.value;

  const nextList = cloneItems(sourceList);
  if (editingGiftIndex >= 0 && editingGiftIndex < nextList.length) {
    nextList[editingGiftIndex] = giftObj;
  } else {
    if (!isBday && nextList.length >= getEffectiveMaxGifts()) {
      toast(i18n.t('wishlists_max', { n: getEffectiveMaxGifts() }), 'error');
      return;
    }
    nextList.push(giftObj);
  }

  const saveBtn = document.getElementById('saveGiftSheetBtn');
  saveBtn.disabled = true;

  if (isBday) {
    const savedArr = await CloudStorage.saveBirthdayWishlist(memberId, nextList);
    saveBtn.disabled = false;
    if (!savedArr) return toast(i18n.t('save_error'), 'error');
    myBirthdayWishlist = savedArr;
    cloudData.birthdayWishlists[memberId] = cloneItems(savedArr);
    closeGiftSheet();
    renderMyBirthdayPane();
    toast(i18n.t('saved'), 'success');
  } else {
    const ok = await CloudStorage.saveWishlist(memberId, nextList);
    saveBtn.disabled = false;
    if (!ok) return toast(i18n.t('save_error'), 'error');
    wishlistItems = nextList;
    cloudData.wishlists = cloudData.wishlists || {};
    cloudData.wishlists[memberId] = cloneItems(nextList);
    closeGiftSheet();
    renderWishlistSection();
    toast(i18n.t('saved'), 'success');
  }
}

async function handleDeleteGift(context, index) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const isBday = context === 'birthday';
  const sourceList = isBday ? myBirthdayWishlist : wishlistItems;
  const item = sourceList[index];
  if (!item) return;

  const confirmed = await askConfirm(
    i18n.t('gift_confirm_delete', { title: item.title || '#' + (index + 1) })
  );
  if (!confirmed) return;

  const nextList = cloneItems(sourceList);
  nextList.splice(index, 1);

  if (isBday) {
    const savedArr = await CloudStorage.saveBirthdayWishlist(memberId, nextList);
    if (!savedArr) return toast(i18n.t('save_error'), 'error');
    myBirthdayWishlist = savedArr;
    cloudData.birthdayWishlists[memberId] = cloneItems(savedArr);
    renderMyBirthdayPane();
  } else {
    const ok = await CloudStorage.saveWishlist(memberId, nextList);
    if (!ok) return toast(i18n.t('save_error'), 'error');
    wishlistItems = nextList;
    cloudData.wishlists[memberId] = cloneItems(nextList);
    renderWishlistSection();
  }
  toast(i18n.t('saved'), 'success');
}

async function handleRequestExtra() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const btn = document.getElementById('requestExtraBtn');
  btn.disabled = true;
  const ok = await CloudStorage.requestExtra(memberId);
  if (ok) toast(i18n.t('request_extra_sent'), 'success');
  else {
    btn.disabled = false;
    toast(i18n.t('save_error'), 'error');
  }
}

// ==================== TAB 2: SECRET MATCH (ANTI-SPOILERS) ====================
function getMyMatchPair() {
  if (!Array.isArray(cloudData?.sorteoResult)) return null;
  return cloudData.sorteoResult.find((r) => r.giverId === memberId) || null;
}

function getMyGiverPair() {
  if (!Array.isArray(cloudData?.sorteoResult)) return null;
  return cloudData.sorteoResult.find((r) => r.receiverId === memberId) || null;
}

function syncSpoilerVisibility() {
  document.getElementById('spoilerCoverBtn')?.classList.toggle('hidden', isMatchRevealed);
  document.getElementById('matchRevealedBox')?.classList.toggle('hidden', !isMatchRevealed);
  document.getElementById('matchDetailsSection')?.classList.toggle('hidden', !isMatchRevealed);
}

function renderMatchSection() {
  const match = getMyMatchPair();
  const receiver = match ? findMember(match.receiverId) : null;

  const noResultCard = document.getElementById('noResultCard');
  const resultCard = document.getElementById('resultCard');

  if (!match || !receiver) {
    noResultCard.classList.remove('hidden');
    resultCard.classList.add('hidden');
    return;
  }

  noResultCard.classList.add('hidden');
  resultCard.classList.remove('hidden');

  if (cloudData.sorteoDate) {
    const d = new Date(cloudData.sorteoDate);
    document.getElementById('sorteoDateInfo').textContent =
      `${i18n.t('draw_date_prefix')} ${d.toLocaleDateString()} · ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } else {
    document.getElementById('sorteoDateInfo').textContent = '';
  }

  document.getElementById('matchAvatar').textContent = receiver.avatar || '🎁';
  document.getElementById('matchName').textContent = receiver.name;
  document.getElementById('matchFamily').textContent = i18n.t('family_badge', { family: receiver.familyName });

  syncSpoilerVisibility();

  const items = (cloudData.wishlists?.[receiver.id] || []).filter((w) => w && w.title?.trim());
  const listEl = document.getElementById('matchWishlist');

  if (!items.length) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon"><i class="fas fa-box-open"></i></div>
        <p>${esc(i18n.t('no_wishlist_yet'))}</p>
      </div>
    `;
  } else {
    listEl.innerHTML = items.map((w, idx) => renderCompactGiftCardHtml(w, idx, false, 'christmas')).join('');
  }

  const pBtn = document.getElementById('markPurchasedBtn');
  if (receiverPurchased) {
    pBtn.disabled = true;
    pBtn.innerHTML = `<i class="fas fa-lock"></i> <span>${esc(i18n.t('purchased_done_btn'))}</span>`;
  } else {
    pBtn.disabled = false;
    pBtn.innerHTML = `<i class="fas fa-circle-check"></i> <span>${esc(i18n.t('mark_purchased_btn'))}</span>`;
  }
}

async function handleMarkPurchased() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const match = getMyMatchPair();
  if (!match) return;

  const confirmed = await askConfirm(i18n.t('confirm_purchased_msg'));
  if (!confirmed) return;

  const ok = await CloudStorage.setPurchased(match.receiverId, true);
  if (!ok) return toast(i18n.t('save_error'), 'error');

  receiverPurchased = true;
  renderMatchSection();
  toast(i18n.t('marked_purchased_toast'), 'success');
}

// ==================== TAB 3: FAMILY BIRTHDAYS MODULE ====================
function getMonthNames() {
  return i18n.t('months_list').split(',');
}

function getMonthNamesShort() {
  return i18n.t('months_short').split(',');
}

function getWeekdayNamesShort() {
  return i18n.t('weekdays_short').split(',');
}

function switchBdaySubTab(sub) {
  activeBdaySubTab = sub === 'mine' ? 'mine' : 'calendar';
  document.getElementById('bdaySubTabCal').classList.toggle('active', activeBdaySubTab === 'calendar');
  document.getElementById('bdaySubTabMine').classList.toggle('active', activeBdaySubTab === 'mine');
  document.getElementById('bdayCalendarPane').classList.toggle('hidden', activeBdaySubTab !== 'calendar');
  document.getElementById('bdayMinePane').classList.toggle('hidden', activeBdaySubTab !== 'mine');
  renderBirthdaysSection();
}

function changeCalendarMonth(delta) {
  calViewMonth += delta;
  if (calViewMonth > 12) {
    calViewMonth = 1;
    calViewYear++;
  } else if (calViewMonth < 1) {
    calViewMonth = 12;
    calViewYear--;
  }
  renderBirthdayCalendarAndUpcoming();
}

function renderBirthdaysSection() {
  if (!memberInfo) return;
  if (activeBdaySubTab === 'mine') {
    renderMyBirthdayPane();
  } else {
    renderBirthdayCalendarAndUpcoming();
  }
}

function updateBirthdayNavBadge() {
  const badge = document.getElementById('bdayNavBadge');
  if (!badge || !memberId) return;
  const members = getAllRegisteredMembers();
  const upcoming = BirthdayHelpers.getUpcomingBirthdays(members, cloudData.birthdays || {});
  const anyToday = upcoming.some((u) => u.countdown.isToday);
  const unansweredMine = (myBirthdayQuestions || []).some((q) => !q.answer?.trim());
  const show = anyToday || unansweredMine;
  badge.textContent = anyToday ? '🎂' : '!';
  badge.classList.toggle('hidden', !show);
}

function renderBirthdayCalendarAndUpcoming() {
  const members = getAllRegisteredMembers();
  const bdaysMap = cloudData.birthdays || {};
  const monthsShort = getMonthNamesShort();
  const monthsFull = getMonthNames();
  const weekdays = getWeekdayNamesShort();

  // 1. Upcoming Birthdays list
  const upcoming = BirthdayHelpers.getUpcomingBirthdays(members, bdaysMap);
  const upEl = document.getElementById('bdayUpcomingList');

  if (!upcoming.length) {
    upEl.innerHTML = `<p style="color:var(--text-secondary);font-size:0.88rem;">${esc(i18n.t('bday_upcoming_empty'))}</p>`;
  } else {
    upEl.innerHTML = `
      <div class="bday-upcoming-grid">
        ${upcoming
          .slice(0, 8)
          .map((u) => {
            const dateStr = BirthdayHelpers.formatShortDate(u.birthday, monthsShort);
            const ageStr = u.countdown.turningAge
              ? ` · ${i18n.t('bday_turns_age', { age: u.countdown.turningAge })}`
              : '';
            const countLabel = u.countdown.isToday
              ? i18n.t('bday_today_badge')
              : u.countdown.isTomorrow
                ? i18n.t('bday_tomorrow_badge')
                : i18n.t('bday_in_days', { n: u.countdown.daysUntil });

            return `
              <button type="button" class="upcoming-card ${u.countdown.isToday ? 'is-today' : ''}" data-open-bday="${esc(u.id)}">
                <div class="upcoming-avatar">${esc(u.avatar || '🎂')}</div>
                <div class="upcoming-info">
                  <div class="upcoming-name">${esc(u.name)}</div>
                  <div class="upcoming-meta">${esc(dateStr)} · ${esc(u.familyName)}${esc(ageStr)}</div>
                </div>
                <span class="countdown-badge">${esc(countLabel)}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    `;
    upEl.querySelectorAll('[data-open-bday]').forEach((btn) => {
      btn.addEventListener('click', () => handleSelectBirthdayMember(btn.dataset.openBday));
    });
  }

  // 2. Interactive Monthly Calendar
  document.getElementById('calMonthLabel').textContent = `${monthsFull[calViewMonth - 1]} ${calViewYear}`;
  document.getElementById('calWeekdaysRow').innerHTML = weekdays
    .map((w) => `<span>${esc(w)}</span>`)
    .join('');

  const cal = BirthdayHelpers.buildCalendarMonth(calViewYear, calViewMonth, members, bdaysMap);
  const gridEl = document.getElementById('calDaysGrid');

  let cellsHtml = '';
  for (let pad = 0; pad < cal.firstWeekday; pad++) {
    cellsHtml += `<div class="bday-day-cell is-empty"></div>`;
  }

  for (const cell of cal.cells) {
    const hasBday = cell.members.length > 0;
    const classes = [
      'bday-day-cell',
      cell.isToday ? 'is-today' : '',
      hasBday ? 'has-bday' : ''
    ]
      .filter(Boolean)
      .join(' ');

    const avatarsHtml = hasBday
      ? `<div class="bday-cell-avatars">${cell.members
          .slice(0, 2)
          .map((m) => esc(m.avatar || '🎂'))
          .join('')}${cell.members.length > 2 ? '+' : ''}</div>`
      : '';

    const idsAttr = hasBday ? `data-day-members="${esc(cell.members.map((m) => m.id).join(','))}"` : '';

    cellsHtml += `
      <div class="${classes}" ${idsAttr}>
        <span>${cell.day}</span>
        ${avatarsHtml}
      </div>
    `;
  }

  gridEl.innerHTML = cellsHtml;
  gridEl.querySelectorAll('[data-day-members]').forEach((cellEl) => {
    cellEl.addEventListener('click', async () => {
      const ids = cellEl.dataset.dayMembers.split(',').filter(Boolean);
      if (ids.length === 1) {
        handleSelectBirthdayMember(ids[0]);
      } else if (ids.length > 1) {
        // Let user pick which birthday person on that shared date
        const people = ids.map((id) => findMember(id)).filter(Boolean);
        if (typeof Swal !== 'undefined') {
          const inputOptions = Object.fromEntries(
            people.map((p) => [p.id, `${p.avatar || '🎂'} ${p.name} (${p.familyName})`])
          );
          const { value } = await Swal.fire({
            title: i18n.t('bday_view_wishes'),
            input: 'select',
            inputOptions,
            showCancelButton: true,
            confirmButtonColor: '#2d936c',
            background: 'var(--bg-card)',
            color: 'var(--text-primary)'
          });
          if (value) handleSelectBirthdayMember(value);
        } else {
          handleSelectBirthdayMember(ids[0]);
        }
      }
    });
  });
}

function handleSelectBirthdayMember(targetId) {
  if (!targetId) return;
  // PRIVACY INVARIANT: Clicking your own birthday opens "Mi Cumple y Lista" (never reveals claims!)
  if (targetId === memberId) {
    switchBdaySubTab('mine');
    return;
  }
  openRelativeBirthdaySheet(targetId);
}

function renderMyBirthdayPane() {
  const monthsFull = getMonthNames();
  const monthSel = document.getElementById('myBdayMonth');
  const myBday = cloudData.birthdays?.[memberId] || null;

  monthSel.innerHTML = monthsFull
    .map((name, idx) => `<option value="${idx + 1}">${esc(name)}</option>`)
    .join('');

  const yearInput = document.getElementById('myBdayYear');
  const currYear = new Date().getFullYear();
  yearInput.min = String(currYear - 120);
  yearInput.max = String(currYear);

  if (myBday) {
    document.getElementById('myBdayDay').value = myBday.day;
    monthSel.value = String(myBday.month);
    yearInput.value = myBday.year || '';
  } else {
    document.getElementById('myBdayDay').value = '';
    yearInput.value = '';
  }

  // My Birthday Wishlist (NO claims shown!)
  const listEl = document.getElementById('myBdayWishlistItems');
  if (!myBirthdayWishlist.length) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon"><i class="fas fa-cake-candles"></i></div>
        <h3>${esc(i18n.t('list_empty_title'))}</h3>
        <p>${esc(i18n.t('list_empty_desc'))}</p>
      </div>
    `;
  } else {
    listEl.innerHTML = myBirthdayWishlist
      .map((item, idx) => renderCompactGiftCardHtml(item, idx, true, 'birthday'))
      .join('');
    bindGiftCardActions(listEl, 'birthday');
  }

  // My Anonymous Birthday Q&A Inbox
  const qaEl = document.getElementById('myBdayQuestionsList');
  if (!myBirthdayQuestions.length) {
    qaEl.innerHTML = `<p style="color:var(--text-secondary);font-size:0.86rem;">${esc(i18n.t('bday_my_qa_empty'))}</p>`;
  } else {
    qaEl.innerHTML = myBirthdayQuestions
      .map(
        (q) => `
        <div class="qa-item">
          <div class="qa-q">🕵️ ${esc(q.question)}</div>
          <form class="chat-composer" data-answer-qid="${esc(q.id)}" style="margin-top:0.55rem;">
            <input
              type="text"
              value="${esc(q.answer || '')}"
              placeholder="${esc(i18n.t('bday_answer_placeholder'))}"
              maxlength="220"
              data-requires-online="true"
            >
            <button type="submit" class="btn btn-primary btn-sm" data-requires-online="true">
              ${esc(i18n.t('bday_answer_btn'))}
            </button>
          </form>
        </div>
      `
      )
      .join('');

    qaEl.querySelectorAll('[data-answer-qid]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
        const qid = form.dataset.answerQid;
        const ansCheck = DataValidator.validateMessageText(form.querySelector('input').value, 220);
        if (!ansCheck.valid) return toast(i18n.t(ansCheck.errorKey), 'error');
        const updated = await CloudStorage.answerBirthdayQuestion(memberId, qid, ansCheck.value);
        if (!updated) return toast(i18n.t('save_error'), 'error');
        myBirthdayQuestions = updated;
        cloudData.birthdayQuestions[memberId] = cloneItems(updated);
        updateBirthdayNavBadge();
        toast(i18n.t('bday_answered_toast'), 'success');
      });
    });
  }
}

async function handleSaveMyBirthdayDate(e) {
  e.preventDefault();
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');

  const dayInt = DataValidator.validateInt(document.getElementById('myBdayDay').value, { min: 1, max: 31 });
  const monthInt = DataValidator.validateInt(document.getElementById('myBdayMonth').value, { min: 1, max: 12 });
  const yearVal = document.getElementById('myBdayYear').value.trim();

  if (!dayInt.valid || !monthInt.valid || !yearVal) {
    toast(i18n.t('bday_invalid_date'), 'error');
    return;
  }

  const check = BirthdayHelpers.validateBirthday(monthInt.value, dayInt.value, yearVal);
  if (!check.valid) {
    const errKey =
      check.reason === 'future'
        ? 'bday_err_future'
        : check.reason === 'too_old'
          ? 'bday_err_too_old'
          : check.reason === 'leap'
            ? 'bday_err_leap'
            : 'bday_invalid_date';
    toast(i18n.t(errKey), 'error');
    return;
  }

  const btn = document.getElementById('saveMyBdayDateBtn');
  btn.disabled = true;
  const ok = await CloudStorage.saveBirthday(memberId, check.value);
  btn.disabled = false;

  if (!ok) return toast(i18n.t('save_error'), 'error');
  cloudData.birthdays[memberId] = check.value;
  updateBirthdayNavBadge();
  toast(i18n.t('bday_date_saved'), 'success');
}

// ==================== VIEWING ANOTHER RELATIVE'S BIRTHDAY & COOPERACHA ====================
async function openRelativeBirthdaySheet(targetId) {
  if (!targetId || targetId === memberId) return;
  const person = findMember(targetId);
  if (!person) return;

  viewingBdayMemberId = targetId;
  const bday = cloudData.birthdays?.[targetId];
  const countdown = bday ? BirthdayHelpers.getNextOccurrence(bday) : null;
  viewingBdayCycleYear = countdown ? countdown.cycleYear : new Date().getFullYear();

  document.getElementById('bdayDetailAvatar').textContent = person.avatar || '🎂';
  document.getElementById('bdayDetailTitle').textContent = i18n.t('bday_detail_wishes_of', { name: person.name });
  document.getElementById('bdayDetailPrivacyText').textContent = i18n.t('bday_detail_privacy_note', {
    name: person.name
  });
  document.getElementById('otherBdayQaHeading').innerHTML =
    `<i class="fas fa-circle-question"></i> ${esc(i18n.t('bday_qa_section_title', { name: person.name }))}`;

  const chips = [];
  if (bday) {
    const shortDate = BirthdayHelpers.formatShortDate(bday, getMonthNamesShort());
    chips.push(`<span class="chip chip-gold"><i class="fas fa-cake-candles"></i> ${esc(shortDate)}</span>`);
  }
  if (countdown) {
    const lbl = countdown.isToday
      ? i18n.t('bday_today_badge')
      : countdown.isTomorrow
        ? i18n.t('bday_tomorrow_badge')
        : i18n.t('bday_in_days', { n: countdown.daysUntil });
    chips.push(`<span class="chip chip-green">${esc(lbl)}</span>`);
  }
  chips.push(`<span class="chip">${esc(person.familyName)}</span>`);
  document.getElementById('bdayDetailChips').innerHTML = chips.join('');

  document.getElementById('bdayDetailSheetOverlay').classList.remove('hidden');

  // Load latest wishlist, claims (strictly guarded with viewer=memberId), and Q&A
  const [wishes, claims, questions] = await Promise.all([
    CloudStorage.loadBirthdayWishlist(targetId),
    CloudStorage.loadBirthdayClaims(targetId, viewingBdayCycleYear, memberId),
    CloudStorage.loadBirthdayQuestions(targetId)
  ]);

  viewingBdayWishlist = wishes || [];
  viewingBdayClaims = claims || {};
  viewingBdayQuestions = questions || [];

  renderRelativeBirthdaySheetContents();
}

function closeRelativeBirthdaySheet() {
  document.getElementById('bdayDetailSheetOverlay').classList.add('hidden');
  viewingBdayMemberId = null;
}

function renderRelativeBirthdaySheetContents() {
  const person = findMember(viewingBdayMemberId);
  if (!person) return;

  const validItems = (viewingBdayWishlist || []).filter((w) => w && w.title?.trim());
  const wishMap = Object.fromEntries(validItems.map((w) => [w.id, w]));

  // 1. Render prominent "Estamos cooperando para regalo de {name}" banner for all active pools (both wishlist & off-list surprise pools)
  const poolsContainer = document.getElementById('activeBdayPoolsContainer');
  const poolEntries = Object.entries(viewingBdayClaims || {}).filter(
    ([, cl]) => cl && cl.mode === 'pool' && Array.isArray(cl.contributors) && cl.contributors.length
  );

  if (!poolEntries.length) {
    poolsContainer.innerHTML = '';
  } else {
    poolsContainer.innerHTML = poolEntries
      .map(([gid, cl]) => {
        const summary = BirthdayHelpers.summarizeClaimForRelatives(cl, memberId, (k) => i18n.t(k));
        const giftTitle = wishMap[gid]?.title || cl.surpriseTitle || 'Regalo grupal';
        const isOffList = !wishMap[gid];
        const notesWithText = (summary.contributors || []).filter((c) => c.note?.trim());
        const notesHtml = notesWithText.length
          ? `<div class="claim-notes-list">${notesWithText
              .map((c) => {
                const who =
                  c.memberId === memberId
                    ? i18n.t('bday_you_tag')
                    : c.anonymous
                      ? i18n.t('bday_anon_relative')
                      : c.name;
                return `<div>• <strong>${esc(who)}:</strong> ${esc(c.note)}</div>`;
              })
              .join('')}</div>`
          : '';

        let poolBtns = '';
        if (summary.iAmIn) {
          poolBtns = `
            <button type="button" class="btn btn-secondary btn-sm" data-pool-edit="${esc(gid)}" data-pool-surprise="${isOffList ? '1' : '0'}" data-requires-online="true">
              <i class="fas fa-pen"></i> <span>${esc(i18n.t('bday_action_edit_mine'))}</span>
            </button>
            <button type="button" class="btn btn-danger btn-sm" data-pool-leave="${esc(gid)}" data-requires-online="true">
              <i class="fas fa-xmark"></i> <span>${esc(i18n.t('bday_action_release'))}</span>
            </button>
          `;
        } else if (summary.canJoinPool) {
          poolBtns = `
            <button type="button" class="btn btn-gold btn-sm" data-pool-edit="${esc(gid)}" data-pool-surprise="${isOffList ? '1' : '0'}" data-requires-online="true">
              <i class="fas fa-hand-holding-heart"></i> <span>${esc(i18n.t('bday_action_join_pool'))}</span>
            </button>
          `;
        }

        return `
          <div class="notice-banner" style="flex-direction:column;gap:0.45rem;border-color:var(--border-strong);background:var(--accent-gold-soft);margin-bottom:0.9rem;">
            <div style="display:flex;align-items:center;justify-content:space-between;width:100%;gap:0.5rem;flex-wrap:wrap;">
              <strong style="color:var(--accent-gold);font-size:0.92rem;">
                🤝 ${esc(i18n.t('bday_open_pools_banner', { name: person.name }))}
              </strong>
              ${isOffList ? `<span class="chip chip-gold" style="font-size:0.7rem;padding:0.12rem 0.5rem;">${esc(i18n.t('bday_surprise_badge'))}</span>` : ''}
            </div>
            <div style="font-weight:700;font-size:0.95rem;color:var(--text-primary);">🎁 ${esc(giftTitle)}</div>
            <div style="font-size:0.82rem;color:var(--text-secondary);">${esc(summary.summaryText)}</div>
            ${notesHtml}
            ${poolBtns ? `<div style="display:flex;gap:0.45rem;margin-top:0.25rem;">${poolBtns}</div>` : ''}
          </div>
        `;
      })
      .join('');

    poolsContainer.querySelectorAll('[data-pool-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.poolSurprise === '1') {
          openSurprisePoolSheet(btn.dataset.poolEdit);
        } else {
          openClaimSheet(btn.dataset.poolEdit, 'pool');
        }
      });
    });
    poolsContainer.querySelectorAll('[data-pool-leave]').forEach((btn) => {
      btn.addEventListener('click', () => handleReleaseMyClaim(btn.dataset.poolLeave));
    });
  }

  // 2. Render person's birthday wishlist items
  const listEl = document.getElementById('otherBdayWishlist');
  if (!validItems.length) {
    listEl.innerHTML = `
      <div class="empty-state" style="padding:1.4rem 1rem;">
        <p>${esc(i18n.t('bday_no_wishes_other'))}</p>
      </div>
    `;
  } else {
    listEl.innerHTML = validItems
      .map((item) => {
        const safeImg = DataValidator.sanitizeUrlForRender(item.imageUrl);
        const safeLink = DataValidator.sanitizeUrlForRender(item.link);
        const thumbHtml = safeImg
          ? `<img src="${esc(safeImg)}" alt="" onerror="this.parentElement.innerHTML='<i class=\\'fas fa-gift\\'></i>'">`
          : `<i class="fas fa-gift"></i>`;

        const claim = viewingBdayClaims?.[item.id];
        const summary = BirthdayHelpers.summarizeClaimForRelatives(claim, memberId, (k) => i18n.t(k));

        let claimBoxHtml = '';
        if (summary.isClaimed) {
          const notesWithText = (summary.contributors || []).filter((c) => c.note?.trim());
          const notesHtml = notesWithText.length
            ? `<div class="claim-notes-list">${notesWithText
                .map((c) => {
                  const who =
                    c.memberId === memberId
                      ? i18n.t('bday_you_tag')
                      : c.anonymous
                        ? i18n.t('bday_anon_relative')
                        : c.name;
                  return `<div>• <strong>${esc(who)}:</strong> ${esc(c.note)}</div>`;
                })
                .join('')}</div>`
            : '';

          const titleLine =
            summary.mode === 'pool'
              ? `🤝 ${i18n.t('bday_open_pools_banner', { name: person.name })} — ${summary.summaryText}`
              : `🎁 ${summary.summaryText}`;

          claimBoxHtml = `
            <div class="claim-status-box ${summary.status === 'purchased' ? 'is-purchased' : 'is-reserved'}">
              <strong>${esc(titleLine)}</strong>
              ${notesHtml}
            </div>
          `;
        }

        let actionBtns = '';
        if (!summary.isClaimed) {
          actionBtns = `
            <button type="button" class="btn btn-primary btn-sm" data-claim-gift="${esc(item.id)}" data-requires-online="true">
              <i class="fas fa-hand-holding-heart"></i>
              <span>${esc(i18n.t('bday_action_claim'))}</span>
            </button>
          `;
        } else if (summary.iAmIn) {
          actionBtns = `
            <button type="button" class="btn btn-secondary btn-sm" data-claim-gift="${esc(item.id)}" data-requires-online="true">
              <i class="fas fa-pen"></i>
              <span>${esc(i18n.t('bday_action_edit_mine'))}</span>
            </button>
            <button type="button" class="btn btn-danger btn-sm" data-release-gift="${esc(item.id)}" data-requires-online="true">
              <i class="fas fa-xmark"></i>
              <span>${esc(i18n.t('bday_action_release'))}</span>
            </button>
          `;
        } else if (summary.canJoinPool) {
          actionBtns = `
            <button type="button" class="btn btn-gold btn-sm" data-claim-gift="${esc(item.id)}" data-claim-init-mode="pool" data-requires-online="true">
              <i class="fas fa-hand-holding-heart"></i>
              <span>${esc(i18n.t('bday_action_join_pool'))}</span>
            </button>
          `;
        }

        return `
          <article class="gift-card" style="flex-direction:column;">
            <div style="display:flex;gap:0.85rem;width:100%;align-items:flex-start;">
              <div class="gift-thumb">${thumbHtml}</div>
              <div class="gift-body">
                <div class="gift-title">${esc(item.title)}</div>
                ${item.description ? `<p class="gift-desc">${esc(item.description)}</p>` : ''}
                ${item.notes ? `<p class="gift-notes">“${esc(item.notes)}”</p>` : ''}
                <div style="display:flex;gap:0.4rem;flex-wrap:wrap;align-items:center;">
                  ${
                    safeLink
                      ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" class="gift-link-pill">
                           <i class="fas fa-arrow-up-right-from-square"></i>
                           <span>${esc(i18n.t('view_link'))}</span>
                         </a>`
                      : ''
                  }
                </div>
                ${claimBoxHtml}
              </div>
            </div>
            ${
              actionBtns
                ? `<div style="display:flex;gap:0.45rem;justify-content:flex-end;width:100%;padding-top:0.4rem;">${actionBtns}</div>`
                : ''
            }
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-claim-gift]').forEach((btn) => {
      btn.addEventListener('click', () =>
        openClaimSheet(btn.dataset.claimGift, btn.dataset.claimInitMode || '')
      );
    });
    listEl.querySelectorAll('[data-release-gift]').forEach((btn) => {
      btn.addEventListener('click', () => handleReleaseMyClaim(btn.dataset.releaseGift));
    });
  }

  // 3. Render Q&A
  const qaEl = document.getElementById('otherBdayQaList');
  if (!viewingBdayQuestions.length) {
    qaEl.innerHTML = '';
  } else {
    qaEl.innerHTML = viewingBdayQuestions
      .map(
        (q) => `
        <div class="qa-item">
          <div class="qa-q">🕵️ ${esc(q.question)}</div>
          <div class="qa-a">
            ${
              q.answer?.trim()
                ? `<strong>${esc(person.name)}:</strong> ${esc(q.answer)}`
                : `<em>${esc(i18n.t('bday_qa_pending_answer'))}</em>`
            }
          </div>
        </div>
      `
      )
      .join('');
  }
}

function openSurprisePoolSheet(existingSurpriseId = '') {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const person = findMember(viewingBdayMemberId);
  if (!person) return;

  isSurprisePoolClaim = true;
  activeClaimGiftId =
    existingSurpriseId || 'sp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const existingClaim = existingSurpriseId ? viewingBdayClaims?.[existingSurpriseId] : null;
  const myEntry = existingClaim?.contributors?.find((c) => c.memberId === memberId) || null;

  document.getElementById('bdayClaimSheetTitle').textContent = i18n.t('bday_open_pools_banner', {
    name: person.name
  });
  document.getElementById('bdayClaimGiftName').textContent = '';
  document.getElementById('surpriseTitleGroup').classList.remove('hidden');
  document.getElementById('surpriseGiftTitleInput').value = existingClaim?.surpriseTitle || '';
  document.getElementById('claimModeGroup').classList.add('hidden');
  document.getElementById('claimModePool').checked = true;
  document.getElementById('claimModeSingle').checked = false;

  document.getElementById('bdayVisibilityLabel').textContent = i18n.t('bday_visibility_label', {
    name: person.name
  });
  document.getElementById('claimNotifyGroupLabel').textContent = i18n.t('bday_notify_group_check', {
    name: person.name
  });

  const status = existingClaim?.status || 'reserved';
  document.getElementById('claimStatusPurchased').checked = status === 'purchased';
  document.getElementById('claimStatusReserved').checked = status !== 'purchased';

  const isAnon = myEntry ? Boolean(myEntry.anonymous) : false;
  document.getElementById('claimVisHide').checked = isAnon;
  document.getElementById('claimVisShow').checked = !isAnon;

  document.getElementById('claimNoteInput').value = myEntry?.note || '';
  document.getElementById('claimNotifyGroupInput').checked = false;

  document.getElementById('bdayClaimSheetOverlay').classList.remove('hidden');
  setTimeout(() => document.getElementById('surpriseGiftTitleInput').focus(), 60);
}

function openClaimSheet(giftId, suggestedMode = '') {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const person = findMember(viewingBdayMemberId);
  const gift = viewingBdayWishlist.find((w) => w.id === giftId);
  if (!person || !gift) return;

  isSurprisePoolClaim = false;
  activeClaimGiftId = giftId;
  const existingClaim = viewingBdayClaims?.[giftId] || null;
  const myEntry = existingClaim?.contributors?.find((c) => c.memberId === memberId) || null;
  const otherContributorsCount = (existingClaim?.contributors || []).filter(
    (c) => c.memberId !== memberId
  ).length;

  document.getElementById('surpriseTitleGroup').classList.add('hidden');
  document.getElementById('claimModeGroup').classList.remove('hidden');
  document.getElementById('claimModePoolText').textContent = i18n.t('bday_mode_pool', {
    name: person.name
  });

  document.getElementById('bdayClaimSheetTitle').textContent = i18n.t('bday_claim_sheet_title', {
    name: person.name
  });
  document.getElementById('bdayClaimGiftName').textContent = `🎁 ${gift.title}`;
  document.getElementById('bdayVisibilityLabel').textContent = i18n.t('bday_visibility_label', {
    name: person.name
  });
  document.getElementById('claimNotifyGroupLabel').textContent = i18n.t('bday_notify_group_check', {
    name: person.name
  });

  const forcePool = otherContributorsCount > 0;
  document.getElementById('claimModeSingle').disabled = forcePool;
  document.getElementById('claimModeSingleRow').style.opacity = forcePool ? '0.45' : '1';

  const mode = forcePool ? 'pool' : existingClaim?.mode || suggestedMode || 'single';
  document.getElementById('claimModePool').checked = mode === 'pool';
  document.getElementById('claimModeSingle').checked = mode !== 'pool';

  const status = existingClaim?.status || 'reserved';
  document.getElementById('claimStatusPurchased').checked = status === 'purchased';
  document.getElementById('claimStatusReserved').checked = status !== 'purchased';

  const isAnon = myEntry ? Boolean(myEntry.anonymous) : false;
  document.getElementById('claimVisHide').checked = isAnon;
  document.getElementById('claimVisShow').checked = !isAnon;

  document.getElementById('claimNoteInput').value = myEntry?.note || '';
  document.getElementById('claimNotifyGroupInput').checked = false;

  document.getElementById('bdayClaimSheetOverlay').classList.remove('hidden');
}

function closeClaimSheet() {
  document.getElementById('bdayClaimSheetOverlay').classList.add('hidden');
  activeClaimGiftId = null;
  isSurprisePoolClaim = false;
}

async function handleSaveBirthdayClaim(e) {
  e.preventDefault();
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const person = findMember(viewingBdayMemberId);
  if (!person || !activeClaimGiftId || !viewingBdayCycleYear) return;

  let giftTitleForEmail = '';
  let surpriseTitle = '';
  if (isSurprisePoolClaim) {
    surpriseTitle = DataValidator.sanitizeText(
      document.getElementById('surpriseGiftTitleInput').value,
      { maxLen: 100 }
    );
    if (surpriseTitle.length < 2) {
      return toast(i18n.t('val_err_gift_title'), 'error');
    }
    giftTitleForEmail = surpriseTitle;
  } else {
    const gift = viewingBdayWishlist.find((w) => w.id === activeClaimGiftId);
    if (!gift) return;
    giftTitleForEmail = gift.title;
  }

  const mode = isSurprisePoolClaim || document.getElementById('claimModePool').checked ? 'pool' : 'single';
  const status = document.getElementById('claimStatusPurchased').checked ? 'purchased' : 'reserved';
  const anonymous = document.getElementById('claimVisHide').checked;
  const note = DataValidator.sanitizeText(document.getElementById('claimNoteInput').value, { maxLen: 140 });
  const notifyGroup = document.getElementById('claimNotifyGroupInput').checked;

  const existing = viewingBdayClaims?.[activeClaimGiftId];
  const others = (existing?.contributors || []).filter((c) => c.memberId !== memberId);
  const myContributor = {
    memberId,
    name: memberInfo.name,
    anonymous,
    note,
    date: new Date().toISOString()
  };

  const nextContributors = mode === 'pool' ? [...others, myContributor] : [myContributor];
  const payload = {
    mode,
    status,
    ...(surpriseTitle ? { surpriseTitle } : {}),
    contributors: nextContributors
  };

  const btn = document.getElementById('saveBdayClaimBtn');
  btn.disabled = true;
  const ok = await CloudStorage.saveBirthdayClaim(
    person.id,
    viewingBdayCycleYear,
    activeClaimGiftId,
    payload
  );
  btn.disabled = false;

  if (!ok) return toast(i18n.t('save_error'), 'error');

  viewingBdayClaims[activeClaimGiftId] = payload;
  closeClaimSheet();
  renderRelativeBirthdaySheetContents();
  toast(i18n.t('bday_claim_saved_toast', { name: person.name }), 'success');

  if (notifyGroup) {
    sendGroupClaimNotificationEmail(person, { title: giftTitleForEmail }, payload, anonymous);
  }
}

async function handleReleaseMyClaim(giftId) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const existing = viewingBdayClaims?.[giftId];
  if (!existing || !viewingBdayMemberId || !viewingBdayCycleYear) return;

  const remaining = (existing.contributors || []).filter((c) => c.memberId !== memberId);
  const nextPayload = remaining.length ? { ...existing, contributors: remaining } : null;

  const ok = await CloudStorage.saveBirthdayClaim(
    viewingBdayMemberId,
    viewingBdayCycleYear,
    giftId,
    nextPayload
  );
  if (!ok) return toast(i18n.t('save_error'), 'error');

  if (nextPayload) viewingBdayClaims[giftId] = nextPayload;
  else delete viewingBdayClaims[giftId];

  renderRelativeBirthdaySheetContents();
  toast(i18n.t('bday_claim_released_toast'), 'success');
}

async function handleAskBirthdayQuestion(e) {
  e.preventDefault();
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const input = document.getElementById('otherBdayQaInput');
  const qCheck = DataValidator.validateMessageText(input.value, 220);
  if (!qCheck.valid || !viewingBdayMemberId) {
    if (!qCheck.valid) toast(i18n.t(qCheck.errorKey), 'error');
    return;
  }
  const text = qCheck.value;

  const btn = document.getElementById('otherBdayQaBtn');
  btn.disabled = true;
  const updated = await CloudStorage.askBirthdayQuestion(viewingBdayMemberId, text);
  btn.disabled = false;

  if (!updated) return toast(i18n.t('save_error'), 'error');
  input.value = '';
  viewingBdayQuestions = updated;
  renderRelativeBirthdaySheetContents();
  toast(i18n.t('bday_qa_sent_toast'), 'success');

  // Notify birthday person anonymously that a question was posted on their birthday list
  const person = findMember(viewingBdayMemberId);
  if (person?.email) {
    sendBirthdayQuestionEmailToCelebrant(person, text);
  }
}

// ==================== BIRTHDAY GROUP EMAILS (STRICT CELEBRANT EXCLUSION) ====================
async function handleSendBirthdayReminderEmail() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const cfg = cloudData?.config || {};
  if (!cfg.emailjsPublicKey || !cfg.emailjsServiceId || !cfg.emailjsTemplateId || typeof emailjs === 'undefined') {
    return toast(i18n.t('otp_emailjs_missing'), 'error');
  }
  const person = findMember(viewingBdayMemberId);
  if (!person) return;

  const recipients = BirthdayHelpers.getSafeNotificationRecipients(getAllRegisteredMembers(), person);
  if (!recipients.length) {
    return toast(i18n.t('bday_reminder_no_recipients'), 'error');
  }

  const confirmed = await askConfirm(
    i18n.t('bday_reminder_confirm', { name: person.name, n: recipients.length })
  );
  if (!confirmed) return;

  const btn = document.getElementById('sendBdayReminderBtn');
  btn.disabled = true;

  const bday = cloudData.birthdays?.[person.id];
  const dateLabel = bday ? BirthdayHelpers.formatShortDate(bday, getMonthNamesShort()) : '';
  const siteUrl = window.location.href.split('?')[0].split('#')[0] + '#birthdays';
  const isEs = i18n.current === 'es';
  const subject = isEs
    ? `🎂 Próximo cumpleaños de ${person.name} (${dateLabel})`
    : `🎂 Upcoming birthday: ${person.name} (${dateLabel})`;

  let sent = 0;
  try {
    emailjs.init(cfg.emailjsPublicKey);
    for (const r of recipients) {
      const body =
        '<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:520px;margin:0 auto;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">' +
        '<div style="background:linear-gradient(135deg,#142821,#0b1411);padding:22px;text-align:center;">' +
        '<div style="font-size:36px;">🎂🎁</div>' +
        '<h2 style="color:#f5d592;margin:6px 0 0;">' +
        esc(isEs ? `Cumpleaños de ${person.name}` : `${person.name}’s Birthday`) +
        '</h2></div>' +
        '<div style="padding:24px;background:#ffffff;">' +
        '<p style="color:#182620;font-size:15px;">' +
        esc(
          isEs
            ? `¡Hola! Se acerca el cumpleaños de ${person.name} (${dateLabel}). Puedes revisar su lista de deseos en la app familiar y apartar un regalo o sumarte a una cooperacha para no repetir regalos.`
            : `Hi! ${person.name}’s birthday (${dateLabel}) is coming up. Check their wishlist in the family app to reserve a gift or join a group pool without duplicates.`
        ) +
        '</p>' +
        '<p style="text-align:center;margin-top:20px;"><a href="' +
        esc(siteUrl) +
        '" style="background:#2d936c;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block;">' +
        esc(isEs ? 'Ver deseos de cumpleaños' : 'View birthday wishlist') +
        '</a></p>' +
        '<p style="color:#7b8c84;font-size:12px;text-align:center;margin-top:16px;">' +
        esc(isEs ? `(Este correo no fue enviado a ${person.name})` : `(This email was not sent to ${person.name})`) +
        '</p></div></div>';

      await emailjs.send(cfg.emailjsServiceId, cfg.emailjsTemplateId, {
        to_email: r.email,
        email_subject: subject,
        email_body: body
      });
      sent++;
      await new Promise((res) => setTimeout(res, 1400));
    }
  } catch (err) {
    console.warn('Birthday reminder email error:', err);
  }

  btn.disabled = false;
  toast(i18n.t('bday_reminder_sent', { n: sent }), 'success');
}

async function sendGroupClaimNotificationEmail(birthdayPerson, gift, claimPayload, isAnon) {
  const cfg = cloudData?.config || {};
  if (!cfg.emailjsPublicKey || !cfg.emailjsServiceId || !cfg.emailjsTemplateId || typeof emailjs === 'undefined') {
    return;
  }
  const recipients = BirthdayHelpers.getSafeNotificationRecipients(getAllRegisteredMembers(), birthdayPerson).filter(
    (r) => BirthdayHelpers.normalizeEmail(r.email) !== BirthdayHelpers.normalizeEmail(memberInfo?.email)
  );
  if (!recipients.length) return;

  const isEs = i18n.current === 'es';
  const who = isAnon ? (isEs ? 'Un familiar' : 'A relative') : memberInfo.name;
  const actionDesc =
    claimPayload.mode === 'pool'
      ? isEs
        ? `${who} abrió/se unió a una cooperacha para "${gift.title}"`
        : `${who} started/joined a group pool for "${gift.title}"`
      : isEs
        ? `${who} marcó "${gift.title}" como apartado/comprado`
        : `${who} marked "${gift.title}" as reserved/purchased`;

  const siteUrl = window.location.href.split('?')[0].split('#')[0] + '#birthdays';

  try {
    emailjs.init(cfg.emailjsPublicKey);
    for (const r of recipients) {
      const body =
        '<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:500px;margin:0 auto;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;">' +
        '<div style="background:#142821;padding:18px;text-align:center;color:#f5d592;font-weight:700;">🎂 ' +
        esc(birthdayPerson.name) +
        '</div>' +
        '<div style="padding:22px;background:#fff;color:#182620;">' +
        '<p>' +
        esc(actionDesc) +
        ' (para evitar regalos repetidos).</p>' +
        '<p style="text-align:center;margin-top:18px;"><a href="' +
        esc(siteUrl) +
        '" style="background:#2d936c;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:700;">Abrir calendario</a></p>' +
        '</div></div>';

      await emailjs.send(cfg.emailjsServiceId, cfg.emailjsTemplateId, {
        to_email: r.email,
        email_subject: `🎁 Cumpleaños de ${birthdayPerson.name} — actualización de lista`,
        email_body: body
      });
      await new Promise((res) => setTimeout(res, 1400));
    }
  } catch (err) {
    console.warn('Group claim email skipped:', err);
  }
}

async function sendBirthdayQuestionEmailToCelebrant(celebrant, questionText) {
  const cfg = cloudData?.config || {};
  if (!cfg.emailjsPublicKey || !cfg.emailjsServiceId || !cfg.emailjsTemplateId || typeof emailjs === 'undefined') {
    return;
  }
  try {
    emailjs.init(cfg.emailjsPublicKey);
    const siteUrl = window.location.href.split('?')[0].split('#')[0] + '#birthdays';
    const isEs = i18n.current === 'es';
    const body =
      '<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:500px;margin:0 auto;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;">' +
      '<div style="background:#142821;padding:18px;text-align:center;color:#f5d592;font-weight:700;">🎂 ' +
      esc(isEs ? 'Pregunta anónima sobre tu cumpleaños' : 'Anonymous birthday question') +
      '</div>' +
      '<div style="padding:22px;background:#fff;color:#182620;">' +
      '<p style="background:#faf7f2;padding:12px;border-left:4px solid #e6b86a;border-radius:8px;">“' +
      esc(questionText) +
      '”</p>' +
      '<p style="text-align:center;margin-top:18px;"><a href="' +
      esc(siteUrl) +
      '" style="background:#2d936c;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:700;">' +
      esc(isEs ? 'Responder en la app' : 'Reply in app') +
      '</a></p></div></div>';

    await emailjs.send(cfg.emailjsServiceId, cfg.emailjsTemplateId, {
      to_email: celebrant.email,
      email_subject: isEs ? '🎂 Un familiar te hizo una pregunta de cumpleaños' : '🎂 A relative asked a birthday question',
      email_body: body
    });
  } catch (err) {
    console.warn('Birthday Q&A email skipped:', err);
  }
}

// ==================== TAB 4: DUAL-THREAD ANONYMOUS MESSAGES ====================
function isReplyFromGiftee(msg) {
  if (!msg) return false;
  if (msg.fromRole === 'giftee') return true;
  if (msg.fromRole === 'santa') return false;
  return typeof msg.text === 'string' && msg.text.startsWith('(Reply) ');
}

function cleanMessageText(text) {
  return String(text || '').replace(/^\(Reply\)\s*/, '');
}

function buildThreadMessages(threadType) {
  if (threadType === 'santa') {
    const incoming = (myMessages || [])
      .filter((m) => !isReplyFromGiftee(m))
      .map((m) => ({
        mine: false,
        sender: i18n.t('chat_your_santa'),
        text: cleanMessageText(m.text),
        date: m.date
      }));

    const outgoing = (santaTargetMessages || [])
      .filter((m) => isReplyFromGiftee(m))
      .map((m) => ({
        mine: true,
        sender: i18n.t('chat_you'),
        text: cleanMessageText(m.text),
        date: m.date
      }));

    return [...incoming, ...outgoing].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
  }

  const outgoing = (gifteeTargetMessages || [])
    .filter((m) => !isReplyFromGiftee(m))
    .map((m) => ({
      mine: true,
      sender: i18n.t('chat_you'),
      text: cleanMessageText(m.text),
      date: m.date
    }));

  const incoming = (myMessages || [])
    .filter((m) => isReplyFromGiftee(m))
    .map((m) => ({
      mine: false,
      sender: i18n.t('chat_your_giftee'),
      text: cleanMessageText(m.text),
      date: m.date
    }));

  return [...outgoing, ...incoming].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
}

function renderMessagesSection() {
  const hasDraw = Boolean(getMyMatchPair() && getMyGiverPair());
  document.getElementById('messagesLockedCard').classList.toggle('hidden', hasDraw);
  document.getElementById('messagesActiveCard').classList.toggle('hidden', !hasDraw);
  if (!hasDraw) return;

  document.getElementById('tabThreadSanta').classList.toggle('active', activeThread === 'santa');
  document.getElementById('tabThreadGiftee').classList.toggle('active', activeThread === 'giftee');

  document.getElementById('threadHintText').textContent =
    activeThread === 'santa' ? i18n.t('thread_santa_desc') : i18n.t('thread_giftee_desc');

  document.getElementById('chatInput').placeholder =
    activeThread === 'santa'
      ? i18n.t('chat_input_santa_placeholder')
      : i18n.t('chat_input_giftee_placeholder');

  const thread = buildThreadMessages(activeThread);
  const listEl = document.getElementById('chatMessagesList');

  if (!thread.length) {
    const emptyMsg = activeThread === 'santa' ? i18n.t('chat_empty_santa') : i18n.t('chat_empty_giftee');
    listEl.innerHTML = `
      <div class="empty-state" style="padding:1.5rem 1rem;">
        <p>${esc(emptyMsg)}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = thread
    .map((m) => {
      const timeStr = m.date
        ? new Date(m.date).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
        : '';
      return `
        <div class="chat-row ${m.mine ? 'is-mine' : 'is-theirs'}">
          <span class="chat-sender">${esc(m.sender)}</span>
          <div class="chat-bubble">${esc(m.text)}</div>
          <span class="chat-time">${esc(timeStr)}</span>
        </div>
      `;
    })
    .join('');

  listEl.scrollTop = listEl.scrollHeight;
}

async function handleSendChatMessage(e) {
  e.preventDefault();
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');

  const input = document.getElementById('chatInput');
  const msgCheck = DataValidator.validateMessageText(input.value, 280);
  if (!msgCheck.valid) return toast(i18n.t(msgCheck.errorKey), 'error');
  const text = msgCheck.value;

  const myMatch = getMyMatchPair();
  const myGiver = getMyGiverPair();
  if (!myMatch || !myGiver) return;

  const btn = document.getElementById('chatSendBtn');
  btn.disabled = true;

  const isReplyingToSanta = activeThread === 'santa';
  const targetId = isReplyingToSanta ? myGiver.giverId : myMatch.receiverId;
  const payload = {
    text: isReplyingToSanta ? `(Reply) ${text}` : text,
    fromRole: isReplyingToSanta ? 'giftee' : 'santa',
    date: new Date().toISOString()
  };

  const ok = await CloudStorage.sendMessage(targetId, payload);
  btn.disabled = false;

  if (!ok) return toast(i18n.t('save_error'), 'error');

  input.value = '';
  if (isReplyingToSanta) {
    santaTargetMessages.push(payload);
  } else {
    gifteeTargetMessages.push(payload);
    if (myGiver.giverId === myMatch.receiverId) {
      santaTargetMessages = gifteeTargetMessages;
    }
  }

  renderMessagesSection();
  notifyByEmail(targetId, text, isReplyingToSanta);
  toast(i18n.t('msg_sent_toast'), 'success');
}

function updateUnreadMessagesBadge() {
  const badge = document.getElementById('msgNavBadge');
  if (!badge || !memberId) return;
  const totalIncoming = (myMessages || []).length;
  const seenCount = Number(localStorage.getItem(`intercambio_seen_msgs_${memberId}`) || 0);
  const unread = Math.max(0, totalIncoming - seenCount);
  badge.textContent = String(unread);
  badge.classList.toggle('hidden', unread === 0);
}

function markMessagesSeen() {
  if (!memberId) return;
  localStorage.setItem(`intercambio_seen_msgs_${memberId}`, String((myMessages || []).length));
  updateUnreadMessagesBadge();
}

// ==================== SECRET SANTA EMAIL NOTIFICATION ====================
async function notifyByEmail(targetId, messageText, isReply) {
  const cfg = cloudData?.config || {};
  if (!cfg.emailjsPublicKey || !cfg.emailjsServiceId || !cfg.emailjsTemplateId) return;
  if (typeof emailjs === 'undefined') return;

  const target = findMember(targetId);
  if (!target?.email) return;

  try {
    emailjs.init(cfg.emailjsPublicKey);
    const siteUrl = window.location.href.split('?')[0].split('#')[0];
    const eventTitle = cfg.eventName || 'Intercambio Familiar';
    const isEs = i18n.current === 'es';
    const subject = isReply
      ? (isEs ? '💬 Tu asignado te respondió - ' : '💬 Your giftee replied - ') + eventTitle
      : (isEs ? '🎁 Tu amigo secreto te envió un mensaje - ' : '🎁 Your Secret Santa sent a message - ') + eventTitle;

    const heading = isReply
      ? (isEs ? 'Respuesta de tu persona asignada' : 'Reply from your assigned person')
      : (isEs ? 'Mensaje de tu Amigo Secreto' : 'Message from your Secret Santa');

    const cta = isEs ? 'Abrir la app para responder' : 'Open app to reply';

    const body =
      '<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:500px;margin:0 auto;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;">' +
      '<div style="background:linear-gradient(135deg,#142821,#1b4332);padding:22px;text-align:center;">' +
      '<h2 style="color:#f5d592;margin:0;font-size:20px;">' + esc(heading) + '</h2></div>' +
      '<div style="padding:24px;background:#ffffff;">' +
      '<div style="background:#faf7f2;border-left:4px solid #d64045;padding:15px;border-radius:8px;margin:12px 0;">' +
      '<p style="font-size:15px;color:#182620;margin:0;">“' + esc(messageText) + '”</p></div>' +
      '<p style="text-align:center;margin-top:22px;"><a href="' + siteUrl + '#messages" style="background:#2d936c;color:#ffffff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block;">' + esc(cta) + '</a></p>' +
      '</div></div>';

    await emailjs.send(cfg.emailjsServiceId, cfg.emailjsTemplateId, {
      to_email: target.email,
      email_subject: subject,
      email_body: body
    });
  } catch (err) {
    console.warn('Notification email skipped:', err);
  }
}

// ==================== UTILITIES ====================
function cloneItems(arr) {
  return (arr || []).map((x) => ({ ...x }));
}

function esc(s) {
  return DataValidator.escapeHtml(s);
}

function toast(msg, type = 'info') {
  if (typeof Swal !== 'undefined') {
    Swal.fire({
      toast: true,
      position: 'top',
      icon: type === 'error' ? 'error' : type === 'success' ? 'success' : 'info',
      title: msg,
      showConfirmButton: false,
      timer: 3000,
      timerProgressBar: true,
      background: 'var(--bg-card)',
      color: 'var(--text-primary)'
    });
  } else {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = `toast ${type}`;
    setTimeout(() => el.classList.add('hidden'), 3000);
  }
}

async function askConfirm(text) {
  if (typeof Swal === 'undefined') return window.confirm(text);
  const res = await Swal.fire({
    title: text,
    icon: 'question',
    showCancelButton: true,
    confirmButtonColor: '#2d936c',
    cancelButtonColor: '#d64045',
    confirmButtonText: i18n.t('yes'),
    cancelButtonText: i18n.t('cancel'),
    background: 'var(--bg-card)',
    color: 'var(--text-primary)'
  });
  return Boolean(res.isConfirmed);
}

async function askChoiceDialog({ title, text, confirmText, cancelText }) {
  if (typeof Swal === 'undefined') return window.confirm(`${title}\n\n${text}`);
  const res = await Swal.fire({
    title,
    text,
    icon: 'info',
    showCancelButton: true,
    confirmButtonColor: '#2d936c',
    cancelButtonColor: '#6e857b',
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    background: 'var(--bg-card)',
    color: 'var(--text-primary)'
  });
  return Boolean(res.isConfirmed);
}

function renderFatalError(msg) {
  document.getElementById('authTitle').textContent = msg;
  document.getElementById('authSubtitle').textContent = i18n.t('contact_organizer');
  document.getElementById('authContent').innerHTML = `
    <button type="button" class="btn btn-secondary" onclick="location.reload()">
      <i class="fas fa-rotate-right"></i> Retry
    </button>
  `;
}

function createSnowflakes() {
  const c = document.getElementById('snowflakes');
  if (!c) return;
  const glyphs = ['❄', '❅', '✦', '·'];
  for (let i = 0; i < 16; i++) {
    const el = document.createElement('div');
    el.className = 'snowflake';
    el.textContent = glyphs[i % glyphs.length];
    el.style.left = `${Math.random() * 100}%`;
    el.style.fontSize = `${(Math.random() * 0.75 + 0.55).toFixed(2)}rem`;
    el.style.animationDuration = `${(Math.random() * 8 + 9).toFixed(1)}s`;
    el.style.animationDelay = `${(Math.random() * 10).toFixed(1)}s`;
    c.appendChild(el);
  }
}
