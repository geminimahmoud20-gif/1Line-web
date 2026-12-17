import { Download, Database, Upload, RefreshCw, CheckCircle2, XCircle, ShieldCheck } from 'lucide-react';
import { Badge } from '../ui';
import './backup-tab.css';

const fmtWhen = (at, isAr) => {
  const d = at?.toDate ? at.toDate() : (at ? new Date(at) : null);
  if (!d || Number.isNaN(d.getTime())) return isAr ? '—' : '—';
  return d.toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function HistoryRow({ entry, isAr }) {
  const ok = entry.status !== 'failed';
  const scheduled = entry.type === 'scheduled';
  return (
    <div className="backup-history-row">
      {ok
        ? <CheckCircle2 size={16} className="backup-history-row__icon--ok" />
        : <XCircle size={16} className="backup-history-row__icon--fail" />}
      <div className="backup-history-row__body">
        <div className="backup-history-row__title">
          {scheduled ? (isAr ? 'نسخة تلقائية يومية' : 'Scheduled daily backup') : (isAr ? 'نسخة يدوية' : 'Manual backup')}
          {' · '}{fmtWhen(entry.at, isAr)}
        </div>
        <div className="backup-history-row__meta">
          {ok
            ? (entry.totalDocuments != null
              ? (isAr ? `${entry.totalDocuments} مستند، ${entry.collectionsCount ?? ''} مجموعة` : `${entry.totalDocuments} docs across ${entry.collectionsCount ?? ''} collections`)
              : (isAr ? 'تمت بنجاح' : 'Completed'))
            : (entry.error || (isAr ? 'فشلت' : 'Failed'))}
        </div>
      </div>
      <Badge tone={ok ? 'success' : 'danger'}>{ok ? (isAr ? 'نجحت' : 'OK') : (isAr ? 'فشلت' : 'Failed')}</Badge>
    </div>
  );
}

export default function SystemBackupTab({
  handleExportBackup,
  handleImportBackup,
  isAr,
  exporting = false,
  restoring = false,
  history = [],
  historyLoading = false,
  onRefreshHistory
}) {
  const successCount = history.filter((h) => h.status !== 'failed').length;
  const successRate = history.length ? Math.round((successCount / history.length) * 100) : null;

  return (
    <div className="crm-dashboard-stack animate-fadeIn">
      <div className="crm-card" style={{ padding: '28px', maxWidth: '920px', margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px', borderBottom: '1px solid var(--crm-line)', paddingBottom: '16px' }}>
          <div style={{
            background: 'var(--crm-accent-soft)',
            color: 'var(--crm-accent-text)',
            padding: '10px',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <Database size={24} style={{ color: 'var(--crm-accent)' }} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h3 style={{ margin: 0, fontSize: 'var(--crm-text-lg)', color: 'var(--crm-ink)', fontWeight: 800 }}>
                {isAr ? 'البيانات والنسخ الاحتياطي وإدارة المنظومة' : 'Database Backups & System Administration'}
              </h3>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)' }}>
              {isAr ? 'خاص بالمدير العام' : 'Super Admin only'}
            </p>
          </div>
        </div>

        <div className="backup-info-note">
          <ShieldCheck size={18} className="backup-info-note__icon" />
          <p className="backup-info-note__text">
            {isAr
              ? 'قاعدة البيانات كلها (العملاء والعقارات والمشاريع والطلبات والإعدادات) بتتاخد منها نسخة احتياطية كاملة ومشفّرة تلقائياً كل يوم (GitHub Actions)، ومحفوظة 30 يوم. الأدوات هنا للنسخ السريع اليدوي بس، لو محتاج تاخد نسخة أو تسترجع بيانات دلوقتي.'
              : 'The entire database already gets a full, encrypted automatic backup every night (GitHub Actions), kept for 30 days. The tools below are for a quick manual backup or restore, right now.'}
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
          {/* Backup Box */}
          <div style={{ background: 'var(--crm-subtle)', border: '1px solid var(--crm-line)', borderRadius: '14px', padding: '24px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <h4 style={{ margin: '0 0 10px 0', color: 'var(--crm-accent-text)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: 'var(--crm-text-base)', fontWeight: 700 }}>
                <Download size={18} />
                <span>{isAr ? 'تنزيل نسخة احتياطية' : 'Download Backup'}</span>
              </h4>
              <p style={{ fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)', marginBottom: '20px', lineHeight: '1.6' }}>
                {isAr
                  ? 'تصدير العملاء والعقارات والمشاريع والطلبات والإعدادات كملف JSON واحد، مشفّر بكلمة سر تختارها إنت — من غيرها محدش يقدر يفتح الملف.'
                  : 'Exports leads, properties, projects, demands and settings as one JSON file, encrypted with a passphrase you choose — nobody can open the file without it.'}
              </p>
            </div>
            <button
              type="button"
              className="crm-btn-primary-gold"
              onClick={handleExportBackup}
              disabled={exporting}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              <Database size={15} />
              <span>
                {exporting
                  ? (isAr ? 'جاري تجهيز النسخة من السحابة...' : 'Preparing backup from the cloud...')
                  : (isAr ? 'تحميل نسخة احتياطية مشفّرة' : 'Download encrypted backup')}
              </span>
            </button>
          </div>

          {/* Restore Box */}
          <div style={{ background: 'var(--crm-danger-soft)', border: '1px solid var(--crm-danger-line)', borderRadius: '14px', padding: '24px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <h4 style={{ margin: '0 0 10px 0', color: 'var(--crm-danger)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: 'var(--crm-text-base)', fontWeight: 700 }}>
                <Upload size={18} />
                <span>{isAr ? 'استعادة قاعدة البيانات' : 'Restore Database'}</span>
              </h4>
              <p style={{ fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)', marginBottom: '20px', lineHeight: '1.6' }}>
                {isAr
                  ? '⚠️ استعادة ملف (مشفّر أو قديم غير مشفّر) بتضيف بس اللي ناقص — السجلات الموجودة حالياً متتغيرش.'
                  : 'Restoring a file (encrypted or an older plain one) only adds what is missing — existing records are left unchanged.'}
              </p>
            </div>
            <label
              style={{
                width: '100%',
                padding: '10px 16px',
                cursor: restoring ? 'wait' : 'pointer',
                background: 'var(--crm-card)',
                color: 'var(--crm-danger)',
                border: '1px solid var(--crm-danger-line)',
                borderRadius: '10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                fontWeight: 700,
                fontSize: 'var(--crm-text-sm)',
                boxSizing: 'border-box',
                transition: 'all 0.2s ease',
                opacity: restoring ? 0.6 : 1
              }}
            >
              <Upload size={15} />
              <span>
                {restoring
                  ? (isAr ? 'جاري الاستعادة...' : 'Restoring...')
                  : (isAr ? 'رفع واستعادة ملف' : 'Upload & restore file')}
              </span>
              <input
                type="file"
                accept=".json"
                onChange={handleImportBackup}
                disabled={restoring}
                style={{ display: 'none' }}
              />
            </label>
          </div>
        </div>

        {/* Backup history */}
        <div className="backup-history">
          <div className="backup-history__head">
            <h4 className="backup-history__title">
              {isAr ? 'سجل النسخ الاحتياطية' : 'Backup history'}
              {successRate != null && (
                <span className="backup-history__rate">
                  {isAr ? `نسبة النجاح آخر ${history.length}: ${successRate}%` : `Success rate (last ${history.length}): ${successRate}%`}
                </span>
              )}
            </h4>
            <button type="button" onClick={onRefreshHistory} disabled={historyLoading} className="backup-history__refresh">
              <RefreshCw size={14} className={historyLoading ? 'animate-spin' : ''} />
              {isAr ? 'تحديث' : 'Refresh'}
            </button>
          </div>
          {history.length === 0 && !historyLoading && (
            <p className="backup-history__empty">
              {isAr ? 'لسه مفيش نسخ مسجّلة.' : 'No backup runs logged yet.'}
            </p>
          )}
          {history.map((entry) => <HistoryRow key={entry.id} entry={entry} isAr={isAr} />)}
        </div>
      </div>
    </div>
  );
}
