/**
 * Single source of truth for public brand facts (domain, contact, coverage, verified stats).
 * Phone/WhatsApp stay editable from the Founder CMS (see utils/founderCmsData.js).
 *
 * VITE_SITE_URL (.env, or the Vercel project's environment variables, which win) is the
 * official address: https://www.1lineestate.com. 1lineestate.com redirects to it.
 */

const envUrl = (import.meta.env?.VITE_SITE_URL || '').replace(/\/+$/, '');

export const CANONICAL_URL = 'https://www.1lineestate.com';

// Links people share (WhatsApp, PDFs, schema) always name the official domain, whatever address
// the page was opened from: the CRM opened on a vercel.app address used to share vercel.app
// links. Only a local dev server keeps its own origin, so links work while testing.
const isLocal = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
export const SITE_URL = envUrl || (isLocal ? window.location.origin : CANONICAL_URL);

/** Public link to a page of the site: siteLink('/properties/12') */
export const siteLink = (path = '/') => `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;

export const BRAND = {
  name_ar: 'ون لاين للاستشارات والتسويق العقاري',
  name_en: '1Line Solutions',
  legalName: '1Line Solutions Real Estate',
  tagline_ar: 'وساطة واستشارات عقارية للأصول عالية القيمة في سوهاج والقاهرة الكبرى',
  tagline_en: 'High-value real estate brokerage & advisory in Sohag and Greater Cairo',
  founder_ar: 'د. محمود الباز',
  founder_en: 'Dr. Mahmoud Elbaz',
};

/** The company's own social pages: shown on the site and given to Google (sameAs) even before
 *  anyone fills them in the CRM; a link saved there for the same network takes over. */
export const OFFICIAL_SOCIAL = Object.freeze({
  facebook: 'https://www.facebook.com/profile.php?id=61568924733170'
});

export const CONTACT = {
  email: '1linesolutions@gmail.com',
  address_ar: 'برج أحمد حلمي الشريف، شارع الجمهورية، سوهاج',
  address_en: 'Ahmed Helmy El-Sherif Tower, El-Gomhoreya St., Sohag',
  hours_ar: 'يومياً من 1 الظهر لـ 9 بالليل (عدا الجمعة)',
  hours_en: 'Daily 1 pm – 9 pm (closed Friday)',
  mapsUrl: 'https://maps.google.com/?q=' + encodeURIComponent('شارع الجمهورية برج احمد حلمي الشريف سوهاج'),
  geo: { lat: 26.5569, lng: 31.6948 },
};

/** The same office hours as numbers (Cairo time), for "open now" and the search-engine card */
export const OFFICE_HOURS = { open: 13, close: 21, closedDays: ['Fri'] };

/**
 * Egypt's official holidays: the office is closed, so the reply deadline does not run on them (utils/officeTime).
 * The day that counts is the one the cabinet gives, often a Thursday instead of the day itself.
 * Days marked «expected» have no decree yet, and the Eids also wait for the moon: correct them here once announced
 * (past reports follow by themselves), and add the next year before it starts.
 */
export const OFFICE_HOLIDAYS = [
  // 2026, as given
  '2026-01-07', // Christmas
  '2026-01-29', // 25 January
  '2026-03-19', '2026-03-20', '2026-03-21', '2026-03-22', '2026-03-23', // Eid al-Fitr
  '2026-04-13', // Sham el-Nessim
  '2026-04-25', // Sinai Liberation Day
  '2026-05-07', // Labour Day
  '2026-05-26', '2026-05-27', '2026-05-28', '2026-05-29', '2026-05-30', '2026-05-31', // Arafat and Eid al-Adha
  '2026-06-18', // Islamic New Year
  '2026-07-02', // 30 June
  '2026-07-23', // 23 July
  '2026-08-27', // the Prophet's birthday
  '2026-10-08', // 6 October
  // 2027
  '2027-01-07', // Christmas
  '2027-01-25', // 25 January: expected, may move to Thursday the 28th
  '2027-03-09', '2027-03-10', '2027-03-11', // Eid al-Fitr: expected
  '2027-04-25', // Sinai Liberation Day: expected
  '2027-05-01', // Labour Day: expected
  '2027-05-03', // Sham el-Nessim
  '2027-05-15', '2027-05-16', '2027-05-17', '2027-05-18', '2027-05-19', // Arafat and Eid al-Adha: expected
  '2027-06-06', // Islamic New Year: expected
  '2027-06-30', // 30 June: expected, may move to Thursday 1 July
  '2027-07-23', // 23 July, a Friday
  '2027-08-15', // the Prophet's birthday: expected
  '2027-10-06', // 6 October: expected, may move to Thursday the 7th
];

/** Viewing time slots offered to visitors, inside the office hours */
export const VIEWING_SLOTS = {
  morning: { ar: 'بعد الضهر (1 – 5 م)', en: 'Afternoon (1–5 pm)' },
  evening: { ar: 'بالليل (5 – 9 م)', en: 'Evening (5–9 pm)' }
};

export const SERVICE_AREAS = {
  sohag_ar: ['شرق سوهاج', 'غرب سوهاج', 'سوهاج الجديدة', 'كورنيش النيل', 'مراكز سوهاج'],
  cairo_ar: ['التجمع الخامس', 'الشيخ زايد', 'أكتوبر الجديدة'],
  sohag_en: ['East Sohag', 'West Sohag', 'New Sohag', 'Nile Corniche', 'Sohag districts'],
  cairo_en: ['Fifth Settlement', 'Sheikh Zayed', 'New October'],
};

/**
 * Only numbers you can document go here. Anything left as null is hidden from the site.
 * Example: { deals: 120, volumeEgp: '450M', clients: 900, yearsActive: 8 }
 */
export const VERIFIED_STATS = {
  deals: null,
  volumeEgp: null,
  clients: null,
  yearsActive: 8,
};

/**
 * Seller-banner proof points. Buyer counts are computed live from published demands;
 * the rest are business facts the owner must confirm — null hides the tile.
 *   avgDaysToClose: median days from listing to signed contract (from your CRM records)
 *   sellerCommissionPct: brokerage fee charged to the seller. 1Line does charge commission (buyer and
 *   seller), so never set this to 0 — leave null unless showing the actual agreed rate.
 */
export const SELLER_PROOF = {
  avgDaysToClose: null,
  sellerCommissionPct: null,
};

/** Commercial registry / tax card numbers, shown in footer & About once filled. */
export const LEGAL_IDS = {
  commercialRegistry: null,
  taxCard: null,
};
