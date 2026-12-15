// A minimal browser so metaPixel.js / internalBrowser.js (whose `isBrowser` consts are
// computed once at import time) see a real `window` the moment they are first imported.
// Import this before anything that touches `window`.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};
globalThis.document = { cookie: '', createElement: () => ({ setAttribute(){}, style:{} }), head: { appendChild(){} } };
export const calls = [];
globalThis.window = {
  location: { pathname: '/', search: '', href: 'https://example.com/' },
  crypto: { randomUUID: () => '11111111-1111-1111-1111-111111111111' },
  fbq: (...args) => calls.push(args)
};
