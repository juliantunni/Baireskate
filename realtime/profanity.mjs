/**
 * Insult filter for chat, private messages and names (Spanish, rioplatense,
 * plus a few English slurs). Plain JS with no imports, so the live server and
 * the game's server use the very same file: realtime/profanity.mjs is the
 * original and "SESH v03/lib/profanity.mjs" a copy (profanity-check.mjs fails
 * when they differ).
 *
 * How it works, so it isn't dodged with tricks and doesn't catch healthy words:
 * - Each word is compared whole (never "contains"), so "computadora" or
 *   "disputa" pass and "puta" doesn't.
 * - Before comparing: lowercase, no accents (NFKD, so ｐｕｔａ too), numbers and
 *   symbols read as letters (put4, p0rong@), and any letter may repeat
 *   (puuuuto). Letters typed one by one ("p u t o", "p.u.t.o") are joined.
 * - Names (strict) also catch long insults glued to other words ("ElPajero").
 *
 * Common, friendly words (boludo, pelotudo, gil, mierda, culo, orto, la puta
 * madre/lpm as an exclamation) are left alone on purpose: they're how people
 * talk in a park. Insults go masked with *** (chat) or the name is refused.
 */

/** Whole words, each with its forms. */
const WORDS = [
  // insults and slurs
  "puto puta putos putas putito putita putitos putitas putazo putaza puton putona putones",
  "hijodeputa hijadeputa hijosdeputa hijodeputas hijueputa hdp hdps lpqtp lpmqtp lpqtpm",
  "trolo trola trolos trolas trolazo trolito",
  "maricon maricona maricones marica maricas",
  "trava travas travuco travucos",
  "tortillera tortilleras",
  "forro forra forros forras",
  "pajero pajera pajeros pajeras pajerito pajerita",
  "mogolico mogolica mogolicos mogolicas",
  "sudaca sudacas",
  "culiado culiada culiados culeado culeada culiao",
  "conchetumadre conchatumadre conchadetumadre conchesumadre lcdtm",
  "petero petera peteros peteras",
  // sexual
  "pija pijas chupapija chupapijas comepija",
  "verga vergas chupaverga chupavergas",
  "poronga porongas",
  "chota chotas chupachota",
  "garcha garchas",
  "chupala chupamela chupenla chupenlas",
  "cogete cogeme",
  "violador violadores violadora",
  // threats, self-harm, hate
  "matate suicidate kys",
  "nazi nazis hitler heil",
  // English slurs
  "nigger niggers nigga niggas faggot faggots fag fags retard retards",
]
  .join(" ")
  .split(/\s+/)
  .filter(Boolean);

/** Phrases (whole words in a row). */
const PHRASES = [
  "concha de tu madre",
  "concha de tu hermana",
  "concha de su madre",
  "te cojo",
  "te voy a coger",
  "te garcho",
  "te violo",
  "te voy a violar",
  "sieg heil",
  "puta que te pario",
  "puta madre que te pario",
];

/** Exclamations, not aimed at anyone: their words pass (a phrase above still counts). */
const EXCLAMATIONS = ["la puta madre", "la puta que lo pario", "la puta que me pario", "puta madre"];

/** Long insults also caught inside a longer word, in names only. */
const GLUED_MIN = 6;

/** What symbols and digits stand for. */
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", $: "s", "!": "i", "|": "l", "€": "e" };

/** A word as a pattern where any letter may repeat: puto → p+u+t+o+. */
const repeatable = (word) => word.replace(/(.)\1*/g, (run, c) => (run.length > 1 ? `${c}${c}+` : `${c}+`));
const WORD_RE = new RegExp(`^(?:${WORDS.map(repeatable).join("|")})$`);
const GLUED_RE = new RegExp(WORDS.filter((w) => w.length >= GLUED_MIN).map(repeatable).join("|"));
const phraseRe = (p) => p.split(" ").map((w) => new RegExp(`^${repeatable(w)}$`));
const PHRASE_RES = PHRASES.map(phraseRe);
const EXCLAMATION_RES = EXCLAMATIONS.map(phraseRe);

/** Where each phrase shows up in the words: the runs of words that make it. */
function* runsOf(words, phrases) {
  for (const phrase of phrases) {
    for (let i = 0; i + phrase.length <= words.length; i++) {
      if (phrase.every((re, k) => re.test(words[i + k].norm))) yield words.slice(i, i + phrase.length);
    }
  }
}

/** One word, as compared: lowercase ascii letters. */
export function normalizeWord(word) {
  return String(word)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[0134578@$!|€]/g, (c) => LEET[c] ?? c)
    .replace(/[^a-zñ]/g, "")
    .replace(/ñ/g, "n");
}

/** Letters, digits and the symbols read as letters make words; anything else separates them. */
const SPLIT = /([^\p{L}\p{N}@$€]+)/u;

/**
 * The text's words, with where each sits in `parts` (words and separators,
 * in order). Letters typed one by one are joined into one word.
 */
function wordsOf(text) {
  const parts = String(text).split(SPLIT);
  const words = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (!parts[i]) continue;
    words.push({ at: [i], norm: normalizeWord(parts[i]) });
    // Letters hidden behind * or # (p*ta, p##o): tried with each letter.
    if (/^[*#]{1,2}$/.test(parts[i + 1] ?? "") && parts[i + 2]) {
      words.push({ at: [i, i + 1, i + 2], norm: normalizeWord(parts[i]) + "?".repeat(parts[i + 1].length) + normalizeWord(parts[i + 2]), joined: true });
    }
  }
  // Runs of single letters (p u t o, p.u.t.o): also as one word.
  const out = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i].norm.length === 1) {
      let j = i;
      while (j + 1 < words.length && words[j + 1].norm.length === 1) j++;
      if (j > i) {
        out.push({ at: words.slice(i, j + 1).flatMap((w) => w.at), norm: words.slice(i, j + 1).map((w) => w.norm).join(""), joined: true });
      }
    }
    out.push(words[i]);
  }
  return { parts, words: out };
}

/** Is this one word an insult? (`?`: a hidden letter, any letter; v may stand for u: pvto.) */
function badWord(norm, strict) {
  if (!norm) return false;
  const tries = [norm];
  for (let k = 0; k < tries.length && tries.length < 700; k++) {
    const t = tries[k];
    if (t.includes("?")) {
      tries.splice(k--, 1, ..."abcdefghijklmnopqrstuvwxyz".split("").map((v) => t.replace("?", v)));
      continue;
    }
  }
  if (norm.includes("v")) tries.push(...tries.map((t) => t.replace(/v/g, "u")));
  return tries.some((t) => WORD_RE.test(t) || (strict && GLUED_RE.test(t)));
}

/** Which parts (by index) are bad. */
function badParts(text, strict) {
  const { parts, words } = wordsOf(text);
  const bad = new Set();
  const plain = words.filter((w) => !w.joined);
  const exclaimed = new Set();
  for (const run of runsOf(plain, EXCLAMATION_RES)) run.forEach((w) => w.at.forEach((i) => exclaimed.add(i)));
  for (const w of words) {
    if (w.at.some((i) => exclaimed.has(i))) continue;
    if (badWord(w.norm, strict)) w.at.forEach((i) => bad.add(i));
  }
  for (const run of runsOf(plain, PHRASE_RES)) run.forEach((w) => w.at.forEach((i) => bad.add(i)));
  if (strict) {
    // A name: also camelCase pieces (ElPajero) and the whole name with no spaces (Hijo De Puta).
    const camel = String(text).replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2");
    if (camel !== String(text) && badParts(camel, false).size > 0) bad.add(-1);
    const whole = normalizeWord(text);
    if (badWord(whole, true)) bad.add(-1);
  }
  return { parts, bad };
}

/** Does the text have an insult? (`strict` for names: glued words count too.) */
export function hasInsult(text, strict = false) {
  return badParts(text, strict).bad.size > 0;
}

/** The text with each insult masked (****), the rest as it was. */
export function censor(text) {
  const { parts, bad } = badParts(text, false);
  if (bad.size === 0) return String(text);
  return parts.map((p, i) => (bad.has(i) ? "*".repeat([...p].length) : p)).join("");
}

/** A name, or "" if it has an insult (the caller puts its default, e.g. "Skater"). */
export function cleanName(name) {
  return hasInsult(name, true) ? "" : String(name);
}
