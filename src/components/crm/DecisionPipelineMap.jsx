import { categorySummary } from '../../utils/decisionInsights';

const TONE = { critical: 'danger', warning: 'warning', info: 'info', ok: 'success' };
const WORD_AR = { critical: 'عاجل', warning: 'تنبيه', info: 'ملحوظة', ok: 'تمام' };
const WORD_EN = { critical: 'Critical', warning: 'Warning', info: 'Note', ok: 'OK' };
const TAB = { marketing: 'marketing', sales: 'flow', ops: 'stock', finance: 'sales', hr: 'org' };

function CategoryCard({ row, title, subtitle, word, onClick }) {
  const tone = TONE[row.severity];
  return (
    <button type="button" className={`dpm-card dpm-card--category ui-tone-${tone}`} onClick={onClick}>
      <span className="dpm-card__badge">{row.severity === 'ok' ? '✓' : row.count}</span>
      <strong className="dpm-card__title">{title}</strong>
      <span className="dpm-card__sub">{subtitle}</span>
      <span className="dpm-card__word">{word}</span>
    </button>
  );
}

function DeptCard({ dept, isAr, onClick }) {
  const tone = dept.gap <= 0 ? 'success' : dept.capacity === 0 ? 'danger' : 'warning';
  return (
    <button type="button" className={`dpm-card dpm-card--dept ui-tone-${tone}`} onClick={onClick}>
      <strong className="dpm-card__title">{isAr ? dept.label_ar : dept.label_en}</strong>
      <span className="dpm-card__stat">{isAr ? `مطلوب ${dept.demand}` : `Needed ${dept.demand}`}</span>
      <span className="dpm-card__stat">{isAr ? `طاقة ${dept.capacity}` : `Capacity ${dept.capacity}`}</span>
      <span className="dpm-card__word">{dept.gap > 0 ? (isAr ? `عجز ${dept.gap}` : `Short ${dept.gap}`) : (isAr ? 'مغطّى' : 'Covered')}</span>
    </button>
  );
}

/**
 * «مركز القرار» كخط إنتاج: مدخلات تحت (المخزون + تقسيمات التسويق) بتتغذى بالمالية والموارد
 * البشرية في النص، وبتطلع نتيجة واحدة فوق (المبيعات) - منظور ثلاثي (isometric) بيوضح اتجاه
 * التدفق من تحت لفوق، بدل خريطة الأقسام الخماسية القديمة.
 */
export default function DecisionPipelineMap({ insights = [], deptRows = [], lang = 'ar', onJumpTab }) {
  const isAr = lang !== 'en';
  const WORD = isAr ? WORD_AR : WORD_EN;
  const rows = categorySummary(insights);
  const byCategory = Object.fromEntries(rows.map((r) => [r.category, r]));
  const rowOf = (category) => byCategory[category] || { severity: 'ok', count: 0 };
  const jump = (tab) => (onJumpTab ? () => onJumpTab(tab) : undefined);

  return (
    <div className="dpm" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="dpm-board">
        <div className="dpm-tier dpm-tier--inputs">
          <p className="dpm-tier__label">{isAr ? 'المدخلات: المخزون والتسويق بكل تقسيماته' : 'Inputs: inventory and every marketing function'}</p>
          <div className="dpm-row">
            <CategoryCard row={rowOf('ops')} title={isAr ? 'المخزون' : 'Inventory'} subtitle={isAr ? 'المعروض مقابل الطلب' : 'Supply vs demand'} word={WORD[rowOf('ops').severity]} onClick={jump(TAB.ops)} />
            {deptRows.map((d) => <DeptCard key={d.id} dept={d} isAr={isAr} onClick={jump(TAB.marketing)} />)}
          </div>
        </div>

        <div className="dpm-arrow" aria-hidden="true"><span /><span /><span /></div>

        <div className="dpm-tier dpm-tier--fuel">
          <p className="dpm-tier__label">{isAr ? 'التغذية: مين بيموّل ومين بينفّذ' : 'Fuel: who funds it, who executes it'}</p>
          <div className="dpm-row dpm-row--fuel">
            <CategoryCard row={rowOf('finance')} title={isAr ? 'المالية' : 'Finance'} subtitle={isAr ? 'الميزانية مقابل المصروف' : 'Budget vs actual spend'} word={WORD[rowOf('finance').severity]} onClick={jump(TAB.finance)} />
            <CategoryCard row={rowOf('hr')} title={isAr ? 'الموارد البشرية' : 'HR'} subtitle={isAr ? 'العدد مقابل الحمل' : 'Headcount vs load'} word={WORD[rowOf('hr').severity]} onClick={jump(TAB.hr)} />
          </div>
        </div>

        <div className="dpm-arrow" aria-hidden="true"><span /><span /><span /></div>

        <div className="dpm-tier dpm-tier--output">
          <p className="dpm-tier__label">{isAr ? 'النتيجة: المبيعات' : 'Output: sales'}</p>
          <div className="dpm-row dpm-row--output">
            <CategoryCard row={rowOf('sales')} title={isAr ? 'المبيعات' : 'Sales'} subtitle={isAr ? 'ليدز → زيارات → صفقات' : 'Leads → visits → deals'} word={WORD[rowOf('sales').severity]} onClick={jump(TAB.sales)} />
          </div>
        </div>
      </div>
    </div>
  );
}
