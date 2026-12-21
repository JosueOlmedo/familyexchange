# 📋 CHANGELOG

## [3.1.0] - Family Birthdays Calendar, Cooperachas & Email OTP Profile Manager ✅

### Added
- **Cumpleaños Familiares (`js/birthdays.js`, 4th bottom tab)**:
  - Interactive monthly calendar + **Próximos Cumpleaños** countdown grid (*¡Es hoy!*, *Mañana*, *Faltan X días*)
  - Strict `1:1` birthday registration per member (Day + Month + optional Birth Year) editable by participant or Admin
  - Independent Birthday Wishlist per member with item-level stable IDs and annual cycle reset (`cycleYear`)
  - Anti-duplicate gift reservation & **Regalo Grupal / Cooperacha** with buyer-selectable visibility (*Mostrar mi nombre* vs *Un familiar*), completely invisible to the birthday person
  - 100% anonymous Birthday Q&A and 1-click group email reminders via EmailJS (excluding both the birthday person's ID and shared email)
  - Birthday Excel export worksheet in Admin
- **Anti-Duplicates & Email OTP Profile Management**:
  - Fuzzy registration conflict detector (same email, accent-insensitive/Levenshtein similar names, and claiming pre-created Admin slots)
  - Self-service **"Administrar perfiles con mi correo"** verified with a 6-digit EmailJS OTP code to switch profiles, reset passwords, or merge accidental duplicates
  - Admin Duplicate Detector card with 1-click profile merge (`CloudStorage.mergeMembers`)

---

## [3.0.0] - Cozy Winter UI/UX & Installable PWA ✅

### Added
- Installable Progressive Web App (`manifest.webmanifest`, custom Cozy Winter PNG/SVG icon suite, and `sw.js` Service Worker)
- Offline read-only snapshot mode in `storage.js` + live offline indicator banner for checking wishlists in stores without signal
- Guided PWA install prompt for Android (`beforeinstallprompt`) and step-by-step Safari sheet for iPhone/iPad (`js/pwa.js`)
- Persistent participant device session with 1-tap **"Cambiar persona"** switcher and `sessionStorage` Admin PIN persistence
- Native-style mobile Bottom Navigation Bar (3 tabs in Participant, 5 tabs in Admin) with safe-area inset support
- Compact visual gift cards + Bottom Sheet gift editor with immediate Firebase save
- Dedicated **Mensajes** tab separating anonymous chats into two clear threads (*Quien me regala* vs *A quien le regalo*)
- Anti-spoiler reveal guards in both Participant (*Mi Amigo*) and Admin (*Sorteo* pairings)

### Changed & Fixed
- Complete **Cozy Winter** visual redesign (`Fraunces` + `Plus Jakarta Sans`, refined dark/light themes, subtle GPU-friendly winter ambiance)
- Extracted participant logic into `js/participant.js` and unified bilingual ES/EN dictionary in `js/i18n.js`
- Fixed `clearSorteo()` orphan DOM reference crash, Firebase object-to-array normalization in `saveMember`, encoding typos, and duplicate listener binding on language toggle

---

## [2.0.0] - Firebase Migration ✅

### Breaking Changes
- Migrated from npoint.io to Firebase Realtime Database
- Removed localStorage for data (only session + preferences)
- URLs no longer need `?bin=` parameter
- Participant URL simplified to just `my-list.html`

### Added
- Firebase atomic operations per path (no more full-file overwrites)
- Object-to-array conversion for Firebase compatibility
- Theme toggle + language toggle in participant page header
- Link to participant page from admin nav
- Admin auto-loads config from Firebase on start

### Removed
- npoint.io integration
- localStorage data persistence
- Auto-sync debounce logic
- Optimistic locking (_version field)
- All merge/conflict resolution code

### Fixed
- Data loss from concurrent writes (Firebase handles atomicity)
- Config not loading on fresh browser
- Participant page not showing buttons

---

## [1.0.0] - Complete Release (npoint.io) ✅

### Features
- Admin panel: config, families, wishlists, sorteo, export
- Participant portal: register, login, wishlist, match results
- Dark/light mode + ES/EN in both pages
- Emoji avatars (offline, no dependencies)
- Roulette animation for sorteo
- Family restriction in draw
- EmailJS HTML bilingual emails
- Excel export (SheetJS)
- Admin PIN protection
- Password per participant + reset from admin
- Shared email support (kids using parent's email)
- Pre-draw validation (missing email/wishlist warnings)
- Auto-registration from shared base URL

---

## [0.1.0] - Initial Version

- Basic families, wishlists, sorteo
- localStorage only
- Christmas theme with snowflakes
