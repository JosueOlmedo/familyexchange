// ==================== PARTICIPANT PORTAL CONTROLLER ====================
// Mobile-first participant experience: persistent session, Bottom Sheet gift editor,
// anti-spoiler match reveal, and dual-thread anonymous chat.

const AVATARS = ['🎅', '🤶', '🧑‍🎄', '⛄', '🦌', '🎄', '🐧', '🎁', '⭐', '🔔', '❄️', '🍪'];
const MEMBER_SESSION_KEY = 'intercambio_member_session_v3';

const params = new URLSearchParams(window.location.search);
let urlMemberId = params.get('id');

let cloudData = null;
let memberId = null;
let memberInfo = null;
let maxGifts = 5;
let extraAllowed = 0;
let wishlistItems = [];
let isLocked = false;
let receiverPurchased = false;
let selectedAvatar = AVATARS[0];

// UI state
let activeSection = 'mylist';
let authMode = 'landing'; // 'landing' | 'login' | 'register' | 'direct'
let editingGiftIndex = -1;
let isMatchRevealed = false;
let activeThread = 'santa'; // 'santa' | 'giftee'
let myMessages = [];
let santaTargetMessages = [];
let gifteeTargetMessages = [];
let eventsBound = false;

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

  const eventName = cloudData.config?.eventName || i18n.t('auth_welcome_tag');
  document.getElementById('authEventBadge').textContent = eventName;
  maxGifts = Number(cloudData.config?.maxGifts) || 5;

  // Resolve initial route hash (e.g. PWA shortcut #result or #mylist)
  const initialHash = (window.location.hash || '').replace('#', '');
  if (['mylist', 'result', 'messages'].includes(initialHash)) {
    activeSection = initialHash;
  }

  // 1. Direct link with ?id=...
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

  // 3. Default Landing
  showLanding();
});

// Re-sync silently when coming back online
window.addEventListener('pwa:online', async () => {
  if (!memberId) return;
  const fresh = await CloudStorage.load();
  if (fresh && fresh.families) {
    cloudData = fresh;
    const updated = findMember(memberId);
    if (updated) memberInfo = updated;
    wishlistItems = cloneItems(cloudData.wishlists?.[memberId] || wishlistItems);
    await refreshMemberDynamicData();
    renderAllDashboardViews();
  }
});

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

  // Switch person / Logout
  document.getElementById('switchUserPill').addEventListener('click', handleSwitchUser);

  // Navigation tabs
  document.querySelectorAll('#appNav .nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchSection(btn.dataset.section));
  });

  // Tab 1: Gift Bottom Sheet
  document.getElementById('openAddGiftBtn').addEventListener('click', () => openGiftSheet(-1));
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

  // Tab 3: Anonymous Messages
  document.querySelectorAll('.thread-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeThread = tab.dataset.thread;
      renderMessagesSection();
    });
  });
  document.getElementById('chatComposerForm').addEventListener('submit', handleSendChatMessage);
}

function switchSection(sectionId) {
  if (!['mylist', 'result', 'messages'].includes(sectionId)) return;

  // Re-arm spoiler cover whenever leaving the "Mi Amigo" tab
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
  }
}

// ==================== AUTH SCREENS ====================
function findMember(id) {
  for (const f of cloudData.families || []) {
    const m = (f.members || []).find((x) => x.id === id);
    if (m) return { ...m, familyId: f.id, familyName: f.name };
  }
  return null;
}

function getAllRegisteredMembers() {
  return (cloudData.families || []).flatMap((f) =>
    (f.members || [])
      .filter((m) => m.name && m.name.trim())
      .map((m) => ({ ...m, familyId: f.id, familyName: f.name }))
  );
}

function hideAuthError() {
  const el = document.getElementById('authError');
  if (el) el.classList.add('hidden');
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

function showLoginForm() {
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
        .map((m) => `<option value="${esc(m.id)}">${esc(m.avatar || '🎅')} ${esc(m.name)}</option>`)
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
    const id = document.getElementById('loginSelect').value;
    const pw = document.getElementById('loginPassword').value;
    if (!id) return showAuthError(i18n.t('err_select_name'));
    if (!pw) return showAuthError(i18n.t('err_enter_pw'));
    const info = findMember(id);
    if (!info || info.password !== pw) return showAuthError(i18n.t('err_wrong_pw'));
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

  const familyId = document.getElementById('regFamily').value;
  const name = document.getElementById('regName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const pw = document.getElementById('regPassword').value;

  if (!familyId) return showAuthError(i18n.t('err_select_family'));
  if (!name) return showAuthError(i18n.t('err_enter_name'));
  if (!pw) return showAuthError(i18n.t('err_create_pw'));

  const family = (cloudData.families || []).find((f) => f.id === familyId);
  if (!family) return showAuthError(i18n.t('err_family_not_found'));

  const dup = (family.members || []).find(
    (m) => (m.name || '').trim().toLowerCase() === name.toLowerCase()
  );
  if (dup) return showAuthError(i18n.t('err_dup_name', { name }));

  const btn = document.getElementById('regSubmitBtn');
  btn.disabled = true;

  const newId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const newMember = {
    id: newId,
    name,
    email,
    password: pw,
    avatar: selectedAvatar || '🎅'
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

  if (!cloudData.wishlists) cloudData.wishlists = {};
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
      const pw = document.getElementById('directPassword').value;
      if (!pw) return showAuthError(i18n.t('err_create_pw'));

      const btn = document.getElementById('directSetupBtn');
      btn.disabled = true;
      const avatar = selectedAvatar || '🎅';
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

// ==================== DASHBOARD LIFECYCLE ====================
async function enterDashboard(info) {
  memberId = info.id;
  memberInfo = info;
  wishlistItems = cloneItems(cloudData.wishlists?.[memberId] || []);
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
    CloudStorage.loadMessages(memberId)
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

  const [lockedVal, extraVal, ownMsgs, matchPurchasedVal, matchMsgs, giverMsgs] = await Promise.all(tasks);

  isLocked = Boolean(lockedVal);
  extraAllowed = Number(extraVal) || 0;
  myMessages = ownMsgs || [];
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
  renderMessagesSection();
  updateUnreadMessagesBadge();
}

async function handleSwitchUser() {
  const confirmed = await askConfirm(i18n.t('session_switch_confirm'));
  if (!confirmed) return;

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

// ==================== TAB 1: WISHLIST & BOTTOM SHEET ====================
function getEffectiveMaxGifts() {
  return maxGifts + extraAllowed;
}

function renderWishlistSection() {
  const effectiveMax = getEffectiveMaxGifts();
  const count = wishlistItems.length;

  document.getElementById('giftsCounterChip').innerHTML =
    `<i class="fas fa-star"></i> ${esc(i18n.t('gifts_counter', { count, max: effectiveMax }))}`;

  document.getElementById('lockedBanner').classList.toggle('hidden', !isLocked);

  // Can add a gift if: not locked and below max, OR locked and admin approved extra slots beyond current items
  const canAddMore = count < effectiveMax && (!isLocked || extraAllowed > 0);
  document.getElementById('openAddGiftBtn').classList.toggle('hidden', !canAddMore);

  // Allow requesting +1 slot when locked or when limit is reached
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
    .map((item, idx) => {
      const thumbHtml = item.imageUrl
        ? `<img src="${esc(item.imageUrl)}" alt="" onerror="this.parentElement.innerHTML='<i class=\\'fas fa-gift\\'></i>'">`
        : `<i class="fas fa-gift"></i>`;

      const actionsHtml = isLocked
        ? ''
        : `
          <div class="gift-actions">
            <button type="button" class="icon-btn" data-edit-idx="${idx}" data-requires-online="true" title="${esc(i18n.t('edit'))}">
              <i class="fas fa-pen"></i>
            </button>
            <button type="button" class="icon-btn btn-danger" data-del-idx="${idx}" data-requires-online="true" title="${esc(i18n.t('delete'))}">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        `;

      return `
        <article class="gift-card">
          <div class="gift-thumb">${thumbHtml}</div>
          <div class="gift-body">
            <div class="gift-title">${esc(item.title || i18n.t('gift_n', { n: idx + 1 }))}</div>
            ${item.description ? `<p class="gift-desc">${esc(item.description)}</p>` : ''}
            ${item.notes ? `<p class="gift-notes">“${esc(item.notes)}”</p>` : ''}
            ${
              item.link
                ? `<a href="${esc(item.link)}" target="_blank" rel="noopener" class="gift-link-pill">
                     <i class="fas fa-arrow-up-right-from-square"></i>
                     <span>${esc(i18n.t('view_link'))}</span>
                   </a>`
                : ''
            }
          </div>
          ${actionsHtml}
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-edit-idx]').forEach((btn) => {
    btn.addEventListener('click', () => openGiftSheet(Number(btn.dataset.editIdx)));
  });
  container.querySelectorAll('[data-del-idx]').forEach((btn) => {
    btn.addEventListener('click', () => handleDeleteGift(Number(btn.dataset.delIdx)));
  });
}

function openGiftSheet(index = -1) {
  if (!navigator.onLine) {
    toast(i18n.t('offline_action_blocked'), 'error');
    return;
  }
  editingGiftIndex = index;
  const item = index >= 0 ? wishlistItems[index] : { title: '', description: '', link: '', imageUrl: '', notes: '' };

  document.getElementById('giftSheetTitle').textContent =
    index >= 0 ? i18n.t('gift_modal_edit') : i18n.t('gift_modal_add');
  document.getElementById('giftTitleInput').value = item.title || '';
  document.getElementById('giftDescInput').value = item.description || '';
  document.getElementById('giftLinkInput').value = item.link || '';
  document.getElementById('giftImageInput').value = item.imageUrl || '';
  document.getElementById('giftNotesInput').value = item.notes || '';

  updateSheetImagePreview();
  document.getElementById('giftSheetOverlay').classList.remove('hidden');
  setTimeout(() => document.getElementById('giftTitleInput').focus(), 80);
}

function closeGiftSheet() {
  document.getElementById('giftSheetOverlay').classList.add('hidden');
  editingGiftIndex = -1;
}

function updateSheetImagePreview() {
  const url = document.getElementById('giftImageInput').value.trim();
  const row = document.getElementById('giftPreviewRow');
  const img = document.getElementById('giftPreviewImg');
  if (!url) {
    row.classList.add('hidden');
    img.removeAttribute('src');
    return;
  }
  img.onload = () => row.classList.remove('hidden');
  img.onerror = () => row.classList.add('hidden');
  img.src = url;
}

async function handleSaveGiftFromSheet(e) {
  e.preventDefault();
  if (!navigator.onLine) {
    toast(i18n.t('offline_action_blocked'), 'error');
    return;
  }

  const title = document.getElementById('giftTitleInput').value.trim();
  if (!title) {
    toast(i18n.t('gift_title_required'), 'error');
    return;
  }

  const giftObj = {
    title,
    description: document.getElementById('giftDescInput').value.trim(),
    link: document.getElementById('giftLinkInput').value.trim(),
    imageUrl: document.getElementById('giftImageInput').value.trim(),
    notes: document.getElementById('giftNotesInput').value.trim()
  };

  const nextList = cloneItems(wishlistItems);
  if (editingGiftIndex >= 0 && editingGiftIndex < nextList.length) {
    nextList[editingGiftIndex] = giftObj;
  } else {
    if (nextList.length >= getEffectiveMaxGifts()) {
      toast(i18n.t('wishlists_max', { n: getEffectiveMaxGifts() }), 'error');
      return;
    }
    nextList.push(giftObj);
  }

  const saveBtn = document.getElementById('saveGiftSheetBtn');
  saveBtn.disabled = true;

  const ok = await CloudStorage.saveWishlist(memberId, nextList);
  saveBtn.disabled = false;

  if (!ok) {
    toast(i18n.t('save_error'), 'error');
    return;
  }

  wishlistItems = nextList;
  if (!cloudData.wishlists) cloudData.wishlists = {};
  cloudData.wishlists[memberId] = cloneItems(nextList);

  closeGiftSheet();
  renderWishlistSection();
  toast(i18n.t('saved'), 'success');
}

async function handleDeleteGift(index) {
  if (!navigator.onLine) {
    toast(i18n.t('offline_action_blocked'), 'error');
    return;
  }
  const item = wishlistItems[index];
  if (!item) return;

  const confirmed = await askConfirm(i18n.t('gift_confirm_delete', { title: item.title || '#' + (index + 1) }));
  if (!confirmed) return;

  const nextList = cloneItems(wishlistItems);
  nextList.splice(index, 1);

  const ok = await CloudStorage.saveWishlist(memberId, nextList);
  if (!ok) {
    toast(i18n.t('save_error'), 'error');
    return;
  }

  wishlistItems = nextList;
  if (!cloudData.wishlists) cloudData.wishlists = {};
  cloudData.wishlists[memberId] = cloneItems(nextList);
  renderWishlistSection();
  toast(i18n.t('saved'), 'success');
}

async function handleRequestExtra() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const btn = document.getElementById('requestExtraBtn');
  btn.disabled = true;
  const ok = await CloudStorage.requestExtra(memberId);
  if (ok) {
    toast(i18n.t('request_extra_sent'), 'success');
  } else {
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

  // Render receiver's wishlist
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
    listEl.innerHTML = items
      .map((w) => {
        const thumbHtml = w.imageUrl
          ? `<img src="${esc(w.imageUrl)}" alt="" onerror="this.parentElement.innerHTML='<i class=\\'fas fa-gift\\'></i>'">`
          : `<i class="fas fa-gift"></i>`;
        return `
          <article class="gift-card">
            <div class="gift-thumb">${thumbHtml}</div>
            <div class="gift-body">
              <div class="gift-title">${esc(w.title)}</div>
              ${w.description ? `<p class="gift-desc">${esc(w.description)}</p>` : ''}
              ${w.notes ? `<p class="gift-notes">“${esc(w.notes)}”</p>` : ''}
              ${
                w.link
                  ? `<a href="${esc(w.link)}" target="_blank" rel="noopener" class="gift-link-pill">
                       <i class="fas fa-arrow-up-right-from-square"></i>
                       <span>${esc(i18n.t('view_link'))}</span>
                     </a>`
                  : ''
              }
            </div>
          </article>
        `;
      })
      .join('');
  }

  // Purchased button state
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

// ==================== TAB 3: DUAL-THREAD ANONYMOUS MESSAGES ====================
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
    // Thread with the person gifting ME:
    // - Incoming: messages in my inbox sent by my Santa
    // - Outgoing: messages in my Santa's inbox sent by me as giftee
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

  // Thread with the person I AM GIFTING ('giftee'):
  // - Outgoing: messages in my giftee's inbox sent by me as Santa
  // - Incoming: replies in my inbox sent by my giftee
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
  const text = input.value.trim();
  if (!text) return;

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

  if (!ok) {
    toast(i18n.t('save_error'), 'error');
    return;
  }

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

// ==================== EMAIL NOTIFICATION ====================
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
  const d = document.createElement('div');
  d.textContent = s == null ? '' : String(s);
  return d.innerHTML;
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
