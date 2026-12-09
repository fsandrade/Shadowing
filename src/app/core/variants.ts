const SAME_SOUND_SPELLINGS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['okay', ['ok', 'okey']],
  ['alright', ['allright']],
  ['gray', ['grey']],
  ['yeah', ['yea']],
  ['till', ['til']],

  // British / American spellings that are not covered by the rules below.
  ['defense', ['defence']],
  ['defenses', ['defences']],
  ['defenseless', ['defenceless']],
  ['offense', ['offence']],
  ['offenses', ['offences']],
  ['pretense', ['pretence']],
  ['pretenses', ['pretences']],
  ['license', ['licence']],
  ['licenses', ['licences']],
  ['practice', ['practise']],
  ['practices', ['practises']],
  ['practiced', ['practised']],
  ['practicing', ['practising']],

  ['mold', ['mould']],
  ['molds', ['moulds']],
  ['molded', ['moulded']],
  ['molding', ['moulding']],
  ['moldy', ['mouldy']],
  ['smolder', ['smoulder']],
  ['smolders', ['smoulders']],
  ['smoldered', ['smouldered']],
  ['smoldering', ['smouldering']],
  ['plow', ['plough']],
  ['plows', ['ploughs']],
  ['plowed', ['ploughed']],
  ['plowing', ['ploughing']],
  ['skeptic', ['sceptic']],
  ['skeptics', ['sceptics']],
  ['skeptical', ['sceptical']],
  ['skeptically', ['sceptically']],
  ['skepticism', ['scepticism']],
  ['pajamas', ['pyjamas']],
  ['tire', ['tyre']],
  ['tires', ['tyres']],
  ['curb', ['kerb']],
  ['curbs', ['kerbs']],
  ['check', ['cheque']],
  ['checks', ['cheques']],
  ['aging', ['ageing']],
  ['judgment', ['judgement']],
  ['judgments', ['judgements']],
  ['acknowledgment', ['acknowledgement']],
  ['acknowledgments', ['acknowledgements']],
  ['jail', ['gaol']],
  ['jails', ['gaols']],
  ['jewelry', ['jewellery']],
  ['fulfill', ['fulfil']],
  ['fulfills', ['fulfils']],
  ['fulfillment', ['fulfilment']],
  ['fulfillments', ['fulfilments']],
  ['enroll', ['enrol']],
  ['enrolls', ['enrols']],
  ['enrollment', ['enrolment']],
  ['enrollments', ['enrolments']],
  ['installment', ['instalment']],
  ['installments', ['instalments']],
  ['skillful', ['skilful']],
  ['skillfully', ['skilfully']],
  ['willful', ['wilful']],
  ['willfully', ['wilfully']],
  ['catalog', ['catalogue']],
  ['catalogs', ['catalogues']],
  ['cataloged', ['catalogued']],
  ['cataloging', ['cataloguing']],
  ['dialog', ['dialogue']],
  ['dialogs', ['dialogues']],
  ['analog', ['analogue']],
  ['analogs', ['analogues']],
  ['monolog', ['monologue']],
  ['monologs', ['monologues']],
  ['epilog', ['epilogue']],
  ['epilogs', ['epilogues']],
  ['prolog', ['prologue']],
  ['prologs', ['prologues']],
  ['maneuver', ['manoeuvre']],
  ['maneuvers', ['manoeuvres']],
  ['maneuvered', ['manoeuvred']],
  ['maneuvering', ['manoeuvring']],
  ['sulfur', ['sulphur']],
  ['cozy', ['cosy']],
  ['omelet', ['omelette']],
  ['donut', ['doughnut']],
  ['fiber', ['fibre']],
  ['fibers', ['fibres']],
  ['caliber', ['calibre']],
  ['calibers', ['calibres']],
  ['saber', ['sabre']],
  ['sabers', ['sabres']],
  ['somber', ['sombre']],
  ['savior', ['saviour']],
];

const CANONICAL = new Map<string, string>(
  SAME_SOUND_SPELLINGS.flatMap(([canonical, spellings]) =>
    [[canonical, canonical] as [string, string]]
      .concat(spellings.map((s) => [s, canonical] as [string, string])),
  ),
);

// British English doubles a final "l" before a vowel suffix even when the
// stress is not on the last syllable (travel → travelling); American English
// keeps a single "l" (traveling). Generate both directions from the stems so
// every inflection is covered without listing each word by hand.
const DOUBLE_L_STEMS = [
  'bevel', 'cancel', 'channel', 'chisel', 'counsel', 'dial', 'duel', 'equal',
  'fuel', 'gravel', 'jewel', 'label', 'level', 'libel', 'marvel', 'model',
  'panel', 'parcel', 'pedal', 'quarrel', 'refuel', 'shovel', 'shrivel',
  'signal', 'snivel', 'snorkel', 'stencil', 'swivel', 'tassel', 'total',
  'towel', 'travel', 'tunnel', 'yodel',
];

const DOUBLE_L_SUFFIXES = [
  'able', 'ables', 'ed', 'er', 'ers', 'est', 'ing', 'ist', 'ists', 'or', 'ors', 'ous',
];

for (const stem of DOUBLE_L_STEMS) {
  for (const suffix of DOUBLE_L_SUFFIXES) {
    CANONICAL.set(`${stem}l${suffix}`, `${stem}${suffix}`);
  }
}

// "-our" words keep their "u" in British English but drop it in American
// English (colour/color). Only stems ending in "our" plus a common inflection
// are touched, so words like "course", "court" or "journey" are left alone.
const OUR_SUFFIXES = '(s|ed|ing|fully|ful|lessly|less|ably|able|ers|er|ites|ite|hoods|hood|y|ous|ants|ant)?';
const OUR_WORD = new RegExp(`([a-z])our${OUR_SUFFIXES}$`);
const OUR_EXCEPTIONS = /^(four|your|hour|tour|pour|sour|flour|dour)/;

export function canonicalWord(word: string): string {
  const direct = CANONICAL.get(word);
  if (direct !== undefined) { return direct; }

  const normalized = americanize(word);
  return CANONICAL.get(normalized) ?? normalized;
}

function americanize(word: string): string {
  let w = word;

  // -ise/-ize and -yse/-yze families (realise/realize, analyse/analyze).
  w = w
    .replace(/isations$/, 'izations')
    .replace(/isation$/, 'ization')
    .replace(/isers$/, 'izers')
    .replace(/iser$/, 'izer')
    .replace(/ising$/, 'izing')
    .replace(/ised$/, 'ized')
    .replace(/ises$/, 'izes')
    .replace(/ise$/, 'ize')
    .replace(/ysers$/, 'yzers')
    .replace(/yser$/, 'yzer')
    .replace(/ysing$/, 'yzing')
    .replace(/ysed$/, 'yzed')
    .replace(/yse$/, 'yze');

  // colour/color, favourite/favorite, neighbourhood/neighborhood…
  if (!OUR_EXCEPTIONS.test(w)) {
    w = w.replace(OUR_WORD, '$1or$2');
  }

  // centre/center, theatre/theater, ochre/ocher…
  // Only the "tre"/"chre" endings people spell differently are rewritten, so
  // "fire", "tire", "more", "timbre" and "there" keep their spelling.
  w = w.replace(/(t|ch)re(s?)$/, '$1er$2');

  // programme/program, gramme/gram (plural forms too).
  w = w.replace(/^(.+?)mmes$/, '$1ms').replace(/^(.+?)mme$/, '$1m');

  return w;
}
