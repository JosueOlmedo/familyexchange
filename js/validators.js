// ==================== DATA TYPE VALIDATION & SANITIZATION ENGINE ====================
// Enforces strict runtime types, length bounds, character whitelists, HTML/attribute
// escaping, and safe http/https URL protocols across UI forms and Firebase RTDB payloads.

const ALLOWED_AVATARS = ['🎅', '🤶', '🧑‍🎄', '⛄', '🦌', '🎄', '🐧', '🎁', '⭐', '🔔', '❄️', '🍪', '🎂', '👤'];

const DataValidator = {
  // Safe HTML & attribute escaping (escapes &, <, >, ", ', `)
  escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;');
  },

  // Strip ASCII control chars, invisible bidi/zero-width spoofing chars (preserving \u200D ZWJ for emojis), and HTML tags
  sanitizeText(value, { maxLen = 200, multiline = false, stripAngles = true } = {}) {
    if (value === null || value === undefined) return '';
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    let str = String(value);

    // Remove control characters (keep \n only if multiline)
    str = multiline
      ? str.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
      : str.replace(/[\u0000-\u001F\u007F]/g, ' ');

    // Remove invisible spoofing characters (keep \u200D Zero-Width Joiner for composite emojis like 🧑‍🎄)
    str = str.replace(/[\u200B\u200C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');

    // Strip HTML tags / angle brackets to prevent stored XSS
    if (stripAngles) {
      str = str.replace(/<[^>]*>/g, '').replace(/[<>]/g, '');
    }

    if (multiline) {
      str = str
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    } else {
      str = str.replace(/\s+/g, ' ').trim();
    }

    if (str.length > maxLen) {
      str = str.slice(0, maxLen).trim();
    }
    return str;
  },

  sanitizeId(value, maxLen = 48) {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value).replace(/[^A-Za-z0-9_-]/g, '').slice(0, maxLen);
  },

  sanitizeAvatar(value, fallback = '🎅') {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim();
    return ALLOWED_AVATARS.includes(trimmed) ? trimmed : fallback;
  },

  // Strictly coerce integer within [min, max]
  validateInt(value, { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = {}) {
    if (value === '' || value === null || value === undefined || typeof value === 'boolean') {
      return { valid: false, value: null };
    }
    const str = String(value).trim();
    if (!/^-?\d+$/.test(str)) {
      return { valid: false, value: null };
    }
    const num = Number(str);
    if (!Number.isSafeInteger(num) || num < min || num > max) {
      return { valid: false, value: null };
    }
    return { valid: true, value: num };
  },

  // Person name: 2..40 chars, Unicode letters + spaces/hyphens/apostrophes/periods (no digits-only or code symbols)
  validatePersonName(raw) {
    const clean = this.sanitizeText(raw, { maxLen: 40, multiline: false, stripAngles: true });
    if (clean.length < 2 || clean.length > 40) {
      return { valid: false, value: clean, errorKey: 'val_err_name' };
    }
    // Must contain at least 2 Unicode letters and only safe name characters
    const lettersCount = (clean.match(/\p{L}/gu) || []).length;
    const validChars = /^[\p{L}\p{M}\s.'-]+$/u.test(clean);
    if (lettersCount < 2 || !validChars) {
      return { valid: false, value: clean, errorKey: 'val_err_name' };
    }
    return { valid: true, value: clean };
  },

  // Family / Group name: 2..50 chars, letters/numbers/spaces/basic punctuation
  validateFamilyName(raw) {
    const clean = this.sanitizeText(raw, { maxLen: 50, multiline: false, stripAngles: true });
    if (clean.length < 2 || clean.length > 50) {
      return { valid: false, value: clean, errorKey: 'val_err_family_name' };
    }
    const hasLetter = /\p{L}/u.test(clean);
    const validChars = /^[\p{L}\p{M}0-9\s.&'()-]+$/u.test(clean);
    if (!hasLetter || !validChars) {
      return { valid: false, value: clean, errorKey: 'val_err_family_name' };
    }
    return { valid: true, value: clean };
  },

  // Email: optional or required depending on caller
  validateEmail(raw, { required = false } = {}) {
    const clean = this.sanitizeText(raw, { maxLen: 120, multiline: false, stripAngles: true }).toLowerCase();
    if (!clean) {
      return required
        ? { valid: false, value: '', errorKey: 'val_err_email' }
        : { valid: true, value: '' };
    }
    const emailRegex = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i;
    if (clean.length > 120 || clean.includes('..') || !emailRegex.test(clean)) {
      return { valid: false, value: clean, errorKey: 'val_err_email' };
    }
    return { valid: true, value: clean };
  },

  // Password validation (strict 4..64 on create/change; 1..64 on login so legacy passwords keep working)
  validatePassword(raw, { isNew = true } = {}) {
    if (typeof raw !== 'string') {
      return { valid: false, value: '', errorKey: 'val_err_password_len' };
    }
    const clean = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
    const minLen = isNew ? 4 : 1;
    if (clean.length < minLen || clean.length > 64) {
      return { valid: false, value: '', errorKey: 'val_err_password_len' };
    }
    return { valid: true, value: clean };
  },

  // Admin PIN: optional when configuring (empty = disabled), or 4..12 digits
  validateAdminPin(raw, { allowEmpty = true } = {}) {
    if (raw === null || raw === undefined) {
      return allowEmpty
        ? { valid: true, value: '' }
        : { valid: false, value: '', errorKey: 'val_err_pin_format' };
    }
    const clean = String(raw).trim();
    if (!clean) {
      return allowEmpty
        ? { valid: true, value: '' }
        : { valid: false, value: '', errorKey: 'val_err_pin_format' };
    }
    if (!/^\d{4,12}$/.test(clean)) {
      return { valid: false, value: '', errorKey: 'val_err_pin_format' };
    }
    return { valid: true, value: clean };
  },

  // 6-digit OTP code
  validateOtpCode(raw) {
    const clean = String(raw || '').replace(/\s|-/g, '');
    if (!/^\d{6}$/.test(clean)) {
      return { valid: false, value: '', errorKey: 'val_err_otp_format' };
    }
    return { valid: true, value: clean };
  },

  // Safe HTTP/HTTPS URL sanitizer & validator (blocks javascript:, data:, vbscript:, file:)
  validateHttpUrl(raw, { errorKey = 'val_err_url' } = {}) {
    if (raw === null || raw === undefined) return { valid: true, value: '' };
    let clean = String(raw).replace(/[\u0000-\u0020\u007F]/g, '').trim();
    if (!clean) return { valid: true, value: '' };

    // Friendly auto-prefix if user typed "www.amazon.com/..." without protocol
    if (/^www\.[a-z0-9.-]+\.[a-z]{2,}/i.test(clean)) {
      clean = 'https://' + clean;
    }

    if (clean.length > 600) {
      return { valid: false, value: '', errorKey };
    }

    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, value: '', errorKey };
      }
      if (!parsed.hostname || !parsed.hostname.includes('.')) {
        return { valid: false, value: '', errorKey };
      }
      return { valid: true, value: parsed.href };
    } catch {
      return { valid: false, value: '', errorKey };
    }
  },

  // Non-throwing URL sanitizer for rendering untrusted data from storage
  sanitizeUrlForRender(raw) {
    const res = this.validateHttpUrl(raw);
    return res.valid ? res.value : '';
  },

  // Validate and sanitize a Wishlist Gift item (Christmas or Birthday)
  validateGiftItem(rawItem, { isBirthday = false } = {}) {
    if (!rawItem || typeof rawItem !== 'object') {
      return { valid: false, errorKey: 'val_err_gift_title' };
    }
    const title = this.sanitizeText(rawItem.title, { maxLen: 100 });
    if (title.length < 2) {
      return { valid: false, errorKey: 'val_err_gift_title' };
    }

    const linkCheck = this.validateHttpUrl(rawItem.link, { errorKey: 'val_err_url' });
    if (!linkCheck.valid) return { valid: false, errorKey: linkCheck.errorKey };

    const imgCheck = this.validateHttpUrl(rawItem.imageUrl, { errorKey: 'val_err_img_url' });
    if (!imgCheck.valid) return { valid: false, errorKey: imgCheck.errorKey };

    const description = this.sanitizeText(rawItem.description, { maxLen: 140 });
    const notes = this.sanitizeText(rawItem.notes, { maxLen: 220, multiline: true });
    const id = rawItem.id ? this.sanitizeId(rawItem.id, 48) : '';

    const sanitized = {
      ...(id ? { id } : {}),
      title,
      description,
      link: linkCheck.value,
      imageUrl: imgCheck.value,
      notes,
      ...(isBirthday ? { allowPool: Boolean(rawItem.allowPool) } : {})
    };
    return { valid: true, value: sanitized };
  },

  // Silent coercion for gift items loaded from Firebase
  coerceGiftItemFromStorage(rawItem, fallbackId = '') {
    if (!rawItem || typeof rawItem !== 'object') return null;
    const title = this.sanitizeText(rawItem.title, { maxLen: 100 });
    const id = this.sanitizeId(rawItem.id, 48) || fallbackId;
    return {
      ...(id ? { id } : {}),
      title,
      description: this.sanitizeText(rawItem.description, { maxLen: 140 }),
      link: this.sanitizeUrlForRender(rawItem.link),
      imageUrl: this.sanitizeUrlForRender(rawItem.imageUrl),
      notes: this.sanitizeText(rawItem.notes, { maxLen: 220, multiline: true }),
      allowPool: Boolean(rawItem.allowPool)
    };
  },

  // Validate chat message or birthday Q&A text
  validateMessageText(raw, maxLen = 280) {
    const clean = this.sanitizeText(raw, { maxLen, multiline: false, stripAngles: true });
    if (!clean) {
      return { valid: false, value: '', errorKey: 'val_err_msg_text' };
    }
    return { valid: true, value: clean };
  },

  // Validate Admin Event Config
  validateEventConfig(rawConfig) {
    if (!rawConfig || typeof rawConfig !== 'object') {
      return { valid: false, errorKey: 'val_err_event_name' };
    }

    const eventName = this.sanitizeText(rawConfig.eventName, { maxLen: 80 });
    if (eventName.length < 2) {
      return { valid: false, errorKey: 'val_err_event_name' };
    }

    const maxGiftsCheck = this.validateInt(rawConfig.maxGifts, { min: 1, max: 20 });
    if (!maxGiftsCheck.valid) {
      return { valid: false, errorKey: 'val_err_max_gifts' };
    }

    const pinCheck = this.validateAdminPin(rawConfig.adminPin, { allowEmpty: true });
    if (!pinCheck.valid) return { valid: false, errorKey: pinCheck.errorKey };

    const senderCheck = this.validateEmail(rawConfig.senderEmail, { required: false });
    if (!senderCheck.valid) return { valid: false, errorKey: senderCheck.errorKey };

    const budget = this.sanitizeText(rawConfig.budget, { maxLen: 40 });

    const keyPattern = /^[A-Za-z0-9_.-]{2,80}$/;
    const pubKey = String(rawConfig.emailjsPublicKey || '').trim();
    const srvId = String(rawConfig.emailjsServiceId || '').trim();
    const tplId = String(rawConfig.emailjsTemplateId || '').trim();

    if (
      (pubKey && !keyPattern.test(pubKey)) ||
      (srvId && !keyPattern.test(srvId)) ||
      (tplId && !keyPattern.test(tplId))
    ) {
      return { valid: false, errorKey: 'val_err_emailjs_key' };
    }

    return {
      valid: true,
      value: {
        maxGifts: maxGiftsCheck.value,
        eventName,
        budget,
        adminPin: pinCheck.value,
        senderEmail: senderCheck.value,
        emailjsPublicKey: pubKey,
        emailjsServiceId: srvId,
        emailjsTemplateId: tplId
      }
    };
  },

  // Sanitize Birthday Claim / Cooperacha object
  sanitizeBirthdayClaim(rawClaim) {
    if (!rawClaim || typeof rawClaim !== 'object') return null;
    const mode = rawClaim.mode === 'pool' ? 'pool' : 'single';
    const status = rawClaim.status === 'purchased' ? 'purchased' : 'reserved';
    const rawList = Array.isArray(rawClaim.contributors)
      ? rawClaim.contributors
      : rawClaim.contributors && typeof rawClaim.contributors === 'object'
        ? Object.values(rawClaim.contributors)
        : [];

    const contributors = rawList
      .filter((c) => c && typeof c === 'object' && c.memberId)
      .map((c) => ({
        memberId: this.sanitizeId(c.memberId, 48),
        name: this.sanitizeText(c.name, { maxLen: 40 }) || 'Familiar',
        anonymous: Boolean(c.anonymous),
        note: this.sanitizeText(c.note, { maxLen: 140 }),
        date: typeof c.date === 'string' ? c.date.slice(0, 40) : new Date().toISOString()
      }))
      .filter((c) => Boolean(c.memberId));

    if (!contributors.length) return null;
    const surpriseTitle = rawClaim.surpriseTitle
      ? this.sanitizeText(rawClaim.surpriseTitle, { maxLen: 100 })
      : '';
    return {
      mode,
      status,
      ...(surpriseTitle ? { surpriseTitle } : {}),
      contributors: mode === 'single' ? [contributors[0]] : contributors
    };
  }
};

if (typeof window !== 'undefined') {
  window.DataValidator = DataValidator;
}
