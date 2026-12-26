import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameProblem, arabicNameProblem, contactProblem, phoneProblem, parsePhone, toFullPhone, emailProblem, looksLikeFakeNumber, looksLikeGibberishWord, looksLikeJokeWhatsAppName } from '../../src/utils/contactValidation.js';

const ok = (v) => assert.equal(v, '', `expected ok, got: ${v}`);
const bad = (v) => assert.notEqual(v, '', 'expected a problem');

test('names: first and family name, letters only, no placeholders', () => {
  for (const n of ['أحمد علي', 'محمد عبد الرحمن', 'Ahmed Ali', 'أ. زكريا الحويج', 'د. محمود الباز', 'Mary-Jane O\'Neil', '  منى   فؤاد  ']) ok(nameProblem(n));
  for (const n of ['', 'أحمد', 'Ahmed', 'a b', 'أحمد 2', 'Ahmed123 Ali', 'test user', 'تجربة تجربة', 'asdf asdf', 'ااا بببب', 'xxx yyy', 'علي@ حسن', 'محمد محمد', 'أ م', 'Hujzzj hdjdi']) bad(nameProblem(n));
});

test('arabicNameProblem: a visitor-facing name field refuses any Latin letter, even an otherwise valid one', () => {
  ok(arabicNameProblem('أحمد علي'));
  ok(arabicNameProblem('محمد عبد الرحمن'));
  bad(arabicNameProblem('Ahmed Ali'));
  bad(arabicNameProblem('ahmad hakam'));
  // Still refuses everything plain nameProblem refuses, before the Arabic-only check runs
  bad(arabicNameProblem(''));
  bad(arabicNameProblem('أحمد'));
  assert.equal(contactProblem({ name: 'Ahmed Ali', phone: '01097531864', phoneCountry: '+20', arabicName: true }), arabicNameProblem('Ahmed Ali'));
  ok(contactProblem({ name: 'أحمد علي', phone: '01097531864', phoneCountry: '+20', arabicName: true }));
});

test('looksLikeGibberishWord: a keyboard mash has no vowel or a long consonant run; real names do not', () => {
  for (const w of ['Hujzzj', 'hdjdi', 'zzxxccvv', 'bcdfg']) assert.equal(looksLikeGibberishWord(w), true, w);
  for (const w of ['Ahmed', 'Khaled', 'Mahmoud', 'Mary-Jane', "O'Neil", 'Abdelrahman', 'محمد']) assert.equal(looksLikeGibberishWord(w), false, w);
});

test('a WhatsApp display name: single words and nicknames pass, obvious jokes and placeholders do not', () => {
  for (const n of ['محمود', 'أحمد علي', 'Mahmoud', 'أبانوب', 'Mahmoud El-Sayed']) assert.equal(looksLikeJokeWhatsAppName(n), false, n);
  for (const n of ['', 'كرة تم', 'test', 'asdf', 'ااا', 'محمد 2', 'king', 'يلا خلاص']) assert.equal(looksLikeJokeWhatsAppName(n), true, n);
});

test('phones: Egyptian and Gulf mobiles in any common spelling', () => {
  for (const p of ['01097531864', '0109 753 1864', '+201097531864', '00201097531864', '201097531864', '٠١٠٩٧٥٣١٨٦٤', '01283651794', '01584627391']) ok(phoneProblem(p));
  ok(phoneProblem('+966 50 864 2179'));
  ok(phoneProblem('0558642179', '+971'));
  ok(phoneProblem('98642179', '+965'));
  ok(phoneProblem('+974 3386 4217'));
  ok(phoneProblem('+968 9864 2179'));
  ok(phoneProblem('+973 3686 4217'));
  assert.deepEqual(parsePhone('+201097531864'), { code: '+20', local: '1097531864' });
});

test('toFullPhone joins the picked country with what was typed, never doubling a code already pasted in', () => {
  assert.equal(toFullPhone('01120109973', '+20'), '+201120109973');
  assert.equal(toFullPhone('1120109973', '+20'), '+201120109973');
  // The number pasted with the dial code already in front (a client copying their WhatsApp number) —
  // this used to double to +20201120109973 when a caller joined it with its own naive "strip a
  // leading 0, then prepend the country code" instead of reusing parsePhone.
  assert.equal(toFullPhone('201120109973', '+20'), '+201120109973');
  assert.equal(toFullPhone('+201120109973', '+20'), '+201120109973');
  assert.equal(toFullPhone('', '+20'), '');
});

test('phones: other countries, landlines, wrong lengths and placeholders are refused', () => {
  for (const p of ['', '+447911123456', '+12025550123', '0222345678', '0109876543', '010975318641', '01398765432', '01000000000', '01111111111', '01012345678', '01097531864x', '01212121212', '+966555555555', '0501234567']) {
    bad(phoneProblem(p, p.startsWith('050') ? '+966' : null));
  }
  assert.equal(looksLikeFakeNumber('98765432'), true);
  assert.equal(looksLikeFakeNumber('98761432'), false);
  // A near-repeat («01010101…») that a clean exact-cycle check would miss once it drifts at the end
  assert.equal(looksLikeFakeNumber('10101100'), true);
  bad(phoneProblem('01010101100'));
});

test('emails: valid, typo hints, throwaway and placeholder addresses', () => {
  ok(emailProblem(''));
  ok(emailProblem('ahmed.ali@gmail.com'));
  ok(emailProblem('info@1lineestate.com'));
  bad(emailProblem('', true, { required: true }));
  assert.match(emailProblem('ahmed@gmial.com'), /gmail\.com/);
  for (const e of ['ahmed', 'ahmed@', 'ahmed@gmail', 'a..b@gmail.com', 'x@mailinator.com', 'me@yopmail.com', 'test@gmail.com', 'ahmed@example.com']) bad(emailProblem(e));
});

test('nameNote softly flags a word that reads like a note, and says nothing about a real name', async () => {
  const { nameNote, nameProblem } = await import('../../src/utils/contactValidation.js');
  assert.match(nameNote('عبدالعزيز الشهر العقاري'), /«العقاري»/);
  assert.match(nameNote('أحمد سمسار'), /«سمسار»/);
  assert.equal(nameNote('أحمد عبد العال'), '');
  assert.equal(nameNote('محمود كمال'), '');
  assert.equal(nameNote(''), '');
  // a hint, not a block: the name itself is still accepted
  assert.equal(nameProblem('عبدالعزيز الشهر العقاري'), '');
});
