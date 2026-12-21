// ==================== FIREBASE STORAGE + OFFLINE SNAPSHOTS ====================
// Atomic operations per path — no full-file overwrites.
// Stores sanitized read-only snapshots in localStorage so installed PWAs work offline.

const FIREBASE_CONFIG = (typeof window !== 'undefined' && window.FIREBASE_CONFIG_OVERRIDE) || {
  apiKey: "AIzaSyC94_jxcbZCPxNayFitDZWwKTY6TCRC5dQ",
  authDomain: "familiexchange.firebaseapp.com",
  databaseURL: "https://familiexchange-default-rtdb.firebaseio.com",
  projectId: "familiexchange"
};

const SNAPSHOT_STORAGE_KEY = 'intercambio_offline_snapshot_v3';
const ACTIVE_MEMBER_SESSION_KEY = 'intercambio_member_session_v3';

const CloudStorage = {
  dbUrl: FIREBASE_CONFIG.databaseURL,
  ready: true,
  isOffline: false,
  lastSync: null,

  init() {},

  isConfigured() {
    return true;
  },

  _genGiftId() {
    return 'bg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  },

  _v() {
    return typeof DataValidator !== 'undefined' ? DataValidator : null;
  },

  // Prevent REST path traversal or malformed keys
  _safeId(id) {
    const v = this._v();
    return v ? v.sanitizeId(id, 48) : String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  },

  _sanitizeMemberObj(m) {
    if (!m || typeof m !== 'object') return null;
    const v = this._v();
    const id = this._safeId(m.id);
    if (!id) return null;
    const out = {
      id,
      name: v ? v.sanitizeText(m.name, { maxLen: 40 }) : String(m.name || '').trim().slice(0, 40),
      email: v
        ? v.sanitizeText(m.email, { maxLen: 120 }).toLowerCase()
        : String(m.email || '').trim().toLowerCase().slice(0, 120)
    };
    if (m.avatar) {
      out.avatar = v ? v.sanitizeAvatar(m.avatar) : String(m.avatar);
    }
    if (typeof m.password === 'string' && m.password.trim()) {
      out.password = m.password.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 64);
    }
    return out;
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
    const v = this._v();
    return this._toArray(families)
      .map((f) => {
        if (!f || typeof f !== 'object') return null;
        const fid = this._safeId(f.id);
        if (!fid) return null;
        return {
          id: fid,
          name: v ? v.sanitizeText(f.name, { maxLen: 50 }) : String(f.name || '').trim().slice(0, 50),
          members: this._toArray(f.members || {})
            .map((m) => this._sanitizeMemberObj(m))
            .filter(Boolean)
        };
      })
      .filter(Boolean);
  },

  _normalizeClaimsForYear(yearObj) {
    if (!yearObj || typeof yearObj !== 'object') return {};
    const v = this._v();
    const out = {};
    for (const rawGiftId in yearObj) {
      const giftId = this._safeId(rawGiftId);
      if (!giftId) continue;
      if (v) {
        const cleanClaim = v.sanitizeBirthdayClaim(yearObj[rawGiftId]);
        if (cleanClaim) out[giftId] = cleanClaim;
      } else {
        const claim = yearObj[rawGiftId];
        if (!claim || typeof claim !== 'object') continue;
        out[giftId] = {
          mode: claim.mode === 'pool' ? 'pool' : 'single',
          status: claim.status === 'purchased' ? 'purchased' : 'reserved',
          contributors: this._toArray(claim.contributors || {})
        };
      }
    }
    return out;
  },

  _normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return {};
    const data = { ...raw };
    const v = this._v();
    if (data.config && typeof data.config === 'object' && v) {
      data.config = {
        maxGifts: v.validateInt(data.config.maxGifts, { min: 1, max: 20 }).value || 5,
        eventName: v.sanitizeText(data.config.eventName, { maxLen: 80 }),
        budget: v.sanitizeText(data.config.budget, { maxLen: 40 }),
        adminPin: /^\d{4,12}$/.test(String(data.config.adminPin || '').trim())
          ? String(data.config.adminPin).trim()
          : String(data.config.adminPin || '').trim().slice(0, 12),
        senderEmail: v.sanitizeText(data.config.senderEmail, { maxLen: 120 }).toLowerCase(),
        emailjsPublicKey: String(data.config.emailjsPublicKey || '').trim().slice(0, 80),
        emailjsServiceId: String(data.config.emailjsServiceId || '').trim().slice(0, 80),
        emailjsTemplateId: String(data.config.emailjsTemplateId || '').trim().slice(0, 80)
      };
    }
    if (data.families) {
      data.families = this._normalizeFamilies(data.families);
    }
    if (data.wishlists && typeof data.wishlists === 'object') {
      const normalizedWishlists = {};
      for (const key in data.wishlists) {
        const safeKey = this._safeId(key);
        if (!safeKey) continue;
        normalizedWishlists[safeKey] = this._toArray(data.wishlists[key])
          .map((item) => (v ? v.coerceGiftItemFromStorage(item) : item))
          .filter(Boolean);
      }
      data.wishlists = normalizedWishlists;
    }
    if (data.sorteoResult) {
      data.sorteoResult = this._toArray(data.sorteoResult)
        .filter((p) => p && p.giverId && p.receiverId)
        .map((p) => ({
          giverId: this._safeId(p.giverId),
          receiverId: this._safeId(p.receiverId)
        }));
    }
    if (data.messages && typeof data.messages === 'object') {
      const normalizedMsgs = {};
      for (const key in data.messages) {
        const safeKey = this._safeId(key);
        if (!safeKey) continue;
        normalizedMsgs[safeKey] = this._toArray(data.messages[key])
          .filter((m) => m && typeof m === 'object' && m.text)
          .map((m) => ({
            text: v ? v.sanitizeText(m.text, { maxLen: 300 }) : String(m.text).slice(0, 300),
            date: typeof m.date === 'string' ? m.date.slice(0, 40) : null,
            ...(m.fromRole === 'santa' || m.fromRole === 'giftee' ? { fromRole: m.fromRole } : {})
          }));
      }
      data.messages = normalizedMsgs;
    }
    if (data.birthdays && typeof data.birthdays === 'object') {
      const normalizedBdays = {};
      const currYear = new Date().getFullYear();
      for (const rawId in data.birthdays) {
        const memberId = this._safeId(rawId);
        const b = data.birthdays[rawId];
        if (!memberId || !b) continue;
        const mNum = Number(b.month);
        const dNum = Number(b.day);
        const yNum = b.year ? Number(b.year) : null;
        if (
          Number.isInteger(mNum) && mNum >= 1 && mNum <= 12 &&
          Number.isInteger(dNum) && dNum >= 1 && dNum <= 31
        ) {
          normalizedBdays[memberId] = {
            month: mNum,
            day: dNum,
            year: yNum && Number.isInteger(yNum) && yNum >= currYear - 120 && yNum <= currYear ? yNum : null,
            updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt.slice(0, 40) : null
          };
        }
      }
      data.birthdays = normalizedBdays;
    }
    if (data.birthdayWishlists && typeof data.birthdayWishlists === 'object') {
      const normalizedBwl = {};
      for (const rawId in data.birthdayWishlists) {
        const memberId = this._safeId(rawId);
        if (!memberId) continue;
        normalizedBwl[memberId] = this._toArray(data.birthdayWishlists[rawId])
          .map((item, idx) =>
            v
              ? v.coerceGiftItemFromStorage(item, `bg_legacy_${idx}`)
              : { ...item, id: item.id || `bg_legacy_${idx}`, allowPool: Boolean(item.allowPool) }
          )
          .filter(Boolean);
      }
      data.birthdayWishlists = normalizedBwl;
    }
    if (data.birthdayQuestions && typeof data.birthdayQuestions === 'object') {
      const normalizedBqa = {};
      for (const rawId in data.birthdayQuestions) {
        const memberId = this._safeId(rawId);
        if (!memberId) continue;
        normalizedBqa[memberId] = this._toArray(data.birthdayQuestions[rawId])
          .filter((q) => q && typeof q === 'object' && q.question)
          .map((q, idx) => ({
            id: this._safeId(q.id) || `bq_${idx}`,
            question: v ? v.sanitizeText(q.question, { maxLen: 240 }) : String(q.question).slice(0, 240),
            answer: v ? v.sanitizeText(q.answer || '', { maxLen: 240 }) : String(q.answer || '').slice(0, 240),
            askedAt: typeof q.askedAt === 'string' ? q.askedAt.slice(0, 40) : null,
            answeredAt: typeof q.answeredAt === 'string' ? q.answeredAt.slice(0, 40) : null
          }));
      }
      data.birthdayQuestions = normalizedBqa;
    }
    if (data.birthdayClaims && typeof data.birthdayClaims === 'object') {
      const normalizedClaims = {};
      for (const memberId in data.birthdayClaims) {
        const byYear = data.birthdayClaims[memberId];
        if (!byYear || typeof byYear !== 'object') continue;
        normalizedClaims[memberId] = {};
        for (const yr in byYear) {
          normalizedClaims[memberId][yr] = this._normalizeClaimsForYear(byYear[yr]);
        }
      }
      data.birthdayClaims = normalizedClaims;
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

  _getActiveSessionMemberId() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ACTIVE_MEMBER_SESSION_KEY) || 'null');
      return parsed?.memberId || null;
    } catch {
      return null;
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

  // Strip sensitive fields (PIN, EmailJS keys, plaintext passwords, and active user's own birthday claims)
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
    // Never cache the active member's own birthday gift reservations/purchases
    const activeId = this._getActiveSessionMemberId();
    if (activeId && copy.birthdayClaims && copy.birthdayClaims[activeId]) {
      delete copy.birthdayClaims[activeId];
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

  // Read entire state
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

  // ATOMIC: Save only config (validated & sanitized)
  async saveConfig(config) {
    if (!this._ensureOnline()) return false;
    const v = this._v();
    let payload = config;
    if (v) {
      const check = v.validateEventConfig(config);
      if (!check.valid) return false;
      payload = check.value;
    }
    try {
      const res = await fetch(`${this.dbUrl}/exchange/config.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return res.ok;
    } catch (e) {
      console.error('Firebase saveConfig error:', e);
      return false;
    }
  },

  // ATOMIC: Save only families array (sanitized)
  async saveFamilies(families) {
    if (!this._ensureOnline() || !Array.isArray(families)) return false;
    const cleanFamilies = this._normalizeFamilies(families);
    try {
      const res = await fetch(`${this.dbUrl}/exchange/families.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanFamilies)
      });
      return res.ok;
    } catch (e) {
      console.error('Firebase saveFamilies error:', e);
      return false;
    }
  },

  // ATOMIC: Save only one member's Christmas wishlist (sanitized)
  async saveWishlist(memberId, items) {
    const safeMemberId = this._safeId(memberId);
    if (!this._ensureOnline() || !safeMemberId || !Array.isArray(items)) return false;
    const v = this._v();
    const cleanItems = items
      .map((item) => {
        if (!v) return item;
        const c = v.coerceGiftItemFromStorage(item);
        if (!c) return null;
        delete c.allowPool;
        return c;
      })
      .filter(Boolean);

    try {
      const res = await fetch(`${this.dbUrl}/exchange/wishlists/${safeMemberId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanItems)
      });
      if (res.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.wishlists = snaps.state.wishlists || {};
          snaps.state.wishlists[safeMemberId] = cleanItems;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res.ok;
    } catch (e) {
      console.error('Firebase saveWishlist error:', e);
      return false;
    }
  },

  // ATOMIC: Save/update a member in a family (sanitized)
  async saveMember(familyId, member) {
    const safeFamilyId = this._safeId(familyId);
    if (!this._ensureOnline() || !safeFamilyId || !member || !member.id) return false;
    const safeMemberId = this._safeId(member.id);
    if (!safeMemberId) return false;
    const v = this._v();

    const patch = { id: safeMemberId };
    if (member.name !== undefined) {
      patch.name = v ? v.sanitizeText(member.name, { maxLen: 40 }) : String(member.name).trim().slice(0, 40);
    }
    if (member.email !== undefined) {
      patch.email = v
        ? v.sanitizeText(member.email, { maxLen: 120 }).toLowerCase()
        : String(member.email).trim().toLowerCase().slice(0, 120);
    }
    if (member.avatar !== undefined) {
      patch.avatar = v ? v.sanitizeAvatar(member.avatar) : String(member.avatar);
    }
    if (member.password !== undefined) {
      patch.password = String(member.password).replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 64);
    }

    try {
      const res = await fetch(`${this.dbUrl}/exchange/families.json`, { cache: 'no-store' });
      if (!res.ok) return false;
      const families = this._normalizeFamilies((await res.json()) || []);

      const targetFamily = families.find((f) => f.id === safeFamilyId);
      if (!targetFamily) return false;

      let existingRecord = null;
      for (const f of families) {
        const foundIdx = f.members.findIndex((m) => m.id === safeMemberId);
        if (foundIdx >= 0) {
          existingRecord = f.members[foundIdx];
          if (f.id !== safeFamilyId) {
            f.members.splice(foundIdx, 1);
          }
          break;
        }
      }

      const idx = targetFamily.members.findIndex((m) => m.id === safeMemberId);
      if (idx >= 0) {
        targetFamily.members[idx] = { ...targetFamily.members[idx], ...patch };
      } else {
        targetFamily.members.push({ ...(existingRecord || {}), ...patch });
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

  async loadFamilies() {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/families.json`, { cache: 'no-store' });
      return this._normalizeFamilies((await res.json()) || []);
    } catch {
      return this._readSnapshots().state?.families || [];
    }
  },

  async setPurchased(receiverId, value) {
    const safeId = this._safeId(receiverId);
    if (!this._ensureOnline() || !safeId) return false;
    const boolOrNull = value === null ? null : Boolean(value);
    try {
      const res = await fetch(`${this.dbUrl}/exchange/purchased/${safeId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(boolOrNull)
      });
      if (res.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.purchased = snaps.state.purchased || {};
          snaps.state.purchased[safeId] = boolOrNull;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res.ok;
    } catch (e) {
      console.error('Firebase setPurchased error:', e);
      return false;
    }
  },

  async sendMessage(targetId, message) {
    const safeTargetId = this._safeId(targetId);
    if (!this._ensureOnline() || !safeTargetId || !message || typeof message !== 'object') return false;
    const v = this._v();
    const cleanText = v
      ? v.sanitizeText(message.text, { maxLen: 290 })
      : String(message.text || '').trim().slice(0, 290);
    if (!cleanText) return false;

    const cleanMsg = {
      text: cleanText,
      date: new Date().toISOString(),
      ...(message.fromRole === 'santa' || message.fromRole === 'giftee' ? { fromRole: message.fromRole } : {})
    };

    try {
      const res = await fetch(`${this.dbUrl}/exchange/messages/${safeTargetId}.json`, { cache: 'no-store' });
      const current = (await res.json()) || [];
      const arr = this._toArray(current);
      arr.push(cleanMsg);
      const res2 = await fetch(`${this.dbUrl}/exchange/messages/${safeTargetId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(arr)
      });
      if (res2.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.messages = snaps.state.messages || {};
          snaps.state.messages[safeTargetId] = arr;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res2.ok;
    } catch (e) {
      console.error('Firebase sendMessage error:', e);
      return false;
    }
  },

  async loadMessages(memberId) {
    const safeId = this._safeId(memberId);
    if (!safeId) return [];
    const v = this._v();
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/messages/${safeId}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const arr = this._toArray(data)
        .filter((m) => m && typeof m === 'object' && m.text)
        .map((m) => ({
          text: v ? v.sanitizeText(m.text, { maxLen: 300 }) : String(m.text).slice(0, 300),
          date: typeof m.date === 'string' ? m.date.slice(0, 40) : null,
          ...(m.fromRole === 'santa' || m.fromRole === 'giftee' ? { fromRole: m.fromRole } : {})
        }));
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.messages = snaps.state.messages || {};
        snaps.state.messages[safeId] = arr;
        this._writeSnapshot('state', snaps.state);
      }
      return arr;
    } catch {
      const cached = this._readSnapshots().state?.messages?.[safeId];
      return this._toArray(cached);
    }
  },

  async requestExtra(memberId) {
    const safeId = this._safeId(memberId);
    if (!this._ensureOnline() || !safeId) return false;
    try {
      const res = await fetch(`${this.dbUrl}/exchange/extraRequests/${safeId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(true)
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async approveExtra(memberId, count) {
    const safeId = this._safeId(memberId);
    const numCount = Number(count);
    if (!this._ensureOnline() || !safeId || !Number.isInteger(numCount) || numCount < 0 || numCount > 20) {
      return false;
    }
    try {
      const res = await fetch(`${this.dbUrl}/exchange/extraAllowed/${safeId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(numCount)
      });
      await fetch(`${this.dbUrl}/exchange/extraRequests/${safeId}.json`, { method: 'DELETE' });
      return res.ok;
    } catch {
      return false;
    }
  },

  async loadPurchased(receiverId) {
    const safeId = this._safeId(receiverId);
    if (!safeId) return false;
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/purchased/${safeId}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const val = Boolean(await res.json());
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.purchased = snaps.state.purchased || {};
        snaps.state.purchased[safeId] = val;
        this._writeSnapshot('state', snaps.state);
      }
      return val;
    } catch {
      return Boolean(this._readSnapshots().state?.purchased?.[safeId]);
    }
  },

  async loadExtraRequests() {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/extraRequests.json`, { cache: 'no-store' });
      return (await res.json()) || {};
    } catch {
      return this._readSnapshots().state?.extraRequests || {};
    }
  },

  async loadExtraAllowed(memberId) {
    const safeId = this._safeId(memberId);
    if (!safeId) return 0;
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/extraAllowed/${safeId}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const val = Math.max(0, Math.min(20, Number(await res.json()) || 0));
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.extraAllowed = snaps.state.extraAllowed || {};
        snaps.state.extraAllowed[safeId] = val;
        this._writeSnapshot('state', snaps.state);
      }
      return val;
    } catch {
      return Number(this._readSnapshots().state?.extraAllowed?.[safeId]) || 0;
    }
  },

  // ==================== BIRTHDAYS (1:1 STRICT BY MEMBER ID) ====================
  async saveBirthday(memberId, bdayObj) {
    const safeId = this._safeId(memberId);
    if (!this._ensureOnline() || !safeId) return false;
    try {
      if (!bdayObj) {
        const res = await fetch(`${this.dbUrl}/exchange/birthdays/${safeId}.json`, { method: 'DELETE' });
        if (res.ok) {
          const snaps = this._readSnapshots();
          if (snaps.state?.birthdays) {
            delete snaps.state.birthdays[safeId];
            this._writeSnapshot('state', snaps.state);
          }
        }
        return res.ok;
      }
      const mNum = Number(bdayObj.month);
      const dNum = Number(bdayObj.day);
      const yNum = bdayObj.year !== null && bdayObj.year !== '' && bdayObj.year !== undefined ? Number(bdayObj.year) : null;
      const currYear = new Date().getFullYear();
      if (
        !Number.isInteger(mNum) || mNum < 1 || mNum > 12 ||
        !Number.isInteger(dNum) || dNum < 1 || dNum > 31 ||
        (yNum !== null && (!Number.isInteger(yNum) || yNum < currYear - 120 || yNum > currYear))
      ) {
        return false;
      }

      const payload = {
        month: mNum,
        day: dNum,
        year: yNum,
        updatedAt: new Date().toISOString()
      };
      const res = await fetch(`${this.dbUrl}/exchange/birthdays/${safeId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.birthdays = snaps.state.birthdays || {};
          snaps.state.birthdays[safeId] = payload;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res.ok;
    } catch (e) {
      console.error('Firebase saveBirthday error:', e);
      return false;
    }
  },

  async loadBirthdays() {
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/birthdays.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = (await res.json()) || {};
      const out = {};
      for (const id in raw) {
        if (raw[id]?.month && raw[id]?.day) {
          out[id] = {
            month: Number(raw[id].month),
            day: Number(raw[id].day),
            year: raw[id].year ? Number(raw[id].year) : null,
            updatedAt: raw[id].updatedAt || null
          };
        }
      }
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.birthdays = out;
        this._writeSnapshot('state', snaps.state);
      }
      return out;
    } catch {
      return this._readSnapshots().state?.birthdays || {};
    }
  },

  // ATOMIC: Independent Birthday Wishlist (sanitized)
  async saveBirthdayWishlist(memberId, items) {
    const safeId = this._safeId(memberId);
    if (!this._ensureOnline() || !safeId || !Array.isArray(items)) return false;
    const v = this._v();
    try {
      const normalized = (items || [])
        .map((item) =>
          v
            ? v.coerceGiftItemFromStorage(item, this._genGiftId())
            : {
                id: item.id || this._genGiftId(),
                title: String(item.title || '').trim().slice(0, 100),
                description: String(item.description || '').trim().slice(0, 140),
                link: item.link || '',
                imageUrl: item.imageUrl || '',
                notes: String(item.notes || '').trim().slice(0, 220),
                allowPool: Boolean(item.allowPool)
              }
        )
        .filter(Boolean);
      const res = await fetch(`${this.dbUrl}/exchange/birthdayWishlists/${safeId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(normalized)
      });
      if (res.ok) {
        const snaps = this._readSnapshots();
        if (snaps.state) {
          snaps.state.birthdayWishlists = snaps.state.birthdayWishlists || {};
          snaps.state.birthdayWishlists[safeId] = normalized;
          this._writeSnapshot('state', snaps.state);
        }
      }
      return res.ok ? normalized : false;
    } catch (e) {
      console.error('Firebase saveBirthdayWishlist error:', e);
      return false;
    }
  },

  async loadBirthdayWishlist(memberId) {
    const safeId = this._safeId(memberId);
    if (!safeId) return [];
    const v = this._v();
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/birthdayWishlists/${safeId}.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arr = this._toArray(await res.json())
        .map((item, idx) =>
          v
            ? v.coerceGiftItemFromStorage(item, `bg_legacy_${idx}`)
            : { ...item, id: item.id || `bg_legacy_${idx}`, allowPool: Boolean(item.allowPool) }
        )
        .filter(Boolean);
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.birthdayWishlists = snaps.state.birthdayWishlists || {};
        snaps.state.birthdayWishlists[safeId] = arr;
        this._writeSnapshot('state', snaps.state);
      }
      return arr;
    } catch {
      return this._toArray(this._readSnapshots().state?.birthdayWishlists?.[safeId]);
    }
  },

  // ATOMIC: Birthday Gift Claims & Cooperachas (strictly blocked when target === viewer)
  async loadBirthdayClaims(targetMemberId, cycleYear, viewerMemberId = null) {
    const safeTarget = this._safeId(targetMemberId);
    const safeViewer = viewerMemberId ? this._safeId(viewerMemberId) : null;
    const yrNum = Number(cycleYear);
    if (!safeTarget || !Number.isInteger(yrNum) || yrNum < 2020 || yrNum > 2100) return {};
    if (safeViewer && safeTarget === safeViewer) {
      return {};
    }
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/birthdayClaims/${safeTarget}/${yrNum}.json`, {
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const normalized = this._normalizeClaimsForYear(await res.json());
      const snaps = this._readSnapshots();
      if (snaps.state && safeTarget !== this._getActiveSessionMemberId()) {
        snaps.state.birthdayClaims = snaps.state.birthdayClaims || {};
        snaps.state.birthdayClaims[safeTarget] = snaps.state.birthdayClaims[safeTarget] || {};
        snaps.state.birthdayClaims[safeTarget][yrNum] = normalized;
        this._writeSnapshot('state', snaps.state);
      }
      return normalized;
    } catch {
      if (safeViewer && safeTarget === safeViewer) return {};
      return this._readSnapshots().state?.birthdayClaims?.[safeTarget]?.[yrNum] || {};
    }
  },

  async saveBirthdayClaim(targetMemberId, cycleYear, giftId, claimData) {
    const safeTarget = this._safeId(targetMemberId);
    const safeGiftId = this._safeId(giftId);
    const yrNum = Number(cycleYear);
    if (!this._ensureOnline() || !safeTarget || !safeGiftId || !Number.isInteger(yrNum) || yrNum < 2020 || yrNum > 2100) {
      return false;
    }
    const v = this._v();
    try {
      const pathUrl = `${this.dbUrl}/exchange/birthdayClaims/${safeTarget}/${yrNum}/${safeGiftId}.json`;
      const sanitizedClaim = claimData && v ? v.sanitizeBirthdayClaim(claimData) : claimData;
      if (!sanitizedClaim || !Array.isArray(sanitizedClaim.contributors) || !sanitizedClaim.contributors.length) {
        const res = await fetch(pathUrl, { method: 'DELETE' });
        return res.ok;
      }
      const res = await fetch(pathUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedClaim)
      });
      return res.ok;
    } catch (e) {
      console.error('Firebase saveBirthdayClaim error:', e);
      return false;
    }
  },

  // ATOMIC: Anonymous Birthday Q&A (sanitized)
  async loadBirthdayQuestions(targetMemberId) {
    const safeId = this._safeId(targetMemberId);
    if (!safeId) return [];
    const v = this._v();
    try {
      if (!this._ensureOnline()) throw new Error('Offline');
      const res = await fetch(`${this.dbUrl}/exchange/birthdayQuestions/${safeId}.json`, {
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arr = this._toArray(await res.json())
        .filter((q) => q && typeof q === 'object' && q.question)
        .map((q, idx) => ({
          id: this._safeId(q.id) || `bq_${idx}`,
          question: v ? v.sanitizeText(q.question, { maxLen: 240 }) : String(q.question).slice(0, 240),
          answer: v ? v.sanitizeText(q.answer || '', { maxLen: 240 }) : String(q.answer || '').slice(0, 240),
          askedAt: typeof q.askedAt === 'string' ? q.askedAt.slice(0, 40) : null,
          answeredAt: typeof q.answeredAt === 'string' ? q.answeredAt.slice(0, 40) : null
        }));
      const snaps = this._readSnapshots();
      if (snaps.state) {
        snaps.state.birthdayQuestions = snaps.state.birthdayQuestions || {};
        snaps.state.birthdayQuestions[safeId] = arr;
        this._writeSnapshot('state', snaps.state);
      }
      return arr;
    } catch {
      return this._toArray(this._readSnapshots().state?.birthdayQuestions?.[safeId]);
    }
  },

  async askBirthdayQuestion(targetMemberId, questionText) {
    const safeId = this._safeId(targetMemberId);
    const v = this._v();
    const cleanQ = v
      ? v.sanitizeText(questionText, { maxLen: 220 })
      : String(questionText || '').trim().slice(0, 220);
    if (!this._ensureOnline() || !safeId || !cleanQ) return false;
    try {
      const current = await this.loadBirthdayQuestions(safeId);
      const item = {
        id: 'bq_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        question: cleanQ,
        answer: '',
        askedAt: new Date().toISOString(),
        answeredAt: null
      };
      current.push(item);
      const res = await fetch(`${this.dbUrl}/exchange/birthdayQuestions/${safeId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(current)
      });
      return res.ok ? current : false;
    } catch (e) {
      console.error('Firebase askBirthdayQuestion error:', e);
      return false;
    }
  },

  async answerBirthdayQuestion(memberId, questionId, answerText) {
    const safeMemberId = this._safeId(memberId);
    const safeQId = this._safeId(questionId);
    if (!this._ensureOnline() || !safeMemberId || !safeQId) return false;
    const v = this._v();
    const cleanAns = v
      ? v.sanitizeText(answerText || '', { maxLen: 220 })
      : String(answerText || '').trim().slice(0, 220);
    try {
      const current = await this.loadBirthdayQuestions(safeMemberId);
      const q = current.find((x) => x.id === safeQId);
      if (!q) return false;
      q.answer = cleanAns;
      q.answeredAt = cleanAns ? new Date().toISOString() : null;
      const res = await fetch(`${this.dbUrl}/exchange/birthdayQuestions/${safeMemberId}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(current)
      });
      return res.ok ? current : false;
    } catch (e) {
      console.error('Firebase answerBirthdayQuestion error:', e);
      return false;
    }
  },

  // ==================== SAFE DUPLICATE MERGE & PROFILE CLEANUP ====================
  async mergeMembers(keepId, duplicateId, options = { allowRemapDraw: false }) {
    if (!this._ensureOnline() || !keepId || !duplicateId || keepId === duplicateId) {
      return { ok: false, reason: 'invalid' };
    }
    try {
      const data = await this.load();
      if (!data || data._offline || !Array.isArray(data.families)) {
        return { ok: false, reason: 'offline' };
      }

      let keepMember = null;
      let keepFamily = null;
      let dupMember = null;
      let dupFamily = null;

      for (const f of data.families) {
        for (const m of f.members || []) {
          if (m.id === keepId) {
            keepMember = m;
            keepFamily = f;
          } else if (m.id === duplicateId) {
            dupMember = m;
            dupFamily = f;
          }
        }
      }

      if (!keepMember || !dupMember) {
        return { ok: false, reason: 'not_found' };
      }

      // Check active Secret Santa draw involvement
      const activeDraw = Array.isArray(data.sorteoResult) ? data.sorteoResult : null;
      const dupInDraw = activeDraw
        ? activeDraw.some((p) => p.giverId === duplicateId || p.receiverId === duplicateId)
        : false;

      if (dupInDraw && !options.allowRemapDraw) {
        return { ok: false, reason: 'in_active_draw' };
      }

      // If admin explicitly merges during active draw, verify remapping doesn't cause self-match
      if (dupInDraw && options.allowRemapDraw) {
        const remapped = activeDraw.map((p) => ({
          giverId: p.giverId === duplicateId ? keepId : p.giverId,
          receiverId: p.receiverId === duplicateId ? keepId : p.receiverId
        }));
        // Deduplicate identical giver rows or check self-gift
        if (remapped.some((p) => p.giverId === p.receiverId)) {
          return { ok: false, reason: 'draw_self_conflict' };
        }
        await this.saveSorteo(remapped, data.sorteoDate || new Date().toISOString());
      }

      // 1. Enrich keepMember with any missing fields from dupMember
      if (!keepMember.email && dupMember.email) keepMember.email = dupMember.email;
      if (!keepMember.password && dupMember.password) keepMember.password = dupMember.password;
      if (!keepMember.avatar && dupMember.avatar) keepMember.avatar = dupMember.avatar;

      // 2. Remove duplicate from its family
      dupFamily.members = (dupFamily.members || []).filter((m) => m.id !== duplicateId);
      const savedFamilies = await this.saveFamilies(data.families);
      if (!savedFamilies) return { ok: false, reason: 'save_failed' };

      // 3. Merge Christmas wishlists
      const keepWl = data.wishlists?.[keepId] || [];
      const dupWl = data.wishlists?.[duplicateId] || [];
      if (dupWl.length) {
        const existingTitles = new Set(keepWl.map((w) => (w.title || '').trim().toLowerCase()));
        for (const w of dupWl) {
          if (w.title && !existingTitles.has(w.title.trim().toLowerCase())) {
            keepWl.push(w);
          }
        }
        await this.saveWishlist(keepId, keepWl);
      }

      // 4. Merge single birthday if keepId didn't have one
      if (!data.birthdays?.[keepId] && data.birthdays?.[duplicateId]) {
        await this.saveBirthday(keepId, data.birthdays[duplicateId]);
      }

      // 5. Merge birthday wishlists
      const keepBwl = data.birthdayWishlists?.[keepId] || [];
      const dupBwl = data.birthdayWishlists?.[duplicateId] || [];
      if (dupBwl.length) {
        const existingBdayTitles = new Set(keepBwl.map((w) => (w.title || '').trim().toLowerCase()));
        for (const w of dupBwl) {
          if (w.title && !existingBdayTitles.has(w.title.trim().toLowerCase())) {
            keepBwl.push(w);
          }
        }
        await this.saveBirthdayWishlist(keepId, keepBwl);
      }

      // 6. Clean up duplicate's orphaned nodes
      await Promise.allSettled([
        fetch(`${this.dbUrl}/exchange/wishlists/${duplicateId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/birthdays/${duplicateId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/birthdayWishlists/${duplicateId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/birthdayQuestions/${duplicateId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/extraRequests/${duplicateId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/extraAllowed/${duplicateId}.json`, { method: 'DELETE' })
      ]);

      return { ok: true, keepFamilyId: keepFamily.id };
    } catch (e) {
      console.error('Firebase mergeMembers error:', e);
      return { ok: false, reason: 'exception' };
    }
  },

  async deleteDuplicateProfile(memberId, sorteoResult = null) {
    if (!this._ensureOnline() || !memberId) return { ok: false, reason: 'offline' };
    if (
      Array.isArray(sorteoResult) &&
      sorteoResult.some((p) => p.giverId === memberId || p.receiverId === memberId)
    ) {
      return { ok: false, reason: 'in_active_draw' };
    }
    try {
      const families = await this.loadFamilies();
      let found = false;
      for (const f of families) {
        const before = (f.members || []).length;
        f.members = (f.members || []).filter((m) => m.id !== memberId);
        if (f.members.length !== before) found = true;
      }
      if (!found) return { ok: false, reason: 'not_found' };
      const ok = await this.saveFamilies(families);
      if (!ok) return { ok: false, reason: 'save_failed' };

      await Promise.allSettled([
        fetch(`${this.dbUrl}/exchange/wishlists/${memberId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/birthdays/${memberId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/birthdayWishlists/${memberId}.json`, { method: 'DELETE' }),
        fetch(`${this.dbUrl}/exchange/birthdayQuestions/${memberId}.json`, { method: 'DELETE' })
      ]);
      return { ok: true };
    } catch {
      return { ok: false, reason: 'exception' };
    }
  }
};
