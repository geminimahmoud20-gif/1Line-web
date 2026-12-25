// =============================================================
//  What the bell still counts: a request stays until this person opens it, or presses «تحديد الكل كمقروء». Closing the
//  panel is not reading. «الكل كمقروء» is a time saved for all their devices (staff_prefs); the ones opened one by one
//  are remembered on this device.   Pure apart from localStorage: tests/unit/bell-seen.test.mjs
// =============================================================
const KEY = 'oneline_crm_bell_opened';
const KEEP = 300;

export const addOpened = (opened = [], ids = []) => {
  const fresh = [...new Set(ids.map(String))].filter((id) => id && !opened.includes(id));
  return fresh.length ? [...opened, ...fresh].slice(-KEEP) : opened;
};

/** The new ones that came after `seenAt` and were not opened. timeOf(item) → ms */
export const unseenOf = (items = [], { seenAt = 0, opened = [], timeOf } = {}) => {
  const set = new Set(opened);
  return items.filter((x) => (!x.status || x.status === 'new') && timeOf(x) > seenAt && !set.has(String(x.id)));
};

export const loadOpened = () => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch { return []; }
};
export const saveOpened = (opened) => { try { localStorage.setItem(KEY, JSON.stringify(opened)); } catch { /* this visit only */ } };
