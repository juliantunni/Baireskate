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

// Caught, however it's written.
for (const t of [
  "puto",
  "PUTO",
  "sos un puto",
  "puuuuto",
  "pútó",
  "put0",
  "p u t o",
  "p.u.t.o",
  "p-u-t-o el que lee",
  "hijo de puta",
  "hijodeputa",
  "HDP",
  "forro",
  "fooorrrro",
  "pajero",
  "p4j3r0",
  "chupala",
  "la concha de tu madre",
  "la concha de tu hermana",
  "te voy a coger",
  "matate",
  "trolo",
  "maricón",
  "ｐｕｔａ",
  "mogólico",
  "poronga",
  "nigga",
  "sieg heil",
  "la puta madre que te parió",
  "p*ta",
  "sos un p##o",
  "pvto",
]) {
  check(hasInsult(t), `debería frenar "${t}"`);
  check(censor(t) !== t, `debería tapar "${t}"`);
}

// Left alone: healthy words, and the friendly ones people say all the time in a park.
for (const t of [
  "qué buen combo boludo",
  "jaja pelotudo me caí",
  "la computadora anda lenta",
  "disputa por el bowl",
  "reputación",
  "foro de skate",
  "una concha en la playa",
  "me tengo que recoger",
  "la puta madre qué kickflip",
  "lpm",
  "la puta que lo parió qué golazo",
  "mierda me comí el escalón",
  "tengo orto",
  "controlo el manual",
  "vamos a la villa luro",
  "cumbia villera",
  "el bondi vino retrasado",
  "la verdad que vuela",
  "5*3 = 15",
  "nos vemos a las 4",
]) {
  check(!hasInsult(t), `no debería frenar "${t}"`);
  check(censor(t) === t, `no debería tocar "${t}"`);
}

// Masking keeps the rest of the message as it was.
check(censor("dale puto vení") === "dale **** vení", `censor: "${censor("dale puto vení")}"`);
check(censor("hola p u t o") === "hola * * * *", `censor letras sueltas: "${censor("hola p u t o")}"`);
check(censor("la concha de tu madre jaja") === "la ****** ** ** ***** jaja", `censor frase: "${censor("la concha de tu madre jaja")}"`);

// Names: strict (glued words too); a refused name comes back empty.
for (const n of ["ElPajero", "xX_puto_Xx", "Hijo De Puta", "pajero99", "HitlerSk8"]) check(cleanName(n) === "", `nombre "${n}" debería rechazarse`);
for (const n of ["Skater", "Juli", "Christian", "Mosca", "ElBoludo", "Rata", "Computadora", "Disputa"]) check(cleanName(n) === n, `nombre "${n}" debería pasar`);

// Same file on both servers.
const app = readFileSync(new URL("../SESH v03/lib/profanity.mjs", import.meta.url), "utf8");
const live = readFileSync(new URL("./profanity.mjs", import.meta.url), "utf8");
check(app === live, `"SESH v03/lib/profanity.mjs" no es igual a realtime/profanity.mjs (copialo)`);

if (failed) {
  console.error(`profanity-check: ${failed} fallas`);
  process.exit(1);
}
console.log("profanity-check: ok");
