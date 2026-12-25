// =============================================================
//  Where a visit came from, in one spelling. Shared by the page (analytics.js), the collector (api/_track-core.js) and
//  the report (analyticsSummary.js), so «fb», «facebook» and «fb_ads» are one row. Pure: tests/unit/visit-source.test.mjs.
// =============================================================
const ALIASES = [
  ['facebook', /^(fb|facebook|meta|فيسبوك|فيس بوك)([._ -].*)?$|(^|\.)facebook\.com$/],
  ['instagram', /^(ig|insta|instagram|انستجرام|إنستجرام)([._ -].*)?$|(^|\.)instagram\.com$/],
  ['google', /^(google|adwords|gads)([._ -].*)?$/],
  ['whatsapp', /^(wa|whatsapp|واتساب)([._ -].*)?$/],
  ['tiktok', /^(tt|tiktok|tik_tok)([._ -].*)?$/],
  ['youtube', /^(yt|youtube)([._ -].*)?$/]
];

/** «FB_Ads» → «facebook». An unknown name stays as it is, lowercased; '' for none or one with unusable letters */
export function sourceKey(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  const known = ALIASES.find(([, re]) => re.test(s));
  if (known) return known[0];
  return /^[a-z0-9_-]{1,64}$/.test(s) ? s : '';
}

/**
 * A campaign's name as the ad wrote it, Arabic and spaces included (it used to be dropped then), cut like
 * crmLeadViews.leadCampaign so visits and clients of one campaign meet. '' for none, an unfilled {{placeholder}},
 * or a name the database can't use as a field.
 */
export function campaignKey(raw) {
  const s = typeof raw === 'string' ? raw.trim().slice(0, 60).trim() : '';
  // eslint-disable-next-line no-control-regex -- control characters are what is being refused
  if (!s || /[`\\\u0000-\u001f]|\{\{/.test(s) || /^__.*__$/.test(s)) return '';
  return s;
}

/** Counts by source with the old spellings joined */
export function joinSources(counts = {}) {
  const out = {};
  for (const [k, v] of Object.entries(counts || {})) {
    if (typeof v !== 'number') continue;
    const id = sourceKey(k) || k;
    out[id] = (out[id] || 0) + v;
  }
  return out;
}
