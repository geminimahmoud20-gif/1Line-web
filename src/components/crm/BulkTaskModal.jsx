import { useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import Modal from '../ui/Modal';
import { Button } from '../ui';
import { KINDS, PRIORITIES, TEMPLATES, buildTask, dayKeyFrom } from '../../utils/tasks';
import { scheduleBulkTasks, hasOpenTaskOfKind } from '../../utils/bulkTasks';
import { addTask } from '../../firebaseLazy';
import './tasks-panel.css';
import './bulk-task-modal.css';

const firstTwoNames = (name) => String(name || '').trim().replace(/\s+/g, ' ').split(' ').slice(0, 2).join(' ');

/**
 * One task, for every selected client at once, each a few minutes after the one before it so the
 * owner's day isn't one pile landing at the same second - never outside work hours, and a client who
 * already has an open task of the same kind (e.g. «أول اتصال») is left alone by default, so the same
 * follow-up isn't duplicated on top of one already waiting.
 */
export default function BulkTaskModal({ open, onClose, isAr, leads = [], allTasks = [], me, members = [], canAssign = false, triggerToast, onDone }) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('call');
  const [priority, setPriority] = useState('normal');
  const [startDay, setStartDay] = useState(dayKeyFrom());
  const [startTime, setStartTime] = useState('10:00');
  const [intervalMinutes, setIntervalMinutes] = useState(10);
  const [workStart, setWorkStart] = useState('10:00');
  const [workEnd, setWorkEnd] = useState('19:00');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [assigneeUid, setAssigneeUid] = useState('');
  const [step, setStep] = useState('form'); // 'form' | 'preview'
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setTitle(''); setKind('call'); setPriority('normal'); setStartDay(dayKeyFrom()); setStartTime('10:00');
    setIntervalMinutes(10); setWorkStart('10:00'); setWorkEnd('19:00'); setSkipDuplicates(true);
    setAssigneeUid(''); setStep('form'); setBusy(false);
  };
  const close = () => { reset(); onClose?.(); };

  const { included, skipped } = useMemo(() => {
    const inc = [];
    const skp = [];
    for (const lead of leads) {
      if (skipDuplicates && hasOpenTaskOfKind(allTasks, lead.id, kind)) skp.push(lead);
      else inc.push(lead);
    }
    return { included: inc, skipped: skp };
  }, [leads, allTasks, kind, skipDuplicates]);

  const due = useMemo(
    () => scheduleBulkTasks({ count: included.length, startDay, startTime, intervalMinutes, workStart, workEnd }),
    [included.length, startDay, startTime, intervalMinutes, workStart, workEnd]
  );
  const rows = included.map((lead, i) => ({ lead, dueAt: due[i] }));

  const windowInvalid = !(workEnd > workStart);
  const canPreview = title.trim() && startDay && !windowInvalid && Number(intervalMinutes) >= 1 && included.length > 0;

  const assignee = canAssign && assigneeUid ? members.find((m) => m.uid === assigneeUid) : null;

  const submit = async () => {
    if (busy || rows.length === 0) return;
    setBusy(true);
    let ok = 0;
    for (const { lead, dueAt } of rows) {
      const payload = buildTask({ title, dueAt, priority, kind, lead, assignee, me });
      if (!payload) continue;
      // Sequential, not Promise.all: a bulk write of 35+ docs is gentler on the backend one at a time,
      // and a failure partway through still leaves the earlier ones saved.
      const id = await addTask(payload);
      if (id) ok += 1;
    }
    setBusy(false);
    if (ok > 0) {
      triggerToast?.(
        isAr ? `تمت إضافة ${ok} مهمة${skipped.length ? ` (${skipped.length} اتجاهلوا، عندهم مهمة مفتوحة بالفعل)` : ''}` : `${ok} tasks added${skipped.length ? ` (${skipped.length} skipped - already have an open task)` : ''}`,
        'success'
      );
    } else {
      triggerToast?.(isAr ? 'المهام ماتحفظتش، جرّب تاني' : 'Tasks were not saved', 'error');
    }
    onDone?.(ok);
    close();
  };

  return (
    <Modal open={open} onClose={close} title={isAr ? 'مهمة جماعية للمحددين' : 'Bulk task for selected clients'} size="lg">
      {step === 'form' ? (
        <div className="bk-form">
          <p className="bk-hint">
            {isAr
              ? `هتتضاف نفس المهمة لـ ${leads.length} عميل محدد، كل واحد في ميعاد يفرق عن اللي قبله.`
              : `The same task will be added for ${leads.length} selected clients, each a bit after the one before.`}
          </p>
          <div className="bk-chips" role="group" aria-label={isAr ? 'مهام جاهزة' : 'Quick starts'}>
            {TEMPLATES.map((tpl) => (
              <button key={tpl.id} type="button" onClick={() => { setTitle(tpl.ar); setKind(tpl.kind); setPriority(tpl.priority); }}>
                {tpl.ar}
              </button>
            ))}
          </div>
          <input
            className="tk-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={140}
            placeholder={isAr ? 'المهمة: اتصل، ابعت الكتالوج…' : 'Task title'}
            aria-label={isAr ? 'المهمة' : 'Task'}
          />
          <div className="bk-grid">
            <label className="bk-field">
              <span>{isAr ? 'نوع المهمة' : 'Task type'}</span>
              <select className="tk-input" value={kind} onChange={(e) => setKind(e.target.value)}>
                {KINDS.map((k) => <option key={k.id} value={k.id}>{isAr ? k.ar : k.en}</option>)}
              </select>
            </label>
            <label className="bk-field">
              <span>{isAr ? 'الأولوية' : 'Priority'}</span>
              <select className="tk-input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{isAr ? p.ar : p.en}</option>)}
              </select>
            </label>
            <label className="bk-field">
              <span>{isAr ? 'يبدأ يوم' : 'Starts on'}</span>
              <input type="date" className="tk-input" value={startDay} min={dayKeyFrom()} onChange={(e) => setStartDay(e.target.value)} />
            </label>
            <label className="bk-field">
              <span>{isAr ? 'أول ميعاد' : 'First time'}</span>
              <input type="time" className="tk-input" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </label>
            <label className="bk-field">
              <span>{isAr ? 'الفاصل بين كل عميل والتاني (دقائق)' : 'Gap between clients (minutes)'}</span>
              <input type="number" min={1} max={240} className="tk-input" value={intervalMinutes} onChange={(e) => setIntervalMinutes(e.target.value)} />
            </label>
            {canAssign && members.length > 0 && (
              <label className="bk-field">
                <span>{isAr ? 'المسؤول' : 'Assign to'}</span>
                <select className="tk-input" value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)}>
                  <option value="">{isAr ? 'ليا أنا' : 'Me'}</option>
                  {members.filter((m) => m.uid).map((m) => <option key={m.uid} value={m.uid}>{m.name || m.email || m.uid}</option>)}
                </select>
              </label>
            )}
            <label className="bk-field">
              <span>{isAr ? 'ساعات الشغل من' : 'Work hours from'}</span>
              <input type="time" className="tk-input" value={workStart} onChange={(e) => setWorkStart(e.target.value)} />
            </label>
            <label className="bk-field">
              <span>{isAr ? 'لحد' : 'to'}</span>
              <input type="time" className="tk-input" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} />
            </label>
          </div>
          {windowInvalid && (
            <p className="bk-error">{isAr ? 'ساعة النهاية لازم تكون بعد ساعة البداية' : 'Closing time must be after opening time'}</p>
          )}
          <label className="bk-checkbox">
            <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
            <span>{isAr ? 'متكررش: تجاهل اللي عنده بالفعل مهمة مفتوحة من نفس النوع' : "Don't duplicate: skip clients who already have an open task of this type"}</span>
          </label>
          {skipDuplicates && skipped.length > 0 && (
            <p className="bk-hint">{isAr ? `${skipped.length} من المحددين هيتجاهلوا لإن عندهم مهمة مفتوحة من نفس النوع.` : `${skipped.length} selected clients will be skipped - they already have an open task of this type.`}</p>
          )}
          <div className="bk-actions">
            <Button variant="ghost" size="sm" onClick={close}>{isAr ? 'إلغاء' : 'Cancel'}</Button>
            <Button size="sm" icon={<CalendarClock size={14} aria-hidden="true" />} disabled={!canPreview} onClick={() => setStep('preview')}>
              {isAr ? 'عرض المواعيد' : 'Preview times'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="bk-form">
          <p className="bk-hint">
            {isAr ? `${rows.length} مهمة هتتضاف، كل واحدة في ميعادها.` : `${rows.length} tasks will be added, each at its own time.`}
            {skipped.length > 0 && (isAr ? ` (${skipped.length} اتجاهلوا.)` : ` (${skipped.length} skipped.)`)}
          </p>
          <ul className="bk-preview-list">
            {rows.map(({ lead, dueAt }) => (
              <li key={lead.id}>
                <span className="bk-preview-name">{firstTwoNames(lead.name) || (isAr ? 'عميل' : 'Client')}</span>
                <span className="bk-preview-when">{dueAt.replace('T', ' ')}</span>
              </li>
            ))}
          </ul>
          {skipped.length > 0 && (
            <details className="bk-skipped">
              <summary>{isAr ? `اتجاهلوا (${skipped.length})` : `Skipped (${skipped.length})`}</summary>
              <ul className="bk-preview-list">
                {skipped.map((lead) => <li key={lead.id}><span className="bk-preview-name">{firstTwoNames(lead.name) || (isAr ? 'عميل' : 'Client')}</span></li>)}
              </ul>
            </details>
          )}
          <div className="bk-actions">
            <Button variant="ghost" size="sm" onClick={() => setStep('form')} disabled={busy}>{isAr ? 'رجوع' : 'Back'}</Button>
            <Button size="sm" disabled={busy || rows.length === 0} onClick={submit}>
              {busy ? (isAr ? 'جارِ الحفظ…' : 'Saving…') : (isAr ? `تأكيد وإضافة ${rows.length} مهمة` : `Confirm & add ${rows.length} tasks`)}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
