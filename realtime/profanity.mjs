/**
 * Insult filter for chat, private messages, crew chat and every name (player,
 * board, crew). Plain JS with no imports, so the live server and the game's
 * server use the very same file: realtime/profanity.mjs is the original and
 * "SESH v03/lib/profanity.mjs" a copy (profanity-check.mjs fails when they
 * differ).
 *
 * Strict on purpose (Julián, 28-dic: there are kids in the park): insults,
 * vulgar words, sex, slurs and threats, in general Spanish, Rioplatense and
 * lunfardo, other dialects' street words (Chile, Mexico, Spain, Colombia…) and
 * English. Even the friendly ones (boludo, pelotudo, mierda, la puta madre) go.
 *
 * How it isn't dodged, and how it leaves healthy words alone:
 * - Spelling doesn't matter: lowercase, no accents (also full-width and
 *   Cyrillic look-alikes), numbers and symbols read as letters (p4j3r0, p@ja),
 *   any letter repeated (puuuuto), k/c/qu, z/s, ge/je and ce/se the same
 *   (koje = coje = coge), v for u (pvto), letters hidden behind * or # (p*ta).
 * - Letters typed one by one (p u t o, p.u.t.o) and words split in two (pu to)
 *   are joined.
 * - ROOTS are caught inside longer words too (coje → cojeabuelas,
 *   chupapija → chupapijas), after taking out the healthy words that contain
 *   them (SAFE: computadora, recoger, cojín, control…).
 * - WORDS only whole (culo, not película; orto, not corto; pija, not pijama).
 * - Names (strict) are also read with no spaces and split at capitals
 *   (ElCojeAbuelas), and a name with an insult is refused.
 */

/** "bolud{o,a,os}" → boludo, boluda, boludos. */
const expand = (list) =>
  list
    .join(" ")
    .split(/\s+/)
    .filter(Boolean)
    .flatMap(function each(w) {
      const m = w.match(/\{([^}]*)\}/);
      return m ? m[1].split(",").flatMap((alt) => each(w.replace(m[0], alt))) : [w];
    });

/** Bodies, sex and what's said with them: they make compounds (chupapija, rompebolas…). */
const TARGETS = "pija pijas pito pitos verga vergas poronga porongas chota chotas pene penes culo culos orto ortos ojete ojetes concha conchas bolas huevos pelotas leche tetas polla pollas quinotos";
const COMPOUNDS = ["chupa", "come", "lame", "mama", "toca", "traga", "huele", "rompe", "hincha", "soba", "cara"].flatMap((v) => TARGETS.split(" ").map((t) => v + t));

/** Caught inside any word (after SAFE goes). */
const ROOTS = expand([
  // puto, puta and their family
  "puto puta putit putaz puton hijodeput hijueput hijadeput",
  // Rioplatense insults
  "bolud pelotud forro pajer pajea mogolic mongolo tarad idiot imbecil estupid mamert soret cagon cagad caga cago mierd carajo",
  "conchud conchetu conchesu conchadetu conchasu concha garch poronga porong pija verga berga ojete",
  "cornud chupamedia rompebol rompepelot rompehuev rompeort rompecul hinchabol hinchapelot hinchahuev",
  "trolo trola maricon marica tortiller travuco",
  // coger (and culear, petear…)
  "coje coji coja cojo culea culia culiad culead culiao petea petero petera peteand",
  // sex, abuse
  "porn prostitut pedofil pederast zoofil necrofil violad violac violan violand suicidat",
  // hate
  "hitler sudaca boliguay",
  // other dialects
  "gilipoll cabron chingad chingar culero malparid weon hueon huevon cojud",
  // English
  "fuck fucs motherfuc bitch nigg faggot asshole whore slut dickhead cocksuck",
]).concat(COMPOUNDS);

/** Healthy words that contain a root: taken out of a word before looking for ROOTS. */
const SAFE = expand([
  "comput disput imput reput diput amput",
  "recoj escoj acoj encoj sobrecoj cojin cojear cojeo cojera cojeand",
  "control chicago carajill vergar bergam violace peculia tortilleri forrad pijam fucsia fucush pajeant alberg enverg culiac astrolo",
]);

/** Only as whole words. */
const WORDS = expand([
  "pit{o,os} pen{e,es} cul{o,os} ort{o,os} tet{a,as} tet{ona,onas,udo,uda} nab{o,os}",
  "zorr{a,as,ita,itas} perr{a,as} paj{a,as} pet{e,es} chot{o,os,a,as} cajet{a,as} trav{a,as} forr{a,as}",
  "mong{o,os}",
  "chup{ala,alo,amela,amelo,enla,enlo,ame} cog{ete,eme,ela,elo} mam{ada,adas,on,ona,ones}",
  "otari{o,a,os,as} incest{o,os,uoso,uosa} sexo sexual violar violo matate morite suicidate kys heil kkk",
  "lpm lpmqtp lpqtp lpqtpm hdp hdps ctm lcdtm ptm csm conchetumare",
  "upite capullo chinga pinche gonorrea",
  "cum dick dicks cock cocks shit shits cunt cunts pussy fag fags rape raped rapist sex nude nudes boobs tits horny penis anal orgy orgia milf hentai retard retards retarded fuk fck fking stfu",
]).concat(ROOTS);

/**
 * Whole words compared as typed (only accents, case, symbols and repeats
 * ignored), because the usual spelling changes would make them healthy words:
 * nazi would be naci (I was born), gil would be Jill.
 */
const RAW_WORDS = expand(["nazi{,s,smo} neonazi{,s} gil{,es,a,as,azo,aza}"]);

/** Phrases (whole words in a row). */
const PHRASES = [
  "concha de tu madre",
  "concha de tu hermana",
  "concha de tu abuela",
  "concha de tu vieja",
  "concha de su madre",
  "te voy a coger",
  "te voy a violar",
  "te voy a matar",
  "ojala te mueras",
  "cortate las venas",
  "hijo de mil",
  "hijo de una gran",
  "retrasado mental",
  "sieg heil",
  "tu vieja en tanga",
  "son of a bitch",
  "kill yourself",
];

/** What symbols, digits and look-alike letters stand for. */
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", $: "s", "!": "i", "|": "l", "€": "e" };
const LOOKALIKE = { а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ј: "j", к: "k", м: "m", т: "t", н: "h", в: "b" };

/** A word as typed: lowercase ascii letters (accents, look-alikes and symbols read as letters). */
const plainWord = (word) =>
  String(word)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\u0400-\u04ff]/g, (c) => LOOKALIKE[c] ?? c)
    .replace(/[0134578@$!|€]/g, (c) => LEET[c] ?? c)
    .replace(/ñ/g, "n")
    .replace(/[^a-z]/g, "");

/** One word, as compared: lowercase ascii letters, spelled one way. */
export function normalizeWord(word) {
  return plainWord(word)
    .replace(/qu(?=[ei])/g, "k")
    .replace(/k/g, "c")
    .replace(/c(?=[ei])/g, "s")
    .replace(/g(?=[ei])/g, "j")
    .replace(/z/g, "s")
    .replace(/w/g, "u");
}

/** A word as a pattern where any letter may repeat: puto → p+u+t+o+. */
const repeatable = (word) => word.replace(/(.)\1*/g, (run, c) => `${run}+`);
const uniq = (list) => [...new Set(list.map(normalizeWord).filter(Boolean))];
const WORD_RE = new RegExp(`^(?:${uniq(WORDS).map(repeatable).join("|")})$`);
const ROOT_RE = new RegExp(uniq(ROOTS).map(repeatable).join("|"));
const SAFE_RE = new RegExp(uniq(SAFE).map(repeatable).join("|"), "g");
const RAW_RE = new RegExp(`^(?:${[...new Set(RAW_WORDS.map(plainWord))].map(repeatable).join("|")})$`);
const PHRASE_RES = PHRASES.map((p) => p.split(" ").map((w) => new RegExp(`^${repeatable(normalizeWord(w))}$`)));

/** Where each phrase shows up in the words: the runs of words that make it. */
function* runsOf(words, phrases) {
  for (const phrase of phrases) {
    for (let i = 0; i + phrase.length <= words.length; i++) {
      if (phrase.every((re, k) => re.test(words[i + k].norm))) yield words.slice(i, i + phrase.length);
    }
  }
}

/** Letters, digits and the symbols read as letters make words; anything else separates them. */
const SPLIT = /([^\p{L}\p{N}@$€]+)/u;

/**
 * The text's words, with where each sits in `parts` (words and separators,
 * in order). Also, as extra words: letters typed one by one joined, a word
 * split in two joined, and letters hidden behind * or #.
 */
function wordsOf(text) {
  const parts = String(text).split(SPLIT);
  const words = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (!parts[i]) continue;
    words.push({ at: [i], norm: normalizeWord(parts[i]), plain: plainWord(parts[i]) });
    // Letters hidden behind * or # (p*ta, p##o): tried with each letter.
    if (/^[*#]{1,2}$/.test(parts[i + 1] ?? "") && parts[i + 2]) {
      words.push({ at: [i, i + 1, i + 2], raw: parts[i] + "?".repeat(parts[i + 1].length) + parts[i + 2], joined: true });
    }
  }
  const plain = words.filter((w) => !w.joined);
  const out = [...words];
  for (let i = 0; i < plain.length; i++) {
    // Runs of single letters (p u t o, p.u.t.o).
    if (plain[i].norm.length === 1) {
      let j = i;
      while (j + 1 < plain.length && plain[j + 1].norm.length === 1) j++;
      if (j > i) out.push({ at: plain.slice(i, j + 1).flatMap((w) => w.at), norm: plain.slice(i, j + 1).map((w) => w.norm).join(""), joined: true });
    }
    // A word split in two (pu to, co je): only as a whole word, so "con chaleco" stays.
    const next = plain[i + 1];
    if (next && Math.min(plain[i].norm.length, next.norm.length) <= 3 && plain[i].norm.length + next.norm.length >= 4) {
      out.push({ at: [...plain[i].at, ...next.at], norm: plain[i].norm + next.norm, joined: true, whole: true });
    }
  }
  return { parts, words: out };
}

/** The spellings of a word to try: hidden letters (?) as any letter, and v as u (pvto). */
function spellings(w) {
  const tries = w.raw ? [w.raw.toLowerCase()] : [w.norm];
  for (let k = 0; k < tries.length && tries.length < 700; k++) {
    const t = tries[k];
    if (t.includes("?")) tries.splice(k--, 1, ..."abcdefghijlmnopqrstuvxyz".split("").map((v) => t.replace("?", v)));
  }
  const norms = w.raw ? tries.map(normalizeWord) : tries;
  return norms.concat(norms.filter((t) => t.includes("v")).map((t) => t.replace(/v/g, "u")));
}

/** Is this word an insult? (`whole`: only as a whole word, not a root inside it.) */
function badWord(w) {
  if (!w.norm && !w.raw) return false;
  if (w.plain && RAW_RE.test(w.plain)) return true;
  return spellings(w).some((t) => t && (WORD_RE.test(t) || (!w.whole && ROOT_RE.test(t.replace(SAFE_RE, "#")))));
}

/** Which parts (by index) are bad; -1: the text as a whole (names). */
function badParts(text, strict) {
  const { parts, words } = wordsOf(text);
  const bad = new Set();
  for (const w of words) if (badWord(w)) w.at.forEach((i) => bad.add(i));
  const plain = words.filter((w) => !w.joined);
  for (const run of runsOf(plain, PHRASE_RES)) run.forEach((w) => w.at.forEach((i) => bad.add(i)));
  if (strict && bad.size === 0) {
    // A name: also split at capitals (ElCojeAbuelas) and read with no spaces (Hijo De Puta, Pu Ta).
    const camel = String(text).replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2");
    if (camel !== String(text) && badParts(camel, false).bad.size > 0) bad.add(-1);
    if (badWord({ norm: normalizeWord(text) })) bad.add(-1);
  }
  return { parts, bad };
}

/** Does the text have an insult? (`strict` for names: also with no spaces and split at capitals.) */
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
