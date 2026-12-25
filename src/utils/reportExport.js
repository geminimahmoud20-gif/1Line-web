// Export whatever report is on screen: its numbers, findings, bars and tables become rows
// { القسم, البند, القيمة, تفاصيل } for Excel / CSV. Reading the rendered report keeps every tab exportable
// without a separate export per report. tests/unit/report-export.test.mjs (the pure part)

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const row = (section, item, value = '', details = '') => ({ القسم: clean(section), البند: clean(item), القيمة: clean(value), تفاصيل: clean(details) });

/** A table as rows: the first cell names the row, the rest go as «column: value» pairs */
export function tableRows(section, headers = [], body = []) {
  return body.filter((cells) => cells.length).map((cells) => {
    const [first, ...rest] = cells;
    const pairs = rest.map((v, i) => `${clean(headers[i + 1] || '')}: ${clean(v)}`).filter((p) => !/:\s*$/.test(p));
    return row(section, first, clean(rest[0] ?? ''), pairs.join(' | '));
  });
}

const text = (el, sel) => clean(sel ? el.querySelector(sel)?.textContent : el.textContent);
const headingOf = (el, fallback) => {
  const box = el.closest('section, .pr-block, .xs-card, figure');
  const h = box?.querySelector('h2, h3');
  return h ? clean(h.textContent) : fallback;
};

/** Every number, finding, bar and table inside `root` (the report area), in reading order */
export function collectReport(root, title = 'التقرير') {
  if (!root) return [];
  const out = [];
  // Buyers and owners have the same headings, so each row says which one it is about
  const side = (el) => el.closest('[data-side]')?.dataset.side;
  const push = (el, section, ...rest) => out.push(row([section, side(el)].filter(Boolean).join(' · '), ...rest));
  root.querySelectorAll('.ui-kpi').forEach((k) => push(k, 'الأرقام', text(k, '.ui-kpi__label'), text(k, '.ui-kpi__value'), text(k, '.ui-kpi__foot')));
  root.querySelectorAll('.pr-card, .pdr-kpi-card, .gs-kpi').forEach((k) => push(k, headingOf(k, 'الأرقام'), text(k, '.pr-card__label, .pdr-kpi-label, .gs-kpi__label'), text(k, '.pr-card__value, .pdr-kpi-value, .gs-kpi__val'), text(k, '.pr-card__delta, .gs-kpi__sub')));
  root.querySelectorAll('.rd-kpi').forEach((k) => push(k, headingOf(k, 'المؤشرات'), text(k, '.rd-kpi__label'), text(k, '.rd-kpi__value, .ui-ring__center strong'), text(k, '.rd-kpi__line')));
  root.querySelectorAll('.rd-score__item').forEach((k) => push(k, 'ملخص المؤشرات', text(k, 'span'), text(k, 'strong')));
  root.querySelectorAll('.dc-trend').forEach((t) => push(t, 'اتجاه العجز', text(t, 'strong'), text(t, 'p')));
  root.querySelectorAll('.dc-insight').forEach((a) => push(a, headingOf(a, 'القرارات'), text(a, '.dc-insight__title'), text(a, '.dc-insight__meta'), `${text(a, '.dc-insight__detail')} | ${text(a, '.dc-insight__action')}`));
  root.querySelectorAll('.dpm-card').forEach((c) => push(c, 'خريطة التدفق', text(c, '.dpm-card__title'), text(c, '.dpm-card__word'), text(c, '.dpm-card__sub') || [...c.querySelectorAll('.dpm-card__stat')].map((s) => text(s)).join(' | ')));
  root.querySelectorAll('.rd-alert:not(.dc-insight)').forEach((a) => push(a, headingOf(a, 'تنبيهات'), text(a, 'strong'), text(a, 'p')));
  root.querySelectorAll('.xs-findings li, .pr-findings li').forEach((li) => push(li, 'ملاحظات', li.dataset.export || text(li)));
  root.querySelectorAll('.xs-funnel li').forEach((li) => push(li, headingOf(li, 'القمع'), text(li, '.xs-funnel__label'), text(li, '.xs-funnel__num')));
  root.querySelectorAll('.pr-funnel li').forEach((li) => push(li, headingOf(li, title), text(li, '.pr-funnel__top > span'), text(li, '.pr-funnel__top > b')));
  root.querySelectorAll('.ui-bars__row').forEach((b) => push(b, headingOf(b, title), text(b, '.ui-bars__label'), text(b, '.ui-bars__value'), text(b, '.ui-bars__note')));
  root.querySelectorAll('.gl-row').forEach((g) => push(g, headingOf(g, 'الأهداف'), text(g, '.gl-row__name, .gl-row__top > span, label'), text(g, '.gl-row__val, .gl-row__top > b, strong'), text(g, '.gl-row__sub, .gl-row__meta, small')));
  root.querySelectorAll('.sr-row').forEach((r) => push(r, 'أداء البياعين', text(r, '.sr-name strong'), text(r, '.sr-name small'), [...r.querySelectorAll('.sr-nums div')].map((d) => `${text(d, 'dt')}: ${text(d, 'dd')}`).join(' | ')));
  root.querySelectorAll('table').forEach((t) => {
    const headers = [...t.querySelectorAll('thead th')].map((th) => th.textContent);
    const body = [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent));
    out.push(...tableRows([headingOf(t, title), side(t)].filter(Boolean).join(' · '), headers, body));
  });
  return out;
}
