import { AlertTriangle } from 'lucide-react';
import { useProperties } from '../../context/PropertiesContext';
import './alert-health-banner.css';

// Why the client list did not load, in words the team can act on. The code stays visible for whoever checks Firebase.
const REASONS = {
  'permission-denied': {
    ar: 'قاعدة البيانات رفضت الطلب: غالبًا التحقق من الجهاز (App Check) فشل على المتصفح ده، أو صلاحيات الحساب اتغيّرت.',
    en: 'Database denied the request: App Check may have failed on this browser, or account permissions changed.'
  },
  'resource-exhausted': {
    ar: 'حد الاستخدام اليومي لقاعدة البيانات خلص. البيانات هترجع لما الحد يتجدد أو الخطة تتغيّر.',
    en: 'Daily database quota exceeded. Data will return once the quota resets or the plan is upgraded.'
  },
  unavailable: {
    ar: 'مفيش اتصال بقاعدة البيانات دلوقتي.',
    en: 'Database is currently unavailable.'
  },
  unauthenticated: {
    ar: 'جلسة الدخول انتهت. اخرج وادخل تاني.',
    en: 'Your session expired. Please sign out and sign in again.'
  },
};

/** Shown at the top of the CRM when the clients could not be loaded: pages full of zeros said nothing about why. */
export default function LeadsLoadError({ lang = 'ar' }) {
  const { leadsError } = useProperties();
  if (!leadsError) return null;
  const isAr = lang !== 'en';
  const reason = REASONS[leadsError]?.[isAr ? 'ar' : 'en'] || (isAr ? 'حصل خطأ في قاعدة البيانات.' : 'A database error occurred.');
  return (
    <div className="crm-alert-health" role="alert">
      <AlertTriangle size={18} aria-hidden="true" />
      <p>
        {isAr ? 'العملاء مش بيتحمّلوا، فالأرقام اللي تحت مش صحيحة.' : 'Clients failed to load, so the figures below are incomplete.'}{' '}
        {reason}
        {' '}<bdi dir="ltr">({leadsError})</bdi>
      </p>
      <div className="crm-alert-health__actions">
        <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => window.location.reload()}>
          {isAr ? 'حدّث الصفحة' : 'Reload page'}
        </button>
      </div>
    </div>
  );
}
