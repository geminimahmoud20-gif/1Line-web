import test from 'node:test';
import assert from 'node:assert/strict';
import { calls } from './_dom-stub.mjs';
import { applySiteSettings } from '../../src/utils/siteSettings.js';
import { sendMetaEvent } from '../../src/utils/metaPixel.js';
import { setInternalBrowser, isInternalBrowser } from '../../src/utils/internalBrowser.js';

// Regression guard: the very first PageView (fired as soon as the site settings/Pixel ID arrive,
// see metaPixel.js's subscribeSiteSettings call) used to bypass analytics.track() and so never
// saw the internal-browser flag, while Contact/Lead/ViewContent (which go through track()) did —
// making an internal/staff browser look like only PageView was ever reachable from the browser.
// sendMetaEvent (called by both paths) must now apply the same internal-browser rule everywhere.

test('an internal browser gets no Meta Pixel events at all, PageView included', () => {
  calls.length = 0;
  setInternalBrowser(true);
  assert.equal(isInternalBrowser(), true);

  // Arriving site settings trigger the module's own bootstrap PageView call.
  applySiteSettings({ tracking: { metaPixelId: '123456789012345' } });
  sendMetaEvent('contact_click', { channel: 'whatsapp' });
  sendMetaEvent('property_view', { propertyId: 'unit-1' });

  assert.deepEqual(calls, []);
});

test('a normal visitor still gets PageView, Contact and ViewContent', () => {
  calls.length = 0;
  setInternalBrowser(false);
  assert.equal(isInternalBrowser(), false);

  sendMetaEvent('page_view', { path: '/properties/unit-2' });
  sendMetaEvent('contact_click', { channel: 'whatsapp' });
  sendMetaEvent('property_view', { propertyId: 'unit-1' });

  const names = calls.filter((c) => c[0] === 'track').map((c) => c[1]);
  assert.deepEqual(names, ['PageView', 'Contact', 'ViewContent']);
});
