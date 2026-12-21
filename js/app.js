// ==================== ADMIN PANEL CONTROLLER (Cozy Winter + PWA) ====================

const ADMIN_PIN_SESSION_KEY = 'intercambio_admin_pin_ok_v3';
const DISMISSED_DUPS_KEY = 'intercambio_dismissed_dups_v3';

let state = {
  config: {},
  families: [],
  wishlists: {},
  birthdays: {},
  birthdayWishlists: {},
  sorteoResult: null,
  sorteoDate: null,
  emailsSent: false
};

let activeAdminSection = 'config';
let arePairsRevealed = false;
let editingAdminGiftIdx = -1;
let editingAdminBdayMemberId = null;
let refreshTimer = null;
let eventsBound = false;

// ==================== INITIALIZATION ====================
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  initLang();
  createSnowflakes();
  bindEvents();

  const data = await CloudStorage.load();
  if (data) {
    state = {
      config: data.config || {},
      families: data.families || [],
      wishlists: data.wishlists || {},
      birthdays: data.birthdays || {},
      birthdayWishlists: data.birthdayWishlists || {},
      sorteoResult: data.sorteoResult || null,
      sorteoDate: data.sorteoDate || null,
      emailsSent: false
    };
  }

  const eventLabel = state.config.eventName || i18n.t('auth_welcome_tag');
  document.getElementById('pinEventBadge').textContent = eventLabel;

  const pinConfigured = Boolean(state.config.adminPin && String(state.config.adminPin).trim());
  const unlockedInSession = sessionStorage.getItem(ADMIN_PIN_SESSION_KEY) === '1';

  if (pinConfigured && !unlockedInSession) {
    showPinScreen();
  } else {
    showApp();
  }
});

function showApp() {
  document.getElementById('pinOverlay').classList.add('hidden');
  document.getElementById('mainHeader').classList.remove('hidden');
  document.getElementById('mainNav').classList.remove('hidden');
  document.getElementById('mainContent').classList.remove('hidden');

  updateHeaderSubtitle();
  loadConfigUI();
  renderFamilies();
  renderDuplicatesDetector();
  loadExtraRequests();
  populateWishlistSelect();
  renderAllWishlists();
  renderMemberUrls();
  checkSorteoReady();
  i18n.applyToDom();

  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    if (!navigator.onLine) return;
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
    if (!document.getElementById('adminGiftSheet').classList.contains('hidden')) return;
    if (!document.getElementById('adminBdaySheet').classList.contains('hidden')) return;

    const data = await CloudStorage.load();
    if (!data || data._offline) return;
    state.families = data.families || [];
    state.wishlists = data.wishlists || {};
    state.birthdays = data.birthdays || {};
    state.birthdayWishlists = data.birthdayWishlists || {};
    state.sorteoResult = data.sorteoResult || null;
    state.sorteoDate = data.sorteoDate || null;

    renderFamilies();
    renderDuplicatesDetector();
    loadExtraRequests();
    renderAllWishlists();
    renderMemberUrls();
    checkSorteoReady();
  }, 30000);
}

function updateHeaderSubtitle() {
  document.getElementById('headerEventSub').textContent =
    state.config.eventName || i18n.t('auth_welcome_tag');
}

function bindEvents() {
  if (eventsBound) return;
  eventsBound = true;

  // PIN form & live numeric sanitization
  document.getElementById('pinInput').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 12);
  });
  document.getElementById('adminPin').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 12);
  });
  document.getElementById('pinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    checkPin();
  });
  document.getElementById('pinLangBtn').addEventListener('click', toggleLang);
  document.getElementById('pinThemeBtn').addEventListener('click', toggleTheme);

  // Header controls
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);
  document.getElementById('langToggle').addEventListener('click', toggleLang);
  document.getElementById('logoutAdmin').addEventListener('click', logoutAdmin);

  // Navigation
  document.querySelectorAll('#mainNav .nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchAdminSection(btn.dataset.section));
  });

  // Config
  document.getElementById('saveConfig').addEventListener('click', saveConfig);

  // Families
  document.getElementById('addFamilyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    addFamily();
  });

  // Wishlists + Admin Bottom Sheet
  document.getElementById('wishlistPerson').addEventListener('change', onPersonSelect);
  document.getElementById('addWishItem').addEventListener('click', () => openAdminGiftSheet(-1));
  document.getElementById('closeAdminGiftSheet').addEventListener('click', closeAdminGiftSheet);
  document.getElementById('cancelAdminGiftSheet').addEventListener('click', closeAdminGiftSheet);
  document.getElementById('adminGiftSheet').addEventListener('click', (e) => {
    if (e.target.id === 'adminGiftSheet') closeAdminGiftSheet();
  });
  document.getElementById('adminGiftForm').addEventListener('submit', handleSaveAdminGift);

  // Sorteo & Modal
  document.getElementById('startSorteo').addEventListener('click', startSorteo);
  document.getElementById('testEmail').addEventListener('click', sendTestEmails);
  document.getElementById('modalSendEmail').addEventListener('click', sendEmails);
  document.getElementById('modalClose').addEventListener('click', () => toggleModal(false));

  // Export
  document.getElementById('exportParticipants').addEventListener('click', () => exportExcel('participants'));
  document.getElementById('exportWishlists').addEventListener('click', () => exportExcel('wishlists'));
  document.getElementById('exportSorteo').addEventListener('click', () => exportExcel('sorteo'));
  document.getElementById('exportBirthdays').addEventListener('click', () => exportExcel('birthdays'));
  document.getElementById('exportAll').addEventListener('click', () => exportExcel('all'));

  // Admin 1:1 Birthday Bottom Sheet
  document.getElementById('closeAdminBdaySheet').addEventListener('click', closeAdminBdaySheet);
  document.getElementById('cancelAdminBdaySheet').addEventListener('click', closeAdminBdaySheet);
  document.getElementById('adminBdaySheet').addEventListener('click', (e) => {
    if (e.target.id === 'adminBdaySheet') closeAdminBdaySheet();
  });
  document.getElementById('adminBdayForm').addEventListener('submit', handleSaveAdminBirthday);
  document.getElementById('clearAdminBdayBtn').addEventListener('click', handleClearAdminBirthday);
}

function switchAdminSection(sectionId) {
  if (activeAdminSection === 'sorteo' && sectionId !== 'sorteo') {
    // Auto-hide pairs again when leaving Draw tab to prevent accidental spoilers
    arePairsRevealed = false;
  }
  activeAdminSection = sectionId;

  document.querySelectorAll('#mainNav .nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.section === sectionId);
  });
  document.querySelectorAll('#mainContent .section').forEach((s) => {
    s.classList.toggle('active', s.id === sectionId);
  });

  if (sectionId === 'families') {
    renderFamilies();
    renderDuplicatesDetector();
    loadExtraRequests();
  } else if (sectionId === 'wishlists') {
    const prevSelected = document.getElementById('wishlistPerson').value;
    populateWishlistSelect(prevSelected);
    renderAllWishlists();
    renderMemberUrls();
  } else if (sectionId === 'sorteo') {
    checkSorteoReady();
  }
}

// ==================== PIN & SESSION ====================
function showPinScreen() {
  document.getElementById('pinOverlay').classList.remove('hidden');
  i18n.applyToDom();
  setTimeout(() => document.getElementById('pinInput').focus(), 60);
}

function checkPin() {
  const entered = String(document.getElementById('pinInput').value || '').trim();
  if (entered && entered === String(state.config.adminPin)) {
    sessionStorage.setItem(ADMIN_PIN_SESSION_KEY, '1');
    document.getElementById('pinInput').value = '';
    showApp();
  } else {
    toast(i18n.t('admin_pin_wrong'), 'error');
    document.getElementById('pinInput').value = '';
    document.getElementById('pinInput').focus();
  }
}

function logoutAdmin() {
  sessionStorage.removeItem(ADMIN_PIN_SESSION_KEY);
  location.reload();
}

// ==================== THEME & LANGUAGE ====================
function initTheme() {
  const t = localStorage.getItem('intercambio_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', t);
  updateThemeIcons(t);
  if (typeof PWA !== 'undefined') PWA.syncThemeColor(t);
}

function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('intercambio_theme', next);
  updateThemeIcons(next);
  if (typeof PWA !== 'undefined') PWA.syncThemeColor(next);
}

function updateThemeIcons(theme) {
  const html = theme === 'dark' ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
  ['themeToggle', 'pinThemeBtn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.innerHTML = html;
  });
}

function initLang() {
  i18n.setLang(localStorage.getItem('intercambio_lang') || 'es');
  updateLangButtons();
  i18n.applyToDom();
}

function toggleLang() {
  i18n.setLang(i18n.current === 'es' ? 'en' : 'es');
  updateLangButtons();
  i18n.applyToDom();
  if (typeof PWA !== 'undefined') PWA.refreshTranslations();

  if (!document.getElementById('mainContent').classList.contains('hidden')) {
    const prevSelected = document.getElementById('wishlistPerson').value;
    renderFamilies();
    renderDuplicatesDetector();
    loadExtraRequests();
    populateWishlistSelect(prevSelected);
    renderAllWishlists();
    renderMemberUrls();
    checkSorteoReady();
  }
}

function updateLangButtons() {
  const label = i18n.current.toUpperCase();
  ['langToggle', 'pinLangBtn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.textContent = label;
  });
}

// ==================== SNOWFLAKES ====================
function createSnowflakes() {
  const c = document.getElementById('snowflakes');
  if (!c) return;
  const glyphs = ['❄', '❅', '✦', '·'];
  for (let i = 0; i < 16; i++) {
    const e = document.createElement('div');
    e.className = 'snowflake';
    e.textContent = glyphs[i % glyphs.length];
    e.style.left = `${Math.random() * 100}%`;
    e.style.fontSize = `${(Math.random() * 0.75 + 0.55).toFixed(2)}rem`;
    e.style.animationDuration = `${(Math.random() * 8 + 9).toFixed(1)}s`;
    e.style.animationDelay = `${(Math.random() * 10).toFixed(1)}s`;
    c.appendChild(e);
  }
}

// ==================== CONFIG ====================
function loadConfigUI() {
  const c = state.config || {};
  document.getElementById('maxGifts').value = c.maxGifts || 5;
  document.getElementById('eventName').value = c.eventName || '';
  document.getElementById('budget').value = c.budget || '';
  document.getElementById('adminPin').value = c.adminPin || '';
  document.getElementById('senderEmail').value = c.senderEmail || '';
  document.getElementById('emailjsPublicKey').value = c.emailjsPublicKey || '';
  document.getElementById('emailjsServiceId').value = c.emailjsServiceId || '';
  document.getElementById('emailjsTemplateId').value = c.emailjsTemplateId || '';
}

async function saveConfig() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const rawConfig = {
    maxGifts: document.getElementById('maxGifts').value,
    eventName: document.getElementById('eventName').value.trim() || 'Intercambio Navidad 2026',
    budget: document.getElementById('budget').value,
    adminPin: document.getElementById('adminPin').value,
    senderEmail: document.getElementById('senderEmail').value,
    emailjsPublicKey: document.getElementById('emailjsPublicKey').value,
    emailjsServiceId: document.getElementById('emailjsServiceId').value,
    emailjsTemplateId: document.getElementById('emailjsTemplateId').value
  };

  const check = DataValidator.validateEventConfig(rawConfig);
  if (!check.valid) {
    return toast(i18n.t(check.errorKey), 'error');
  }
  const nextConfig = check.value;

  const ok = await CloudStorage.saveConfig(nextConfig);
  if (!ok) return toast(i18n.t('save_error'), 'error');

  state.config = nextConfig;
  loadConfigUI();
  if (nextConfig.adminPin) sessionStorage.setItem(ADMIN_PIN_SESSION_KEY, '1');
  updateHeaderSubtitle();
  toast(i18n.t('config_saved'), 'success');
}

// ==================== UTILITIES ====================
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function esc(s) {
  return DataValidator.escapeHtml(s);
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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
    const e = document.getElementById('toast');
    if (!e) return;
    e.textContent = msg;
    e.className = `toast ${type}`;
    setTimeout(() => e.classList.add('hidden'), 3000);
  }
}
function toggleModal(show) {
  document.getElementById('modalOverlay').classList.toggle('hidden', !show);
}
async function swalConfirm(text) {
  if (typeof Swal === 'undefined') return window.confirm(text);
  const r = await Swal.fire({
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
  return Boolean(r.isConfirmed);
}
function getAllMembers() {
  return (state.families || []).flatMap((f) =>
    (f.members || [])
      .filter((m) => m.name?.trim())
      .map((m) => ({ ...m, familyId: f.id, familyName: f.name }))
  );
}

// ==================== FAMILIES & MEMBERS ====================
async function addFamily() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const input = document.getElementById('familyName');
  const check = DataValidator.validateFamilyName(input.value);
  if (!check.valid) return toast(i18n.t(check.errorKey), 'error');
  const name = check.value;

  state.families.push({ id: uid(), name, members: [] });
  const ok = await CloudStorage.saveFamilies(state.families);
  if (!ok) {
    state.families.pop();
    return toast(i18n.t('save_error'), 'error');
  }
  input.value = '';
  renderFamilies();
  toast(name, 'success');
}

function renderFamilies() {
  const c = document.getElementById('familiesList');
  if (!state.families.length) {
    c.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <div class="empty-state-icon"><i class="fas fa-people-roof"></i></div>
          <p>${esc(i18n.t('families_empty'))}</p>
        </div>
      </div>
    `;
    return;
  }

  c.innerHTML = state.families
    .map(
      (f) => `
      <div class="family-card">
        <div class="family-card-header">
          <h3>
            <i class="fas fa-house-chimney"></i>
            <span>${esc(f.name)}</span>
            <span class="chip" style="font-family:var(--font-sans);">${(f.members || []).length}</span>
          </h3>
          <button type="button" class="icon-btn btn-danger" data-rm-family="${esc(f.id)}" data-requires-online="true" title="${esc(i18n.t('delete'))}">
            <i class="fas fa-trash"></i>
          </button>
        </div>

        <div class="member-list" id="members-${esc(f.id)}">
          ${(f.members || [])
            .map((m) => {
              const bday = state.birthdays?.[m.id];
              const monthsShort = i18n.t('months_short').split(',');
              const bdayLabel = bday
                ? BirthdayHelpers.formatShortDate(bday, monthsShort)
                : i18n.t('admin_bday_none');
              return `
              <div class="member-card-row">
                <div class="member-avatar-tag" title="${esc(m.password ? i18n.t('member_has_pw') : i18n.t('member_no_pw'))}">
                  ${esc(DataValidator.sanitizeAvatar(m.avatar, m.password ? '🎅' : '👤'))}
                </div>
                <input
                  type="text"
                  maxlength="40"
                  value="${esc(m.name)}"
                  placeholder="${esc(i18n.t('name'))}"
                  data-member-input="name"
                  data-fid="${esc(f.id)}"
                  data-mid="${esc(m.id)}"
                  data-requires-online="true"
                >
                <input
                  type="email"
                  maxlength="120"
                  value="${esc(m.email || '')}"
                  placeholder="${esc(i18n.t('email'))}"
                  data-member-input="email"
                  data-fid="${esc(f.id)}"
                  data-mid="${esc(m.id)}"
                  data-requires-online="true"
                >
                <div class="member-actions">
                  <button
                    type="button"
                    class="bday-mini-btn ${bday ? 'has-date' : ''}"
                    data-bday-mid="${esc(m.id)}"
                    title="${esc(i18n.t('admin_bday_btn_title'))}"
                    data-requires-online="true"
                  >
                    <i class="fas fa-cake-candles"></i>
                    <span>${esc(bdayLabel)}</span>
                  </button>
                  <button
                    type="button"
                    class="icon-btn"
                    data-reset-pw-fid="${esc(f.id)}"
                    data-reset-pw-mid="${esc(m.id)}"
                    title="${esc(i18n.t('member_reset_pw_title'))}"
                    data-requires-online="true"
                    style="${m.password ? 'color:var(--accent-gold);' : 'opacity:0.45;'}"
                  >
                    <i class="fas fa-key"></i>
                  </button>
                  <button
                    type="button"
                    class="icon-btn"
                    data-unlock-mid="${esc(m.id)}"
                    data-unlock-name="${esc(m.name)}"
                    title="${esc(i18n.t('member_unlock_title'))}"
                    data-requires-online="true"
                  >
                    <i class="fas fa-lock-open"></i>
                  </button>
                  <button
                    type="button"
                    class="icon-btn btn-danger"
                    data-rm-member-fid="${esc(f.id)}"
                    data-rm-member-mid="${esc(m.id)}"
                    title="${esc(i18n.t('delete'))}"
                    data-requires-online="true"
                  >
                    <i class="fas fa-xmark"></i>
                  </button>
                </div>
              </div>
            `;
            })
            .join('')}
        </div>

        <button type="button" class="btn btn-secondary btn-sm" data-add-member="${esc(f.id)}" data-requires-online="true">
          <i class="fas fa-user-plus"></i>
          <span>${esc(i18n.t('families_add_member'))}</span>
        </button>
      </div>
    `
    )
    .join('');

  // Bind safe event listeners (no inline onclick string interpolation)
  c.querySelectorAll('[data-rm-family]').forEach((b) =>
    b.addEventListener('click', () => removeFamily(b.dataset.rmFamily))
  );
  c.querySelectorAll('[data-add-member]').forEach((b) =>
    b.addEventListener('click', () => addMember(b.dataset.addMember))
  );
  c.querySelectorAll('[data-member-input]').forEach((inp) =>
    inp.addEventListener('change', () =>
      updateMember(inp.dataset.fid, inp.dataset.mid, inp.dataset.memberInput, inp.value)
    )
  );
  c.querySelectorAll('[data-bday-mid]').forEach((b) =>
    b.addEventListener('click', () => openAdminBdaySheet(b.dataset.bdayMid))
  );
  c.querySelectorAll('[data-reset-pw-mid]').forEach((b) =>
    b.addEventListener('click', () => resetPassword(b.dataset.resetPwFid, b.dataset.resetPwMid))
  );
  c.querySelectorAll('[data-unlock-mid]').forEach((b) =>
    b.addEventListener('click', () => unlockMember(b.dataset.unlockMid, b.dataset.unlockName))
  );
  c.querySelectorAll('[data-rm-member-mid]').forEach((b) =>
    b.addEventListener('click', () => removeMember(b.dataset.rmMemberFid, b.dataset.rmMemberMid))
  );
}

async function addMember(fid) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const f = state.families.find((x) => x.id === fid);
  if (!f) return;
  if (!f.members) f.members = [];
  f.members.push({ id: uid(), name: '', email: '' });
  await CloudStorage.saveFamilies(state.families);
  renderFamilies();
  setTimeout(() => {
    const inputs = document.querySelectorAll(`#members-${fid} .member-card-row:last-child input`);
    if (inputs[0]) inputs[0].focus();
  }, 50);
}

async function updateMember(fid, mid, field, value) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const f = state.families.find((x) => x.id === fid);
  const m = f?.members?.find((x) => x.id === mid);
  if (!m) return;

  let cleanVal = '';
  if (field === 'name') {
    const trimmed = String(value || '').trim();
    if (trimmed) {
      const nameCheck = DataValidator.validatePersonName(trimmed);
      if (!nameCheck.valid) {
        toast(i18n.t(nameCheck.errorKey), 'error');
        renderFamilies();
        return;
      }
      cleanVal = nameCheck.value;
      if (
        f.members.find(
          (x) => x.id !== mid && x.name?.trim().toLowerCase() === cleanVal.toLowerCase()
        )
      ) {
        toast(i18n.t('member_duplicate_name', { name: cleanVal }), 'error');
        renderFamilies();
        return;
      }
    }
  } else if (field === 'email') {
    const emailCheck = DataValidator.validateEmail(value, { required: false });
    if (!emailCheck.valid) {
      toast(i18n.t(emailCheck.errorKey), 'error');
      renderFamilies();
      return;
    }
    cleanVal = emailCheck.value;
  } else {
    return;
  }

  m[field] = cleanVal;
  const ok = await CloudStorage.saveFamilies(state.families);
  renderFamilies();
  renderDuplicatesDetector();
  if (ok) toast(i18n.t('saved'), 'success');
}

async function removeMember(fid, mid) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const f = state.families.find((x) => x.id === fid);
  const m = f?.members?.find((x) => x.id === mid);
  if (!f || !m) return;

  if (m.name?.trim()) {
    const okConfirm = await swalConfirm(i18n.t('member_confirm_delete', { name: m.name }));
    if (!okConfirm) return;
  }

  f.members = (f.members || []).filter((x) => x.id !== mid);
  delete state.wishlists[mid];
  delete state.birthdays[mid];
  delete state.birthdayWishlists[mid];
  await CloudStorage.saveFamilies(state.families);
  await CloudStorage.saveBirthday(mid, null);
  renderFamilies();
  renderDuplicatesDetector();
}

async function removeFamily(fid) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const f = state.families.find((x) => x.id === fid);
  if (!f) return;
  const okConfirm = await swalConfirm(i18n.t('families_confirm_delete', { name: f.name }));
  if (!okConfirm) return;

  (f.members || []).forEach((m) => delete state.wishlists[m.id]);
  state.families = state.families.filter((x) => x.id !== fid);
  await CloudStorage.saveFamilies(state.families);
  renderFamilies();
}

async function resetPassword(fid, mid) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const f = state.families.find((x) => x.id === fid);
  const m = f?.members?.find((x) => x.id === mid);
  if (!m) return;
  if (!(await swalConfirm(i18n.t('member_reset_pw_confirm', { name: m.name || '?' })))) return;

  delete m.password;
  await CloudStorage.saveFamilies(state.families);
  renderFamilies();
  toast(i18n.t('member_pw_reset_ok', { name: m.name || '' }), 'success');
}

async function unlockMember(mid, memberName) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  if (!(await swalConfirm(i18n.t('member_unlock_confirm', { name: memberName || '?' })))) return;
  await CloudStorage.setPurchased(mid, null);
  toast(i18n.t('member_unlocked_ok'), 'success');
}

// ==================== ADMIN 1:1 BIRTHDAY EDITOR ====================
function openAdminBdaySheet(mid) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const member = getAllMembers().find((m) => m.id === mid);
  if (!member) return;

  editingAdminBdayMemberId = mid;
  document.getElementById('adminBdaySheetTitle').textContent = i18n.t('admin_bday_modal_title', {
    name: member.name
  });

  const months = i18n.t('months_list').split(',');
  const sel = document.getElementById('adminBdayMonth');
  sel.innerHTML = months.map((name, i) => `<option value="${i + 1}">${esc(name)}</option>`).join('');

  const existing = state.birthdays?.[mid] || null;
  const yearInput = document.getElementById('adminBdayYear');
  const currYear = new Date().getFullYear();
  yearInput.min = String(currYear - 120);
  yearInput.max = String(currYear);

  document.getElementById('adminBdayDay').value = existing ? existing.day : '';
  if (existing) sel.value = String(existing.month);
  yearInput.value = existing?.year || '';
  document.getElementById('clearAdminBdayBtn').classList.toggle('hidden', !existing);

  document.getElementById('adminBdaySheet').classList.remove('hidden');
}

function closeAdminBdaySheet() {
  document.getElementById('adminBdaySheet').classList.add('hidden');
  editingAdminBdayMemberId = null;
}

async function handleSaveAdminBirthday(e) {
  e.preventDefault();
  if (!navigator.onLine || !editingAdminBdayMemberId) return;

  const dayInt = DataValidator.validateInt(document.getElementById('adminBdayDay').value, { min: 1, max: 31 });
  const monthInt = DataValidator.validateInt(document.getElementById('adminBdayMonth').value, { min: 1, max: 12 });
  const rawYear = document.getElementById('adminBdayYear').value.trim();

  if (!dayInt.valid || !monthInt.valid || !rawYear) {
    return toast(i18n.t('bday_invalid_date'), 'error');
  }

  const check = BirthdayHelpers.validateBirthday(monthInt.value, dayInt.value, rawYear);
  if (!check.valid) {
    const errKey =
      check.reason === 'future'
        ? 'bday_err_future'
        : check.reason === 'too_old'
          ? 'bday_err_too_old'
          : check.reason === 'leap'
            ? 'bday_err_leap'
            : 'bday_invalid_date';
    return toast(i18n.t(errKey), 'error');
  }

  const btn = document.getElementById('saveAdminBdayBtn');
  btn.disabled = true;
  const ok = await CloudStorage.saveBirthday(editingAdminBdayMemberId, check.value);
  btn.disabled = false;

  if (!ok) return toast(i18n.t('save_error'), 'error');
  state.birthdays = state.birthdays || {};
  state.birthdays[editingAdminBdayMemberId] = check.value;
  closeAdminBdaySheet();
  renderFamilies();
  toast(i18n.t('bday_date_saved'), 'success');
}

async function handleClearAdminBirthday() {
  if (!navigator.onLine || !editingAdminBdayMemberId) return;
  const ok = await CloudStorage.saveBirthday(editingAdminBdayMemberId, null);
  if (!ok) return toast(i18n.t('save_error'), 'error');
  if (state.birthdays) delete state.birthdays[editingAdminBdayMemberId];
  closeAdminBdaySheet();
  renderFamilies();
  toast(i18n.t('saved'), 'success');
}

// ==================== DUPLICATE ACCOUNTS DETECTOR & MERGER ====================
function getDismissedDups() {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED_DUPS_KEY) || '[]') || [];
  } catch {
    return [];
  }
}

function dismissDuplicatePair(pairKey) {
  const curr = getDismissedDups();
  if (!curr.includes(pairKey)) {
    curr.push(pairKey);
    localStorage.setItem(DISMISSED_DUPS_KEY, JSON.stringify(curr));
  }
  renderDuplicatesDetector();
}

function renderDuplicatesDetector() {
  const card = document.getElementById('duplicatesDetectorCard');
  const container = document.getElementById('duplicatesDetectorList');
  if (!card || !container || typeof BirthdayHelpers === 'undefined') return;

  const pairs = BirthdayHelpers.detectDuplicateClusters(getAllMembers(), getDismissedDups());
  if (!pairs.length) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  container.innerHTML = pairs
    .map((p) => {
      const aLabel = `${p.a.avatar || '🎅'} ${p.a.name} (${p.a.familyName})`;
      const bLabel = `${p.b.avatar || '🎅'} ${p.b.name} (${p.b.familyName})`;
      const reasonChip = p.highConfidence
        ? `<span class="chip chip-red">Nombre + Correo/Familia similar</span>`
        : p.sameEmail
          ? `<span class="chip chip-gold">${esc(p.a.email)}</span>`
          : `<span class="chip">Nombres parecidos</span>`;

      return `
        <div class="dup-pair-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.65rem;">
            <strong>${esc(aLabel)} ↔ ${esc(bLabel)}</strong>
            ${reasonChip}
          </div>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" data-merge-keep="${esc(p.a.id)}" data-merge-dup="${esc(p.b.id)}" data-requires-online="true">
              <i class="fas fa-code-merge"></i>
              <span>${esc(i18n.t('admin_merge_keep_a', { a: p.a.name, b: p.b.name }))}</span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-merge-keep="${esc(p.b.id)}" data-merge-dup="${esc(p.a.id)}" data-requires-online="true">
              <i class="fas fa-code-merge"></i>
              <span>${esc(i18n.t('admin_merge_keep_b', { a: p.a.name, b: p.b.name }))}</span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-dismiss-pair="${esc(p.pairKey)}">
              <i class="fas fa-check"></i>
              <span>${esc(i18n.t('admin_dup_dismiss'))}</span>
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-merge-keep]').forEach((b) =>
    b.addEventListener('click', () => adminMergePair(b.dataset.mergeKeep, b.dataset.mergeDup))
  );
  container.querySelectorAll('[data-dismiss-pair]').forEach((b) =>
    b.addEventListener('click', () => dismissDuplicatePair(b.dataset.dismissPair))
  );
}

async function adminMergePair(keepId, dupId) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const members = getAllMembers();
  const keep = members.find((m) => m.id === keepId);
  const dup = members.find((m) => m.id === dupId);
  if (!keep || !dup) return;

  if (!(await swalConfirm(i18n.t('otp_merge_confirm', { dup: dup.name, keep: keep.name })))) return;

  const res = await CloudStorage.mergeMembers(keepId, dupId, { allowRemapDraw: true });
  if (!res.ok) {
    toast(i18n.t('save_error'), 'error');
    return;
  }

  const fresh = await CloudStorage.load();
  if (fresh) {
    state.families = fresh.families || [];
    state.wishlists = fresh.wishlists || {};
    state.birthdays = fresh.birthdays || {};
    state.birthdayWishlists = fresh.birthdayWishlists || {};
    state.sorteoResult = fresh.sorteoResult || null;
  }
  renderFamilies();
  renderDuplicatesDetector();
  renderAllWishlists();
  renderMemberUrls();
  checkSorteoReady();
  toast(i18n.t('otp_merge_done'), 'success');
}

// ==================== EXTRA GIFT REQUESTS ====================
async function loadExtraRequests() {
  const requests = await CloudStorage.loadExtraRequests();
  const card = document.getElementById('extraRequestsCard');
  const container = document.getElementById('extraRequestsList');
  const badge = document.getElementById('familiesReqBadge');

  const members = getAllMembers();
  const map = Object.fromEntries(members.map((m) => [m.id, m]));
  const validIds = Object.keys(requests || {}).filter((id) => requests[id] && map[id]);

  if (badge) {
    badge.textContent = String(validIds.length);
    badge.classList.toggle('hidden', validIds.length === 0);
  }

  if (!validIds.length) {
    card.classList.add('hidden');
    return;
  }

  card.classList.remove('hidden');
  container.innerHTML = validIds
    .map((id) => {
      const m = map[id];
      return `
        <div class="request-row">
          <div>
            <strong>${esc(DataValidator.sanitizeAvatar(m.avatar))} ${esc(m.name)}</strong>
            <span style="color:var(--text-secondary);font-size:0.85rem;">(${esc(m.familyName)}) ${esc(i18n.t('extra_request_item'))}</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-approve-extra="${esc(DataValidator.sanitizeId(id))}" data-requires-online="true">
            <i class="fas fa-check"></i>
            <span>${esc(i18n.t('approve_btn'))}</span>
          </button>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-approve-extra]').forEach((b) =>
    b.addEventListener('click', () => approveExtraRequest(b.dataset.approveExtra))
  );
}

async function approveExtraRequest(mid) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const current = await CloudStorage.loadExtraAllowed(mid);
  await CloudStorage.approveExtra(mid, (current || 0) + 1);
  toast(i18n.t('approved_extra_toast'), 'success');
  loadExtraRequests();
}

// ==================== WISHLISTS (WITH ADMIN BOTTOM SHEET) ====================
function populateWishlistSelect(preserveId = '') {
  const s = document.getElementById('wishlistPerson');
  s.innerHTML =
    `<option value="">${esc(i18n.t('wishlists_select'))}</option>` +
    state.families
      .map((f) => {
        const opts = (f.members || [])
          .filter((m) => m.name?.trim())
          .map((m) => `<option value="${esc(m.id)}">${esc(m.avatar || '🎅')} ${esc(m.name)}</option>`)
          .join('');
        return opts ? `<optgroup label="${esc(f.name)}">${opts}</optgroup>` : '';
      })
      .join('');

  if (preserveId && Array.from(s.options).some((o) => o.value === preserveId)) {
    s.value = preserveId;
    onPersonSelect();
  } else {
    document.getElementById('wishlistForm').classList.add('hidden');
    document.getElementById('addWishItem').classList.add('hidden');
  }
}

function onPersonSelect() {
  const id = document.getElementById('wishlistPerson').value;
  if (!id) {
    document.getElementById('wishlistForm').classList.add('hidden');
    document.getElementById('addWishItem').classList.add('hidden');
    return;
  }
  document.getElementById('wishlistForm').classList.remove('hidden');
  renderWishlistItems(id);
}

function renderWishlistItems(mid) {
  const items = state.wishlists[mid] || [];
  const c = document.getElementById('wishlistItems');
  const max = state.config.maxGifts || 5;

  document.getElementById('addWishItem').classList.toggle('hidden', items.length >= max);

  if (!items.length) {
    c.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon"><i class="fas fa-box-open"></i></div>
        <p>${esc(i18n.t('wishlists_empty'))}</p>
      </div>
    `;
    return;
  }

  c.innerHTML = items
    .map((item, idx) => {
      const safeImg = DataValidator.sanitizeUrlForRender(item.imageUrl);
      const safeLink = DataValidator.sanitizeUrlForRender(item.link);
      const thumbHtml = safeImg
        ? `<img src="${esc(safeImg)}" alt="" onerror="this.parentElement.innerHTML='<i class=\\'fas fa-gift\\'></i>'">`
        : `<i class="fas fa-gift"></i>`;
      return `
        <article class="gift-card">
          <div class="gift-thumb">${thumbHtml}</div>
          <div class="gift-body">
            <div class="gift-title">${esc(item.title || i18n.t('gift_n', { n: idx + 1 }))}</div>
            ${item.description ? `<p class="gift-desc">${esc(item.description)}</p>` : ''}
            ${item.notes ? `<p class="gift-notes">“${esc(item.notes)}”</p>` : ''}
            ${
              safeLink
                ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" class="gift-link-pill">
                     <i class="fas fa-arrow-up-right-from-square"></i>
                     <span>${esc(i18n.t('view_link'))}</span>
                   </a>`
                : ''
            }
          </div>
          <div class="gift-actions">
            <button type="button" class="icon-btn" data-admin-edit-gift="${idx}" data-requires-online="true" title="${esc(i18n.t('edit'))}">
              <i class="fas fa-pen"></i>
            </button>
            <button type="button" class="icon-btn btn-danger" data-admin-del-gift="${idx}" data-admin-del-mid="${esc(mid)}" data-requires-online="true" title="${esc(i18n.t('delete'))}">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  c.querySelectorAll('[data-admin-edit-gift]').forEach((b) =>
    b.addEventListener('click', () => openAdminGiftSheet(Number(b.dataset.adminEditGift)))
  );
  c.querySelectorAll('[data-admin-del-gift]').forEach((b) =>
    b.addEventListener('click', () =>
      removeWishItem(b.dataset.adminDelMid, Number(b.dataset.adminDelGift))
    )
  );
}

function openAdminGiftSheet(idx = -1) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const mid = document.getElementById('wishlistPerson').value;
  if (!mid) return;

  editingAdminGiftIdx = idx;
  const list = state.wishlists[mid] || [];
  const item = idx >= 0 ? list[idx] : { title: '', description: '', link: '', imageUrl: '', notes: '' };

  document.getElementById('adminGiftSheetTitle').textContent =
    idx >= 0 ? i18n.t('gift_modal_edit') : i18n.t('gift_modal_add');
  document.getElementById('adminGiftTitle').value = item.title || '';
  document.getElementById('adminGiftDesc').value = item.description || '';
  document.getElementById('adminGiftLink').value = item.link || '';
  document.getElementById('adminGiftImage').value = item.imageUrl || '';
  document.getElementById('adminGiftNotes').value = item.notes || '';

  document.getElementById('adminGiftSheet').classList.remove('hidden');
  setTimeout(() => document.getElementById('adminGiftTitle').focus(), 60);
}

function closeAdminGiftSheet() {
  document.getElementById('adminGiftSheet').classList.add('hidden');
  editingAdminGiftIdx = -1;
}

async function handleSaveAdminGift(e) {
  e.preventDefault();
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const mid = DataValidator.sanitizeId(document.getElementById('wishlistPerson').value);
  if (!mid) return;

  const giftCheck = DataValidator.validateGiftItem(
    {
      title: document.getElementById('adminGiftTitle').value,
      description: document.getElementById('adminGiftDesc').value,
      link: document.getElementById('adminGiftLink').value,
      imageUrl: document.getElementById('adminGiftImage').value,
      notes: document.getElementById('adminGiftNotes').value
    },
    { isBirthday: false }
  );
  if (!giftCheck.valid) return toast(i18n.t(giftCheck.errorKey), 'error');
  const gift = giftCheck.value;

  const list = [...(state.wishlists[mid] || [])];
  if (editingAdminGiftIdx >= 0 && editingAdminGiftIdx < list.length) {
    list[editingAdminGiftIdx] = gift;
  } else {
    list.push(gift);
  }

  const btn = document.getElementById('saveAdminGiftBtn');
  btn.disabled = true;
  const ok = await CloudStorage.saveWishlist(mid, list);
  btn.disabled = false;

  if (!ok) return toast(i18n.t('save_error'), 'error');
  state.wishlists[mid] = list;
  closeAdminGiftSheet();
  renderWishlistItems(mid);
  renderAllWishlists();
  toast(i18n.t('wishlists_saved'), 'success');
}

async function removeWishItem(mid, idx) {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const list = [...(state.wishlists[mid] || [])];
  const item = list[idx];
  if (!item) return;

  if (!(await swalConfirm(i18n.t('gift_confirm_delete', { title: item.title || '#' + (idx + 1) })))) return;
  list.splice(idx, 1);

  const ok = await CloudStorage.saveWishlist(mid, list);
  if (!ok) return toast(i18n.t('save_error'), 'error');
  state.wishlists[mid] = list;
  renderWishlistItems(mid);
  renderAllWishlists();
  toast(i18n.t('wishlists_saved'), 'success');
}

// ==================== ALL WISHLISTS OVERVIEW & PARTICIPANT URLS ====================
function renderAllWishlists() {
  const c = document.getElementById('allWishlistsView');
  const members = getAllMembers();
  if (!members.length) {
    c.innerHTML = `<p style="color:var(--text-secondary);font-size:0.9rem;">${esc(i18n.t('wishlists_no_members'))}</p>`;
    return;
  }

  c.innerHTML = members
    .map((m) => {
      const items = (state.wishlists[m.id] || []).filter((w) => w && w.title?.trim());
      const hasItems = items.length > 0;
      const listHtml = hasItems
        ? items
            .map((w) => {
              const safeLink = DataValidator.sanitizeUrlForRender(w.link);
              return `
              <div style="padding:0.4rem 0;border-bottom:1px solid var(--border-subtle);font-size:0.86rem;display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                <strong>${esc(w.title)}</strong>
                ${w.description ? `<span style="color:var(--text-secondary);">· ${esc(w.description)}</span>` : ''}
                ${w.notes ? `<em style="color:var(--text-muted);font-size:0.8rem;">(${esc(w.notes)})</em>` : ''}
                ${
                  safeLink
                    ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" style="margin-left:auto;font-size:0.8rem;">
                         <i class="fas fa-arrow-up-right-from-square"></i>
                       </a>`
                    : ''
                }
              </div>
            `;
            })
            .join('')
        : `<p style="color:var(--text-muted);font-size:0.83rem;">${esc(i18n.t('wishlists_no_gifts_yet'))}</p>`;

      return `
        <div style="margin-bottom:0.75rem;padding:0.9rem 1rem;background:var(--bg-surface-elevated);border-radius:var(--radius-md);border-left:3px solid ${hasItems ? 'var(--accent-green)' : 'var(--accent-gold)'};">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.4rem;">
            <strong>${esc(m.avatar || '🎅')} ${esc(m.name)} <span style="color:var(--text-secondary);font-weight:500;font-size:0.82rem;">(${esc(m.familyName)})</span></strong>
            <span class="chip ${hasItems ? 'chip-green' : 'chip-gold'}">${items.length}</span>
          </div>
          ${listHtml}
        </div>
      `;
    })
    .join('');
}

function renderMemberUrls() {
  const c = document.getElementById('memberUrls');
  const members = getAllMembers();
  const base = window.location.href.split('?')[0].split('#')[0].replace(/\/[^/]*$/, '');
  const sharedUrl = `${base}/my-list.html`;

  const sharedRow = `
    <div class="url-row" style="border-color:var(--border-strong);background:var(--accent-gold-soft);margin-bottom:0.9rem;">
      <span class="name" style="color:var(--accent-gold);"><i class="fas fa-users"></i> ${esc(i18n.t('wishlists_base_link_label'))}</span>
      <input type="text" value="${esc(sharedUrl)}" readonly onclick="this.select()">
      <button type="button" class="btn btn-sm btn-gold" data-copy-url="${esc(sharedUrl)}">
        <i class="fas fa-copy"></i> <span>${esc(i18n.t('copy'))}</span>
      </button>
    </div>
  `;

  if (!members.length) {
    c.innerHTML = sharedRow;
  } else {
    c.innerHTML =
      sharedRow +
      members
        .map((m) => {
          const url = `${base}/my-list.html?id=${encodeURIComponent(DataValidator.sanitizeId(m.id))}`;
          return `
            <div class="url-row">
              <span class="name">${esc(DataValidator.sanitizeAvatar(m.avatar))} ${esc(m.name)}</span>
              <input type="text" value="${esc(url)}" readonly onclick="this.select()">
              <button type="button" class="btn btn-sm btn-secondary" data-copy-url="${esc(url)}">
                <i class="fas fa-copy"></i> <span>${esc(i18n.t('copy'))}</span>
              </button>
            </div>
          `;
        })
        .join('');
  }

  c.querySelectorAll('[data-copy-url]').forEach((btn) =>
    btn.addEventListener('click', () => copyUrl(btn, btn.dataset.copyUrl))
  );
}

function copyUrl(btn, url) {
  navigator.clipboard
    .writeText(url)
    .then(() => {
      const prev = btn.innerHTML;
      btn.innerHTML = `<i class="fas fa-check"></i> <span>${esc(i18n.t('copied'))}</span>`;
      setTimeout(() => {
        btn.innerHTML = prev;
      }, 1500);
    })
    .catch(() => toast('Error', 'error'));
}

// ==================== SORTEO (WITH ANTI-SPOILER GUARD) ====================
function checkSorteoReady() {
  const members = getAllMembers();
  const familiesWithMembers = state.families.filter((f) =>
    (f.members || []).some((m) => m.name?.trim())
  );

  const el = document.getElementById('sorteoStatus');
  const btn = document.getElementById('startSorteo');
  const issues = [];

  if (members.length < 2) issues.push(i18n.t('sorteo_need_members'));
  if (familiesWithMembers.length < 2) issues.push(i18n.t('sorteo_need_families'));

  const noEmail = members.filter((m) => !m.email?.trim());
  const noList = members.filter((m) => !(state.wishlists[m.id]?.length));

  let html = '';
  if (issues.length) {
    html += issues
      .map(
        (msg) => `
        <div class="chip chip-red" style="width:fit-content;">
          <i class="fas fa-triangle-exclamation"></i>
          <span>${esc(msg)}</span>
        </div>
      `
      )
      .join('');
    btn.disabled = true;
  } else {
    html += `
      <div class="chip chip-green" style="width:fit-content;">
        <i class="fas fa-circle-check"></i>
        <span>${esc(i18n.t('sorteo_ready', { n: members.length, f: familiesWithMembers.length }))}</span>
      </div>
    `;
    btn.disabled = false;
  }

  if (noEmail.length) {
    html += `
      <div class="chip chip-gold" style="width:fit-content;white-space:normal;">
        <i class="fas fa-envelope"></i>
        <span>${esc(i18n.t('sorteo_warn_no_email', { n: noEmail.length, names: noEmail.map((m) => m.name).join(', ') }))}</span>
      </div>
    `;
  }
  if (noList.length) {
    html += `
      <div class="chip chip-gold" style="width:fit-content;white-space:normal;">
        <i class="fas fa-list"></i>
        <span>${esc(i18n.t('sorteo_warn_no_list', { n: noList.length, names: noList.map((m) => m.name).join(', ') }))}</span>
      </div>
    `;
  }

  el.innerHTML = html;

  if (state.sorteoResult && state.sorteoResult.length) {
    renderSorteoResults(state.sorteoResult);
  } else {
    const resEl = document.getElementById('sorteoResults');
    resEl.classList.add('hidden');
    resEl.innerHTML = '';
  }
}

function shuffleArray(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

function performSorteo(members) {
  const fm = {};
  state.families.forEach((f) => (f.members || []).forEach((m) => (fm[m.id] = f.id)));

  for (let attempt = 0; attempt < 1500; attempt++) {
    const receivers = [...members];
    shuffleArray(receivers);
    let valid = true;
    const pairs = [];
    for (let i = 0; i < members.length; i++) {
      if (members[i].id === receivers[i].id || fm[members[i].id] === fm[receivers[i].id]) {
        valid = false;
        break;
      }
      pairs.push({ giverId: members[i].id, receiverId: receivers[i].id });
    }
    if (valid) return pairs;
  }
  return null;
}

async function startSorteo() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const members = getAllMembers();
  const result = performSorteo(members);
  if (!result) {
    toast(i18n.t('sorteo_impossible'), 'error');
    return;
  }

  const btn = document.getElementById('startSorteo');
  btn.disabled = true;
  btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> <span>${esc(i18n.t('sorteo_running'))}</span>`;

  await sleep(1800);

  const nowIso = new Date().toISOString();
  const ok = await CloudStorage.saveSorteo(result, nowIso);
  btn.disabled = false;
  btn.innerHTML = `<i class="fas fa-shuffle"></i> <span>${esc(i18n.t('sorteo_start'))}</span>`;

  if (!ok) {
    toast(i18n.t('save_error'), 'error');
    return;
  }

  state.sorteoResult = result;
  state.sorteoDate = nowIso;
  state.emailsSent = false;
  arePairsRevealed = false; // Keep spoiler guard closed by default!
  renderSorteoResults(result);

  document.getElementById('modalTitle').textContent = i18n.t('sorteo_complete_title');
  document.getElementById('modalMessage').textContent = i18n.t('sorteo_complete_msg', { n: result.length });
  toggleModal(true);
}

function renderSorteoResults(result) {
  const members = getAllMembers();
  const map = Object.fromEntries(members.map((m) => [m.id, m]));
  const c = document.getElementById('sorteoResults');
  c.classList.remove('hidden');

  const dateText = state.sorteoDate
    ? ` · ${new Date(state.sorteoDate).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
    : '';

  const pairsListHtml = arePairsRevealed
    ? `
      <div class="pair-list">
        ${result
          .map((r) => {
            const g = map[r.giverId];
            const rv = map[r.receiverId];
            if (!g || !rv) return '';
            return `
              <div class="result-pair">
                <span class="person">${esc(g.avatar || '🎅')} ${esc(g.name)}</span>
                <span class="arrow"><i class="fas fa-arrow-right"></i></span>
                <span class="person">${esc(rv.avatar || '🎁')} ${esc(rv.name)}</span>
                <span class="family-tag">${esc(rv.familyName)}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `
    : `
      <div class="notice-banner gold" style="margin-top:0.85rem;">
        <i class="fas fa-eye-slash"></i>
        <div>
          <p style="margin:0;">${esc(i18n.t('sorteo_spoiler_notice'))}</p>
        </div>
      </div>
    `;

  c.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.6rem;flex-wrap:wrap;">
      <div>
        <span class="chip chip-green"><i class="fas fa-check"></i> ${esc(i18n.t('sorteo_active_badge'))}${esc(dateText)}</span>
        <p style="font-size:0.88rem;color:var(--text-secondary);margin-top:0.4rem;">
          ${esc(i18n.t('sorteo_active_summary', { n: result.length }))}
        </p>
      </div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-sm" id="toggleRevealPairsBtn">
          <i class="fas ${arePairsRevealed ? 'fa-eye-slash' : 'fa-eye'}"></i>
          <span>${esc(i18n.t(arePairsRevealed ? 'sorteo_hide_pairs' : 'sorteo_reveal_pairs'))}</span>
        </button>
        <button type="button" class="btn btn-primary btn-sm" id="inlineSendEmailsBtn" data-requires-online="true">
          <i class="fas fa-paper-plane"></i>
          <span>${esc(i18n.t('sorteo_send_email'))}</span>
        </button>
      </div>
    </div>

    ${pairsListHtml}

    <div style="margin-top:1rem;">
      <button type="button" class="btn btn-danger btn-sm" id="clearSorteoBtn" data-requires-online="true">
        <i class="fas fa-rotate-left"></i>
        <span>${esc(i18n.t('sorteo_new'))}</span>
      </button>
    </div>
  `;

  document.getElementById('toggleRevealPairsBtn')?.addEventListener('click', () => {
    arePairsRevealed = !arePairsRevealed;
    renderSorteoResults(state.sorteoResult);
  });
  document.getElementById('inlineSendEmailsBtn')?.addEventListener('click', sendEmails);
  document.getElementById('clearSorteoBtn')?.addEventListener('click', clearSorteo);
}

async function clearSorteo() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  if (!(await swalConfirm(i18n.t('sorteo_confirm_clear')))) return;

  const ok = await CloudStorage.clearSorteo();
  if (!ok) return toast(i18n.t('save_error'), 'error');

  state.sorteoResult = null;
  state.sorteoDate = null;
  arePairsRevealed = false;
  checkSorteoReady();
}

// ==================== EMAILS ====================
function buildEmailHtml(gn, rn, wt, en, b, portalUrl) {
  return `<div style="font-family:'Segoe UI',system-ui,sans-serif;max-width:580px;margin:0 auto;border-radius:18px;overflow:hidden;border:1px solid #e5e7eb"><div style="background:linear-gradient(135deg,#142821,#0b1411);padding:28px 20px;text-align:center"><div style="font-size:44px">🎄🎁✨</div><h1 style="color:#f5d592;font-size:23px;margin:10px 0 4px">${esc(en)}</h1></div><div style="padding:28px 24px;background:#ffffff"><p style="font-size:16px;color:#182620">${esc(i18n.t('email_greeting'))} <strong>${esc(gn)}</strong>,</p><p style="font-size:15px;color:#4e6158;line-height:1.6">${esc(i18n.t('email_intro'))}</p><div style="background:linear-gradient(135deg,#1b5e45,#123f2e);border-radius:14px;padding:22px;text-align:center;margin:20px 0"><div style="font-size:34px">🎁</div><p style="color:rgba(255,255,255,0.82);font-size:13px;margin:5px 0">${esc(i18n.t('email_you_got'))}</p><h2 style="color:#ffffff;font-size:26px;margin:5px 0">${esc(rn)}</h2></div><div style="background:#faf7f2;border:1px solid #e6b86a;border-radius:10px;padding:12px 16px;margin:15px 0;text-align:center"><span style="font-size:14px;color:#9a6611;font-weight:700">${esc(i18n.t('email_budget_label'))}: ${esc(b)}</span></div><div style="margin-top:20px"><h3 style="color:#b52b31;font-size:16px;border-bottom:1px solid #eee;padding-bottom:8px">${esc(i18n.t('email_wishlist_title'))}</h3><pre style="font-family:'Segoe UI',system-ui,sans-serif;font-size:14px;color:#333;line-height:1.75;white-space:pre-wrap;background:#faf7f2;border-radius:10px;padding:15px;margin-top:10px">${esc(wt)}</pre></div><p style="text-align:center;margin-top:22px"><a href="${esc(portalUrl)}" style="background:#2d936c;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;display:inline-block">${esc(i18n.t('participant_portal'))}</a></p><p style="font-size:13px;color:#7b8c84;margin-top:22px;text-align:center">${esc(i18n.t('email_secret'))}</p></div><div style="background:#0b1411;padding:16px;text-align:center"><p style="color:#9fb3aa;font-size:12px;margin:0">${esc(i18n.t('email_footer'))} ${esc(en)}</p></div></div>`;
}

async function sendEmails() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const { emailjsPublicKey, emailjsServiceId, emailjsTemplateId, eventName, budget } = state.config;
  if (!emailjsPublicKey || !emailjsServiceId || !emailjsTemplateId) {
    toast(i18n.t('sorteo_configure_email'), 'error');
    toggleModal(false);
    return;
  }
  if (!state.sorteoResult) {
    toggleModal(false);
    return;
  }
  if (state.emailsSent) {
    if (!(await swalConfirm(i18n.t('sorteo_resend_confirm')))) {
      toggleModal(false);
      return;
    }
  }
  if (typeof emailjs === 'undefined') {
    toast('EmailJS not loaded', 'error');
    return;
  }

  try {
    emailjs.init(emailjsPublicKey);
  } catch {
    toast('EmailJS error', 'error');
    toggleModal(false);
    return;
  }

  const members = getAllMembers();
  const map = Object.fromEntries(members.map((m) => [m.id, m]));
  const modalBtn = document.getElementById('modalSendEmail');
  const inlineBtn = document.getElementById('inlineSendEmailsBtn');

  if (modalBtn) modalBtn.disabled = true;
  if (inlineBtn) inlineBtn.disabled = true;

  const base = window.location.href.split('?')[0].split('#')[0].replace(/\/[^/]*$/, '');
  const portalUrl = `${base}/my-list.html`;

  let sent = 0;
  let errors = 0;

  for (const pair of state.sorteoResult) {
    const g = map[pair.giverId];
    const rv = map[pair.receiverId];
    if (!g?.email || !rv) {
      errors++;
      continue;
    }
    const wt =
      (state.wishlists[rv.id] || [])
        .filter((w) => w && w.title?.trim())
        .map((w, i) => {
          let line = `${i + 1}. ${w.title}`;
          if (w.description) line += ` — ${w.description}`;
          if (w.link) line += ` | ${w.link}`;
          if (w.notes) line += ` (${w.notes})`;
          return line;
        })
        .join('\n') || i18n.t('email_no_wishlist');

    try {
      await emailjs.send(emailjsServiceId, emailjsTemplateId, {
        to_email: g.email,
        email_subject: i18n.t('email_subject', { event: eventName || 'Intercambio Familiar' }),
        email_body: buildEmailHtml(
          g.name,
          rv.name,
          wt,
          eventName || 'Intercambio Familiar',
          budget || 'N/A',
          portalUrl
        )
      });
      sent++;
      const progressHtml = `<i class="fas fa-spinner fa-spin"></i> ${sent}/${state.sorteoResult.length}...`;
      if (modalBtn) modalBtn.innerHTML = progressHtml;
      if (inlineBtn) inlineBtn.innerHTML = progressHtml;
      await sleep(1800);
    } catch (e) {
      console.error(e);
      errors++;
    }
  }

  const restoreHtml = `<i class="fas fa-paper-plane"></i> <span>${esc(i18n.t('sorteo_send_email'))}</span>`;
  if (modalBtn) {
    modalBtn.disabled = false;
    modalBtn.innerHTML = restoreHtml;
  }
  if (inlineBtn) {
    inlineBtn.disabled = false;
    inlineBtn.innerHTML = restoreHtml;
  }
  toggleModal(false);

  if (!errors) state.emailsSent = true;
  toast(
    !errors
      ? i18n.t('sorteo_sent_ok', { n: sent })
      : i18n.t('sorteo_sent_errors', { sent, errors }),
    !errors ? 'success' : 'error'
  );
}

async function sendTestEmails() {
  if (!navigator.onLine) return toast(i18n.t('offline_action_blocked'), 'error');
  const { emailjsPublicKey, emailjsServiceId, emailjsTemplateId, eventName } = state.config;
  if (!emailjsPublicKey || !emailjsServiceId || !emailjsTemplateId) {
    return toast(i18n.t('sorteo_configure_email'), 'error');
  }
  const members = getAllMembers().filter((m) => m.email);
  if (!members.length) return toast(i18n.t('sorteo_test_no_emails'), 'error');
  if (!(await swalConfirm(i18n.t('sorteo_test_confirm', { n: members.length })))) return;

  try {
    emailjs.init(emailjsPublicKey);
  } catch {
    return toast('EmailJS error', 'error');
  }

  const btn = document.getElementById('testEmail');
  btn.disabled = true;
  let sent = 0;
  let errors = 0;
  const ev = eventName || 'Intercambio Familiar';

  for (const m of members) {
    const body =
      '<div style="font-family:Segoe UI,system-ui,sans-serif;max-width:500px;margin:0 auto;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;">' +
      '<div style="background:linear-gradient(135deg,#142821,#0b1411);padding:20px;text-align:center;">' +
      '<h2 style="color:#f5d592;margin:0;">' + esc(ev) + ' · TEST</h2></div>' +
      '<div style="padding:24px;background:#fff;">' +
      '<p style="font-size:16px;color:#182620;">Hola <strong>' + esc(m.name) + '</strong>,</p>' +
      '<p style="color:#4e6158;">Este es un correo de verificación para confirmar que recibirás las notificaciones del intercambio familiar.</p>' +
      '</div></div>';

    try {
      await emailjs.send(emailjsServiceId, emailjsTemplateId, {
        to_email: m.email,
        email_subject: '🎄 TEST - ' + ev,
        email_body: body
      });
      sent++;
      btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> ${sent}/${members.length}...`;
      await sleep(1800);
    } catch (e) {
      console.error(e);
      errors++;
    }
  }

  btn.disabled = false;
  btn.innerHTML = `<i class="fas fa-flask"></i> <span>${esc(i18n.t('sorteo_test_email'))}</span>`;
  toast(
    !errors
      ? i18n.t('sorteo_sent_ok', { n: sent })
      : i18n.t('sorteo_sent_errors', { sent, errors }),
    !errors ? 'success' : 'error'
  );
}

// ==================== EXCEL EXPORT ====================
function exportExcel(type) {
  if (typeof XLSX === 'undefined') return toast('XLSX not loaded', 'error');
  const wb = XLSX.utils.book_new();
  const members = getAllMembers();
  const map = Object.fromEntries(members.map((m) => [m.id, m]));

  if (type === 'participants' || type === 'all') {
    const monthsShort = i18n.t('months_short').split(',');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        members.map((m) => {
          const b = state.birthdays?.[m.id];
          return {
            Family: m.familyName,
            Name: m.name,
            Email: m.email || '',
            Birthday: b ? BirthdayHelpers.formatShortDate(b, monthsShort) : ''
          };
        })
      ),
      'Participants'
    );
  }

  if (type === 'wishlists' || type === 'all') {
    const rows = [];
    members.forEach((m) =>
      (state.wishlists[m.id] || []).forEach((w, i) =>
        rows.push({
          Name: m.name,
          Family: m.familyName,
          '#': i + 1,
          Gift: w.title,
          Description: w.description || '',
          Link: w.link || '',
          Notes: w.notes || ''
        })
      )
    );
    if (!rows.length) rows.push({ Name: 'No wishlists' });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Wishlists');
  }

  if (type === 'sorteo' || type === 'all') {
    const rows = (state.sorteoResult || []).map((r) => {
      const g = map[r.giverId];
      const rv = map[r.receiverId];
      return {
        Giver: g?.name || '?',
        GiverFamily: g?.familyName || '?',
        GiverEmail: g?.email || '',
        Receiver: rv?.name || '?',
        ReceiverFamily: rv?.familyName || '?'
      };
    });
    if (!rows.length) rows.push({ Giver: 'No draw' });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Draw');
  }

  if (type === 'birthdays' || type === 'all') {
    const monthsShort = i18n.t('months_short').split(',');
    const rows = [];
    members.forEach((m) => {
      const b = state.birthdays?.[m.id];
      const bStr = b ? `${BirthdayHelpers.formatShortDate(b, monthsShort)}${b.year ? ' ' + b.year : ''}` : '';
      const wishes = state.birthdayWishlists?.[m.id] || [];
      if (!wishes.length && bStr) {
        rows.push({
          Name: m.name,
          Family: m.familyName,
          Birthday: bStr,
          Wish: '',
          Description: '',
          Link: ''
        });
      } else {
        wishes.forEach((w) =>
          rows.push({
            Name: m.name,
            Family: m.familyName,
            Birthday: bStr,
            Wish: w.title,
            Description: w.description || '',
            Link: w.link || ''
          })
        );
      }
    });
    if (!rows.length) rows.push({ Name: 'No birthdays registered' });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Birthdays');
  }

  const fn = `${(state.config.eventName || 'exchange').replace(/[^a-zA-Z0-9]/g, '_')}_${type}.xlsx`;
  XLSX.writeFile(wb, fn);
  toast(fn, 'success');
}
