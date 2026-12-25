import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceKey, campaignKey, joinSources } from '../../src/utils/visitSource.js';

test('spellings of one source meet; an unknown name stays', () => {
  for (const s of ['fb', 'FB_Ads', 'Facebook', 'm.facebook.com', 'meta']) assert.equal(sourceKey(s), 'facebook', s);
  assert.equal(sourceKey('ig'), 'instagram');
  assert.equal(sourceKey('google_ads'), 'google');
  assert.equal(sourceKey('Newsletter'), 'newsletter');
  assert.equal(sourceKey('fbx'), 'fbx');
  assert.equal(sourceKey('موقع تاني'), '');
  assert.deepEqual(joinSources({ fb: 1, facebook: 2, x: 'no' }), { facebook: 3 });
});

test('a campaign keeps its Arabic name and spaces; what can not be stored is dropped', () => {
  assert.equal(campaignKey(' عرض الشتاء '), 'عرض الشتاء');
  assert.equal(campaignKey('New Sohag 2.0'), 'New Sohag 2.0');
  for (const bad of ['', null, '{{campaign.name}}', 'a`b', 'a\\b', '__name__']) assert.equal(campaignKey(bad), '', String(bad));
});
