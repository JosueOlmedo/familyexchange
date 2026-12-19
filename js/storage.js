// ==================== FIREBASE STORAGE + OFFLINE SNAPSHOTS ====================
// Atomic operations per path — no full-file overwrites.
// Stores read-only snapshots in localStorage so installed PWAs work offline in stores.

const FIREBASE_CONFIG = (typeof window !== 'undefined' && window.FIREBASE_CONFIG_OVERRIDE) || {
  apiKey: "AIzaSyC94_jxcbZCPxNayFitDZWwKTY6TCRC5dQ",
  authDomain: "familiexchange.firebaseapp.com",
  databaseURL: "https://familiexchange-default-rtdb.firebaseio.com",
  projectId: "familiexchange"
};

const SNAPSHOT_STORAGE_KEY = 'intercambio_offline_snapshot_v3';

const CloudStorage = {
  dbUrl: FIREBASE_CONFIG.databaseURL,
  ready: true,
  isOffline: false,
  lastSync: null,

  init() {
    // Firebase URL is pre-configured
  },

  isConfigured() {
    return true;
  },

  // Convert Firebase object {0:{...},1:{...}} to array [{...},{...}]
  _toArray(obj) {
    if (Array.isArray(obj)) return obj.filter(Boolean);
    if (!obj || typeof obj !== 'object') return [];
    return Object.keys(obj)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => obj[k])
      .filter(Boolean);
  },

  _normalizeFamilies(families) {
    return this._toArray(families).map((f) => ({
      ...f,
      members: this._toArray(f.members || {})
    }));
  },

  _normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return {};
    const data = { ...raw };
    if (data.families) {
      data.families = this._normalizeFamilies(data.families);
    }
    if (data.wishlists && typeof data.wishlists === 'object') {
      const normalizedWishlists = {};
      for (const key in data.wishlists) {
        normalizedWishlists[key] = this._toArray(data.wishlists[key]);
      }
      data.wishlists = normalizedWishlists;
    }
    if (data.sorteoResult) {
      data.sorteoResult = this._toArray(data.sorteoResult);
    }
    if (data.messages && typeof data.messages === 'object') {
      const normalizedMsgs = {};
      for (const key in data.messages) {
        normalizedMsgs[key] = this._toArray(data.messages[key]);
      }
      data.messages = normalizedMsgs;
    }
    return data;
  },

  _readSnapshots() {
    try {
      return JSON.parse(localStorage.getItem(SNAPSHOT_STORAGE_KEY) || '{}') || {};
    } catch {
      return {};
    }
  },

  _writeSnapshot(section, value) {
    try {
      const all = this._readSnapshots();
      all[section] = section === 'state' ? this._sanitizeStateForCache(value) : value;
      all._timestamp = new Date().toISOString();
      this.lastSync = all._timestamp;
      localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(all));
    } catch (e) {
      console.warn('Snapshot cache skipped:', e);
    }
  },

  // Strip sensitive fields (PIN, EmailJS keys, plaintext passwords) before persisting to localStorage
  _sanitizeStateForCache(state) {
    if (!state || typeof state !== 'object') return state;
    const copy = JSON.parse(JSON.stringify(state));
    if (copy.config && typeof copy.config === 'object') {
      delete copy.config.adminPin;
      delete copy.config.emailjsPublicKey;
      delete copy.config.emailjsServiceId;
      delete copy.config.emailjsTemplateId;
      delete copy.config.senderEmail;
    }
    if (Array.isArray(copy.families)) {
      copy.families = copy.families.map((f) => ({
        ...f,
        members: (f.members || []).map((m) => {
          const safeMember = { ...m };
          if (safeMember.password) {
            safeMember.password = '__PROTECTED__';
          }
          return safeMember;
        })
      }));
    }
    return copy;
  },

  _emitConnectivity(offline) {
    const snaps = this._readSnapshots();
    this.isOffline = offline;
    this.lastSync = snaps._timestamp || this.lastSync;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('storage:connectivity', {
          detail: { offline, timestamp: this.lastSync }
        })
      );
    }
  },

  _ensureOnline() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this._emitConnectivity(true);
      return false;
    }
    return true;
  },

  // Read entire state (converts Firebase objects back to arrays, falls back to offline snapshot)
  async load() {
    try {
      if (!this._ensureOnline()) throw new Error('Navigator offline');
      const res = await fetch(`${this.dbUrl}/exchange.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = (await res.json()) || {};
      const data = this._normalizeState(raw);
      this._writeSnapshot('state', data);
      this._emitConnectivity(false);
      return data;
    } catch (e) {
      console.warn('Firebase load fallback to cache:', e);
      const snaps = this._readSnapshots();
      if (snaps.state) {
        this._emitConnectivity(true);
        return { ...snaps.state, _offline: true };
      }
      return null;
    }
  },

  // Write entire state (admin full sync)
  async save(data) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (res.ok) this._emitConnectivity(false);
      return res.ok;
    } catch (e) {
      console.error('Firebase save error:', e);
      return false;
    }
  },

  // ATOMIC: Save only config
  async saveConfig(config) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/config.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      return res.ok;
    } catch (e) {
      console.error('Firebase saveConfig error:', e);
      return false;
    }
  },

  // ATOMIC: Save only families array
  async saveFamilies(families) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/families.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(families)
      });
      return res.ok;
    } catch (e) {
      console.error('Firebase saveFamilies error:', e);
      return false;
    }
  },

  // ATOMIC: Save only one member's wishlist
  async saveWishlist(memberId, items) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/wishlists/${memberId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(items)
      });
      if (res.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.wishlists = snaps.state.wishlists || {};
          snaps.state.wishlists[memberId] = items;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res.ok;
    } catch (e) {
      console.error('Firebase saveWishlist error:', e);
      return false;
    }
  },

  // ATOMIC: Save/update a member in a family (normalized read-modify-write on families)
  async saveMember(familyId, member) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/families.json`, { cache: 'no-store' });
      if (!res.ok) return false;
      const families = this._normalizeFamilies((await res.json()) || []);

      const family = families.find((f) => f.id === familyId);
      if (!family) return false;

      const idx = family.members.findIndex((m) => m.id === member.id);
      if (idx >= 0) {
        family.members[idx] = { ...family.members[idx], ...member };
      } else {
        family.members.push(member);
      }

      return await this.saveFamilies(families);
    } catch (e) {
      console.error('Firebase saveMember error:', e);
      return false;
    }
  },

  // ATOMIC: Save sorteo result + date
  async saveSorteo(result, date) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/sorteoResult.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(result)
      });
      const res2 = await fetch(`${this.dbUrl}/exchange/sorteoDate.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(date)
      });
      return res.ok && res2.ok;
    } catch (e) {
      console.error('Firebase saveSorteo error:', e);
      return false;
    }
  },

  // ATOMIC: Clear sorteo
  async clearSorteo() {
    if (!this._ensureOnline()) return false;
    try {
      await fetch(`${this.dbUrl}/exchange/sorteoResult.json`, { method: 'DELETE' });
      await fetch(`${this.dbUrl}/exchange/sorteoDate.json`, { method: 'DELETE' });
      return true;
    } catch (e) {
      console.error('Firebase clearSorteo error:', e);
      return false;
    }
  },

  // Read only wishlists
  async loadWishlists() {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/wishlists.json`, { cache: 'no-store' });
      const raw = (await res.json()) || {};
      const out = {};
      for (const k in raw) out[k] = this._toArray(raw[k]);
      return out;
    } catch {
      return this._readSnapshots().state?.wishlists || {};
    }
  },

  // Read only families
  async loadFamilies() {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/families.json`, { cache: 'no-store' });
      return this._normalizeFamilies((await res.json()) || []);
    } catch {
      return this._readSnapshots().state?.families || [];
    }
  },

  // ATOMIC: Mark gift as purchased for a receiver
  async setPurchased(receiverId, value) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/purchased/${receiverId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value)
      });
      if (res.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.purchased = snaps.state.purchased || {};
          snaps.state.purchased[receiverId] = value;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res.ok;
    } catch (e) {
      console.error('Firebase setPurchased error:', e);
      return false;
    }
  },

  // ATOMIC: Send anonymous message to target member
  async sendMessage(targetId, message) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/messages/${targetId}.json`, { cache: 'no-store' });
      const current = (await res.json()) || [];
      const arr = this._toArray(current);
      arr.push(message);
      const res2 = await fetch(`${this.dbUrl}/exchange/messages/${targetId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(arr)
      });
      if (res2.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.messages = snaps.state.messages || {};
          snaps.state.messages[targetId] = arr;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res2.ok;
    } catch (e) {
      console.error('Firebase sendMessage error:', e);
      return false;
    }
  },

  // ATOMIC: Load messages for a member (with offline fallback)
  async loadMessages(memberId) {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/messages/${memberId}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const arr = this._toArray(data);
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.messages = snaps.state.messages || {};
        snaps.state.messages[memberId] = arr;
        this._writeSnapshot('state', snaps.state);
      }
      return arr;
    } catch {
      const cached = this._readSnapshots().state?.messages?.[memberId];
      return this._toArray(cached);
    }
  },

  // ATOMIC: Request extra gift slot
  async requestExtra(memberId) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/extraRequests/${memberId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(true)
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  // ATOMIC: Approve extra gift slots (admin)
  async approveExtra(memberId, count) {
    if (!this._ensureOnline()) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/extraAllowed/${memberId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(count)
      });
      await fetch(`${this.dbUrl}/exchange/extraRequests/${memberId}.json`, { method: 'DELETE' });
      return res.ok;
    } catch {
      return false;
    }
  },

  // Load purchased status for a receiver
  async loadPurchased(receiverId) {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/purchased/${receiverId}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const val = Boolean(await res.json());
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.purchased = snaps.state.purchased || {};
        snaps.state.purchased[receiverId] = val;
        this._writeSnapshot('state', snaps.state);
      }
      return val;
    } catch {
      return Boolean(this._readSnapshots().state?.purchased?.[receiverId]);
    }
  },

  // Load all extra requests (admin)
  async loadExtraRequests() {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/extraRequests.json`, { cache: 'no-store' });
      return (await res.json()) || {};
    } catch {
      return this._readSnapshots().state?.extraRequests || {};
    }
  },

  // Load extra allowed for a member
  async loadExtraAllowed(memberId) {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/extraAllowed/${memberId}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const val = Number(await res.json()) || 0;
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.extraAllowed = snaps.state.extraAllowed || {};
        snaps.state.extraAllowed[memberId] = val;
        this._writeSnapshot('state', snaps.state);
      }
      return val;
    } catch {
      return Number(this._readSnapshots().state?.extraAllowed?.[memberId]) || 0;
    }
  }
};
