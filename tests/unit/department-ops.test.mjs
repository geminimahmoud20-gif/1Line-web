import test from 'node:test';
import assert from 'node:assert/strict';
import { departmentGaps, totalHeadcountShortfall, budgetVsSpend, sharedMemberConflicts, MARKETING_DEPARTMENTS, FIELD_MAX } from '../../src/utils/departmentOps.js';

const prop = (over = {}) => ({ id: 'p1', status: 'published', description_ar: 'وصف', virtualTour: true, images: ['a.jpg'], ...over });

test('an unconfigured department shows zero demand, capacity and gap (no properties)', () => {
  const rows = departmentGaps({}, []);
  assert.equal(rows.length, MARKETING_DEPARTMENTS.length);
  for (const r of rows) {
    assert.equal(r.capacity, 0);
    assert.equal(r.demand, 0);
    assert.equal(r.gap, 0);
    assert.equal(r.configured, false);
  }
});

test('photography demand comes from live listings with zero real photos', () => {
  const properties = [
    prop({ id: 'a', images: [] }),
    prop({ id: 'b', images: ['x.jpg'] }),
    prop({ id: 'c', status: 'hidden', images: [] }), // not live: doesn't count
  ];
  const rows = departmentGaps({}, properties);
  const photo = rows.find((r) => r.id === 'photography');
  assert.equal(photo.demand, 1);
});

test('content and video demand come from missing description / virtual tour on live listings', () => {
  const properties = [prop({ description_ar: '', virtualTour: false })];
  const rows = departmentGaps({}, properties);
  assert.equal(rows.find((r) => r.id === 'content_creation').demand, 1);
  assert.equal(rows.find((r) => r.id === 'video_editing').demand, 1);
});

test('a manual department (no stock signal) uses the configured monthly target as demand', () => {
  const ops = { social_media: { monthlyTarget: 20, memberUids: ['u1'], capacityPerHead: 12, monthlyBudget: 5000 } };
  const rows = departmentGaps(ops, []);
  const social = rows.find((r) => r.id === 'social_media');
  assert.equal(social.headcount, 1);
  assert.equal(social.demand, 20);
  assert.equal(social.capacity, 12);
  assert.equal(social.gap, 8);
  assert.equal(social.configured, true);
});

test('headcount is never typed in: it is the count of distinct members actually assigned to the department', () => {
  const ops = { photography: { memberUids: ['u1', 'u2', 'u1'] } }; // a duplicate UID is still one person
  const rows = departmentGaps(ops, []);
  assert.equal(rows.find((r) => r.id === 'photography').headcount, 2);
});

test('output per head falls back to a sensible default until someone overrides it', () => {
  const rows = departmentGaps({ photography: { memberUids: ['u1'] } }, []);
  const photo = rows.find((r) => r.id === 'photography');
  assert.equal(photo.capacityPerHead, 15); // DEFAULT_CAPACITY_PER_HEAD.photography
  assert.equal(photo.capacityIsDefault, true);
  const overridden = departmentGaps({ photography: { memberUids: ['u1'], capacityPerHead: 30 } }, []);
  const photo2 = overridden.find((r) => r.id === 'photography');
  assert.equal(photo2.capacityPerHead, 30);
  assert.equal(photo2.capacityIsDefault, false);
});

test('headcount shortfall sums the extra heads each short department still needs', () => {
  const rows = [
    { gap: 10, capacityPerHead: 5 }, // needs 2 more
    { gap: 3, capacityPerHead: 4 },  // needs 1 more (ceil)
    { gap: -5, capacityPerHead: 5 }, // covered, no shortfall
    { gap: 4, capacityPerHead: 0 },  // no capacityPerHead configured: can't size a hire, ignored
  ];
  assert.equal(totalHeadcountShortfall(rows), 3);
});

test('budget vs spend only ever looks at media buying: the rest have no real-spend counterpart', () => {
  const rows = [{ id: 'media_buying', monthlyBudget: 10000 }, { id: 'photography', monthlyBudget: 999999 }];
  assert.deepEqual(budgetVsSpend(rows, { meta: 12000, other: 4000 }), { planned: 10000, actual: 16000, over: true });
  assert.equal(budgetVsSpend(rows, { meta: 1000, other: 0 }).over, false);
  assert.equal(budgetVsSpend([], { meta: 999999, other: 0 }).over, false); // no media-buying budget set: nothing to compare against
  // photography's huge budget never counts, however large, because it has nothing to compare against
  assert.equal(budgetVsSpend([{ id: 'photography', monthlyBudget: 999999 }], { meta: 100, other: 0 }).over, false);
});

test('a stray extra zero in a manual field is capped, not trusted outright', () => {
  const ops = { social_media: { memberUids: ['u1'], capacityPerHead: 999999, monthlyTarget: 999999, monthlyBudget: 999999999 } };
  const rows = departmentGaps(ops, []);
  const social = rows.find((r) => r.id === 'social_media');
  assert.equal(social.capacityPerHead, FIELD_MAX.capacityPerHead);
  assert.equal(social.demand, FIELD_MAX.monthlyTarget);
  assert.equal(social.monthlyBudget, FIELD_MAX.monthlyBudget);
});

test('shared member conflicts: flags anyone counted as full capacity in more than one department', () => {
  const rows = [
    { id: 'photography', label_ar: 'تصوير الوحدات', memberUids: ['u1', 'u2'] },
    { id: 'content_creation', label_ar: 'صناعة المحتوى', memberUids: ['u2'] },
    { id: 'social_media', label_ar: 'سوشيال ميديا', memberUids: ['u3'] },
  ];
  const members = [{ uid: 'u1', name: 'أحمد' }, { uid: 'u2', name: 'سارة' }, { uid: 'u3', name: 'مريم' }];
  const conflicts = sharedMemberConflicts(rows, members);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].uid, 'u2');
  assert.equal(conflicts[0].name, 'سارة');
  assert.deepEqual(conflicts[0].departments.map((d) => d.id), ['photography', 'content_creation']);
});
