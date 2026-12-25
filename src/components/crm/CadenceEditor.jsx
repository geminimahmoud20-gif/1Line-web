import { useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { CADENCE_STEPS, MAX_DAYS, MAX_STEPS, STEP_KINDS, cleanSteps } from '../../utils/followUpCadence';
import { KINDS } from '../../utils/tasks';
import { Button, IconButton, Input, SegmentedControl, Select } from '../ui';

const FIELD = { all: 'cadenceSteps', seller: 'cadenceSellerSteps' };
let serial = 0;
const rowsOf = (steps) => steps.map((s) => ({ ...s, key: (serial += 1) }));
const plain = (steps) => JSON.stringify(cleanSteps(steps));

/**
 * The follow-up steps a new client gets, edited by the owner (CRM → الأتمتة). `settings`: settings/automation as
 * loaded; onSave(fields) saves and resolves true when it worked. Clients who already have their tasks keep them.
 */
export default function CadenceEditor({ isAr, settings, onSave }) {
  const L = (ar, en) => (isAr ? ar : en);
  const saved = { all: cleanSteps(settings?.cadenceSteps) || CADENCE_STEPS, seller: cleanSteps(settings?.cadenceSellerSteps) };
  const [who, setWho] = useState('all');
  const [drafts, setDrafts] = useState(() => ({ all: rowsOf(saved.all), seller: saved.seller ? rowsOf(saved.seller) : null }));
  const [busy, setBusy] = useState(false);
  const rows = drafts[who];
  const setRows = (next) => setDrafts((d) => ({ ...d, [who]: next }));
  const edit = (key, patch) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const problem = (r) => {
    if (!r.title.trim()) return L('اكتب المطلوب', 'Say what to do');
    const d = Number(r.days);
    return r.days === '' || !Number.isInteger(d) || d < 0 || d > MAX_DAYS ? L(`من 0 لـ ${MAX_DAYS} يوم`, `0 to ${MAX_DAYS} days`) : '';
  };
  const bad = rows?.some(problem);
  const dirty = rows ? plain(rows) !== plain(saved[who]) || (who === 'seller' && !saved.seller) : Boolean(saved.seller);

  const save = async () => {
    setBusy(true);
    const steps = rows ? cleanSteps(rows) : null;
    const ok = await onSave({ [FIELD[who]]: steps });
    if (ok && steps) setRows(rowsOf(steps));
    setBusy(false);
  };

  return (
    <div className="cad-ed">
      <SegmentedControl
        label={L('خطوات مين', 'Whose steps')}
        value={who}
        onChange={setWho}
        options={[{ value: 'all', label: L('كل العملاء', 'All clients') }, { value: 'seller', label: L('أصحاب العقارات', 'Property owners') }]}
      />
      {!rows && (
        <div className="cad-ed__none">
          <p>{L('أصحاب العقارات ماشيين على نفس خطوات «كل العملاء».', 'Property owners follow the same steps as everyone.')}</p>
          <Button size="sm" variant="secondary" onClick={() => setRows(rowsOf(saved.all))}>{L('اعمل لهم خطوات خاصة', 'Give them their own steps')}</Button>
        </div>
      )}
      {rows && (
        <ol className="cad-ed__list">
          {rows.map((r, i) => (
            <li key={r.key}>
              <Input label={L('المطلوب', 'What to do')} value={r.title} maxLength={80} error={problem(r) && !r.title.trim() ? problem(r) : ''} onChange={(e) => edit(r.key, { title: e.target.value })} className="cad-ed__title" />
              <Select label={L('النوع', 'Type')} value={r.kind} options={KINDS.filter((k) => STEP_KINDS.includes(k.id)).map((k) => ({ value: k.id, label: L(k.ar, k.en) }))} onChange={(e) => edit(r.key, { kind: e.target.value })} />
              <Input label={L('بعد كام يوم', 'Days after')} type="number" inputMode="numeric" min={0} max={MAX_DAYS} value={r.days} error={r.title.trim() ? problem(r) : ''} hint={Number(r.days) === 0 && r.days !== '' ? L('نفس اليوم', 'Same day') : undefined} onChange={(e) => edit(r.key, { days: e.target.value })} />
              <label className="cad-ed__check"><input type="checkbox" checked={r.priority === 'high'} onChange={(e) => edit(r.key, { priority: e.target.checked ? 'high' : 'normal' })} />{L('مستعجلة', 'Urgent')}</label>
              <IconButton size="sm" label={L(`احذف الخطوة ${i + 1}`, `Remove step ${i + 1}`)} icon={<Trash2 size={16} />} disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} />
            </li>
          ))}
        </ol>
      )}
      <div className="cad-ed__actions">
        {rows && <Button size="sm" variant="secondary" icon={<Plus size={16} aria-hidden="true" />} disabled={rows.length >= MAX_STEPS} onClick={() => setRows([...rows, ...rowsOf([{ title: '', kind: 'call', priority: 'normal', days: Math.min(MAX_DAYS, Math.max(0, ...rows.map((r) => Number(r.days) || 0)) + 2) }])])}>{L('ضيف خطوة', 'Add a step')}</Button>}
        {rows && (who === 'seller'
          ? <Button size="sm" variant="ghost" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={() => setRows(null)}>{L('رجّعهم لخطوات كل العملاء', 'Use everyone’s steps')}</Button>
          : plain(rows) !== plain(CADENCE_STEPS) && <Button size="sm" variant="ghost" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={() => setRows(rowsOf(CADENCE_STEPS))}>{L('رجّع الخطوات الأصلية', 'Original steps')}</Button>)}
        {dirty && <Button size="sm" loading={busy} disabled={busy || bad} onClick={save}>{L('احفظ الخطوات', 'Save steps')}</Button>}
      </div>
      <p className="crm-auto-assign__note">{L('التعديل بيمشي على العملاء الجداد. اللي اتعملت لهم مهام قبل كده مهامهم زي ما هي.', 'Applies to new clients. Clients who already have tasks keep them.')}</p>
    </div>
  );
}
