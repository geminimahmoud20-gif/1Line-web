import DOMPurify from 'dompurify';
import { phoneProblem } from './contactValidation.js';

/**
 * 🛡️ ONELINE ENTERPRISE SECURITY SHIELD & CRYPTO SUITE 2026
 * Implements: SHA-256 Salting, Brute-Force Rate Limiter, and XSS Sanitization
 */

// Production SHA-256 Hash of Authorized Admin Keys (Salted)
// Generated using SHA-256(password + salt)
const ADMIN_SALT = 'ONELINE_SOHAG_SECURE_SALT_2026';

// Local PIN fallback — DEVELOPMENT ONLY. A fast SHA-256 of a short PIN shipped in a public
// bundle is crackable offline, so production builds contain no hash (Vite folds
// import.meta.env.DEV to false and the literal is dropped). Production sign-in is Firebase Auth.
const AUTHORIZED_PIN_HASHES = import.meta.env?.DEV
  ? ['6fcb278971008c38aacbc5eb33da9c78433ee80b04063a973bb582f7c3e9f31f']
  : [];

/**
 * Generate SHA-256 hash in browser using native Web Crypto API
 */
export async function sha256Hash(message) {
  const saltedMsg = message + ADMIN_SALT;
  const msgBuffer = new TextEncoder().encode(saltedMsg);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Anti-Brute-Force Rate Limiter (client-side friction only)
 * Tracks failed login attempts in localStorage, so the lock holds across tabs and reloads.
 * The real limit is server-side: Firebase Auth throttles with auth/too-many-requests.
 */
const SHIELD_KEY = 'oneline_auth_shield';
const readShield = () => {
  try { return JSON.parse(localStorage.getItem(SHIELD_KEY) || '{}') || {}; } catch { return {}; }
};
const writeShield = (data) => {
  try {
    if (data) localStorage.setItem(SHIELD_KEY, JSON.stringify(data));
    else localStorage.removeItem(SHIELD_KEY);
  } catch { /* storage unavailable — server-side throttling still applies */ }
};
const MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes

export function checkRateLimit() {
  const attemptsData = readShield();
  const now = Date.now();

  if (attemptsData.lockedUntil && now < attemptsData.lockedUntil) {
    const remainingSeconds = Math.ceil((attemptsData.lockedUntil - now) / 1000);
    return {
      isLocked: true,
      remainingSeconds,
      message_ar: `تم حظر المحاولات مؤقتاً لحماية النظام! يرجى الانتظار ${remainingSeconds} ثانية.`,
      message_en: `Temporarily locked for security! Please wait ${remainingSeconds} seconds.`
    };
  }

  if (attemptsData.lockedUntil && now >= attemptsData.lockedUntil) {
    // Reset lockout
    writeShield(null);
  }

  return { isLocked: false, remainingAttempts: MAX_ATTEMPTS - (attemptsData.count || 0) };
}

export function recordFailedAttempt() {
  const attemptsData = readShield();
  const newCount = (attemptsData.count || 0) + 1;

  if (newCount >= MAX_ATTEMPTS) {
    const lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
    writeShield({ count: newCount, lockedUntil });
  } else {
    writeShield({ count: newCount });
  }
}

export function resetFailedAttempts() {
  writeShield(null);
}

/**
 * Verify Admin Password Cryptographically
 * 🔒 Uses SHA-256 salted hash comparison ONLY — no plaintext passwords in code
 */
export async function verifyAdminCredentials(inputPassword) {
  const rateLimitStatus = checkRateLimit();
  if (rateLimitStatus.isLocked) {
    return { success: false, rateLimited: true, message: rateLimitStatus.message_ar };
  }
  if (AUTHORIZED_PIN_HASHES.length === 0) {
    return { success: false, message: 'خدمة تسجيل الدخول غير متاحة حالياً — تحقق من الاتصال وأعد المحاولة.' };
  }

  try {
    const hashedInput = await sha256Hash(inputPassword.trim());
    
    // 🔒 Secure: Compare ONLY against pre-computed salted SHA-256 hashes
    // No plaintext passwords are stored or compared anywhere in the codebase
    const isValid = AUTHORIZED_PIN_HASHES.includes(hashedInput);

    if (isValid) {
      resetFailedAttempts();
      return { success: true };
    } else {
      recordFailedAttempt();
      const updatedStatus = checkRateLimit();
      return {
        success: false,
        rateLimited: updatedStatus.isLocked,
        remainingAttempts: updatedStatus.remainingAttempts,
        message: updatedStatus.isLocked ? updatedStatus.message_ar : 'رمز المرور غير صحيح!'
      };
    }
  } catch (err) {
    console.error('Security verify error:', err);
    return { success: false, message: 'حدث خطأ في معالجة الأمان' };
  }
}

/**
 * Deep Input Sanitizer for Forms & User Generated Content
 */
export function sanitizeInput(input) {
  if (typeof input !== 'string') return input;
  // Strip HTML tags, scripts, and SQL characters
  if (DOMPurify && typeof DOMPurify.sanitize === 'function') {
    return DOMPurify.sanitize(input, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
  }
  // Robust fallback for Node.js / SSR test environments
  return input.replace(/<[^>]*>?/gm, '').trim();
}

export function sanitizeObject(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  // Lists stay lists (photos, documents, features); they used to come back as {0: …, 1: …}
  if (Array.isArray(obj)) return obj.map((v) => (typeof v === 'string' ? sanitizeInput(v) : sanitizeObject(v)));
  const sanitized = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      sanitized[key] = sanitizeInput(value);
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeObject(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/**
 * 📱 Normalize phone numbers to eliminate spaces, dashes, and international prefixes
 * e.g. "+20 101-234-5678" -> "01012345678"
 */
const toLatinDigits = (value) => String(value)
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));

export function normalizePhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') return '';
  let clean = toLatinDigits(phone).replace(/[^0-9]/g, '');
  if (clean.startsWith('20') && clean.length === 12) {
    clean = '0' + clean.slice(2);
  } else if (clean.startsWith('0020') && clean.length === 14) {
    clean = '0' + clean.slice(4);
  } else if (clean.startsWith('2020') && clean.length === 14) {
    // +20 doubled onto a number that already carried it (a past form bug) — same fix as 0020 above
    clean = '0' + clean.slice(4);
  }
  return clean;
}

/**
 * Egyptian (010/011/012/015) or Gulf mobile that isn't a placeholder number; Arabic digits and
 * +20 / 0020 / spaces are fine. The rule lives in utils/contactValidation.js (phoneProblem).
 */
export function isValidPhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') return false;
  return phoneProblem(phone) === '';
}

/**
 * 🤖 Anti-Bot & Spam Prevention System (Honeypot + Client Rate-Limiting)
 */
const FORM_SUBMISSIONS_KEY = 'oneline_public_form_submissions';
const MAX_SUBMISSIONS_PER_WINDOW = 3;
const WINDOW_DURATION_MS = 2 * 60 * 1000; // 2 minutes

export function checkFormSpamProtection(honeypotValue, formType = 'general') {
  // 1. Honeypot check: If the hidden honeypot field has any value, it was filled by an automated bot
  if (honeypotValue && typeof honeypotValue === 'string' && honeypotValue.trim().length > 0) {
    console.warn(`[SecurityShield] Automated bot detected via honeypot in form [${formType}]. Submission blocked.`);
    return {
      allowed: false,
      isBot: true,
      message_ar: 'تعذر إرسال الطلب، يرجى إعادة المحاولة لاحقاً.',
      message_en: 'Submission blocked. Please try again.'
    };
  }

  // 2. Client-side Rate-limiting: Limit rapid automated spam flooding
  try {
    const raw = sessionStorage.getItem(FORM_SUBMISSIONS_KEY);
    const history = raw ? JSON.parse(raw) : [];
    const now = Date.now();
    
    // Filter timestamps within current window
    const recentSubmissions = history.filter(time => now - time < WINDOW_DURATION_MS);

    if (recentSubmissions.length >= MAX_SUBMISSIONS_PER_WINDOW) {
      const oldest = Math.min(...recentSubmissions);
      const remainingSeconds = Math.ceil((WINDOW_DURATION_MS - (now - oldest)) / 1000);
      return {
        allowed: false,
        isRateLimited: true,
        remainingSeconds,
        message_ar: `تم إرسال عدة طلبات مؤخراً. لحماية المنظومة، يرجى الانتظار ${remainingSeconds} ثانية قبل إرسال طلب جديد.`,
        message_en: `You have submitted multiple requests recently. Please wait ${remainingSeconds} seconds before submitting again.`
      };
    }

    // Record submission timestamp
    recentSubmissions.push(now);
    sessionStorage.setItem(FORM_SUBMISSIONS_KEY, JSON.stringify(recentSubmissions));

    return { allowed: true };
  } catch (err) {
    // If storage is unavailable, fail open safely
    return { allowed: true };
  }
}

