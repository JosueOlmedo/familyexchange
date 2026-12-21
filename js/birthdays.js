// ==================== BIRTHDAYS, ANTI-DUPLICATE & EMAIL OTP MODULE ====================
// Shared pure logic across Participant Portal (my-list.html) and Admin Panel (index.html)

const OTP_SESSION_KEY = 'intercambio_email_otp_v3';
const OTP_VERIFIED_KEY = 'intercambio_verified_emails_v3';

const BirthdayHelpers = {
  MAX_DAYS_PER_MONTH: [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31],

  isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  },

  validateBirthday(month, day, year, refDate = new Date()) {
    const m = Number(month);
    const d = Number(day);
    if (!Number.isInteger(m) || m < 1 || m > 12) return { valid: false, reason: 'month' };
    if (!Number.isInteger(d) || d < 1 || d > this.MAX_DAYS_PER_MONTH[m]) {
      return { valid: false, reason: 'day' };
    }
    if (year === null || year === '' || year === undefined || typeof year === 'boolean') {
      return { valid: false, reason: 'year_required' };
    }
    const yStr = String(year).trim();
    if (!/^\d{4}$/.test(yStr)) {
      return { valid: false, reason: 'year' };
    }
    const y = Number(yStr);
    if (m === 2 && d === 29 && !this.isLeapYear(y)) {
      return { valid: false, reason: 'leap' };
    }

    const birthDate = new Date(y, m - 1, d);
    if (
      birthDate.getFullYear() !== y ||
      birthDate.getMonth() !== m - 1 ||
      birthDate.getDate() !== d
    ) {
      return { valid: false, reason: 'day' };
    }

    const todayStart = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    if (birthDate > todayStart) {
      return { valid: false, reason: 'future' };
    }

    const minBirthDate = new Date(
      todayStart.getFullYear() - 120,
      todayStart.getMonth(),
      todayStart.getDate()
    );
    if (birthDate < minBirthDate) {
      return { valid: false, reason: 'too_old' };
    }

    return { valid: true, value: { month: m, day: d, year: y } };
  },

  // Effective day in a target year (handles Feb 29 on non-leap years gracefully on Feb 28)
  _effectiveDay(year, month, day) {
    if (month === 2 && day === 29 && !this.isLeapYear(year)) return 28;
    return day;
  },

  getNextOccurrence(birthday, refDate = new Date()) {
    if (!birthday || !birthday.month || !birthday.day) return null;
    const todayStart = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
    const currYear = todayStart.getFullYear();
    const m = Number(birthday.month);
    const d = Number(birthday.day);

    let targetYear = currYear;
    let candidate = new Date(targetYear, m - 1, this._effectiveDay(targetYear, m, d));
    if (candidate < todayStart) {
      targetYear = currYear + 1;
      candidate = new Date(targetYear, m - 1, this._effectiveDay(targetYear, m, d));
    }

    const diffMs = candidate.getTime() - todayStart.getTime();
    const daysUntil = Math.round(diffMs / (1000 * 60 * 60 * 24));
    const turningAge = birthday.year ? targetYear - Number(birthday.year) : null;

    return {
      daysUntil,
      isToday: daysUntil === 0,
      isTomorrow: daysUntil === 1,
      cycleYear: targetYear,
      nextDate: candidate,
      turningAge: turningAge && turningAge > 0 ? turningAge : null
    };
  },

  getUpcomingBirthdays(members, birthdaysMap, refDate = new Date()) {
    const out = [];
    for (const m of members || []) {
      const b = birthdaysMap?.[m.id];
      if (!b || !b.month || !b.day) continue;
      const countdown = this.getNextOccurrence(b, refDate);
      if (!countdown) continue;
      out.push({
        ...m,
        birthday: b,
        countdown
      });
    }
    return out.sort((a, b) => {
      if (a.countdown.daysUntil !== b.countdown.daysUntil) {
        return a.countdown.daysUntil - b.countdown.daysUntil;
      }
      return (a.name || '').localeCompare(b.name || '');
    });
  },

  buildCalendarMonth(year, month1Based, members, birthdaysMap, refDate = new Date()) {
    const firstDay = new Date(year, month1Based - 1, 1);
    const firstWeekday = firstDay.getDay(); // 0 = Sunday
    const totalDays = new Date(year, month1Based, 0).getDate();

    const todayY = refDate.getFullYear();
    const todayM = refDate.getMonth() + 1;
    const todayD = refDate.getDate();

    const byDay = {};
    for (const m of members || []) {
      const b = birthdaysMap?.[m.id];
      if (!b || Number(b.month) !== month1Based) continue;
      const effDay = this._effectiveDay(year, Number(b.month), Number(b.day));
      byDay[effDay] = byDay[effDay] || [];
      byDay[effDay].push({ ...m, birthday: b });
    }

    const cells = [];
    for (let d = 1; d <= totalDays; d++) {
      cells.push({
        day: d,
        isToday: year === todayY && month1Based === todayM && d === todayD,
        members: byDay[d] || []
      });
    }

    return {
      year,
      month: month1Based,
      firstWeekday,
      totalDays,
      cells
    };
  },

  formatShortDate(birthday, monthNamesShort) {
    if (!birthday?.month || !birthday?.day) return '';
    const mName = monthNamesShort?.[birthday.month - 1] || String(birthday.month);
    return `${birthday.day} ${mName}`;
  },

  // ==================== GIFT CLAIM & COOPERACHA PRIVACY FORMATTER ====================
  summarizeClaimForRelatives(claim, viewerMemberId, i18nFn) {
    const t = i18nFn || ((k) => k);
    if (!claim || !Array.isArray(claim.contributors) || !claim.contributors.length) {
      return {
        isClaimed: false,
        mode: null,
        status: null,
        iAmIn: false,
        myContribution: null,
        canJoinPool: false,
        displayNames: [],
        summaryText: ''
      };
    }

    const contributors = claim.contributors;
    const myEntry = contributors.find((c) => c.memberId === viewerMemberId) || null;
    const iAmIn = Boolean(myEntry);

    const displayNames = contributors.map((c) => {
      if (c.memberId === viewerMemberId) return t('bday_you_tag');
      if (c.anonymous) return t('bday_anon_relative');
      return c.name || t('bday_anon_relative');
    });

    const isPool = claim.mode === 'pool';
    const isPurchased = claim.status === 'purchased';

    let summaryText = '';
    if (isPool) {
      summaryText = `${t(isPurchased ? 'bday_pool_purchased_by' : 'bday_pool_active_by')}: ${displayNames.join(', ')}`;
    } else {
      summaryText = `${t(isPurchased ? 'bday_claimed_purchased_by' : 'bday_claimed_reserved_by')}: ${displayNames[0]}`;
    }

    return {
      isClaimed: true,
      mode: claim.mode,
      status: claim.status,
      iAmIn,
      myContribution: myEntry,
      canJoinPool: isPool && !iAmIn && !isPurchased,
      displayNames,
      contributors,
      summaryText
    };
  },

  // Excludes birthdayMember.id AND birthdayMember.email (protects shared parent/child emails!)
  getSafeNotificationRecipients(allMembers, birthdayMember) {
    if (!birthdayMember) return [];
    const targetEmailNorm = this.normalizeEmail(birthdayMember.email);
    const seenEmails = new Set();
    const recipients = [];

    for (const m of allMembers || []) {
      if (m.id === birthdayMember.id) continue;
      const em = this.normalizeEmail(m.email);
      if (!em) continue;
      // Never send surprise email to the birthday person's own email address
      if (targetEmailNorm && em === targetEmailNorm) continue;
      if (seenEmails.has(em)) continue;
      seenEmails.add(em);
      recipients.push({ email: m.email.trim(), name: m.name });
    }
    return recipients;
  },

  // ==================== ANTI-DUPLICATE DETECTION ====================
  normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  },

  normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  },

  levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const matrix = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost
        );
      }
    }
    return matrix[a.length][b.length];
  },

  areNamesSimilar(nameA, nameB) {
    const a = this.normalizeText(nameA);
    const b = this.normalizeText(nameB);
    if (!a || !b) return false;
    if (a === b) return true;

    // First-name / prefix containment (e.g. "juan" vs "juan olmedo")
    const tokensA = a.split(' ');
    const tokensB = b.split(' ');
    if (tokensA[0].length >= 3 && tokensA[0] === tokensB[0]) {
      if (tokensA.length === 1 || tokensB.length === 1) return true;
    }

    const minLen = Math.min(a.length, b.length);
    const maxLen = Math.max(a.length, b.length);
    if (maxLen - minLen > 3) return false;

    const dist = this.levenshtein(a, b);
    if (minLen >= 6 && dist <= 2) return true;
    if (minLen >= 4 && dist <= 1) return true;
    return false;
  },

  checkRegistrationConflicts(families, familyId, candidateName, candidateEmail) {
    const normName = this.normalizeText(candidateName);
    const normEmail = this.normalizeEmail(candidateEmail);

    let claimableSlot = null;
    let exactFamilyDup = null;
    const sameEmailMembers = [];
    const similarNameMembers = [];

    for (const f of families || []) {
      for (const m of f.members || []) {
        if (!m.name?.trim()) continue;
        const mNorm = this.normalizeText(m.name);
        const mEmail = this.normalizeEmail(m.email);
        const enriched = { ...m, familyId: f.id, familyName: f.name };

        if (f.id === familyId && mNorm === normName) {
          if (!m.password) {
            claimableSlot = enriched;
          } else {
            exactFamilyDup = enriched;
          }
        }

        if (normEmail && mEmail && normEmail === mEmail) {
          sameEmailMembers.push(enriched);
        } else if (m.password && this.areNamesSimilar(m.name, candidateName)) {
          similarNameMembers.push(enriched);
        }
      }
    }

    return {
      claimableSlot,
      exactFamilyDup,
      sameEmailMembers,
      similarNameMembers,
      hasWarning: Boolean(sameEmailMembers.length || similarNameMembers.length)
    };
  },

  detectDuplicateClusters(members, dismissedKeys = []) {
    const dismissed = new Set(dismissedKeys || []);
    const pairs = [];

    for (let i = 0; i < (members || []).length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i];
        const b = members[j];
        const pairKey = [a.id, b.id].sort().join('::');
        if (dismissed.has(pairKey)) continue;

        const sameEmail =
          Boolean(this.normalizeEmail(a.email)) &&
          this.normalizeEmail(a.email) === this.normalizeEmail(b.email);
        const similarName = this.areNamesSimilar(a.name, b.name);

        if (similarName || sameEmail) {
          pairs.push({
            pairKey,
            a,
            b,
            sameEmail,
            similarName,
            highConfidence: similarName && (sameEmail || a.familyId === b.familyId)
          });
        }
      }
    }

    // Prioritize high-confidence duplicates (similar name + same family/email) first
    return pairs.sort((x, y) => Number(y.highConfidence) - Number(x.highConfidence));
  },

  // ==================== EMAIL OTP VERIFICATION MANAGER ====================
  generateOtpCode() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      return String(100000 + (arr[0] % 900000));
    }
    return String(Math.floor(100000 + Math.random() * 900000));
  },

  issueOtp(email) {
    const emailNorm = this.normalizeEmail(email);
    const code = this.generateOtpCode();
    const record = {
      emailNorm,
      code,
      expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
      attempts: 0
    };
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(OTP_SESSION_KEY, JSON.stringify(record));
    }
    return code;
  },

  verifyOtp(email, enteredCode) {
    const emailNorm = this.normalizeEmail(email);
    if (typeof sessionStorage === 'undefined') return { ok: false, reason: 'no_session' };
    try {
      const record = JSON.parse(sessionStorage.getItem(OTP_SESSION_KEY) || 'null');
      if (!record || record.emailNorm !== emailNorm) return { ok: false, reason: 'mismatch' };
      if (Date.now() > record.expiresAt) {
        sessionStorage.removeItem(OTP_SESSION_KEY);
        return { ok: false, reason: 'expired' };
      }
      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts > 5) {
        sessionStorage.removeItem(OTP_SESSION_KEY);
        return { ok: false, reason: 'too_many_attempts' };
      }
      if (String(enteredCode || '').trim() !== record.code) {
        sessionStorage.setItem(OTP_SESSION_KEY, JSON.stringify(record));
        return { ok: false, reason: 'wrong_code' };
      }

      // Mark verified for 30 minutes in current browser session
      sessionStorage.removeItem(OTP_SESSION_KEY);
      const verifiedMap = JSON.parse(sessionStorage.getItem(OTP_VERIFIED_KEY) || '{}');
      verifiedMap[emailNorm] = Date.now() + 30 * 60 * 1000;
      sessionStorage.setItem(OTP_VERIFIED_KEY, JSON.stringify(verifiedMap));
      return { ok: true };
    } catch {
      return { ok: false, reason: 'error' };
    }
  },

  isEmailVerified(email) {
    const emailNorm = this.normalizeEmail(email);
    if (!emailNorm || typeof sessionStorage === 'undefined') return false;
    try {
      const verifiedMap = JSON.parse(sessionStorage.getItem(OTP_VERIFIED_KEY) || '{}');
      const until = Number(verifiedMap[emailNorm] || 0);
      return Date.now() < until;
    } catch {
      return false;
    }
  }
};

if (typeof window !== 'undefined') {
  window.BirthdayHelpers = BirthdayHelpers;
}
