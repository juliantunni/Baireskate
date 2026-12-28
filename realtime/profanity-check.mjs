/**
 * The insult filter (profanity.mjs): catches the tricks, leaves healthy words
 * alone, and the game's server has the very same file. `node profanity-check.mjs`
 */
import { readFileSync } from "node:fs";
import { censor, cleanName, hasInsult } from "./profanity.mjs";

let failed = 0;
const check = (ok, what) => {
  if (!ok) {
    failed++;
    console.error(`FALLA: ${what}`);
  }
};

// Caught in chat, however it's written.
for (const t of [
  // puto / puta
  "puto", "PUTO", "sos un puto", "puuuuto", "pútó", "put0", "p u t o", "p.u.t.o", "pu to", "p*ta", "sos un p##o", "pvto", "ｐｕｔａ", "рutа",
  "hijo de puta", "hijodeputa", "HDP", "la puta madre", "la puta que lo parió", "lpm", "putazo", "putita",
  // Rioplatense
  "boludo", "pelotudo", "boludazo", "forro", "fooorrrro", "pajero", "p4j3r0", "mogólico", "tarado", "idiota", "imbécil", "imbesil", "estúpido",
  "sorete", "cagón", "andá a cagar", "me cago en vos", "mierda", "qué mierda", "carajo", "gil", "gilazo", "otario", "mamerto", "nabo",
  "conchudo", "la concha de tu madre", "la concha de tu hermana", "concha", "garcha", "garchar", "poronga", "pija", "pijas", "verga", "berga", "chota", "choto",
  "ojete", "upite", "culo", "orto", "tetas", "pito", "pete", "petero", "paja", "pajearse", "cornudo", "chupamedias", "rompebolas", "hinchapelotas",
  "trolo", "trola", "maricón", "tortillera", "trava", "zorra", "perra", "cajeta",
  // coger and co.
  "coger", "cojer", "coje", "coge", "cogió", "te cojo", "te voy a coger", "cojamos", "cogiendo", "koje", "cogete", "culiado", "culeado", "culiao",
  "chupala", "chupame la pija", "chupapija", "comepija", "lameculos", "mamada",
  // sex, abuse, threats, hate
  "porno", "sexo", "prostituta", "pedófilo", "violador", "te voy a violar", "violar", "matate", "morite", "suicidate", "te voy a matar", "ojalá te mueras",
  "kys", "nazi", "hitler", "sieg heil", "sudaca", "retrasado mental",
  // other dialects
  "gilipollas", "cabrón", "chingada", "pinche", "culero", "malparido", "gonorrea", "weón", "huevón", "conchetumare",
  // English
  "fuck", "fucking", "motherfucker", "shit", "bitch", "nigga", "faggot", "asshole", "whore", "slut", "dick", "cock", "pussy", "rape", "porn",
]) {
  check(hasInsult(t), `debería frenar "${t}"`);
  check(censor(t) !== t, `debería tapar "${t}"`);
}

// Left alone: healthy words that look like insults inside, and how people talk in a park.
for (const t of [
  "qué buen combo", "sos un crack", "sos un capo", "qué hacés gato", "dale vamos al bowl", "buenas noches",
  "la computadora anda lenta", "disputa por el bowl", "reputación", "el diputado", "imputado", "amputar",
  "foro de skate", "cálculo", "círculo", "artículo", "película", "vehículo", "ridículo", "músculo", "corto", "ortografía", "portón",
  "pijama", "recoger", "escoger", "recogedor", "acoger", "encoger", "cojín", "cojinete", "cojear", "control", "controlo el manual", "lo controla",
  "Chicago", "carajillo", "Vergara", "Bérgamo", "violáceo", "peculiar", "tortillería", "forrado", "notario", "Mongolia", "Peter", "Penélope",
  "traba", "tetera", "competencia", "repetir", "Gilberto", "pitón", "Ortiz", "mamá", "chupetín", "hinchada", "rompecabezas", "come pizza",
  "con chaleco", "cumbia villera", "vamos a la villa luro", "el bondi vino retrasado", "la verdad que vuela", "5*3 = 15", "nos vemos a las 4",
  "kickflip", "heelflip", "nollie", "grind", "boardslide", "manual", "hubba", "piletón", "escalones", "gradas", "sexto", "Essex", "cocktail",
  "Scunthorpe", "grape", "class", "fucsia", "Christian", "Mosca", "Rata", "cucaracha", "ardilla", "concepción", "conchita", "nací en Luro", "Jill", "nacional", "gimnasio", "Ignacio", "astrología", "votaría", "alberga", "Júpiter", "Fukushima", "Culiacán", "salame",
]) {
  check(!hasInsult(t), `no debería frenar "${t}"`);
  check(censor(t) === t, `no debería tocar "${t}"`);
}

// Masking keeps the rest of the message as it was.
check(censor("dale puto vení") === "dale **** vení", `censor: "${censor("dale puto vení")}"`);
check(censor("hola p u t o") === "hola * * * *", `censor letras sueltas: "${censor("hola p u t o")}"`);
check(censor("la concha de tu madre jaja") === "la ****** ** ** ***** jaja", `censor frase: "${censor("la concha de tu madre jaja")}"`);

// Names: strict (glued words, capitals, no spaces); a refused name comes back empty.
for (const n of [
  "El coje abuelas", "ElCojeAbuelas", "cojeabuelas", "coge_viejas", "Cogeviejas", "ElPajero", "xX_puto_Xx", "putoamo", "Hijo De Puta", "pajero99", "HitlerSk8",
  "Pu Ta", "chupapijas", "rompeortos", "Lamebolas", "MrBoludo", "violaniños", "FuckYou", "elputo", "NaziSk8", "GilDeMierda", "concheTuMadre", "Garchador", "Pelotudito",
]) check(cleanName(n) === "", `nombre "${n}" debería rechazarse`);
for (const n of ["Skater", "Juli", "Christian", "Mosca", "Rata", "Computadora", "Disputa", "Recogedor", "LosPibes", "Villa Luro Crew", "Control Freak", "Peter Pan", "Kickflipper", "Ardilla Loca"]) {
  check(cleanName(n) === n, `nombre "${n}" debería pasar`);
}

// Same file on both servers.
const app = readFileSync(new URL("../SESH v03/lib/profanity.mjs", import.meta.url), "utf8");
const live = readFileSync(new URL("./profanity.mjs", import.meta.url), "utf8");
check(app === live, `"SESH v03/lib/profanity.mjs" no es igual a realtime/profanity.mjs (copialo)`);

if (failed) {
  console.error(`profanity-check: ${failed} fallas`);
  process.exit(1);
}
console.log("profanity-check: ok");
