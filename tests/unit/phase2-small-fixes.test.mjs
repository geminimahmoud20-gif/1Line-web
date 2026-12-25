import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cronRefusal } from '../../api/_cron-auth.js';
import { visitFieldsOf } from '../../src/utils/actorName.js';
import { leadSourceKey, leadCampaign } from '../../src/utils/crmLeadViews.js';

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('a scheduled job runs only for a call that carries the secret, and not at all without one set', () => {
  assert.equal(cronRefusal('Bearer s3cret', 's3cret'), null);
  assert.equal(cronRefusal('Bearer wrong!', 's3cret').status, 401);
  assert.equal(cronRefusal(null, 's3cret').status, 401);
  assert.equal(cronRefusal('Bearer ', '').status, 503);
  assert.equal(cronRefusal('Bearer undefined', undefined).status, 503);
});

test('every job on the schedule checks who is calling before it does anything', () => {
  for (const { path } of JSON.parse(read('vercel.json')).crons) {
    const src = read(`${path.split('?')[0].slice(1)}.js`);
    const get = src.slice(src.indexOf('export async function GET'));
    assert.match(get.slice(0, 220), /const refused = cronRefusal\(request\.headers\.get\('authorization'\)\);\s+if \(refused\) return/, path);
  }
});

test("a client typed in by the team does not carry the employee's own visit", () => {
  const visit = { journey: { events: [{ a: 1 }], dwellTimeSeconds: 900 }, attribution: { source: 'facebook', campaign: 'c1' }, visitorId: 'v1' };
  const typed = { source: 'مكالمة', ...visitFieldsOf('u1', visit) };
  assert.deepEqual(typed, { source: 'مكالمة', createdBy: 'u1' });
  assert.equal(leadSourceKey(typed), 'manual');
  assert.equal(leadCampaign(typed), null);
  const online = visitFieldsOf('', visit);
  assert.equal(online.createdBy, 'online_visitor');
  assert.equal(online.utmSource, 'facebook');
  assert.equal(leadCampaign(online).campaign, 'c1');
});

test('sharing a client with the team sends the link to the file, not the number', () => {
  const src = read('src/components/CrmAdminPanel.jsx');
  const fn = src.slice(src.indexOf('const onDispatchLeadClick'), src.indexOf('encodeURIComponent(dispatchText)'));
  assert.doesNotMatch(fn, /lead\.(phone|whatsapp|notes)/);
  assert.match(fn, /\/crm\?lead=/);
});

test('a link can open the tasks section', () => {
  assert.match(read('src/pages/CrmPage.jsx'), /URL_TABS = \[[^\]]*'tasks'/);
});
