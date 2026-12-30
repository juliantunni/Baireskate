import { SESH_BOARD } from "@/lib/quests/rewards";
import { after } from "next/server";
import { withShownNames } from "@/lib/server/names";
import { checkLater, checkOn, paintBanned } from "@/lib/server/graffiti-check";
import { autoMute } from "@/lib/server/mutes";
import { parkStore } from "@/lib/server/park-db";
import { ID, MONTH_ID, PROFILE_OPS, authorTag, cleanReport } from "@/lib/server/park-rules";
import type { ParkOp } from "@/lib/legacy/types";
import { seshPodium, verifyWin } from "@/lib/server/comp-verify";
import { isAdmin } from "@/lib/server/admin";
import { accountOf, authConfigured } from "@/lib/server/account";

/** What earns or spends: with the login on, only for a logged-in player and their own id (guests earn nothing). */
const ACCOUNT_OPS = new Set<ParkOp["op"]>(["combo", "daily", "quest", "achievement", "learn", "seen", "outfit", "prestige", "seshWin", "buy", "boardSave", "boardSelect", "boardBuy", "boardPublic"]);

/** One report per player every so often (kept in this server's memory). */
const REPORT_GAP_MS = 8000;
const lastReport = new Map<string, number>();

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const failure = (error: unknown, status: number) => {
  if (status >= 500) console.error("[park]", error);
  return Response.json({ error: status >= 500 ? "el parque no responde" : error instanceof Error ? error.message : "error" }, { status });
};

/**
 * `?since=<rev>&seq=<last wear mark>`: what changed since then (`{ rev }` alone when nothing did).
 * `?wear=1`: the floor's picture with the marks after it.
 * `?top=1`: this week's top 5.
 * `?podiums=1`: the podium of every closed month; `?podium=<YYYY-MM>`: the boards in one of them.
 * `?board=<tag>`: the board that player rides, if they show it (`{ board: null }` if not).
 * `?card=<tag>`: that player's public card ("Chusmear": board, level, achievements, wins, plaques).
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  try {
    // Neon bills what leaves the database: what's the same for everyone is served from Vercel's cache
    // for a little while (the game catches up on the next poll, which asks for what's newer).
    const shared = (seconds: number) => ({ headers: { "cache-control": `public, s-maxage=${seconds}, stale-while-revalidate=${seconds * 10}` } });
    if (params.get("wear")) return Response.json(await parkStore.wearBase(), shared(30));
    const tag = params.get("board");
    const card = params.get("card");
    if (card !== null) return Response.json(await withShownNames({ card: await parkStore.publicCard(card) }), shared(30));
    if (tag !== null) return Response.json({ board: await parkStore.publicBoard(tag) }, shared(30));
    if (params.get("podiums")) return Response.json(await withShownNames(await parkStore.podiums()), shared(60));
    const podium = params.get("podium");
    if (podium !== null) return Response.json(MONTH_ID.test(podium) ? await parkStore.podiumBoards(podium) : {}, shared(600));
    if (params.get("top") === "month") return Response.json(await withShownNames(await parkStore.monthly()), shared(60));
    if (params.get("top")) return Response.json(await withShownNames(await parkStore.weekly()), shared(20));
    const since = Math.max(0, Number(params.get("since")) || 0);
    const seq = Math.max(0, Number(params.get("seq")) || 0);
    // (the whole park, for a game that's starting: the same answer for everyone)
    if (since === 0 && seq === 0) return Response.json(await parkStore.sync(0, 0), shared(30));
    return Response.json(await parkStore.sync(since, seq));
  } catch (error) {
    return failure(error, 500);
  }
}

/** One change: a stroke, an erase, new wear marks, a cleaning, a combo, a purchase… */
export async function POST(request: Request): Promise<Response> {
  let op: ParkOp;
  try {
    op = (await request.json()) as ParkOp;
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }
  try {
    if (op.op === "report") {
      const player = String(op.player ?? "");
      if (!ID.test(player)) return Response.json({ error: "jugador inválido" }, { status: 400 });
      const now = Date.now();
      if (now - (lastReport.get(player) ?? 0) < REPORT_GAP_MS) return Response.json({ error: "Esperá un poco antes de reportar otra vez." }, { status: 400 });
      const report = cleanReport(op.report);
      lastReport.set(player, now);
      if (lastReport.size > 5000) lastReport.clear();
      await parkStore.report(player, report);
      // (several people reporting the same one's chat: muted for a while on its own)
      if (report.kind === "chat") {
        try {
          const muted = autoMute(report.target, await parkStore.reports(), await parkStore.mutes());
          if (muted) await parkStore.mute(muted);
        } catch (error) {
          console.error("[park] auto mute", error);
        }
      }
      return Response.json({ ok: true });
    }
    // Only this server grants prestige, after checking with the live server who won.
    if (op.op === "prestigeGrant") return Response.json({ error: "no" }, { status: 400 });
    // The SESH winner's board: only a moderator signed in at /admin may ask for it, for their own account, to try it.
    if (op.op === "seshBoard") {
      if (!isAdmin(request)) return Response.json({ error: "no" }, { status: 400 });
      const player = authConfigured() ? accountOf(request)?.player : op.player;
      if (!player) return Response.json({ error: "Entrá con Google en el juego, en esta misma dirección, y volvé a probar" }, { status: 400 });
      await parkStore.apply({ op: "seshBoard", player });
      // (and under their feet, ready to try)
      await parkStore.apply({ op: "boardSelect", player, id: SESH_BOARD.id });
      return Response.json({ ok: true });
    }
    if (authConfigured() && ACCOUNT_OPS.has(op.op)) {
      const account = accountOf(request);
      if (!account) return Response.json({ error: "Entrá con Google para ganar monedas y guardar tu progreso" }, { status: 400 });
      if (account.player !== (op as { player?: string }).player) return Response.json({ error: "esa no es tu cuenta" }, { status: 400 });
    }
    if (op.op === "prestige") {
      const won = await verifyWin(String(op.comp ?? ""), authorTag(String(op.player ?? "")));
      if (won === null) return Response.json({ error: "esa competencia no la ganaste" }, { status: 400 });
      return Response.json(await parkStore.apply({ op: "prestigeGrant", player: op.player, comp: op.comp, points: won.points, ...(won.mode ? { mode: won.mode } : {}) }));
    }
    if (op.op === "seshWin") {
      const player = String(op.player ?? "");
      const podium = await seshPodium(String(op.sesh ?? ""));
      if (!podium?.top.some((r) => r.place === 1 && r.tag === authorTag(player))) return Response.json({ error: "esa sesh no la ganaste" }, { status: 400 });
      return Response.json(await parkStore.apply({ op: "seshBoard", player }));
    }
    // Graffiti stays in the park: with the login on, only logged-in players paint, as themselves (moderators too).
    if (op.op === "stroke" && authConfigured() && !isAdmin(request)) {
      const account = accountOf(request);
      if (!account) return Response.json({ error: "Para dejar tu marca tenés que entrar con Google" }, { status: 400 });
      if (account.player !== op.stroke?.author) return Response.json({ error: "esa no es tu cuenta" }, { status: 400 });
    }
    // A stroke painted anywhere only for a logged-in moderator (the game never sets it).
    if (op.op === "stroke") op.free = isAdmin(request);
    // Out of line too often (lib/server/graffiti-check.ts): no can for now.
    if (op.op === "stroke" && !op.free && checkOn() && ID.test(String(op.stroke?.author ?? "")) && (await paintBanned(authorTag(op.stroke.author))))
      return Response.json({ error: "Hoy no pintás más: borramos varios graffitis tuyos que no van con las normas del park." }, { status: 400 });
    // A moderator signed in at /admin buys everything free (park-rules.ts applyProfileOp; the game never sets it).
    if (PROFILE_OPS.has(op.op)) (op as { rich?: boolean }).rich = isAdmin(request);
    const result = await parkStore.apply(op);
    // Once they stop painting, the piece gets looked at (moderators' own paint isn't).
    if (op.op === "stroke" && !op.free && checkOn()) {
      const stroke = op.stroke;
      after(() => checkLater(stroke));
    }
    // Loading the profile also tells the game how others see it as an author.
    return Response.json(op.op === "profile" ? { ...result, tag: authorTag(op.player) } : result);
  } catch (error) {
    // Database trouble is the server's fault; anything else is a refused change.
    const db = error instanceof Error && ("code" in error || /connect|ECONN|timeout/i.test(error.message));
    // A line the server didn't believe: kept in the logs, in case it's a real trick line.ts doesn't know yet.
    if (!db && op.op === "combo") console.warn("[park] combo refused", JSON.stringify(op.line ?? null).slice(0, 800));
    return failure(error, db ? 500 : 400);
  }
}
