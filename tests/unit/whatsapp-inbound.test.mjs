import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyChallenge, validSignature, phoneFromWaId, inboundMessages, newLeadFields, handleInbound, leadIdFor, intentFromDoc, pickClient, messageDocId, wakesTeam, followUpFields } from '../../api/_whatsapp-inbound-core.js';

const SECRET = 'app-secret';
const sign = (body) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
const payload = (messages, contacts = [], phoneId = '111') => ({
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: phoneId }, contacts, messages } }] }]
});
const msg = (from, body, extra = {}) => ({ from, id: `wamid.${from}`, timestamp: '1793600000', type: 'text', text: { body }, ...extra });

test("Meta's subscription check echoes the challenge only with the right token", () => {
  const q = (t) => new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': t, 'hub.challenge': '12345' });
  assert.equal(verifyChallenge(q('secret-token'), 'secret-token'), '12345');
  assert.equal(verifyChallenge(q('wrong'), 'secret-token'), null);
  assert.equal(verifyChallenge(q(''), ''), null);
});

test('only requests signed with the app secret are accepted', () => {
  assert.equal(validSignature('{"a":1}', sign('{"a":1}'), SECRET), true);
  assert.equal(validSignature('{"a":2}', sign('{"a":1}'), SECRET), false);
  assert.equal(validSignature('{"a":1}', undefined, SECRET), false);
  assert.equal(validSignature('{"a":1}', sign('{"a":1}'), ''), false);
});

test('WhatsApp ids become CRM phone numbers', () => {
  assert.equal(phoneFromWaId('201012345678'), '01012345678');
  assert.equal(phoneFromWaId('966501234567'), '+966501234567');
  assert.equal(phoneFromWaId('12'), '');
});

test('customer messages are read with name, text and site reference; statuses are ignored', () => {
  const p = payload([msg('201012345678', 'مهتم بالشقة\n\nرقم المرجع: W-7K3Q')], [{ wa_id: '201012345678', profile: { name: 'أحمد' } }]);
  p.entry[0].changes.push({ field: 'messages', value: { statuses: [{ id: 'x', status: 'read' }] } });
  const [m] = inboundMessages(p);
  assert.equal(m.phone, '01012345678');
  assert.equal(m.name, 'أحمد');
  assert.equal(m.ref, 'W-7K3Q');
  assert.equal(inboundMessages(p).length, 1);
  assert.equal(inboundMessages(p, { phoneNumberId: '999' }).length, 0, "another number's events are skipped");
});

test('a first message creates a client linked to the unit it came from', () => {
  const [m] = inboundMessages(payload([msg('201012345678', 'السلام عليكم رقم المرجع: W-7K3Q')]));
  const f = newLeadFields(m, { propertyId: 'prop-12', path: '/properties/prop-12', source: 'facebook' });
  assert.equal(f.name.stringValue, 'عميل واتساب');
  assert.equal(f.status.stringValue, 'new');
  assert.equal(f.source.stringValue, 'whatsapp_site');
  assert.equal(f.propertyId.stringValue, 'prop-12');
  assert.equal(f.utmSource.stringValue, 'facebook');
  assert.match(f.notes.stringValue, /وحدة #PROP-12/);
  assert.equal('phone' in f, false, 'the phone goes to lead_contacts only');
});

const fakeDeps = (clients = {}, over = {}) => {
  const calls = [];
  const stored = new Set();
  return {
    calls,
    appSecret: SECRET,
    readIntent: async (ref) => (ref === 'W-7K3Q' ? { propertyId: 'prop-1', path: '/properties/prop-1', status: 'open' } : null),
    findClients: async (m) => clients[m.phone] || [],
    route: async (fields) => ({ fields, team: 'Sales Team A', unitAgent: '' }),
    createLead: async (id, fields, contact, message) => {
      if (stored.has(id)) return 'exists';
      stored.add(id); stored.add(message.id);
      calls.push(['create', id, contact.phone.stringValue, contact.assignedTo.stringValue]);
      return 'created';
    },
    addMessage: async (id, fields, message) => {
      if (stored.has(message.id)) return 'exists';
      stored.add(message.id);
      calls.push(['message', id, message.fields.text.stringValue]);
      return 'saved';
    },
    linkIntent: async (ref, id) => { calls.push(['link', ref, id]); return true; },
    ...over
  };
};
const run = (body, deps) => handleInbound(body, sign(body), deps);

test('a new sender becomes a client; a known one gets the message in the file they have', async () => {
  const deps = fakeDeps({ '01099999999': [{ id: 'site-7', lead: { status: 'negotiating', type: 'buyer', name: 'منى' } }] });
  const body = JSON.stringify(payload([msg('201012345678', 'رقم المرجع: W-7K3Q'), msg('201099999999', 'تاني')]));
  const res = await run(body, deps);
  assert.equal(res.status, 200);
  assert.deepEqual(deps.calls, [
    ['create', 'wa-201012345678', '01012345678', 'Sales Team A'],
    ['link', 'W-7K3Q', 'wa-201012345678'],
    ['message', 'site-7', 'تاني']
  ]);
  assert.deepEqual(res.events.map((e) => [e.kind, e.id]), [['new', 'wa-201012345678'], ['again', 'site-7']]);
  assert.equal((await handleInbound(body, 'sha256=bad', deps)).status, 401);
  assert.equal(leadIdFor({ waId: '201012345678' }), 'wa-201012345678');
});

test('the same delivery twice stores one message and tells the team once', async () => {
  const deps = fakeDeps();
  const body = JSON.stringify(payload([msg('201012345678', 'السلام عليكم')]));
  assert.equal((await run(body, deps)).events.length, 1);
  const again = await run(body, deps);
  assert.equal(again.status, 200);
  assert.equal(again.events.length, 0);
  assert.equal(deps.calls.length, 1);
});

test('a message that could not be stored is asked for again (503), not dropped', async () => {
  const deps = fakeDeps({}, { createLead: async () => false });
  const res = await run(JSON.stringify(payload([msg('201012345678', 'x')])), deps);
  assert.equal(res.status, 503);
  assert.equal(res.events.length, 0);
});

test('which file a message goes to: the broker profile, then the open file, never an archived one', () => {
  const at = (d) => ({ lastActivityAt: `2026-12-${d}T10:00:00.000Z` });
  const deal = { id: 'deal', lead: { type: 'seller', status: 'new', ...at(20) } };
  const old = { id: 'old', lead: { type: 'buyer', status: 'contacted', ...at(10) } };
  const lost = { id: 'lost', lead: { type: 'buyer', status: 'lost', ...at(24) } };
  const gone = { id: 'gone', lead: { type: 'buyer', status: 'new', isArchived: true, ...at(24) } };
  assert.equal(pickClient([old, deal, lost, gone]).id, 'deal');
  assert.equal(pickClient([deal, { id: 'b', lead: { type: 'broker', status: 'contacted', ...at(1) } }]).id, 'b');
  assert.equal(pickClient([lost, gone]).id, 'lost');
  assert.equal(pickClient([gone]), null);
});

test('a sender whose WhatsApp record was archived gets a new file with its own id', async () => {
  const deps = fakeDeps({ '01012345678': [{ id: 'wa-201012345678', lead: { status: 'new', isArchived: true } }] });
  await run(JSON.stringify(payload([msg('201012345678', 'x')])), deps);
  assert.match(deps.calls[0][1], /^wa-201012345678-[0-9a-f]{8}$/);
});

test('message ids are safe document ids; a late message never hides a newer one; the team is not told on every line', () => {
  const [m] = inboundMessages(payload([msg('201012345678', 'x', { id: 'wamid.HBg/ab+c==' })]));
  assert.match(messageDocId(m), /^[0-9a-f]{32}$/);
  const later = new Date(Date.parse(m.at) + 60000).toISOString();
  assert.deepEqual(followUpFields(m, { lastWhatsAppAt: later }), {});
  assert.equal(wakesTeam({ lastWhatsAppAt: new Date(Date.parse(m.at) - 60000).toISOString() }, m), false);
  assert.equal(wakesTeam({}, m), true);
});

test('an obvious joke WhatsApp display name is replaced; a real nickname, even one word, is kept', () => {
  const joke = payload([msg('201012345678', 'رقم المرجع: W-7K3Q')], [{ wa_id: '201012345678', profile: { name: 'كرة تم' } }]);
  const [jokeMsg] = inboundMessages(joke);
  assert.equal(newLeadFields(jokeMsg, null).name.stringValue, 'عميل واتساب');

  const real = payload([msg('201099999999', 'ازيك')], [{ wa_id: '201099999999', profile: { name: 'محمود' } }]);
  const [realMsg] = inboundMessages(real);
  assert.equal(newLeadFields(realMsg, null).name.stringValue, 'محمود');
});

test('a first message from an ad tap is credited to the campaign, like a form lead', () => {
  const [m] = inboundMessages(payload([msg('201012345678', 'ازيك رقم المرجع: W-7K3Q')]));
  const intent = intentFromDoc({ fields: {
    propertyId: { stringValue: '' }, path: { stringValue: '/match' }, source: { stringValue: 'facebook' },
    medium: { stringValue: 'paid_social' }, campaign: { stringValue: 'sohag-buyers' }, content: { stringValue: 'video-01' }, status: { stringValue: 'open' }
  } });
  assert.equal(intent.campaign, 'sohag-buyers');
  const f = newLeadFields(m, intent);
  assert.equal(f.utmCampaign.stringValue, 'sohag-buyers');
  const a = f.marketingAttribution.mapValue.fields;
  assert.deepEqual([a.source.stringValue, a.medium.stringValue, a.campaign.stringValue, a.content.stringValue, a.landingPage.stringValue], ['facebook', 'paid_social', 'sohag-buyers', 'video-01', '/match']);
  // no ad, no attribution map: the lead stays an organic WhatsApp one
  assert.equal('marketingAttribution' in newLeadFields(m, { path: '/', source: 'direct' }), false);
});
