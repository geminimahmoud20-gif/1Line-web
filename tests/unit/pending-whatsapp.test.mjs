import test from 'node:test';
import assert from 'node:assert/strict';
import { markWhatsAppOpened, readPendingWhatsApp, clearPendingWhatsApp } from '../../src/utils/pendingWhatsApp.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

test('each opened chat is asked about once, without the number, and forgotten after 45 minutes', () => {
  const s = store();
  markWhatsAppOpened({ id: 1, name: 'عميل أ', phone: '01500000000' }, { id: 't', title: 'رسالة' }, 1000, s);
  markWhatsAppOpened({ id: 2, name: 'عميل ب' }, null, 2000, s);
  markWhatsAppOpened({ id: 1, name: 'عميل أ' }, null, 3000, s);
  assert.deepEqual(readPendingWhatsApp(4000, s).map((p) => p.id), ['2', '1']);
  assert.equal(JSON.stringify(readPendingWhatsApp(4000, s)).includes('0150'), false);
  clearPendingWhatsApp(2, 4000, s);
  assert.deepEqual(readPendingWhatsApp(4000, s).map((p) => p.id), ['1']);
  assert.deepEqual(readPendingWhatsApp(3000 + 46 * 60_000, s), []);
});
