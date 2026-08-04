/**
 * Leaderboard name blacklist (EN + FA). A name that trips this filter is
 * rejected with a 400 *before* it is written anywhere, so nothing offensive
 * ever reaches the DB.
 *
 * English words use word-boundary matching so everyday words that merely
 * contain profanity ("classic" ~ "ass", "cocktail" ~ "cock") are not false
 * positives. Persian is matched as a substring because those words don't hide
 * inside other common words the way English ones do.
 */

// leet / number-letter substitutions — each letter matches its common
// variants ("5h1t", "a55hole", "sh!t"). Plain letters still match first, so
// real words like "classic"/"cocktail" are not false positives (see EN_RE).
const LEET_CLASS = {
  a: '[a4@]', b: '[b8]', e: '[e3]', g: '[g69]', i: '[i1l!]', l: '[l1i!]',
  o: '[o0]', s: '[s5$]', t: '[t7]', z: '[z2]',
};

const EN = [
  // sex / genitals
  'fuck', 'fucker', 'fucked', 'fucking', 'fucks', 'fuckin',
  'motherfucker', 'motherfucking', 'fuckface', 'fuckboy',
  'shit', 'shithead', 'shitter', 'shits', 'shitting', 'bullshit', 'horseshit', 'dipshit',
  'bitch', 'bitches', 'bitchy', 'bitching', 'sonofabitch',
  'ass', 'asshole', 'assholes', 'asshat', 'arse', 'arsehole', 'dumbass', 'jackass', 'douche', 'douchebag',
  'dick', 'dickhead', 'dicks', 'prick', 'pricks', 'wank', 'wanker', 'wanking',
  'knobhead', 'bollocks', 'twat', 'twats',
  'cunt', 'cunts', 'cock', 'cockhead', 'cocksucker', 'cockfucker',
  'pussy', 'pussies', 'whore', 'whores', 'slut', 'sluts', 'slutty', 'hoe', 'hoes',
  'boner', 'blowjob', 'handjob', 'cum', 'cumming', 'cumslut', 'semen', 'sperm', 'jizz', 'jism',
  'penis', 'vagina', 'boob', 'boobs', 'tit', 'tits', 'nipple', 'nipples', 'anal', 'anus', 'naked',
  'porn', 'porno', 'pornhub',
  'rape', 'rapist', 'pedo', 'pedophile', 'paedophile', 'milf',
  // slurs
  'nigger', 'niggers', 'nigga', 'niggas', 'niggaz', 'faggot', 'faggots', 'fag',
  'kike', 'spic', 'chink', 'wetback', 'gook', 'dyke', 'tranny', 'shemale',
  'retard', 'retarded', 'retards',
  'nazi', 'hitler',
];

// Persian — substring match (letters are normalised first: ي→ی, ك→ک, ة→ه, أإآ→ا).
const FA = [
  'کیر', 'کیرم', 'کیرخر', 'کص', 'کصکش', 'کصمادر', 'کصاف', 'خارکصه',
  'کس', 'کسکش', 'کونی', 'کون', 'جنده', 'مادرجنده', 'برادرجنده', 'خواهرجنده',
  'عمهجنده', 'خالهجنده', 'قحبه',
  'فاحشه', 'روسپی', 'هرزه', 'گوه', 'عن', 'جقی', 'جق', 'ممه', 'تخم',
  'بیعرضه', 'بیغیرت', 'نانجیب', 'حرومزاده', 'پدرسوخته', 'مادرسوخته',
  'بیپدر', 'مادرخر', 'کثافت', 'ناکس', 'بیشرم', 'زنیکه', 'لعنتی',
];

const wordRe = (w) => w.replace(/[a-z]/g, (c) => LEET_CLASS[c] ?? c);

const EN_RE = new RegExp(`(^|[^a-z0-9])(${EN.map(wordRe).join('|')})($|[^a-z0-9])`);
const FA_RE = new RegExp(`(${FA.join('|')})`);

/** True when a (pre- or post-clean) name contains a blacklisted word. */
export function containsBadWord(raw) {
  if (typeof raw !== 'string' || !raw) return false;
  const s = String(raw)
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ؤ|إ|أ|آ/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670\u200C-\u200F]/g, '');
  return EN_RE.test(s) || FA_RE.test(s);
}
