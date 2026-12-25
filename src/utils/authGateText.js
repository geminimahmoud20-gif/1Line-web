// =============================================================
//  What the name-and-number screen says, by what the visitor was about to do. Someone who tapped WhatsApp wants to talk,
//  not to «activate an account»: the screen says why the two fields are asked and the button says what happens next.
//  Pure: tests/unit/auth-gate-text.test.mjs
// =============================================================
const TEXT = {
  whatsapp: {
    badge: ['واتساب 1Line', '1Line on WhatsApp'],
    title: ['خطوة واحدة ونفتح واتساب', 'One step, then WhatsApp opens'],
    about: ['اكتب اسمك ورقمك علشان المستشار يعرف يرد عليك بخصوص «{t}».', 'Your name and number, so our advisor can reply about "{t}".'],
    plain: ['اكتب اسمك ورقمك علشان المستشار يعرف يرد عليك.', 'Your name and number, so our advisor can reply to you.'],
    hint: ['هنسألك مرة واحدة بس. بعد كده واتساب بيفتح على طول.', 'Asked once. After this, WhatsApp opens right away.'],
    button: ['كمّل على واتساب', 'Continue to WhatsApp'],
    busy: ['بنفتح واتساب…', 'Opening WhatsApp…']
  },
  call: {
    badge: ['اتصل بـ1Line', 'Call 1Line'],
    title: ['خطوة واحدة ونوصلك بالمكالمة', 'One step, then the call starts'],
    about: ['اكتب اسمك ورقمك، علشان لو المكالمة فصلت نرجعلك بخصوص «{t}».', 'Your name and number, so we can call back about "{t}" if we get cut off.'],
    plain: ['اكتب اسمك ورقمك، علشان لو المكالمة فصلت نرجعلك.', 'Your name and number, so we can call back if we get cut off.'],
    hint: ['هنسألك مرة واحدة بس. بعد كده المكالمة بتبدأ على طول.', 'Asked once. After this, the call starts right away.'],
    button: ['اتصل دلوقتي', 'Call now'],
    busy: ['بنوصلك…', 'Connecting…']
  },
  favorite: {
    title: ['احفظ العقار في مفضلتك', 'Save it to your favourites'],
    about: ['اكتب اسمك ورقمك مرة واحدة، و«{t}» يفضل محفوظ عندك.', 'Enter your name and number once and "{t}" stays saved.'],
    plain: ['اكتب اسمك ورقمك مرة واحدة، والعقارات اللي تعجبك تفضل محفوظة عندك.', 'Enter your name and number once and the listings you like stay saved.'],
    button: ['احفظ العقار', 'Save the listing']
  },
  compare: {
    title: ['قارن بين العقارات', 'Compare listings'],
    about: ['اكتب اسمك ورقمك مرة واحدة، و«{t}» يتضاف للمقارنة.', 'Enter your name and number once and "{t}" joins the comparison.'],
    plain: ['اكتب اسمك ورقمك مرة واحدة، وقارن لحد 4 عقارات.', 'Enter your name and number once and compare up to 4 listings.'],
    button: ['ابدأ المقارنة', 'Start comparing']
  },
  download: {
    title: ['حمّل الملف', 'Download the file'],
    about: ['اكتب اسمك ورقمك مرة واحدة، وتحميل «{t}» يبدأ على طول.', 'Enter your name and number once and "{t}" downloads right away.'],
    plain: ['اكتب اسمك ورقمك مرة واحدة، والتحميل يبدأ على طول.', 'Enter your name and number once and the download starts right away.'],
    button: ['ابدأ التحميل', 'Start the download']
  },
  account: {
    title: ['افتح حسابك في 1Line', 'Open your 1Line account'],
    plain: ['اكتب اسمك ورقمك، واحفظ العقارات اللي تعجبك وقارن بينها.', 'Your name and number, to save the listings you like and compare them.'],
    button: ['افتح الحساب', 'Open the account']
  }
};
const SHARED = {
  badge: ['حساب عميل 1Line', '1Line client account'],
  hint: ['هيفتح واتساب برسالة جاهزة فيها كود. ابعتها علشان نأكد رقمك.', 'WhatsApp opens with a ready message and a code. Send it so we can confirm your number.'],
  busy: ['ثواني…', 'One moment…']
};

/** The visitor asked to talk to us: the screen hands over to WhatsApp or the call and closes */
export const isContactGate = (kind) => kind === 'whatsapp' || kind === 'call';

/** { badge, title, body, hint, button, busy } for a kind of action and the listing it is about */
export function gateText(kind, subject = '', isAr = true) {
  const t = { ...SHARED, ...(TEXT[kind] || TEXT.account) };
  const pick = (pair) => pair[isAr ? 0 : 1];
  const name = String(subject || '').trim();
  const body = name && t.about ? pick(t.about).replace('{t}', () => name) : pick(t.plain);
  return { badge: pick(t.badge), title: pick(t.title), body, hint: pick(t.hint), button: pick(t.button), busy: pick(t.busy) };
}
