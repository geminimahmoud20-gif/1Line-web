// =============================================================
//  Vercel Function: the public catalog (properties + projects) in one cached response.
//    GET → { ok: true, at, properties: [...], projects: [...], site: {...} | null, developers: [...] }
//  `site` is settings/site_cms (contact, social, FAQ, testimonials, page SEO); `developers` is
//  settings/developers' list (the developer pages). The client cleans both.
//  Visitors load this instead of opening a live Firestore listener each, so a visit costs
//  no Firestore reads: Vercel's CDN serves the same copy to everyone and the function reads
//  Firestore about once every 15 minutes, whatever the number of regions (they share the saved copy).
//  `complete`: the list holds every listing on the site and nothing else, so a page drops what is not in it. The CRM keeps its live listener.
//
//  Environment (Vercel → Settings → Environment Variables):
//    FIREBASE_SERVICE_ACCOUNT — optional here; without it the (publicly readable) collections are
//    read anonymously, which stops working once App Check is enforced. The site falls back to
//    the live listener whenever this route fails.
// =============================================================
import { SignJWT, importPKCS8 } from 'jose';
import { CATALOG_COLLECTIONS, PAGE_SIZE, MAX_DOCS, toCatalogItems, decodeFields, siteListingsQuery, queryDocuments, newestQuery, countQuery, newestOf, countOf, isUnchanged } from './_catalog-core.js';
import { saveLastGood, readLastGood, freshFor } from './_catalog-backup.js';

// The Blob store (BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN); null when the project has none or the SDK fails to load
const blobApi = async () => {
  if (!process.env.BLOB_STORE_ID && !process.env.BLOB_READ_WRITE_TOKEN) return null;
  try { return await import('@vercel/blob'); } catch { return null; }
};

// Each refresh reads the listings on the site and the projects, so it is kept to about every 15 minutes
// (the free Firestore plan allows 50,000 reads a day); a stale copy may be served up to a day.
const FRESH_SECONDS = 900;
const STALE_SECONDS = 86400;
// While Firestore cannot answer, the saved copy is shared from the CDN and the database is asked again every 5 minutes
const BACKUP_FRESH_SECONDS = 300;

const json = (status, body, cache = 'no-store') => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache }
});

const serviceAccount = () => {
  try { return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || ''); } catch { return null; }
};

let cached = { token: null, exp: 0 };
async function accessToken(sa) {
  if (cached.token && Date.now() < cached.exp - 60_000) return cached.token;
  const key = await importPKCS8(sa.private_key, 'RS256');
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email).setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now).setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const { access_token: token, expires_in: ttl } = await res.json();
  cached = { token, exp: Date.now() + (ttl || 3600) * 1000 };
  return token;
}

async function listCollection(base, docRoot, name, headers) {
  // Only the listings on the site: drafts, hidden and removed ones are most of the collection, and each one read counts
  if (name === 'properties') {
    const res = await fetch(`${base}/v1/${docRoot}:runQuery`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(siteListingsQuery())
    });
    if (!res.ok) throw new Error(`${name} ${res.status}`);
    return toCatalogItems(queryDocuments(await res.json()));
  }
  const documents = [];
  let pageToken = '';
  do {
    const url = `${base}/v1/${docRoot}/${name}?pageSize=${PAGE_SIZE}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`${name} ${res.status}`);
    const page = await res.json();
    documents.push(...(page.documents || []));
    pageToken = page.nextPageToken || '';
  } while (pageToken && documents.length < MAX_DOCS);
  return toCatalogItems(documents);
}

// The newest change and the number of items, for listings and projects: four reads. null = could not tell, read it all
async function readMarks(base, docRoot, headers) {
  const ask = async (method, body) => {
    const res = await fetch(`${base}/v1/${docRoot}:${method}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`marks ${res.status}`);
    return res.json();
  };
  try {
    const [listings, listingCount, projects, projectCount] = await Promise.all([
      ask('runQuery', newestQuery('properties')),
      ask('runAggregationQuery', countQuery(siteListingsQuery().structuredQuery)),
      ask('runQuery', newestQuery('projects')),
      ask('runAggregationQuery', countQuery({ from: [{ collectionId: 'projects' }] }))
    ]);
    const marks = { listings: newestOf(listings), listingCount: countOf(listingCount), projects: newestOf(projects), projectCount: countOf(projectCount) };
    return marks.listings && marks.listingCount >= 0 && marks.projectCount >= 0 ? marks : null;
  } catch {
    return null;
  }
}

// The published, contact-free demands visitors see (public_demands): inside the cached response, so a visit
// opens no Firestore listener of its own. A missing or unreadable list is not an error for the catalog.
async function readPublicDemands(base, docRoot, headers) {
  try {
    const res = await fetch(`${base}/v1/${docRoot}/public_demands?pageSize=100`, { headers });
    if (!res.ok) return [];
    const page = await res.json();
    return (page.documents || []).map((d) => ({ ...decodeFields(d.fields), id: String(d.name || '').split('/').pop() }));
  } catch {
    return [];
  }
}

// One settings document; a missing or unreadable one is not an error for the catalog
async function readSettings(base, docRoot, headers, key) {
  try {
    const res = await fetch(`${base}/v1/${docRoot}/settings/${key}`, { headers });
    if (!res.ok) return null;
    const doc = await res.json();
    return decodeFields(doc.fields);
  } catch {
    return null;
  }
}

export async function GET() {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  const sa = serviceAccount();
  const projectId = sa?.project_id || process.env.FIREBASE_PROJECT || process.env.VITE_FIREBASE_PROJECT_ID || 'line-c9601';
  const docRoot = `projects/${projectId}/databases/(default)/documents`;
  const base = emulator ? `http://${emulator}` : 'https://firestore.googleapis.com';
  const blob = emulator ? null : await blobApi();
  const saved = blob ? await readLastGood({ head: blob.head }) : null;
  const left = freshFor(saved, FRESH_SECONDS);
  if (left) return json(200, { ...saved, stale: undefined }, `public, max-age=0, s-maxage=${left}, stale-while-revalidate=${STALE_SECONDS}`);
  try {
    const headers = emulator
      ? { authorization: 'Bearer owner' }
      : (sa?.private_key && sa?.client_email ? { authorization: `Bearer ${await accessToken(sa)}` } : {});
    // Read before the lists: a change made meanwhile shows as a difference next time, never the other way round
    const marks = await readMarks(base, docRoot, headers);
    const same = isUnchanged(saved, marks);
    const [[properties, projects], site, devs, demands] = await Promise.all([
      same ? [saved.properties, saved.projects] : Promise.all(CATALOG_COLLECTIONS.map((name) => listCollection(base, docRoot, name, headers))),
      readSettings(base, docRoot, headers, 'site_cms'),
      readSettings(base, docRoot, headers, 'developers'),
      readPublicDemands(base, docRoot, headers)
    ]);
    const developers = Array.isArray(devs?.list) ? devs.list : [];
    const at = new Date().toISOString();
    const body = { ok: true, complete: true, at, readAt: same ? saved.readAt : at, marks, properties, projects, site, developers, demands };
    if (!emulator) await saveLastGood(body, { put: blob?.put });
    return json(200, body, `public, max-age=0, s-maxage=${FRESH_SECONDS}, stale-while-revalidate=${STALE_SECONDS}`);
  } catch (err) {
    console.error('catalog failed:', err?.message || err);
    // Firestore unavailable (e.g. the daily read quota used up): the last good copy, cached briefly by the CDN
    const backup = saved;
    if (backup) {
      console.error('catalog: serving the saved copy from', backup.at);
      return json(200, backup, `public, max-age=0, s-maxage=${BACKUP_FRESH_SECONDS}, stale-while-revalidate=${STALE_SECONDS}`);
    }
    return json(502, { ok: false });
  }
}
