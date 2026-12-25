import test from 'node:test';
import assert from 'node:assert/strict';
import { tableRows, row, collectReport } from '../../src/utils/reportExport.js';

test('a table becomes one row per line with labelled details', () => {
  const rows = tableRows('الفريق', ['البياع', 'عملاء', 'في الميعاد', ''], [['أحمد', '24', '32%', ''], []]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { القسم: 'الفريق', البند: 'أحمد', القيمة: '24', تفاصيل: 'عملاء: 24 | في الميعاد: 32%' });
});

test('rows trim and collapse spaces; nothing to read gives nothing', () => {
  assert.deepEqual(row('  أ ', 'ب\n  ج', 5), { القسم: 'أ', البند: 'ب ج', القيمة: '5', تفاصيل: '' });
  assert.deepEqual(collectReport(null), []);
});

test('the same heading on two sides stays apart, and an alert exports its words without its button', () => {
  const el = (over) => ({ dataset: {}, textContent: '', querySelector: () => null, querySelectorAll: () => [], closest: () => null, ...over });
  const bar = (side) => el({
    closest: (sel) => (sel === '[data-side]' ? { dataset: { side } } : null),
    querySelector: (sel) => (sel === '.ui-bars__label' ? { textContent: 'فيسبوك' } : sel === '.ui-bars__value' ? { textContent: '7' } : null)
  });
  const alert = el({ dataset: { export: 'عاجل: 14 عميل مستني' }, textContent: 'عاجل 14 عميل مستني افتح الـ 14 عميل' });
  const root = { querySelectorAll: (sel) => (sel === '.ui-bars__row' ? [bar('عملاء الشراء'), bar('عروض البيع')] : sel.startsWith('.xs-findings') ? [alert] : []) };
  const rows = collectReport(root, 'المصادر');
  assert.deepEqual(rows.map((r) => r['القسم']), ['ملاحظات', 'المصادر · عملاء الشراء', 'المصادر · عروض البيع']);
  assert.equal(rows[0]['البند'], 'عاجل: 14 عميل مستني');
});
