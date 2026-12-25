// =============================================================
//  Time that counts against the team: only the office hours on the site (config/siteConfig OFFICE_HOURS, Cairo time).
//  A client who writes at night, on Friday or on a holiday starts waiting when the office next opens.
//  Pure: tests/unit/office-time.test.mjs
// =============================================================
import { OFFICE_HOURS, OFFICE_HOLIDAYS } from '../config/siteConfig.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const WEEKDAYS = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']; // day 0 (1970-01-01) was a Thursday

/** One working day: what «a day» means for a deadline */
export const OFFICE_DAY_MS = (OFFICE_HOURS.close - OFFICE_HOURS.open) * HOUR;

const cairo = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
const offsets = new Map(); // UTC hour → Cairo's distance from UTC (summer time changes it); whole reports ask for the same hours again
function cairoOffset(ms) {
  const hour = Math.floor(ms / HOUR);
  if (!offsets.has(hour)) {
    if (offsets.size > 20_000) offsets.clear();
    const p = Object.fromEntries(cairo.formatToParts(hour * HOUR).map((x) => [x.type, Number(x.value)]));
    offsets.set(hour, Date.UTC(p.year, p.month - 1, p.day, p.hour) - hour * HOUR);
  }
  return offsets.get(hour);
}

const closedWeekday = WEEKDAYS.map((d) => OFFICE_HOURS.closedDays.includes(d));
const openPerWeek = closedWeekday.filter((c) => !c).length;
const dayNumber = (key) => Math.floor(Date.parse(`${key}T00:00:00Z`) / DAY);
const daySet = (keys) => new Set(keys.map(dayNumber).filter((n) => Number.isFinite(n) && !closedWeekday[n % 7]));
const HOLIDAYS = daySet(OFFICE_HOLIDAYS);

/** Office time from day 0 up to `ms` */
function officeClock(ms, holidays) {
  const local = ms + cairoOffset(ms);
  const day = Math.floor(local / DAY);
  let open = Math.floor(day / 7) * openPerWeek;
  for (let i = 0; i < day % 7; i += 1) if (!closedWeekday[i]) open += 1;
  for (const h of holidays) if (h < day) open -= 1;
  const today = closedWeekday[day % 7] || holidays.has(day)
    ? 0
    : Math.min(OFFICE_DAY_MS, Math.max(0, local - day * DAY - OFFICE_HOURS.open * HOUR));
  return open * OFFICE_DAY_MS + today;
}

/** Is the office open at this moment? */
export const isOfficeOpen = (ms = Date.now()) => officeElapsedMs(ms, ms + 1) > 0;

/** Office time between two moments (ms); 0 when the second is not after the first. holidays: ['YYYY-MM-DD'] */
export function officeElapsedMs(from, to, holidays) {
  if (!(from > 0) || !(to > from)) return 0;
  const off = holidays ? daySet(holidays) : HOLIDAYS;
  return officeClock(to, off) - officeClock(from, off);
}
