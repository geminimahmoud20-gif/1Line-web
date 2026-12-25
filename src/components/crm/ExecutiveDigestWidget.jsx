import { useState, useMemo } from 'react';
import { Copy, Share2 } from 'lucide-react';
import { generateExecutiveDigest } from '../../utils/executiveDigest';
import { moneyParts } from '../../utils/reportMetrics';
import { Button, KpiRow, KpiTile } from '../ui';
import ReportFold from './ReportFold';

/** The morning message the owner sends the team: its four numbers, and the text ready to send */
export default function ExecutiveDigestWidget({
  leads = [],
  properties = [],
  tasks = [],
  lang = 'ar',
  triggerToast
}) {
  const isAr = lang === 'ar';
  const L = (ar, en) => (isAr ? ar : en);
  const [showFullText, setShowFullText] = useState(false);

  const digest = useMemo(() => {
    return generateExecutiveDigest({ leads, properties, tasks, isAr });
  }, [leads, properties, tasks, isAr]);

  const cash = moneyParts(digest.cashflow.horizon30d, isAr);

  const handleShareWhatsApp = () => {
    navigator.clipboard?.writeText?.(digest.whatsappDigestText);
    const waUrl = `https://wa.me/?text=${encodeURIComponent(digest.whatsappDigestText)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    triggerToast?.(isAr ? 'تم فتح واتساب ونسخ الملخص التنفيذي بنجاح!' : 'Executive digest copied & WhatsApp opened!', 'success');
  };

  const handleCopyOnly = () => {
    navigator.clipboard?.writeText?.(digest.whatsappDigestText);
    triggerToast?.(isAr ? 'تم نسخ التقرير التنفيذي للحافظة' : 'Copied to clipboard', 'info');
  };

  return (
    <ReportFold title={L('ملخص الصباح للواتساب', 'Morning digest for WhatsApp')} note={digest.dateStr}>
      <KpiRow label={L('ملخص الصباح', 'Morning digest')}>
        <KpiTile label={L('عملاء آخر 24 ساعة', 'New in 24 hours')} value={digest.newLeadsCount} tone="info" />
        <KpiTile label={L('معاينات النهارده', 'Viewings today')} value={digest.visitsTodayCount} tone="accent" />
        <KpiTile label={L('مهام متأخرة حرجة', 'Critical late tasks')} value={digest.sla.criticalCount} tone={digest.sla.criticalCount ? 'danger' : 'success'} />
        <KpiTile label={L('عمولات متوقعة في 30 يوم', 'Expected in 30 days')} value={cash.value} unit={cash.unit} digits={cash.digits} tone="success" />
      </KpiRow>
      <div className="pr-hub__actions">
        <Button size="sm" icon={<Share2 size={16} aria-hidden="true" />} onClick={handleShareWhatsApp}>{L('ابعته على واتساب', 'Send on WhatsApp')}</Button>
        <Button size="sm" variant="secondary" icon={<Copy size={16} aria-hidden="true" />} onClick={handleCopyOnly}>{L('نسخ', 'Copy')}</Button>
        <Button size="sm" variant="ghost" aria-expanded={showFullText} onClick={() => setShowFullText((v) => !v)}>{showFullText ? L('إخفاء نص الرسالة', 'Hide the message') : L('معاينة نص الرسالة', 'Preview the message')}</Button>
      </div>
      {showFullText && <pre className="pr-digest">{digest.whatsappDigestText}</pre>}
    </ReportFold>
  );
}
