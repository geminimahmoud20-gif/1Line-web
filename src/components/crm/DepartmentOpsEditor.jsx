import { useState } from 'react';
import { MARKETING_DEPARTMENTS } from '../../utils/departmentOps';
import { Button } from '../ui';

const NUM = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };

/**
 * A manager's input for the pipeline's real numbers: headcount, output per head, budget, and (for
 * departments with no natural stock-driven demand) a monthly target — this is what turns the
 * pipeline map from a picture into real gap math (utils/departmentOps.js).
 */
export default function DepartmentOpsEditor({ ops, onSave, lang = 'ar', triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const [drafts, setDrafts] = useState(() => ({ ...(ops?.departments || {}) }));
  const [busy, setBusy] = useState(false);

  const setField = (deptId, field, value) => {
    setDrafts((d) => ({ ...d, [deptId]: { ...d[deptId], [field]: value === '' ? '' : NUM(value) } }));
  };

  const handleSave = async () => {
    setBusy(true);
    const clean = Object.fromEntries(
      Object.entries(drafts).map(([id, cfg]) => [id, {
        headcount: NUM(cfg?.headcount),
        capacityPerHead: NUM(cfg?.capacityPerHead),
        monthlyTarget: NUM(cfg?.monthlyTarget),
        monthlyBudget: NUM(cfg?.monthlyBudget),
      }])
    );
    const ok = await onSave(clean);
    setBusy(false);
    triggerToast?.(ok ? L('اتحفظت بيانات الأقسام', 'Department data saved') : L('ما اتحفظش، جرّب تاني', 'Not saved, try again'), ok ? 'success' : 'error');
  };

  return (
    <details className="rd-card">
      <summary className="rd-card__title" style={{ cursor: 'pointer' }}>
        {L('تعديل بيانات الأقسام (العدد والطاقة والميزانية)', 'Edit department data (headcount, capacity, budget)')}
      </summary>
      <div className="rd-table-wrap">
        <table className="rd-table">
          <thead>
            <tr>
              <th>{L('القسم', 'Department')}</th>
              <th>{L('عدد الموظفين', 'Headcount')}</th>
              <th>{L('إنتاج الفرد شهريًا', 'Output per head / month')}</th>
              <th>{L('الهدف الشهري', 'Monthly target')}</th>
              <th>{L('الميزانية الشهرية', 'Monthly budget')}</th>
            </tr>
          </thead>
          <tbody>
            {MARKETING_DEPARTMENTS.map((dept) => {
              const cfg = drafts[dept.id] || {};
              return (
                <tr key={dept.id}>
                  <th scope="row">{isAr ? dept.label_ar : dept.label_en}</th>
                  <td><input className="ui-input rd-input" inputMode="numeric" value={cfg.headcount ?? ''} onChange={(e) => setField(dept.id, 'headcount', e.target.value)} /></td>
                  <td><input className="ui-input rd-input" inputMode="numeric" value={cfg.capacityPerHead ?? ''} onChange={(e) => setField(dept.id, 'capacityPerHead', e.target.value)} /></td>
                  <td>
                    {dept.demand === 'manual'
                      ? <input className="ui-input rd-input" inputMode="numeric" value={cfg.monthlyTarget ?? ''} onChange={(e) => setField(dept.id, 'monthlyTarget', e.target.value)} />
                      : <small>{L('من المخزون أوتوماتيك', 'Auto, from stock')}</small>}
                  </td>
                  <td><input className="ui-input rd-input" inputMode="numeric" value={cfg.monthlyBudget ?? ''} onChange={(e) => setField(dept.id, 'monthlyBudget', e.target.value)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button variant="primary" size="sm" disabled={busy} onClick={handleSave}>
        {busy ? L('بيتحفظ...', 'Saving...') : L('حفظ', 'Save')}
      </Button>
    </details>
  );
}
