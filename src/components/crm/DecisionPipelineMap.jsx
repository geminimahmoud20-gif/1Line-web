import { Fragment, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { categorySummary } from '../../utils/decisionInsights';
import { pipelineCurves } from '../../utils/pipelineCurves';

const TONE_HEX = { critical: '#dc2626', warning: '#d97706', info: '#2563eb', ok: '#059669' };
const WORD_AR = { critical: 'عاجل', warning: 'تنبيه', info: 'ملحوظة', ok: 'تمام' };
const WORD_EN = { critical: 'Critical', warning: 'Warning', info: 'Note', ok: 'OK' };
const TAB = { marketing: 'marketing', sales: 'flow', ops: 'stock', finance: 'sales', hr: 'org' };
const toneOf = (severity) => ({ critical: 'danger', warning: 'warning', info: 'info', ok: 'success' }[severity]);

function CategoryCard({ row, title, subtitle, word, onClick, setRef, step }) {
  const tone = toneOf(row.severity);
  return (
    <button ref={setRef} type="button" className={`dpm-card dpm-card--category ui-tone-${tone}`} onClick={onClick}>
      {step && <span className="dpm-card__step" aria-hidden="true">{step}</span>}
      <span className="dpm-card__badge">{row.severity === 'ok' ? '✓' : row.count}</span>
      <strong className="dpm-card__title">{title}</strong>
      <span className="dpm-card__sub">{subtitle}</span>
      <span className="dpm-card__word">{word}</span>
    </button>
  );
}

function DeptCard({ dept, step, isAr, onClick, setRef }) {
  const tone = dept.gap <= 0 ? 'success' : dept.capacity === 0 ? 'danger' : 'warning';
  return (
    <button ref={setRef} type="button" className={`dpm-card dpm-card--dept ui-tone-${tone}`} onClick={onClick}>
      <span className="dpm-card__step" aria-hidden="true">{step}</span>
      <strong className="dpm-card__title">{isAr ? dept.label_ar : dept.label_en}</strong>
      <span className="dpm-card__stat">{isAr ? `مطلوب ${dept.demand}` : `Needed ${dept.demand}`}</span>
      <span className="dpm-card__stat">{isAr ? `طاقة ${dept.capacity}` : `Capacity ${dept.capacity}`}</span>
      <span className="dpm-card__word">{dept.gap > 0 ? (isAr ? `عجز ${dept.gap}` : `Short ${dept.gap}`) : (isAr ? 'مغطّى' : 'Covered')}</span>
    </button>
  );
}

/** A small chevron between two consecutive steps, pointing the way reading continues (start → end). */
function StepArrow({ isAr }) {
  return <span className="dpm-step-arrow" aria-hidden="true">{isAr ? '◂' : '▸'}</span>;
}

/**
 * «مركز القرار» كخط إنتاج: مدخلات تحت (المخزون + تقسيمات التسويق) بتتغذى بالمالية والموارد
 * البشرية في النص، وبتطلع نتيجة واحدة فوق (المبيعات) - منظور ثلاثي (isometric) بيوضح اتجاه
 * التدفق من تحت لفوق، بخطوط حقيقية بتتجمع من كل كارت لحد ما توصل للنتيجة، ملوّنة بحالة كل كارت.
 *
 * الخطوط بترسم في SVG برّه `.dpm-board` المحوّل بمنظور ثلاثي عمدًا: مراكز الكروت بتتحسب بـ
 * getBoundingClientRect (إحداثيات الشاشة النهائية بعد أي تحويل)، فلو الـ SVG نفسه كان جوه العنصر
 * المحوّل كان هياخد نفس تحويل الـ rotateX مرة تانية ويطلع غلط - الحل إنه يقعد في عنصر مش متحوّل،
 * ومكانه وحجمه بس بيتظبطوا على مكان وحجم اللوحة.
 */
export default function DecisionPipelineMap({ insights = [], deptRows = [], lang = 'ar', onJumpTab }) {
  const isAr = lang !== 'en';
  const WORD = isAr ? WORD_AR : WORD_EN;
  const rows = categorySummary(insights);
  const byCategory = Object.fromEntries(rows.map((r) => [r.category, r]));
  const rowOf = (category) => byCategory[category] || { severity: 'ok', count: 0 };
  const jump = (tab) => (onJumpTab ? () => onJumpTab(tab) : undefined);

  const wrapRef = useRef(null);
  const boardRef = useRef(null);
  const nodeRefs = useRef(new Map());
  const [box, setBox] = useState({ left: 0, top: 0, w: 0, h: 0 });
  const [curves, setCurves] = useState([]);
  const registerNode = useCallback((key, el) => { if (el) nodeRefs.current.set(key, el); else nodeRefs.current.delete(key); }, []);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const board = boardRef.current;
    if (!wrap || !board) return undefined;
    const recompute = () => {
      const wrapRect = wrap.getBoundingClientRect();
      const boardRect = board.getBoundingClientRect();
      setBox({ left: boardRect.left - wrapRect.left, top: boardRect.top - wrapRect.top, w: boardRect.width, h: boardRect.height });
      const center = (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2 - boardRect.left, top: r.top - boardRect.top, bottom: r.bottom - boardRect.top };
      };
      const financeEl = nodeRefs.current.get('finance');
      const hrEl = nodeRefs.current.get('hr');
      const salesEl = nodeRefs.current.get('sales');
      if (!financeEl || !hrEl || !salesEl) return;
      const inputs = [];
      for (const [key, el] of nodeRefs.current) {
        if (key === 'finance' || key === 'hr' || key === 'sales') continue;
        const c = center(el);
        const dept = deptRows.find((d) => d.id === key);
        const severity = key === 'ops' ? rowOf('ops').severity : (dept?.gap > 0 ? (dept.capacity === 0 ? 'critical' : 'warning') : 'ok');
        inputs.push({ x: c.x, top: c.top, color: TONE_HEX[severity] });
      }
      const financeC = center(financeEl);
      const hrC = center(hrEl);
      const salesC = center(salesEl);
      setCurves(pipelineCurves({
        inputs,
        finance: { x: financeC.x, top: financeC.top, color: TONE_HEX[rowOf('finance').severity] },
        hr: { x: hrC.x, top: hrC.top, color: TONE_HEX[rowOf('hr').severity] },
        sales: { x: salesC.x, bottom: salesC.bottom },
      }));
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(board);
    window.addEventListener('resize', recompute);
    return () => { ro.disconnect(); window.removeEventListener('resize', recompute); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deptRows, insights, lang]);

  return (
    <div className="dpm" dir={isAr ? 'rtl' : 'ltr'} ref={wrapRef}>
      <svg className="dpm-lines" style={{ left: box.left, top: box.top, width: box.w, height: box.h }} aria-hidden="true">
        {curves.map((c, i) => <path key={i} d={c.d} stroke={c.color} />)}
      </svg>
      <div className="dpm-board" ref={boardRef}>
        <div className="dpm-tier dpm-tier--inputs">
          <p className="dpm-tier__label">{isAr ? 'المدخلات: تسلسل العمل من المخزون لحد ما الوحدة تتسوّق بالكامل' : 'Inputs: the real sequence, from inventory to the unit being fully marketed'}</p>
          <div className="dpm-row dpm-row--sequence">
            <CategoryCard row={rowOf('ops')} title={isAr ? 'المخزون' : 'Inventory'} subtitle={isAr ? 'المعروض مقابل الطلب' : 'Supply vs demand'} word={WORD[rowOf('ops').severity]} onClick={jump(TAB.ops)} setRef={(el) => registerNode('ops', el)} step={1} />
            {deptRows.map((d, i) => (
              <Fragment key={d.id}>
                <StepArrow isAr={isAr} />
                <DeptCard dept={d} step={i + 2} isAr={isAr} onClick={jump(TAB.marketing)} setRef={(el) => registerNode(d.id, el)} />
              </Fragment>
            ))}
          </div>
        </div>

        <div className="dpm-tier dpm-tier--fuel">
          <p className="dpm-tier__label">{isAr ? 'التغذية: مين بيموّل ومين بينفّذ' : 'Fuel: who funds it, who executes it'}</p>
          <div className="dpm-row dpm-row--fuel">
            <CategoryCard row={rowOf('finance')} title={isAr ? 'المالية' : 'Finance'} subtitle={isAr ? 'الميزانية مقابل المصروف' : 'Budget vs actual spend'} word={WORD[rowOf('finance').severity]} onClick={jump(TAB.finance)} setRef={(el) => registerNode('finance', el)} />
            <CategoryCard row={rowOf('hr')} title={isAr ? 'الموارد البشرية' : 'HR'} subtitle={isAr ? 'العدد مقابل الحمل' : 'Headcount vs load'} word={WORD[rowOf('hr').severity]} onClick={jump(TAB.hr)} setRef={(el) => registerNode('hr', el)} />
          </div>
        </div>

        <div className="dpm-tier dpm-tier--output">
          <p className="dpm-tier__label">{isAr ? 'النتيجة: المبيعات' : 'Output: sales'}</p>
          <div className="dpm-row dpm-row--output">
            <CategoryCard row={rowOf('sales')} title={isAr ? 'المبيعات' : 'Sales'} subtitle={isAr ? 'ليدز → زيارات → صفقات' : 'Leads → visits → deals'} word={WORD[rowOf('sales').severity]} onClick={jump(TAB.sales)} setRef={(el) => registerNode('sales', el)} />
          </div>
        </div>
      </div>
    </div>
  );
}
