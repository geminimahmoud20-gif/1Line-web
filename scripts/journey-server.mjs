#!/usr/bin/env node
// =============================================================
//  Serves a build made with VITE_FIREBASE_EMULATORS=true together with the real api/*.js functions, all pointed at the
//  local Firestore + Auth emulators, so the CI journey (cypress/e2e/lead-journey.cy.js) sends a request the way the
//  live site does. Never reaches production: any other host is refused.
//
//  Usage: node scripts/journey-server.mjs <dist-dir> [port]
// =============================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.resolve(process.argv[2] || 'dist-journey');
const PORT = Number(process.argv[3]) || 4174;
const EMULATORS = { 'firestore.googleapis.com': 'http://127.0.0.1:8080', 'identitytoolkit.googleapis.com': 'http://127.0.0.1:9099/identitytoolkit.googleapis.com' };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

// A key made for this run only: the emulators accept any token
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: 'journey@local.test', project_id: 'line-c9601', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'local', expires_in: 3600 });
  const to = EMULATORS[u.hostname];
  if (!to) throw new Error(`journey server: ${u.hostname} is not an emulator`);
  const headers = { ...init.headers, authorization: 'Bearer owner' };
  // The emulator reads currentDocument.updateTime in a query string as 0: the same guarded write, sent as a commit
  const updateTime = u.searchParams.get('currentDocument.updateTime');
  if (updateTime) {
    const name = decodeURIComponent(u.pathname.replace('/v1/', ''));
    const write = { update: { name, ...JSON.parse(init.body) }, updateMask: { fieldPaths: u.searchParams.getAll('updateMask.fieldPaths') }, currentDocument: { updateTime } };
    return realFetch(`${to}/v1/${name.split('/documents/')[0]}/documents:commit`, { method: 'POST', headers, body: JSON.stringify({ writes: [write] }) });
  }
  return realFetch(`${to}${u.pathname}${u.search}`, { ...init, headers });
};

async function runFunction(req, res, url) {
  const name = /^\/api\/([a-z][a-z-]*)$/.exec(url.pathname)?.[1];
  const file = name && path.join(ROOT, 'api', `${name}.js`);
  if (!file || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  const handler = (await import(pathToFileURL(file).href))[req.method];
  if (!handler) { res.writeHead(405).end(); return; }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
  const answer = await handler(new Request(url, { method: req.method, headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)]), body }));
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  res.end(Buffer.from(await answer.arrayBuffer()));
}

function sendFile(res, url) {
  let file = path.join(DIST, path.normalize(decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  try {
    if (url.pathname.startsWith('/api/')) await runFunction(req, res, url);
    else sendFile(res, url);
  } catch (error) {
    console.error(req.method, url.pathname, error?.message);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`journey server: http://127.0.0.1:${PORT}`));
