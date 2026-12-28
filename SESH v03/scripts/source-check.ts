/**
 * Where a visit came from (lib/source.ts), headless: `npx tsx scripts/source-check.ts`.
 */
import assert from "node:assert/strict";
import { sourceOf } from "../lib/source";

let failures = 0;
const check = (label: string, fn: () => void) => {
  try {
    fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message}`);
  }
};

const SITE = "https://seshplay.com/";
const IG_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 361.0.0.35.82 (iPhone15,3; iOS 18_1; es_AR)";
const CHROME_UA = "Mozilla/5.0 (Linux; Android 14; 23021RAAEG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

console.log("Origen de la visita");
check("nuestro ?src= va primero, aunque haya utm u otra cosa", () => {
  assert.equal(sourceOf(`${SITE}?src=sticker&utm_source=ig`, "https://l.instagram.com/", IG_UA), "sticker");
  assert.equal(sourceOf(`${SITE}?src=IG`), "ig");
});
check("el link limpio de la bio de Instagram cuenta como ig (utm_source=ig, utm_medium, utm_content, fbclid)", () => {
  assert.equal(sourceOf(`${SITE}?utm_source=ig&utm_medium=social&utm_content=link_in_bio&fbclid=PAZXh0bgNhZW0CMTEAAaa`), "ig");
  assert.equal(sourceOf(`${SITE}?utm_source=instagram`), "ig");
});
check("sin parámetros: por la página que los mandó (l.instagram.com) o el navegador de la app", () => {
  assert.equal(sourceOf(SITE, "https://l.instagram.com/"), "ig");
  assert.equal(sourceOf(SITE, "https://www.instagram.com/"), "ig");
  assert.equal(sourceOf(SITE, "", IG_UA), "ig");
});
check("las otras redes, con nuestro nombre", () => {
  assert.equal(sourceOf(`${SITE}?utm_source=tiktok`), "tiktok");
  assert.equal(sourceOf(SITE, "https://www.tiktok.com/"), "tiktok");
  assert.equal(sourceOf(`${SITE}?utm_source=youtube`), "yt");
  assert.equal(sourceOf(SITE, "https://m.youtube.com/"), "yt");
  assert.equal(sourceOf(SITE, "https://l.facebook.com/"), "fb");
  assert.equal(sourceOf(SITE, "https://t.co/abc"), "x");
});
check("solo fbclid (Meta lo pone en Instagram y en Facebook): meta", () => {
  assert.equal(sourceOf(`${SITE}?fbclid=abc`, "", CHROME_UA), "meta");
});
check("directo: nada, una página nuestra o un valor raro", () => {
  assert.equal(sourceOf(SITE, "", CHROME_UA), null);
  assert.equal(sourceOf(SITE, "https://seshplay.com/admin", CHROME_UA), null);
  assert.equal(sourceOf(`${SITE}?utm_source=l.instagram.com%2Fx<script>`), null);
  assert.equal(sourceOf("no es una url"), null);
});
check("un referrer de buscador no se inventa una red", () => {
  assert.equal(sourceOf(SITE, "https://www.google.com/", CHROME_UA), null);
});

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall ok");
