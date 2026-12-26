// Emits sitemap.xml, robots.txt, 404.html and prerendered HTML shells into dist/ after `vite build`.
import fs from 'node:fs';
import { SignJWT, importPKCS8 } from 'jose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROUTE_SEO } from '../src/config/routeSeo.js';
import { siteListingsQuery, queryDocuments } from '../api/_catalog-core.js';
import { landingPages, landingPath } from '../src/utils/seoLanding.js';
import { guidePages } from '../src/utils/seoGuides.js';
import { STATIC_ROUTES, sitemapUrls, renderSitemap } from '../src/utils/sitemapXml.js';
import {
  esc, sanitizeMetaText, strictReplace, fmtPrice, buildPropertyShell, buildProjectShell, withRoot, routeBody,
  newestFirst, isPublicListing, isPublicProject, buildLandingShell, buildGuideShell
} from '../src/utils/seoShell.js';

export { esc, sanitizeMetaText, strictReplace, fmtPrice, buildPropertyShell, buildProjectShell, buildLandingShell };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

// Read VITE_SITE_URL from the environment or .env (same source Vite uses)
let siteUrl = process.env.VITE_SITE_URL;
if (!siteUrl && fs.existsSync(path.join(root, '.env'))) {
  const m = fs.readFileSync(path.join(root, '.env'), 'utf8').match(/^VITE_SITE_URL=(.+)$/m);
  if (m) siteUrl = m[1].trim();
}
siteUrl = (siteUrl || 'https://www.1lineestate.com').replace(/\/+$/, '');

/**
 * Shells for sitemap routes the hand-written list doesn't cover (/sell, /buy, /demands…), from the
 * same titles the app sets (src/config/routeSeo.js). Without one, a route is served the homepage's
 * HTML, whose canonical points at "/", so Google can file the page as a copy of the homepage.
 */
export function routeShellConfigs(staticRoutes, existing = [], routeSeo = ROUTE_SEO) {
  const covered = new Set(existing.map((c) => c.path));
  const out = [];
  for (const [loc] of staticRoutes) {
    const key = String(loc).replace(/^\/+/, '');
    const seo = routeSeo[loc];
    if (!key || covered.has(key) || !seo || seo.noindex || !/^[\w-]{1,60}$/.test(key)) continue;
    covered.add(key);
    out.push({ path: key, title: `${seo.title_ar} | 1Line Solutions`, desc: seo.desc_ar, breadcrumbName: seo.title_ar });
  }
  return out;
}

// ── Firestore Data Fetcher ─────────────────────────────────────────────────────────────
const FIRESTORE_PROJECT = 'line-c9601';
const FIRESTORE_KEY = 'AIzaSyDPgFF3temb0pgQfSbycUj3DMkZdzcNGRs';

// The build reads as the service account when FIREBASE_SERVICE_ACCOUNT is set for builds, so it keeps working once App
// Check is enforced on Firestore (an anonymous read has no token). Without it, it reads as a visitor with the web key.
let serviceToken = null;
async function authFor() {
  if (serviceToken === null) {
    serviceToken = '';
    try {
      const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '');
      if (sa?.private_key && sa?.client_email) {
        const key = await importPKCS8(sa.private_key, 'RS256');
        const now = Math.floor(Date.now() / 1000);
        const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })
          .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
          .setIssuer(sa.client_email).setAudience('https://oauth2.googleapis.com/token')
          .setIssuedAt(now).setExpirationTime(now + 600).sign(key);
        const res = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
        });
        if (res.ok) serviceToken = (await res.json()).access_token || '';
      }
    } catch { /* no usable service account: read as a visitor */ }
  }
  return serviceToken ? { headers: { authorization: `Bearer ${serviceToken}` }, key: '' } : { headers: {}, key: `?key=${FIRESTORE_KEY}` };
}

const fromFirestoreValue = (v) => {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFirestoreValue);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFirestoreValue(x)]));
  return undefined;
};

// Only the production build reads the live listings: preview builds (one per PR push), CI and
// local builds would otherwise spend the free Firestore read quota (SEO_FETCH=1 forces it).
const READ_LIVE = process.env.VERCEL_ENV === 'production' || process.env.SEO_FETCH === '1';

const toItem = (d) => {
  const f = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromFirestoreValue(v)]));
  return { ...f, id: String(f.id || d.name.split('/').pop()) };
};

// The live site's own cached catalog holds the same listings and projects, at no database read: with many releases a
// day, each one reading them all again used up a good part of the free daily allowance. The database is the fallback.
let siteCatalog = null;
const fetchSiteCatalog = () => {
  siteCatalog ||= fetch(`${siteUrl}/api/catalog`, { signal: AbortSignal.timeout(15000) })
    .then((res) => (res.ok ? res.json() : null))
    .then((c) => (c?.ok && c.complete && Date.now() - Date.parse(c.at || '') < 6 * 3600_000 ? c : null))
    .catch(() => null);
  return siteCatalog;
};

async function fetchCollection(name) {
  const out = [];
  if (!READ_LIVE) return out;
  const shared = (await fetchSiteCatalog())?.[name];
  if (Array.isArray(shared) && shared.length) return shared;
  let pageToken = '';
  try {
    const auth = await authFor();
    // Listings ask for the ones on the site (the query a visitor's rules allow), whoever reads
    if (name === 'properties') {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const res = await fetch(`https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT}/databases/(default)/documents:runQuery${auth.key}`, {
        method: 'POST', headers: { 'content-type': 'application/json', ...auth.headers }, body: JSON.stringify(siteListingsQuery()), signal: ctrl.signal
      });
      clearTimeout(timer);
      if (!res.ok) { console.warn(`postbuild-seo: Firestore ${name} unavailable (${res.status})`); return out; }
      return queryDocuments(await res.json()).map(toItem);
    }
    for (let page = 0; page < 10; page++) {
      const url = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT}/databases/(default)/documents/${name}?pageSize=300${auth.key ? `&key=${FIRESTORE_KEY}` : ''}${pageToken ? `&pageToken=${pageToken}` : ''}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      const res = await fetch(url, { headers: auth.headers, signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) { console.warn(`postbuild-seo: Firestore ${name} unavailable (${res.status})`); break; }
      const data = await res.json();
      for (const d of data.documents || []) out.push(toItem(d));
      if (!data.nextPageToken) break;
      pageToken = encodeURIComponent(data.nextPageToken);
    }
  } catch (err) {
    console.warn('postbuild-seo: could not reach Firestore —', err.message);
  }
  return out;
}

const fetchRealListings = async () => newestFirst((await fetchCollection('properties')).filter(isPublicListing));

// Projects shown on the site: not samples, not hidden in the CRM
const fetchPublicProjects = async () => (await fetchCollection('projects')).filter(isPublicProject);

// ── Main Build Runner ──────────────────────────────────────────────────────────────────
export async function runPostbuild() {
  const indexHtmlPath = path.join(dist, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(`postbuild-seo: ${indexHtmlPath} does not exist. Run vite build first.`);
  }

  // A fresh vite build leaves index.html untouched; when this script already ran on it (index.html
  // carries the homepage text), app.html is that run's untouched template. An app.html left over from
  // an older build next to a fresh index.html is ignored.
  const appHtmlPath = path.join(dist, 'app.html');
  const builtHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  const alreadyRun = builtHtml.includes('<div id="root"><main class="seo-shell"');
  let indexHtml = alreadyRun && fs.existsSync(appHtmlPath) ? fs.readFileSync(appHtmlPath, 'utf8') : builtHtml;
  if (indexHtml.includes('%VITE_SITE_URL%')) {
    indexHtml = indexHtml.replaceAll('%VITE_SITE_URL%', siteUrl);
    fs.writeFileSync(indexHtmlPath, indexHtml);
  }

  const unresolved = indexHtml.match(/%[A-Z0-9_]+%/g);
  if (unresolved && unresolved.length > 0) {
    throw new Error(`postbuild-seo: Unresolved environment placeholders found in dist/index.html: ${unresolved.join(', ')}`);
  }

  const realListings = await fetchRealListings();
  const projects = await fetchPublicProjects();
  const landings = landingPages(realListings);
  const guides = guidePages(realListings);
  const today = new Date().toISOString().slice(0, 10);

  const staticRoutes = STATIC_ROUTES;
  const urls = sitemapUrls({ listings: realListings, projects, today });

  // 1. The sitemap. Vercel serves /sitemap.xml from api/sitemap.js (the live catalog), so this copy,
  // built from the listings at deploy time, is the fallback it serves if the catalog can't be read.
  fs.writeFileSync(path.join(dist, 'sitemap-build.xml'), renderSitemap(siteUrl, urls));
  // A static file at /sitemap.xml would win over the rewrite to api/sitemap.js, so make sure none is left
  fs.rmSync(path.join(dist, 'sitemap.xml'), { force: true });

  // 2. Robots.txt
  fs.writeFileSync(path.join(dist, 'robots.txt'), `User-agent: *
Allow: /
Disallow: /crm
Disallow: /my-account
Disallow: /favorites
Disallow: /compare

Sitemap: ${siteUrl}/sitemap.xml
`);

  // 3. 404.html
  let notFoundHtml = indexHtml
    .replace(/<title>[\s\S]*?<\/title>/, `<title>الصفحة غير موجودة (404) | 1Line Solutions</title>`)
    .replace(/(<meta name="robots" content=")[^"]*(")/, '$1noindex, follow$2')
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${siteUrl}/404$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${siteUrl}/404$2`);
  fs.writeFileSync(path.join(dist, '404.html'), notFoundHtml);

  // 4. Static Public Route Shells
  const STATIC_SHELL_CONFIGS = [
    {
      path: 'trade-in',
      title: 'منصة البدل والمقايضة العقارية في سوهاج والصعيد | 1Line Solutions',
      desc: 'بدّل شقتك أو أرضك أو مقرك التجاري بعقار مناسب بفرق سعر أو رأس برأس في سوهاج، مع فحص قانوني ومطابقة عقارية موثقة.',
      breadcrumbName: 'البدل العقاري'
    },
    {
      path: 'properties',
      title: 'استكشاف العقارات بسوهاج | شقق وفيلات وأراضي | 1Line Solutions',
      desc: 'تصفح أحدث العقارات المفحوصة والمعتمدة قانونياً في سوهاج وسوهاج الجديدة مع منصة 1Line.',
      breadcrumbName: 'العقارات'
    },
    {
      path: 'about',
      title: 'عن 1Line ورؤية المؤسس د. محمود الباز | المنصة العقارية الأولى بسوهاج | 1Line Solutions',
      desc: 'تعرف على قصة 1Line، معايير الأمان الأربعة المعتمدة، وسيرة المؤسس د. محمود الباز استشاري التقييم والتطوير العقاري بسوهاج.',
      breadcrumbName: 'عن الشركة'
    },
    {
      path: 'commercial-hub',
      title: 'عيادات ومكاتب ومحلات للبيع في سوهاج — مركز الاستثمار التجاري | 1Line Solutions',
      desc: 'عقارات تجارية وطبية في سوهاج مع مؤشرات القرار: كثافة الشارع، الوصول من المراكز، الركن، وحاسبة العائد الإيجاري وفترة استرداد رأس المال.',
      breadcrumbName: 'المركز التجاري والطبي'
    },
    {
      path: 'projects',
      title: 'دليل المشروعات والكمبوندات الكبرى بسوهاج 2026 | 1Line Solutions',
      desc: 'تصفح الكمبوندات السكنية والمولات التجارية والأبراج الإدارية بسوهاج مع متابعة حية لنسب التنفيذ الإنشائي.',
      breadcrumbName: 'دليل المشروعات'
    },
    {
      path: 'match',
      title: 'رشح لي عقاري: أسئلة قليلة ونرشّحلك الأنسب في سوهاج | 1Line Solutions',
      desc: 'شقة، فيلا، محل، مكتب أو أرض: جاوب على أسئلة قليلة عن احتياجك وميزانيتك، ونوريك العقارات المعروضة في سوهاج ومدى مطابقة كل واحد لطلبك.',
      breadcrumbName: 'رشح لي عقاري'
    },
    {
      path: 'developers',
      title: 'شركات التطوير العقاري في سوهاج ومشروعاتها | 1Line Solutions',
      desc: 'شركات التطوير العقاري في سوهاج: مشروعات كل شركة، مناطقها، ومتوسط سعر المتر فيها.',
      breadcrumbName: 'شركات التطوير'
    },
    {
      path: 'market-intelligence',
      title: 'أسعار المتر في سوهاج حسب المنطقة | 1Line Solutions',
      desc: 'سعر المتر في كل منطقة بسوهاج ومناطقها الفرعية، من العروض الحالية على 1Line أو تقدير فريقنا، وإيه اللي تقدر تلاقيه بميزانيتك.',
      breadcrumbName: 'أسعار المتر'
    },
    {
      path: 'financing',
      title: 'حاسبة التمويل والأقساط العقارية والعائد الاستثماري | 1Line Solutions',
      desc: 'احسب قسطك الشهري بدقة، خطط ميزانيتك المالية، وحلل العائد الاستثماري لصفقاتك العقارية في سوهاج مع 1Line.',
      breadcrumbName: 'التمويل وحساب العائد'
    },
    {
      path: 'privacy',
      title: 'سياسة الخصوصية وحماية البيانات | 1Line Solutions',
      desc: 'التزام شركة 1Line بحماية بياناتك الشخصية وحقوقك وفقاً لقانون حماية البيانات الشخصية المصري رقم 151 لسنة 2020.',
      breadcrumbName: 'سياسة الخصوصية'
    }
  ];

  STATIC_SHELL_CONFIGS.push(...routeShellConfigs(staticRoutes, STATIC_SHELL_CONFIGS));

  let prerenderedStatic = 0;
  for (const item of STATIC_SHELL_CONFIGS) {
    const routeUrl = `${siteUrl}/${item.path}`;
    const breadcrumbLd = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${siteUrl}/` },
        { '@type': 'ListItem', position: 2, name: item.breadcrumbName, item: routeUrl }
      ]
    }, null, 2);

    let html = indexHtml;
    html = strictReplace(html, /<title>[\s\S]*?<\/title>/, `<title>${esc(item.title)}</title>`, `${item.path} title`);
    html = strictReplace(html, /(<meta name="description" content=")[^"]*(")/, `$1${esc(item.desc)}$2`, `${item.path} description`);
    html = strictReplace(html, /(<link rel="canonical" href=")[^"]*(")/, `$1${esc(routeUrl)}$2`, `${item.path} canonical`);
    html = strictReplace(html, /(<meta property="og:url" content=")[^"]*(")/, `$1${esc(routeUrl)}$2`, `${item.path} og:url`);
    html = strictReplace(html, /(<meta property="og:title" content=")[^"]*(")/, `$1${esc(item.title)}$2`, `${item.path} og:title`);
    html = strictReplace(html, /(<meta property="og:description" content=")[^"]*(")/, `$1${esc(item.desc)}$2`, `${item.path} og:desc`);
    html = strictReplace(html, /(<meta name="twitter:title" content=")[^"]*(")/, `$1${esc(item.title)}$2`, `${item.path} twitter:title`);
    html = strictReplace(html, /(<meta name="twitter:description" content=")[^"]*(")/, `$1${esc(item.desc)}$2`, `${item.path} twitter:desc`);

    // Inject BreadcrumbList JSON-LD into the head
    html = html.replace('</head>', `    <script type="application/ld+json" id="breadcrumb-schema">\n${breadcrumbLd}\n    </script>\n  </head>`);
    // The page's text in #root, with links to the listings / projects it lists
    html = withRoot(html, routeBody({
      h1: item.breadcrumbName, desc: item.desc, path: item.path,
      listings: item.path === 'properties' ? realListings : [],
      projects: item.path === 'projects' ? projects : []
    }), item.path);

    const dir = path.join(dist, item.path);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    prerenderedStatic++;
  }

  // 5. Property Listing Shells
  let prerenderedListings = 0;
  for (const p of realListings) {
    if (!/^[\w-]{1,80}$/.test(p.id)) continue;
    const html = buildPropertyShell(indexHtml, p, siteUrl, realListings);
    const dir = path.join(dist, 'properties', p.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    prerenderedListings++;
  }

  // 5b. Project page shells
  let prerenderedProjects = 0;
  for (const p of projects) {
    if (!/^[\w-]{1,80}$/.test(p.id)) continue;
    const dir = path.join(dist, 'projects', p.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), buildProjectShell(indexHtml, p, siteUrl));
    prerenderedProjects++;
  }

  // 6. Search landing page shells
  for (const page of landings) {
    const dir = path.join(dist, ...page.path.split('/').filter(Boolean));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), buildLandingShell(indexHtml, page, realListings, siteUrl));
  }

  // 6b. Price guide shells
  for (const page of guides) {
    const dir = path.join(dist, ...page.path.split('/').filter(Boolean));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), buildGuideShell(indexHtml, page, realListings, siteUrl));
  }

  // 7. The homepage: its text and the newest listings in #root. Every route without a shell of
  //    its own is served app.html (vercel.json rewrites), the template with an empty #root, so a
  //    CRM or account page never starts with the homepage's text.
  fs.writeFileSync(path.join(dist, 'app.html'), indexHtml);
  const homeTitle = (indexHtml.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '1Line Solutions';
  const homeDesc = (indexHtml.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
  fs.writeFileSync(indexHtmlPath, withRoot(indexHtml, routeBody({
    h1: homeTitle.replace(/&amp;/g, '&').split('|')[0].trim(), desc: homeDesc.replace(/&quot;/g, '"').replace(/&amp;/g, '&'),
    listings: realListings, projects: projects.slice(0, 12)
  }), 'home'));

  console.log(`postbuild-seo: ${urls.length} URLs → sitemap-build.xml, robots.txt, 404.html; ${prerenderedStatic} static shells; ${prerenderedListings} listing shells; ${prerenderedProjects} project shells; ${landings.length} landing pages; ${guides.length} guides; ${projects.length} projects (${siteUrl})`);
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  runPostbuild().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
