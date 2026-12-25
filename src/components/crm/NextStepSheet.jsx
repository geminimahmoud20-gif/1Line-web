import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Modal, Button, Input } from '../ui';
import { buildTask, dayKeyFrom, KINDS, dueFromPreset } from '../../utils/tasks';
import { suggestNextStep, composeDue } from '../../utils/nextStep';
import { isSellerLead, localDayKey, lostReasonsFor } from '../../utils/crmLeadViews';
import { boardStagesFor } from '../../utils/leadPipeline';
import { PROGRESS_STAGE_IDS } from '../../utils/dealStages';
import { addTask } from '../../firebaseLazy';
import { AlertTriangle, Building, Calendar, CircleEllipsis, FileText, MessageSquare, Phone } from 'lucide-react';
import { cx } from '../ui/cx';
import './lead-drawer.css';
import './next-step.css';

const CONTACT_CHANNELS = [
  { id: 'whatsapp', label_ar: 'واتساب', label_en: 'WhatsApp', icon: <MessageSquare size={16} aria-hidden="true" /> },
  { id: 'call', label_ar: 'اتصال هاتف', label_en: 'Phone Call', icon: <Phone size={16} aria-hidden="true" /> },
  { id: 'visit', label_ar: 'معاينة ميدانية', label_en: 'Viewing', icon: <Calendar size={16} aria-hidden="true" /> },
  { id: 'meeting', label_ar: 'اجتماع في المكتب', label_en: 'Office Meeting', icon: <Building size={16} aria-hidden="true" /> },
  { id: 'note', label_ar: 'ملاحظة داخلية', label_en: 'Internal Note', icon: <FileText size={16} aria-hidden="true" /> }
];

const QUICK_DAYS = [['today', 'النهارده', 'Today'], ['tomorrow', 'بكرة', 'Tomorrow'], ['3d', 'بعد 3 أيام', 'In 3 days'], ['week', 'الأسبوع الجاي', 'Next week'], ['2w', 'بعد أسبوعين', 'In 2 weeks'], ['month', 'بعد شهر', 'In a month']];
const quickDay = (id) => (id === 'month' ? dayKeyFrom(Date.now(), 30) : id === '2w' ? dayKeyFrom(Date.now(), 14) : dueFromPreset(id));
const KIND_ICONS = { call: Phone, whatsapp: MessageSquare, visit: Calendar, meeting: Building, docs: FileText };

export default function NextStepSheet({
  lead,
  outcomeId,
  initialChannel = 'whatsapp',
  targetStage: propTargetStage,
  stages = [],
  me,
  isAr = true,
  // Asked before anything is saved: a refusal's text stays here with what was typed; null means the caller took over
  beforeSave,
  onSaved,
  onStageOnly,
  onSkip,
  onClose
}) {
  const formId = useId();
  const isSeller = isSellerLead(lead || {}) || lead?.type === 'seller';
  const currentStageId = lead?.status || 'new';

  const stagesList = useMemo(() => {
    if (stages && stages.length > 0) return stages;
    return boardStagesFor(lead || {});
  }, [stages, lead]);

  // Determine default target stage
  const currentIdx = PROGRESS_STAGE_IDS.indexOf(currentStageId);
  const defaultNextStage = propTargetStage || (currentIdx >= 0 && currentIdx < PROGRESS_STAGE_IDS.length - 1 ? PROGRESS_STAGE_IDS[currentIdx + 1] : currentStageId);

  const [selectedStage, setSelectedStage] = useState(defaultNextStage);
  const [channel, setChannel] = useState(initialChannel || 'whatsapp');
  const [contactNote, setContactNote] = useState('');

  // Lost deal state
  const [lostReason, setLostReason] = useState(''); // chosen, never assumed: the reports count it
  const [lostNote, setLostNote] = useState('');
  const [scheduleTaskForLost, setScheduleTaskForLost] = useState(false);

  const [s] = useState(() => suggestNextStep(outcomeId, Date.now(), isSeller));
  
  // Smart default task title based on lead name and stage
  const defaultTitle = useMemo(() => {
    const firstName = String(lead?.name || '').split(' ').slice(0, 2).join(' ') || (isAr ? 'العميل' : 'Client');
    if (s?.title) return s.title;
    if (selectedStage === 'site_visit') return isAr ? `معاينة ميدانية للعقار مع ${firstName}` : `Viewing with ${firstName}`;
    if (selectedStage === 'negotiating') return isAr ? `جلسة تفاوض وعروض مع ${firstName}` : `Negotiation with ${firstName}`;
    if (selectedStage === 'closed') return isAr ? `إجراءات حجز وتعاقد ${firstName}` : `Closing for ${firstName}`;
    if (selectedStage === 'inactive') return isAr ? `متابعة وإعادة تنشيط: ${firstName}` : `Re-activate ${firstName}`;
    if (selectedStage === 'lost') return isAr ? `سجل خسارة صفقة ${firstName}` : `Lost record for ${firstName}`;
    return isAr ? `متابعة مع ${firstName}` : `Follow up with ${firstName}`;
  }, [s?.title, selectedStage, lead?.name, isAr]);

  const [title, setTitle] = useState(defaultTitle);
  const [kind, setKind] = useState(s?.kind || (selectedStage === 'site_visit' ? 'visit' : 'call'));
  const [priority] = useState(s?.priority || 'normal');
  const [day, setDay] = useState(s?.day || dueFromPreset('tomorrow'));
  const [time, setTime] = useState(s?.time || '11:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: 'nearest' }); }, [error]);

  const handleClose = () => {
    if (onClose) onClose();
    else if (onSkip) onSkip();
  };

  const handlePresetDay = (presetId) => setDay(quickDay(presetId));

  const handleStageSelect = (stId) => {
    setSelectedStage(stId);
    setError('');
    const firstName = String(lead?.name || '').split(' ').slice(0, 2).join(' ') || (isAr ? 'العميل' : 'Client');
    if (stId === 'site_visit') {
      setKind('visit');
      setTitle(isAr ? `معاينة ميدانية للعقار مع ${firstName}` : `Viewing with ${firstName}`);
    } else if (stId === 'negotiating') {
      setTitle(isAr ? `جلسة تفاوض وعروض مع ${firstName}` : `Negotiation with ${firstName}`);
    } else if (stId === 'inactive') {
      setTitle(isAr ? `متابعة وإعادة تنشيط: ${firstName}` : `Re-activate ${firstName}`);
      setDay(dayKeyFrom(undefined, 14));
    } else if (stId === 'closed') {
      setTitle(isAr ? `متابعة ما بعد التعاقد: ${firstName}` : `Post-closing follow up: ${firstName}`);
    }
  };

  const handleKindSelect = (kId) => {
    setKind(kId);
    const firstName = String(lead?.name || '').split(' ').slice(0, 2).join(' ') || (isAr ? 'العميل' : 'Client');
    if (kId === 'meeting') {
      setTitle(isAr ? `اجتماع في مقر الشركة مع ${firstName}` : `Office meeting with ${firstName}`);
    } else if (kId === 'visit') {
      setTitle(isAr ? `معاينة ميدانية للعقار مع ${firstName}` : `Viewing with ${firstName}`);
    } else if (kId === 'call') {
      setTitle(isAr ? `مكالمة متابعة مع ${firstName}` : `Follow up call with ${firstName}`);
    } else if (kId === 'whatsapp') {
      setTitle(isAr ? `إرسال عروض وتفاصيل بالواتساب لـ ${firstName}` : `WhatsApp follow up with ${firstName}`);
    }
  };

  const dueAt = composeDue(day, time, { needsTime: kind === 'visit' || kind === 'meeting' });

  const refused = () => {
    const why = beforeSave ? beforeSave({ newStage: selectedStage, lostReason: selectedStage === 'lost' ? lostReason : undefined }) : '';
    if (why) setError(why);
    return why !== '';
  };

  // 1. Save Task AND update stage
  const save = async (e) => {
    e?.preventDefault();

    if (selectedStage === 'lost' && !lostReason) {
      setError(isAr ? 'يرجى تحديد سبب خسارة الصفقة' : 'Please select a reason for the lost deal');
      return;
    }

    let task = null;
    const shouldCreateTask = selectedStage !== 'lost' || scheduleTaskForLost;

    if (shouldCreateTask) {
      const selectedDayKey = day ? localDayKey(day) : '';
      const todayKey = localDayKey();
      if (selectedDayKey && selectedDayKey < todayKey) {
        setError(isAr ? 'تاريخ المهمة يجب أن يكون اليوم أو تاريخاً لاحقاً' : 'Task date must be today or later');
        return;
      }
      task = buildTask({ title: title || defaultTitle, dueAt, priority, kind, lead, me });
    }

    if (refused()) return;
    setBusy(true);

    try {
      if (task) {
        await addTask(task);
      }
      onSaved?.(task, {
        newStage: selectedStage,
        note: contactNote.trim(),
        channel,
        lostReason: selectedStage === 'lost' ? lostReason : undefined,
        lostNote: selectedStage === 'lost' ? lostNote.trim() : undefined
      });
    } catch {
      setError(isAr ? 'تعذر حفظ البيانات، جرّب مرة أخرى' : 'Failed to save');
      setBusy(false);
    }
  };

  // 2. Update stage only without task
  const handleStageOnly = () => {
    if (selectedStage === 'lost' && !lostReason) {
      setError(isAr ? 'يرجى تحديد سبب خسارة الصفقة' : 'Please select a reason for the lost deal');
      return;
    }
    if (refused()) return;
    setBusy(true);
    onStageOnly?.(selectedStage, {
      note: contactNote.trim(),
      channel,
      lostReason: selectedStage === 'lost' ? lostReason : undefined,
      lostNote: selectedStage === 'lost' ? lostNote.trim() : undefined
    });
  };

  const targetStageObj = stagesList.find((s) => s.id === selectedStage);
  const targetStageLabel = targetStageObj ? (isAr ? targetStageObj.label_ar : targetStageObj.label_en) : selectedStage;

  const isLostStage = selectedStage === 'lost';
  const saveLabel = isLostStage
    ? (isAr ? 'سجّل الخسارة' : 'Confirm loss')
    : selectedStage === currentStageId ? (isAr ? 'حفظ' : 'Save') : (isAr ? `حفظ ونقل إلى «${targetStageLabel}»` : `Save & move to ${targetStageLabel}`);

  return (
    <Modal
      open
      dismissible
      onClose={handleClose}
      closeLabel={isAr ? 'إغلاق' : 'Close'}
      size="lg"
      title={isAr ? 'سجّل اللي حصل والخطوة الجاية' : 'Log the contact and the next step'}
      description={lead?.name || ''}
      footer={(
        <div className="crm-nextstep__footer">
          <Button variant="ghost" onClick={handleClose} disabled={busy}>{isAr ? 'إلغاء' : 'Cancel'}</Button>
          <div className="crm-nextstep__footer-actions">
            {!isLostStage && (
              <Button variant="secondary" onClick={handleStageOnly} disabled={busy} title={isAr ? 'تغيير المرحلة بدون تسجيل خطوة قادمة' : 'Change stage without next step'}>
                {isAr ? 'نقل المرحلة فقط' : 'Stage only'}
              </Button>
            )}
            <Button variant={isLostStage ? 'danger' : 'primary'} type="submit" form={formId} disabled={busy}>{saveLabel}</Button>
          </div>
        </div>
      )}
    >
      <form id={formId} onSubmit={save} className="ns">
        <fieldset className="ns__part">
          <legend>{isAr ? 'اتواصلت معاه إزاي؟' : 'How did you reach them?'}</legend>
          <div className="ns__chips">
            {CONTACT_CHANNELS.map((ch) => (
              <button type="button" key={ch.id} className="ns__chip" aria-pressed={channel === ch.id} onClick={() => setChannel(ch.id)}>{ch.icon}{isAr ? ch.label_ar : ch.label_en}</button>
            ))}
          </div>
          <textarea
            className="ns__text"
            value={contactNote}
            onChange={(e) => setContactNote(e.target.value)}
            aria-label={isAr ? 'ملاحظة عن التواصل' : 'Contact note'}
            placeholder={isAr ? 'قال إيه؟ (اختياري)' : 'What did they say? (optional)'}
            rows={2}
          />
        </fieldset>

        <fieldset className="ns__part">
          <legend>{isAr ? 'المرحلة' : 'Stage'}</legend>
          <div className="ns__stages">
            {stagesList.map((st) => (
              <button
                type="button"
                key={st.id}
                className={cx('ns__stage', st.id === 'lost' && 'is-lost', currentStageId === st.id && 'is-now')}
                aria-pressed={selectedStage === st.id}
                onClick={() => handleStageSelect(st.id)}
              >
                {isAr ? st.label_ar : st.label_en}
                {currentStageId === st.id && <small>{isAr ? 'دلوقتي' : 'now'}</small>}
              </button>
            ))}
          </div>
        </fieldset>

        {isLostStage && (
          <fieldset className="ns__part is-lost">
            <legend><AlertTriangle size={16} aria-hidden="true" />{isAr ? 'سبب الخسارة (لازم تختاره)' : 'Why was it lost? (required)'}</legend>
            <div className="ns__reasons">
              {lostReasonsFor(lead).map((r) => (
                <label key={r.id} className="ns__reason">
                  <input type="radio" name="nextStepLostReason" value={r.id} checked={lostReason === r.id} onChange={() => { setLostReason(r.id); setError(''); }} />
                  <span>{isAr ? r.ar : r.en}</span>
                </label>
              ))}
            </div>
            <input
              type="text"
              className="ns__text"
              aria-label={isAr ? 'تفاصيل سبب الخسارة' : 'Loss details'}
              placeholder={isAr ? 'تفاصيل أكتر (اختياري)' : 'More details (optional)'}
              value={lostNote}
              maxLength={300}
              onChange={(e) => setLostNote(e.target.value)}
            />
            <label className="ns__reason">
              <input type="checkbox" checked={scheduleTaskForLost} onChange={(e) => setScheduleTaskForLost(e.target.checked)} />
              <span>{isAr ? 'فكّرني بيه بعدين رغم الخسارة' : 'Remind me about them later anyway'}</span>
            </label>
          </fieldset>
        )}

        {(!isLostStage || scheduleTaskForLost) && (
          <fieldset className="ns__part">
            <legend>{isAr ? 'الخطوة الجاية' : 'Next step'}</legend>
            <div className="ns__chips">
              {KINDS.map((k) => {
                const Icon = KIND_ICONS[k.id] || CircleEllipsis;
                return <button type="button" key={k.id} className="ns__chip" aria-pressed={kind === k.id} onClick={() => handleKindSelect(k.id)}><Icon size={16} aria-hidden="true" />{isAr ? k.ar : k.en}</button>;
              })}
            </div>
            <Input label={isAr ? 'العنوان' : 'Title'} value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} required />
            <div className="ns__chips" role="group" aria-label={isAr ? 'مواعيد سريعة' : 'Quick dates'}>
              {QUICK_DAYS.map(([id, ar, en]) => <button type="button" key={id} className="ns__chip is-day" aria-pressed={day === quickDay(id)} onClick={() => handlePresetDay(id)}>{isAr ? ar : en}</button>)}
            </div>
            <div className="ns__when">
              <Input type="date" label={isAr ? 'اليوم' : 'Day'} value={day} min={dayKeyFrom()} onChange={(e) => setDay(e.target.value)} required />
              <Input type="time" label={isAr ? 'الساعة' : 'Time'} value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </fieldset>
        )}

        {error && <p ref={errorRef} className="ns__error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
