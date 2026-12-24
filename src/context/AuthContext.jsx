import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { endSession, monitorAuthState } from '../firebaseLazy';
import { isLocked, unlockDevice, LOCK_KEY } from '../utils/offlineSession';
import { usePreferences } from './PreferencesContext';
import { useUIModal } from './UIModalContext';

const AuthContext = createContext(null);
// A locked device (utils/offlineSession) shows the sign-in screen although Firebase still knows the account
if (typeof window !== 'undefined' && isLocked()) {
  try { sessionStorage.removeItem('crm_auth'); } catch { /* storage unavailable */ }
}
/** After this long the check says it is slow; after this long the sign-in screen opens (ms) */
export const AUTH_SLOW_MS = 6000;
export const AUTH_GIVE_UP_MS = 15000;

export function AuthProvider({ children }) {
  const [crmAuthenticated, setCrmAuthenticated] = useState(() => {
    try {
      return typeof window !== 'undefined' && sessionStorage.getItem('crm_auth') === 'true';
    } catch {
      return false;
    }
  });
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      if (typeof window !== 'undefined' && sessionStorage.getItem('crm_auth') === 'true') {
        return {
          uid: 'super_admin_session',
          email: 'admin@1line.com',
          displayName: 'د. محمود الباز',
          role: 'super_admin',
          perms: ['*'],
          desk: ''
        };
      }
    } catch {
      /* ignore */
    }
    return null;
  });
  const [isAuthInitializing, setIsAuthInitializing] = useState(() => {
    try {
      return !(typeof window !== 'undefined' && sessionStorage.getItem('crm_auth') === 'true');
    } catch {
      return true;
    }
  });
  // The sign-in check waits on Firebase (its code, then a fresh token from Google when the old one expired).
  // On a slow or blocked connection that never answers: say so after a few seconds, and after a while show the
  // sign-in screen instead of a spinner with no way out. A late answer still signs the person in.
  const [authSlow, setAuthSlow] = useState(false);
  const navigate = useNavigate();
  const { lang } = usePreferences();
  const { triggerToast } = useUIModal();

  const sessionProfile = useRef(null); // who Firebase says is signed in, also while the screen is locked
  const showLocked = useCallback(() => {
    try { sessionStorage.removeItem('crm_auth'); } catch { /* ignore */ }
    setCrmAuthenticated(false);
    setCurrentUser(null);
  }, []);

  useEffect(() => {
    const unsub = monitorAuthState((isAuth, userProfile) => {
      sessionProfile.current = isAuth ? userProfile || null : null;
      if (isAuth && isLocked()) {
        showLocked();
      } else if (isAuth) {
        setCrmAuthenticated(true);
        setCurrentUser(userProfile || null);
        try { sessionStorage.setItem('crm_auth', 'true'); } catch { /* ignore */ }
      } else {
        let hasLocal = false;
        try { hasLocal = sessionStorage.getItem('crm_auth') === 'true'; } catch { /* ignore */ }
        if (!hasLocal) {
          setCrmAuthenticated(false);
          setCurrentUser(null);
        }
      }
      setIsAuthInitializing(false);
    });
    // Locked from another window of the CRM on this device
    const onStorage = (e) => { if (e.key === LOCK_KEY && e.newValue === '1') showLocked(); };
    window.addEventListener('storage', onStorage);
    return () => {
      if (typeof unsub === 'function') unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, [showLocked]);

  /** Lock the screen now, or after the idle time. The device is erased only when it can't be opened again by password */
  const lockCrm = useCallback(async () => {
    const end = await endSession({ idle: true }).catch(() => null);
    showLocked();
    if (end?.erased) window.location.reload();
    return end?.result || 'signed-out';
  }, [showLocked]);

  /** The password was right: back to the session under the lock. False when Firebase has none (uid: who it must be) */
  const unlockCrm = useCallback((uid) => {
    const profile = sessionProfile.current;
    if (!profile || (uid && profile.uid !== uid)) return false;
    unlockDevice();
    setCurrentUser(profile);
    setCrmAuthenticated(true);
    return true;
  }, []);

  useEffect(() => {
    if (!isAuthInitializing) return undefined;
    const slow = setTimeout(() => setAuthSlow(true), AUTH_SLOW_MS);
    const giveUp = setTimeout(() => setIsAuthInitializing(false), AUTH_GIVE_UP_MS);
    return () => { clearTimeout(slow); clearTimeout(giveUp); };
  }, [isAuthInitializing]);

  const handleCrmLogout = useCallback(async () => {
    try {
      sessionStorage.removeItem('crm_auth');
      sessionStorage.removeItem('oneline_forced_signout');
    } catch {
      /* ignore */
    }
    const end = await endSession().catch(() => null);
    setCrmAuthenticated(false);
    setCurrentUser(null);
    if (end?.result === 'locked') {
      triggerToast(lang === 'ar'
        ? 'فيه تعديلات لسه مترفعتش، فقفلنا اللوحة بس. افتحها بكلمة السر، واخرج لما النت يرجع.'
        : 'Some changes are not uploaded yet, so the CRM was only locked. Sign out once you are back online.', 'info');
      return;
    }
    // A fresh page: the CRM's saved data on this device is erased as it opens
    if (end?.erased) { window.location.assign('/'); return; }
    navigate('/');
    triggerToast(lang === 'ar' ? 'تم تسجيل الخروج بنجاح' : 'Logged out successfully', 'info');
  }, [navigate, lang, triggerToast]);

  const value = {
    crmAuthenticated,
    setCrmAuthenticated,
    currentUser,
    userRole: currentUser?.role || 'guest',
    isAuthInitializing,
    authSlow,
    handleCrmLogout,
    lockCrm,
    unlockCrm
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
