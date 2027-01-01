// One reading of an Egyptian mobile, however its country code was written: «01…», «1…», «201…», «+201…», «00201…»,
// «+2001…», and «+20+201…» (an old form added the code to a number that already had it, so some clients are stored that way).
// Used to show a number, to open WhatsApp and to search. Nothing stored is changed. Pure: tests/unit/egypt-mobile.test.mjs
const toLatin = (v) => String(v ?? '')
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));

/** «01xxxxxxxxx», or '' when it is not a whole Egyptian mobile (a Gulf number, a landline, a masked number) */
export function egyptMobile(value) {
  const text = toLatin(value).trim();
  if (!text || /[^\d+\s\-_().]/.test(text)) return '';
  const m = text.replace(/\D/g, '').match(/^(?:0{0,2}20)*0?(1[0125]\d{8})$/);
  return m ? `0${m[1]}` : '';
}
