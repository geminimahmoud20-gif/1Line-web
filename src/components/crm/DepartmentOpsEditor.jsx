import { useState } from 'react';
import { MARKETING_DEPARTMENTS, DEFAULT_CAPACITY_PER_HEAD, FIELD_MAX } from '../../utils/departmentOps';
import useTeamMembers from '../../hooks/useTeamMembers';
import { Button } from '../ui';

const NUM = (v, max = Infinity) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0; };

/**
 * A manager's input for the pipeline's real numbers — but headcount is never typed in: it comes
 * from who is actually picked for each department below, so it can never drift from reality the
 * way a manually-kept count would. Only what genuinely has no other source stays manual: the
 * budget, and (for departments with no stock-driven demand) a monthly target.
 */
export default function DepartmentOpsEditor({ ops, onSave, lang = 'ar', triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const members = useTeamMembers();
  const [edits, setEdits] = useState(null);
  const [busy, setBusy] = useState(false);
  const drafts = edits ?? (ops?.departments || {});

  const setField = (deptId, field, value) => {
    setEdits((prev) => {
      const base = prev ?? { ...(ops?.departments || {}) };
      return { ...base, [deptId]: { ...base[deptId], [field]: value === '' ? '' : NUM(value, FIELD_MAX[field]) } };
    });
  };
  const toggleMember = (deptId, uid) => {
    setEdits((prev) => {
      const base = prev ?? { ...(ops?.departments || {}) };
      const current = Array.isArray(base[deptId]?.memberUids) ? base[deptId].memberUids : [];
      const next = current.includes(uid) ? current.filter((u) => u !== uid) : [...current, uid];
      return { ...base, [deptId]: { ...base[deptId], memberUids: next } };
    });
  };

  const handleSave = async () => {
    setBusy(true);
    const clean = Object.fromEntries(
      Object.entries(drafts).map(([id, cfg]) => [id, {
        memberUids: Array.isArray(cfg?.memberUids) ? cfg.memberUids.filter(Boolean) : [],
        capacityPerHead: NUM(cfg?.capacityPerHead, FIELD_MAX.capacityPerHead),
        monthlyTarget: NUM(cfg?.monthlyTarget, FIELD_MAX.monthlyTarget),
        monthlyBudget: NUM(cfg?.monthlyBudget, FIELD_MAX.monthlyBudget),
      }])
    );
    const ok = await onSave(clean);
    setBusy(false);
    if (ok) setEdits(null);
    triggerToast?.(ok ? L('اتحفظت بيانات الأقسام', 'Department data saved') : L('ما اتحفظش، جرّب تاني', 'Not saved, try again'), ok ? 'success' : 'error');
  };

  return (
    <details className="rd-card">
      <summary className="rd-card__title" style={{ cursor: 'pointer' }}>
        {L('تعديل بيانات الأقسام (مين شغال فين، الهدف والميزانية)', 'Edit department data (who works where, target and budget)')}
      </summary>
      <p className="rd-card__sub">
        {L('العدد مش بيتكتب: هو عدد الموظفين اللي تختارهم تحت لكل قسم. طاقة الفرد قيمة افتراضية معقولة لسه محدش دقّقها، تقدر تعدّلها لو عندك رقم أدق. ميزانية الميديا باينج بس هي اللي بتتقارن بالصرف الإعلاني الفعلي — باقي الأقسام ميزانيتها بتتسجل للمرجعية بس.', 'Headcount isn\'t typed in: it\'s whoever you pick below for each department. Output per head starts from an unverified default you can refine. Only media buying\'s budget is compared against actual ad spend — the rest are recorded for reference only.')}
      </p>
      <div className="rd-table-wrap">
        <table className="rd-table">
          <thead>
            <tr>
              <th>{L('القسم', 'Department')}</th>
              <th>{L('الموظفين', 'Staff')}</th>
              <th>{L('إنتاج الفرد شهريًا', 'Output per head / month')}</th>
              <th>{L('الهدف الشهري', 'Monthly target')}</th>
              <th>{L('الميزانية الشهرية', 'Monthly budget')}</th>
            </tr>
          </thead>
          <tbody>
            {MARKETING_DEPARTMENTS.map((dept) => {
              const cfg = drafts[dept.id] || {};
              const memberUids = Array.isArray(cfg.memberUids) ? cfg.memberUids : [];
              return (
                <tr key={dept.id}>
                  <th scope="row">{isAr ? dept.label_ar : dept.label_en}</th>
                  <td>
                    <details className="rd-dept-staff">
                      <summary>{memberUids.length ? L(`${memberUids.length} موظف ▾`, `${memberUids.length} staff ▾`) : L('محدش لسه ▾', 'Nobody yet ▾')}</summary>
                      <div className="rd-dept-staff__list">
                        {members.length === 0 && <small>{L('مفيش فريق متاح', 'No team loaded')}</small>}
                        {members.map((m) => (
                          <label key={m.uid}>
                            <input type="checkbox" checked={memberUids.includes(m.uid)} onChange={() => toggleMember(dept.id, m.uid)} />
                            {m.name}
                          </label>
                        ))}
                      </div>
                    </details>
                  </td>
                  <td>
                    <input
                      className="ui-input rd-input"
                      inputMode="numeric"
                      max={FIELD_MAX.capacityPerHead}
                      placeholder={String(DEFAULT_CAPACITY_PER_HEAD[dept.id] || '')}
                      value={cfg.capacityPerHead ?? ''}
                      onChange={(e) => setField(dept.id, 'capacityPerHead', e.target.value)}
                    />
                  </td>
                  <td>
                    {dept.demand === 'manual'
                      ? <input className="ui-input rd-input" inputMode="numeric" max={FIELD_MAX.monthlyTarget} value={cfg.monthlyTarget ?? ''} onChange={(e) => setField(dept.id, 'monthlyTarget', e.target.value)} />
                      : <small>{L('من المخزون أوتوماتيك', 'Auto, from stock')}</small>}
                  </td>
                  <td><input className="ui-input rd-input" inputMode="numeric" max={FIELD_MAX.monthlyBudget} value={cfg.monthlyBudget ?? ''} onChange={(e) => setField(dept.id, 'monthlyBudget', e.target.value)} /></td>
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
