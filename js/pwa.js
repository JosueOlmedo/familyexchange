// ==================== PWA & CONNECTIVITY MANAGER ====================
// Handles Service Worker registration, Android install banner, iOS install guide,
// dynamic theme-color meta sync, and online/offline status banners.

const PWA = {
  deferredPrompt: null,
  DISMISS_KEY: 'intercambio_pwa_dismiss_until',
  DISMISS_DAYS: 7,
  isOffline: !navigator.onLine,

  init() {
    this.registerServiceWorker();
    this.setupInstallHandling();
    this.setupConnectivityHandling();
    this.syncThemeColor(document.documentElement.getAttribute('data-theme') || 'dark');
  },

  registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return;
    }
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
        console.warn('SW registration skipped:', err);
      });
    });
  },

  isStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  },

  isIos() {
    const ua = window.navigator.userAgent || '';
    const iOSDevice = /iPad|iPhone|iPod/.test(ua);
    const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return (iOSDevice || iPadOS) && !window.MSStream;
  },

  isBannerDismissed() {
    const until = Number(localStorage.getItem(this.DISMISS_KEY) || 0);
    return Date.now() < until;
  },

  dismissBanner() {
    const until = Date.now() + this.DISMISS_DAYS * 24 * 60 * 60 * 1000;
    localStorage.setItem(this.DISMISS_KEY, String(until));
    const banner = document.getElementById('pwaInstallBanner');
    if (banner) banner.classList.add('hidden');
  },

  t(key, fallback) {
    if (typeof i18n !== 'undefined' && typeof i18n.t === 'function') {
      const val = i18n.t(key);
      if (val && val !== key) return val;
    }
    return fallback;
  },

  setupInstallHandling() {
    if (this.isStandalone()) return;

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e;
      this.updateHeaderInstallButton(true);
      if (!this.isBannerDismissed()) {
        this.renderInstallBanner('native');
      }
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.updateHeaderInstallButton(false);
      const banner = document.getElementById('pwaInstallBanner');
      if (banner) banner.classList.add('hidden');
    });

    // iOS Safari fallback guide
    if (this.isIos()) {
      this.updateHeaderInstallButton(true, 'ios');
      if (!this.isBannerDismissed()) {
        setTimeout(() => this.renderInstallBanner('ios'), 1200);
      }
    }
  },

  updateHeaderInstallButton(visible, mode = 'native') {
    const btn = document.getElementById('headerInstallBtn');
    if (!btn) return;
    btn.classList.toggle('hidden', !visible);
    btn.dataset.installMode = mode;
    btn.onclick = () => {
      if (mode === 'ios') this.openIosGuide();
      else this.triggerInstall();
    };
  },

  renderInstallBanner(mode) {
    const banner = document.getElementById('pwaInstallBanner');
    if (!banner || this.isStandalone()) return;

    const title = this.t('pwa_install_title', 'Instala Intercambio en tu celular');
    const desc = mode === 'ios'
      ? this.t('pwa_install_ios_desc', 'Agrégala a tu pantalla de inicio en iPhone para entrar directo.')
      : this.t('pwa_install_desc', 'Acceso directo sin contraseña y consulta tu lista aún sin señal.');
    const actionLabel = mode === 'ios'
      ? this.t('pwa_how_to', 'Cómo instalar')
      : this.t('pwa_install_btn', 'Instalar');

    banner.innerHTML = `
      <div class="pwa-banner-icon">
        <img src="assets/icons/favicon.svg" alt="App Icon" width="40" height="40">
      </div>
      <div class="pwa-banner-body">
        <strong>${title}</strong>
        <span>${desc}</span>
      </div>
      <div class="pwa-banner-actions">
        <button type="button" class="btn btn-primary btn-sm" id="pwaBannerAction">${actionLabel}</button>
        <button type="button" class="icon-btn btn-ghost" id="pwaBannerClose" aria-label="Close">
          <i class="fas fa-times"></i>
        </button>
      </div>
    `;
    banner.dataset.mode = mode;
    banner.classList.remove('hidden');

    document.getElementById('pwaBannerAction')?.addEventListener('click', () => {
      if (mode === 'ios') this.openIosGuide();
      else this.triggerInstall();
    });
    document.getElementById('pwaBannerClose')?.addEventListener('click', () => this.dismissBanner());
  },

  async triggerInstall() {
    if (!this.deferredPrompt) {
      if (this.isIos()) this.openIosGuide();
      return;
    }
    this.deferredPrompt.prompt();
    const choice = await this.deferredPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
    if (choice.outcome === 'accepted') {
      this.deferredPrompt = null;
      this.updateHeaderInstallButton(false);
      document.getElementById('pwaInstallBanner')?.classList.add('hidden');
    }
  },

  openIosGuide() {
    let modal = document.getElementById('iosInstallSheet');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'iosInstallSheet';
      modal.className = 'sheet-overlay';
      document.body.appendChild(modal);
    }
    modal.innerHTML = `
      <div class="bottom-sheet" role="dialog" aria-modal="true">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h3><i class="fas fa-mobile-screen-button"></i> ${this.t('pwa_ios_guide_title', 'Instalar en iPhone / iPad')}</h3>
          <button type="button" class="icon-btn btn-ghost" id="closeIosGuide"><i class="fas fa-times"></i></button>
        </div>
        <div class="ios-steps">
          <div class="ios-step">
            <span class="ios-step-num">1</span>
            <div>
              <strong>${this.t('pwa_ios_step1_title', 'Toca el botón Compartir')}</strong>
              <p>${this.t('pwa_ios_step1_desc', 'En la barra de Safari, toca el ícono de compartir')} <i class="fas fa-arrow-up-from-bracket" style="color:var(--accent-gold);"></i>.</p>
            </div>
          </div>
          <div class="ios-step">
            <span class="ios-step-num">2</span>
            <div>
              <strong>${this.t('pwa_ios_step2_title', 'Selecciona "Agregar a inicio"')}</strong>
              <p>${this.t('pwa_ios_step2_desc', 'Desliza hacia abajo en el menú y elige')} <i class="far fa-plus-square" style="color:var(--accent-green);"></i> <strong>${this.t('pwa_ios_add_home', 'Agregar a pantalla de inicio')}</strong>.</p>
            </div>
          </div>
          <div class="ios-step">
            <span class="ios-step-num">3</span>
            <div>
              <strong>${this.t('pwa_ios_step3_title', 'Confirma con "Agregar"')}</strong>
              <p>${this.t('pwa_ios_step3_desc', 'El ícono "Intercambio" aparecerá junto a tus demás apps.')}</p>
            </div>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="gotItIosGuide" style="margin-top:1rem;">
          ${this.t('pwa_got_it', 'Entendido')}
        </button>
      </div>
    `;
    modal.classList.remove('hidden');
    const close = () => modal.classList.add('hidden');
    document.getElementById('closeIosGuide')?.addEventListener('click', close);
    document.getElementById('gotItIosGuide')?.addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  },

  refreshTranslations() {
    const banner = document.getElementById('pwaInstallBanner');
    if (banner && !banner.classList.contains('hidden') && banner.dataset.mode) {
      this.renderInstallBanner(banner.dataset.mode);
    }
    this.updateOfflineBanner();
  },

  setupConnectivityHandling() {
    window.addEventListener('online', () => {
      this.isOffline = false;
      this.updateOfflineBanner();
      window.dispatchEvent(new CustomEvent('pwa:online'));
    });
    window.addEventListener('offline', () => {
      this.isOffline = true;
      this.updateOfflineBanner();
      window.dispatchEvent(new CustomEvent('pwa:offline'));
    });
    window.addEventListener('storage:connectivity', (e) => {
      this.isOffline = Boolean(e.detail?.offline);
      this.updateOfflineBanner(e.detail?.timestamp);
    });
    this.updateOfflineBanner();
  },

  updateOfflineBanner(timestamp) {
    const banner = document.getElementById('offlineBanner');
    if (!banner) return;
    if (!this.isOffline) {
      banner.classList.add('hidden');
      document.body.classList.remove('is-offline');
      return;
    }
    document.body.classList.add('is-offline');
    const label = this.t('offline_banner_text', 'Modo sin conexión — mostrando última lista sincronizada (solo lectura)');
    const timeStr = timestamp ? ` · ${new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
    banner.innerHTML = `<i class="fas fa-plug-circle-xmark"></i> <span>${label}${timeStr}</span>`;
    banner.classList.remove('hidden');
  },

  syncThemeColor(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'light' ? '#faf7f2' : '#0b1411');
    }
  }
};

document.addEventListener('DOMContentLoaded', () => PWA.init());
