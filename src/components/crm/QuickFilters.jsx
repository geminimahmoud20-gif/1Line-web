import { X } from 'lucide-react';
import { LEAD_SORTS } from '../../utils/crmLeadViews';
import { PRICE_RANGES, STAGE_CHOICES, RESULT_CHOICES, FOLLOW_CHOICES, NO_QUICK } from '../../utils/leadQuickFilters';
import './quick-filters.css';

const MONEY = [['value_high', 'الأعلى فلوس', 'Highest amount'], ['value_low', 'الأقل فلوس', 'Lowest amount']];

/** One line above the clients: order by money in a tap, and narrow by amount, stage, last result and follow-up */
export default function QuickFilters({ quick, setQuick, sort, setSort, loading, isAr }) {
  const L = (ar, en) => (isAr ? ar : en);
  const set = (key) => (e) => setQuick({ ...quick, [key]: e.target.value });
  const select = (key, all, options) => (
    <select className={`ui-select qf-select ${quick[key] ? 'is-on' : ''}`} value={quick[key]} onChange={set(key)} aria-label={all}>
      <option value="">{all}</option>
      {options.map((o) => <option key={o.id} value={o.id}>{isAr ? o.ar : o.en}</option>)}
    </select>
  );
  return (
    <div className="qf" role="group" aria-label={L('فلتر وترتيب سريع', 'Quick filter and sort')}>
      {setSort && MONEY.map(([id, ar, en]) => (
        <button key={id} type="button" className={`qf-btn ${sort === id ? 'is-on' : ''}`} aria-pressed={sort === id} onClick={() => setSort(sort === id ? LEAD_SORTS[0].id : id)}>{L(ar, en)}</button>
      ))}
      {select('price', L('أي مبلغ', 'Any amount'), PRICE_RANGES)}
      {select('stage', L('أي مرحلة', 'Any stage'), STAGE_CHOICES)}
      {select('result', L('أي نتيجة', 'Any result'), RESULT_CHOICES)}
      {select('follow', L('أي متابعة', 'Any follow-up'), FOLLOW_CHOICES)}
      {Object.values(quick).some(Boolean) && <button type="button" className="qf-btn qf-clear" onClick={() => setQuick(NO_QUICK)}><X size={14} aria-hidden="true" />{L('امسح', 'Clear')}</button>}
      {loading && <span className="qf-note" role="status">{L('بحمّل كل العملاء…', 'Loading every client…')}</span>}
    </div>
  );
}
