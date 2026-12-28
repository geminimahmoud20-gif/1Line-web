import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { getWhatsAppUrl } from '../utils/founderCmsData';
import { identifyVisitor } from '../utils/visitorTracker';
import { isContactGate } from '../utils/authGateText';
import { track } from '../utils/analytics';
import { sanitizeObject } from '../utils/securityShield';
import { saveLead } from '../firebaseLazy';
import { SUPPORTED_COUNTRIES } from '../utils/phoneCountries';
import { intlPhone, phoneKey, rememberAccount, findAccount, forgetAccount } from '../utils/clientAccounts';
import { lookupAccountRemote, saveAccountRemote } from '../services/clientAccountApi';

const CLIENT_STORAGE_KEY = 'oneline_client_account';

const ClientAuthContext = createContext(null);

export function ClientAuthProvider({ 
  children, 
  triggerToast, 
  lang = 'ar', 
  handleAddNewLead,
  clearFavorites,
  clearCompare,
  restoreFavorites,
  favorites = []
}) {
  const isAr = lang === 'ar';

  // Client User State
  const [clientUser, setClientUser] = useState(() => {
    if (typeof window === 'undefined') return null;
    try {
      const stored = localStorage.getItem(CLIENT_STORAGE_KEY);
      if (!stored) return null;
      const parsed = JSON.parse(stored);
      return parsed && parsed.verified ? parsed : null;
    } catch {
      return null;
    }
  });

  // Modal State
  const [clientAuthModalOpen, setClientAuthModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  // What the visitor was about to do when asked for their name and number: { kind, subject } (utils/authGateText)
  const [authGate, setAuthGate] = useState({ kind: 'account', subject: '' });

  // Generated verification code for active registration flow
  const [verificationSession, setVerificationSession] = useState(null);

  const isClientAuthenticated = Boolean(clientUser && clientUser.verified);

  // Sync to localStorage
  useEffect(() => {
    if (clientUser) {
      localStorage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(clientUser));
      // Remembered on this device so «عندي حساب» brings it back after signing out
      rememberAccount(localStorage, clientUser);
    } else {
      localStorage.removeItem(CLIENT_STORAGE_KEY);
    }
  }, [clientUser]);

  // One-time backfill: an account created before cross-device sign-in existed was never mirrored
  // server-side. Push it once per browser session so this same customer can sign in elsewhere too.
  const backfilledRef = useRef(false);
  const registeredElsewhere = useRef(''); // the number the server said is registered, asked on this device
  useEffect(() => {
    if (backfilledRef.current || !clientUser) return;
    backfilledRef.current = true;
    saveAccountRemote(clientUser);
  }, [clientUser]);

  // Continuously sync active favorites to client-isolated backup storage
  useEffect(() => {
    if (clientUser && Array.isArray(favorites)) {
      const phoneDigits = (clientUser.whatsapp || clientUser.phone || clientUser.id || '').replace(/[^0-9]/g, '');
      if (phoneDigits) {
        try {
          localStorage.setItem(`oneline_client_favorites_${phoneDigits}`, JSON.stringify(favorites));
        } catch { /* storage unavailable — non-fatal */ }
      }
    }
  }, [clientUser, favorites]);

  // Restore saved favorites once per signed-in client (on load or right after verification)
  const restoredForRef = useRef(null);
  useEffect(() => {
    const clientKey = clientUser ? (clientUser.whatsapp || clientUser.phone || clientUser.id || '') : null;
    if (restoredForRef.current === clientKey) return;
    restoredForRef.current = clientKey;
    if (clientUser && (!favorites || favorites.length === 0) && typeof restoreFavorites === 'function') {
      const phoneDigits = (clientUser.whatsapp || clientUser.phone || clientUser.id || '').replace(/[^0-9]/g, '');
      if (phoneDigits) {
        try {
          const raw = localStorage.getItem(`oneline_client_favorites_${phoneDigits}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              restoreFavorites(parsed);
            }
          }
        } catch { /* storage unavailable — non-fatal */ }
      }
    }
  }, [clientUser, favorites, restoreFavorites]);

  /**
   * Guarded Action Wrapper:
   * If client is logged in, execute immediately.
   * If not, remember the action, set a friendly explanation message, and open verification modal.
   */
  // An account alone is not a client in the CRM (utils/crmLeadViews isSignupOnly). Someone registered who now asks to
  // call or message us is one: the server joins this to their file and gives it to a salesperson. Once per device.
  const tellContactWish = useCallback((account, kind, subject) => {
    const phone = account?.whatsapp || account?.phone;
    if (!phone || !isContactGate(kind)) return;
    const key = `oneline_contact_wish:${phoneKey(phone)}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch { /* storage unavailable: the server folds a repeat into the same file */ }
    const now = new Date().toISOString();
    saveLead(sanitizeObject({
      id: `lead-wish-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: account.name, phone, whatsapp: phone, source: 'تسجيل حساب بالموقع', type: 'account', status: 'new',
      createdAt: now, timestamp: now,
      notes: `كان عايز ${kind === 'call' ? 'يتصل بينا' : 'يكلمنا واتساب'}${subject ? ` عن «${subject}»` : ''}. عنده حساب على الموقع.`
    })).catch((err) => console.warn('contact wish not sent:', err));
  }, []);

  const requireClientAuth = useCallback((actionCallback, actionType = 'favorite', propertyTitle = '') => {
    if (isClientAuthenticated) {
      tellContactWish(clientUser, actionType, propertyTitle);
      if (typeof actionCallback === 'function') {
        actionCallback();
      }
      return true;
    }

    // Prepare pending action
    setPendingAction(() => actionCallback);

    setAuthGate({ kind: actionType, subject: propertyTitle });
    setClientAuthModalOpen(true);
    if (isContactGate(actionType)) track('contact_gate', { kind: actionType, step: 'shown' });
    return false;
  }, [isClientAuthenticated, clientUser, tellContactWish]);

  /** Closed without finishing: what was waiting is dropped, so opening an account later does not start an old call or chat */
  const closeClientAuth = useCallback(() => {
    setClientAuthModalOpen(false);
    setPendingAction(null);
    setAuthGate({ kind: 'account', subject: '' });
  }, []);

  /**
   * Step 1: Initiate Client Registration & Generate Security Code
   * Validates name, email, and phone according to the selected country format.
   */
  const initiateClientRegistration = useCallback(({ name, email, whatsapp, country = '+20' }) => {
    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const rawPhoneDigits = (whatsapp || '').trim().replace(/[^0-9]/g, '');

    // 1. Validate Name (at least 3 characters)
    if (!cleanName || cleanName.length < 3) {
      throw new Error(isAr ? 'يرجى إدخال اسم صحيح لا يقل عن 3 أحرف' : 'Please enter a valid full name (at least 3 characters)');
    }

    // 2. Email is optional now (name + a valid WhatsApp number are enough); check its format only when given
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (cleanEmail && !emailRegex.test(cleanEmail)) {
      throw new Error(isAr ? 'يرجى إدخال بريد إلكتروني صحيح (مثال: name@domain.com)' : 'Please enter a valid email address');
    }

    // 3. Validate Phone with Country Regex (guarantees data authenticity)
    const countryObj = SUPPORTED_COUNTRIES.find(c => c.code === country) || SUPPORTED_COUNTRIES[0];
    if (!rawPhoneDigits) {
      throw new Error(isAr ? 'يرجى إدخال رقم الواتساب' : 'Please enter a WhatsApp number');
    }

    if (countryObj?.regex && !countryObj.regex.test(rawPhoneDigits)) {
      throw new Error(
        isAr 
          ? `رقم الواتساب غير متوافق مع صيغة ${countryObj.name} (${countryObj.placeholder})` 
          : `Invalid WhatsApp number for ${countryObj.name} (${countryObj.placeholder})`
      );
    }

    // Format clean international phone number for display & wa.me (handles a leading 0 and a
    // pasted number that already carries the country code, so it never doubles it)
    const fullInternationalPhone = intlPhone(country, rawPhoneDigits);

    // Generate a memorable 4-digit code (e.g. 7482)
    const code = String(Math.floor(1000 + Math.random() * 9000));
    const token = `1L-${code}`;

    const session = {
      name: cleanName,
      email: cleanEmail,
      whatsapp: fullInternationalPhone,
      localPhone: rawPhoneDigits,
      country,
      countryFlag: countryObj?.flag || '🇪🇬',
      countryName: countryObj?.name || 'Egypt',
      code,
      token,
      createdAt: Date.now()
    };

    setVerificationSession(session);

    // Build the authentic WhatsApp verification message
    const msg = isAr
      ? `🔐 *طلب توثيق وتفعيل حساب عميل — منصة 1Line العقارية سوهاج*\n` +
        `───────────────────────\n` +
        `👤 *الاسم الكريم:* ${cleanName}\n` +
        `📧 *البريد الإلكتروني:* ${cleanEmail}\n` +
        `📱 *رقم الواتساب:* ${fullInternationalPhone} (${countryObj?.flag || ''} ${countryObj?.name || country})\n` +
        `🔑 *رمز التوثيق المعتمد:* ${token}\n` +
        `───────────────────────\n` +
        `أرجو اعتماد حسابي لتفعيل حفظ العقارات المفضلة، والمقارنات الذكية، واستلام تحديثات السوق العقاري بسوهاج فوراً.`
      : `🔐 *1Line Sohag Client Verification*\nName: ${cleanName}\nEmail: ${cleanEmail}\nWhatsApp: ${fullInternationalPhone}\nVerification Token: ${token}`;

    const waUrl = getWhatsAppUrl(msg);

    return {
      session,
      whatsappUrl: waUrl
    };
  }, [isAr]);

  // Bring back the favourites saved under this number on this device, merged with current ones
  const restoreSavedFavorites = useCallback((phone) => {
    const phoneDigits = phoneKey(phone);
    let clientSavedFavs = [];
    if (phoneDigits) {
      try {
        const raw = localStorage.getItem(`oneline_client_favorites_${phoneDigits}`);
        if (raw) clientSavedFavs = JSON.parse(raw);
      } catch { /* storage unavailable — non-fatal */ }
    }
    const mergedFavs = Array.from(new Set([
      ...(Array.isArray(clientSavedFavs) ? clientSavedFavs : []),
      ...(Array.isArray(favorites) ? favorites : [])
    ]));
    if (mergedFavs.length > 0 && typeof restoreFavorites === 'function') {
      restoreFavorites(mergedFavs);
    }
  }, [favorites, restoreFavorites]);

  /**
   * Step 2: Finalize Client Verification & Activate
   * Solution 2 Handshake: Direct activation upon sending WhatsApp message without confusing code mismatch errors.
   */
  const completeClientVerification = useCallback(async (codeEntered = '', explicitSession = null, options = {}) => {
    const sessionToUse = explicitSession || verificationSession;
    if (!sessionToUse) {
      throw new Error(isAr ? 'لا توجد جلسة تفعيل جارية، يرجى ملء البيانات أولاً' : 'No active verification session');
    }

    // If an explicit code was supplied and differs from session code, validate it.
    // Otherwise, allow direct handshake completion seamlessly.
    const cleanEntered = (codeEntered || '').trim().replace(/^1L-/i, '');
    if (cleanEntered && cleanEntered !== sessionToUse.code) {
      throw new Error(isAr ? 'رمز التأكيد غير مطابق، يرجى التأكد وإعادة المحاولة' : 'Verification code mismatch');
    }

    const nowIso = new Date().toISOString();
    // Same number registered on this device before: same account, and no second lead in the CRM
    const known = findAccount(localStorage, sessionToUse.whatsapp);
    const verifiedAccount = {
      id: known?.id || `client_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: sessionToUse.name,
      email: sessionToUse.email,
      whatsapp: sessionToUse.whatsapp,
      phone: sessionToUse.whatsapp,
      country: sessionToUse.country || '+20',
      countryFlag: sessionToUse.countryFlag || '🇪🇬',
      verified: true,
      verifiedAt: nowIso,
      verificationToken: sessionToUse.token,
      // Nothing has checked the number yet: the team confirms it when the WhatsApp message with
      // this code arrives from the same number. `verified` only unlocks favourites on this device.
      verificationMethod: 'whatsapp_pending',
      // A device-local account (favourites on this phone), not a checked identity — see the note above
      role: 'client'
    };

    // Save client state
    setClientUser(verifiedAccount);
    localStorage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(verifiedAccount));

    // Track visitor identity
    identifyVisitor({
      name: verifiedAccount.name,
      phone: verifiedAccount.whatsapp,
      type: 'client'
    });

    // Register lead in CRM pipeline with full verified metadata (a number registered on another device has one already)
    const alreadyClient = known || registeredElsewhere.current === phoneKey(sessionToUse.whatsapp);
    if (alreadyClient) tellContactWish(verifiedAccount, authGate.kind, authGate.subject);
    if (typeof handleAddNewLead === 'function' && !alreadyClient) {
      try {
        await handleAddNewLead(sanitizeObject({
          name: verifiedAccount.name,
          email: verifiedAccount.email,
          whatsapp: verifiedAccount.whatsapp,
          phone: verifiedAccount.whatsapp,
          source: 'تسجيل حساب بالموقع',
          type: 'account',
          notes: `${isContactGate(authGate.kind) ? `كان عايز ${authGate.kind === 'call' ? 'يتصل بينا' : 'يكلمنا واتساب'}${authGate.subject ? ` عن «${authGate.subject}»` : ''}. ` : ''}سجّل حساب عميل على الموقع (المفضلة والمقارنات). الرقم لسه متأكدش: لو وصلت رسالة واتساب فيها الكود ${verifiedAccount.verificationToken} من نفس الرقم يبقى الرقم صحيح. (${verifiedAccount.countryFlag} ${verifiedAccount.country})`
        }));
      } catch (err) {
        console.warn('Auto CRM lead sync warning:', err);
      }
    }

    restoreSavedFavorites(sessionToUse.whatsapp);
    saveAccountRemote(verifiedAccount);

    // Close modal unless caller wants to manage the success screen
    if (!options?.keepModalOpen) {
      setClientAuthModalOpen(false);
      setVerificationSession(null);
    }

    // Toast celebratory message
    if (!options?.silentToast && typeof triggerToast === 'function') {
      triggerToast(
        isAr 
          ? `أهلاً بيك يا ${verifiedAccount.name}، حسابك اتفتح.`
          : `Welcome ${verifiedAccount.name}, your account is open.`,
        'success'
      );
    }

    // Execute pending action if one was suspended
    if (typeof pendingAction === 'function') {
      setTimeout(() => {
        try {
          pendingAction({ tab: options?.tab, code: verifiedAccount.verificationToken });
        } catch (e) {
          console.error('Error running pending action after verification:', e);
        }
        setPendingAction(null);
      }, 250);
    }

    return verifiedAccount;
  }, [verificationSession, isAr, handleAddNewLead, restoreSavedFavorites, triggerToast, pendingAction, authGate, tellContactWish]);

  /**
   * One-Click Direct Activation:
   * Validates client info, sets up WhatsApp verification message, and immediately activates the account.
   */
  const activateClientDirectly = useCallback(async ({ name, email, whatsapp, country = '+20' }, options = {}) => {
    const regResult = initiateClientRegistration({ name, email, whatsapp, country });
    const verifiedAccount = await completeClientVerification('', regResult.session, options);
    return {
      session: regResult.session,
      whatsappUrl: regResult.whatsappUrl,
      verifiedAccount
    };
  }, [initiateClientRegistration, completeClientVerification]);

  /**
   * «عندي حساب»: a client comes back with their WhatsApp number, on the device they registered on.
   * For a number registered elsewhere the server only says so: a phone number is not proof of who is asking,
   * so the client types their name again on this device ('other-device').
   * Returns { ok: true, account } or { ok: false, reason: 'invalid' | 'unknown' | 'other-device' | 'offline' }.
   */
  const signInClient = useCallback(async ({ whatsapp, country = '+20', tab = null }) => {
    const raw = String(whatsapp || '').replace(/\D/g, '');
    const countryObj = SUPPORTED_COUNTRIES.find((c) => c.code === country) || SUPPORTED_COUNTRIES[0];
    if (!raw || (countryObj?.regex && !countryObj.regex.test(raw))) return { ok: false, reason: 'invalid' };
    const fullPhone = intlPhone(country, raw);
    const known = findAccount(localStorage, fullPhone);
    if (!known) {
      const remote = await lookupAccountRemote(fullPhone);
      if (remote === null) return { ok: false, reason: 'offline' };
      if (!remote.exists) return { ok: false, reason: 'unknown' };
      registeredElsewhere.current = phoneKey(fullPhone);
      return { ok: false, reason: 'other-device' };
    }

    const account = { ...known, verified: true, lastSignInAt: new Date().toISOString() };
    setClientUser(account);
    restoreSavedFavorites(account.whatsapp);
    setClientAuthModalOpen(false);
    setVerificationSession(null);
    if (typeof triggerToast === 'function') {
      triggerToast(isAr ? `أهلاً بيك تاني يا ${account.name} 👋` : `Welcome back, ${account.name}`, 'success');
    }
    if (typeof pendingAction === 'function') {
      setTimeout(() => {
        try { pendingAction({ tab }); } catch (e) { console.error('Error running pending action after sign-in:', e); }
        setPendingAction(null);
      }, 250);
    }
    return { ok: true, account };
  }, [isAr, triggerToast, pendingAction, restoreSavedFavorites]);

  /**
   * Client Logout
   */
  const logoutClient = useCallback(({ forgetDevice = false } = {}) => {
    // 1. Back up client favorites before clearing (or, on a shared device, forget the account)
    if (clientUser && forgetDevice) {
      const phone = clientUser.whatsapp || clientUser.phone;
      forgetAccount(localStorage, phone);
      try { localStorage.removeItem(`oneline_client_favorites_${phoneKey(phone)}`); } catch { /* non-fatal */ }
    } else if (clientUser) {
      const phoneDigits = (clientUser.whatsapp || clientUser.phone || clientUser.id || '').replace(/[^0-9]/g, '');
      if (phoneDigits && Array.isArray(favorites)) {
        try {
          localStorage.setItem(`oneline_client_favorites_${phoneDigits}`, JSON.stringify(favorites));
        } catch { /* storage unavailable — non-fatal */ }
      }
    }

    // 2. Clear client session
    setClientUser(null);
    localStorage.removeItem(CLIENT_STORAGE_KEY);

    // 3. Purge active browser favorites & comparisons immediately
    if (typeof clearFavorites === 'function') {
      clearFavorites(true);
    }
    if (typeof clearCompare === 'function') {
      clearCompare();
    }
    try {
      localStorage.removeItem('oneline_favorites');
    } catch { /* storage unavailable — non-fatal */ }

    if (typeof triggerToast === 'function') {
      triggerToast(isAr ? 'تم تسجيل خروج حساب العميل بنجاح' : 'Client logged out', 'info');
    }
  }, [clientUser, favorites, clearFavorites, clearCompare, triggerToast, isAr]);

  /**
   * Update Client Profile Details
   */
  const updateClientProfile = useCallback((updatedFields = {}) => {
    setClientUser((prev) => {
      if (!prev) return null;
      const updated = {
        ...prev,
        ...updatedFields,
        updatedAt: new Date().toISOString()
      };
      localStorage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(updated));
      return updated;
    });

    if (typeof triggerToast === 'function') {
      triggerToast(isAr ? 'تم تحديث بيانات حسابك بنجاح 💾' : 'Profile updated successfully!', 'success');
    }
  }, [triggerToast, isAr]);

  const value = {
    clientUser,
    isClientAuthenticated,
    clientAuthModalOpen,
    setClientAuthModalOpen,
    authGate,
    verificationSession,
    requireClientAuth,
    closeClientAuth,
    initiateClientRegistration,
    completeClientVerification,
    activateClientDirectly,
    signInClient,
    logoutClient,
    updateClientProfile
  };

  return (
    <ClientAuthContext.Provider value={value}>
      {children}
    </ClientAuthContext.Provider>
  );
}

export function useClientAuth() {
  const context = useContext(ClientAuthContext);
  if (!context) {
    throw new Error('useClientAuth must be used within a ClientAuthProvider');
  }
  return context;
}
