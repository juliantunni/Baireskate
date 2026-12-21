/**
 * /admin's lockout and the metrics token, headless: `npx tsx scripts/admin-check.mts`.
 */
import assert from "node:assert/strict";
process.env.ADMIN_PASSWORD = "una-clave-larga";
process.env.METRICS_TOKEN = "token-de-metricas-123";
const { checkLogin, hasMetricsToken, memoryTries } = await import("../lib/server/admin.ts");

let failures = 0;
const check = async (label: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message}`);
  }
};
const from = (ip: string, auth?: string) => new Request("http://x/api/admin", { method: "POST", headers: { "x-forwarded-for": ip, ...(auth ? { authorization: auth } : {}) } });

await check("5 wrong tries lock the address out, even with the right password then", async () => {
  let now = 0;
  const store = memoryTries(() => now);
  for (let i = 1; i < 5; i++) assert.equal(await checkLogin(from("1.1.1.1"), "mal", store), "wrong");
  assert.equal(await checkLogin(from("1.1.1.1"), "mal", store), "locked");
  assert.equal(await checkLogin(from("1.1.1.1"), "una-clave-larga", store), "locked");
  // another address isn't
  assert.equal(await checkLogin(from("2.2.2.2"), "una-clave-larga", store), "ok");
  // 10 minutes later it opens again
  now += 10 * 60_000 + 1;
  assert.equal(await checkLogin(from("1.1.1.1"), "una-clave-larga", store), "ok");
});
await check("a right password clears the count", async () => {
  const store = memoryTries();
  for (let i = 0; i < 4; i++) await checkLogin(from("3.3.3.3"), "mal", store);
  assert.equal(await checkLogin(from("3.3.3.3"), "una-clave-larga", store), "ok");
  assert.equal(await checkLogin(from("3.3.3.3"), "mal", store), "wrong");
});
await check("metrics token: only the exact bearer token", () => {
  assert.equal(hasMetricsToken(from("x", "Bearer token-de-metricas-123")), true);
  assert.equal(hasMetricsToken(from("x", "Bearer token-de-metricas-12")), false);
  assert.equal(hasMetricsToken(from("x")), false);
  process.env.METRICS_TOKEN = "corto";
  assert.equal(hasMetricsToken(from("x", "Bearer corto")), false);
});

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall admin checks passed");
