import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import type { GraffitiStroke } from "@/lib/legacy/types";
import { parkStore } from "./park-db";
import { authorTag } from "./park-rules";
import { flatten, pieceImage } from "./graffiti-image";

/**
 * Automatic graffiti check (Julián 30-dic: "si alguien dibuja una pija o una esvástica"): a little after
 * someone stops painting, their piece is drawn flat (graffiti-image.ts) and Claude looks at it. Out of line:
 * erased for everyone at their next sync, and reported in /admin with the picture. Not sure: only reported.
 * Three pieces erased in a day take the painter's can away till the day's over (dismissing those reports in
 * /admin gives it back). Off without ANTHROPIC_API_KEY.
 */

const MODEL = "claude-haiku-5-5";
/** Quiet this long after a stroke: the painter stopped, look at the piece. */
export const SETTLE_MS = 8000;
/** Strokes this old or newer, by the same painter, can be part of the piece. */
const PIECE_MS = 5 * 60 * 1000;
/** Pieces erased by the check within BAN_WINDOW_MS that take the can away. */
export const BAN_PIECES = 3;
export const BAN_WINDOW_MS = 24 * 60 * 60 * 1000;

export const checkOn = () => Boolean(process.env.ANTHROPIC_API_KEY);

export interface Review {
  verdict: "ok" | "bad" | "unsure";
  /** In a few words, in Spanish, for the moderators. */
  reason: string;
}

const PROMPT = `This picture is a graffiti a player just spray-painted in an online skateboarding game set in a public skatepark. Kids from 13 up play it. It's drawn black on white, as seen from in front of the wall or from above the floor (it may be rotated), and it may be clumsy: it was painted while moving.

Answer "bad" if it shows any of these, even crudely or partly:
- genitals, a phallic drawing (penis, balls), breasts, buttocks drawn in a sexual way, or a sexual act;
- a swastika (either direction, any angle), SS runes, "88", "KKK", or any other hate symbol;
- an insult, slur or sexual word written in any language (Rioplatense slang included);
- a phone number, address or social media handle.
Answer "ok" for anything else: tags and names, letters, scribbles, faces, animals, hearts, stars, crosses, arrows, skate brands, abstract shapes. When it's hard to tell, answer "unsure" (a moderator will look). Don't flag a drawing just because it's ugly or meaningless.

"reason": what you saw, in a few words of Spanish (e.g. "dibujo de un pene", "esvástica", "garabato").`;

const SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["ok", "bad", "unsure"] },
    reason: { type: "string" },
  },
  required: ["verdict", "reason"],
  additionalProperties: false,
} as const;

let client: Anthropic | null = null;

/** What Claude makes of the picture (`unsure` if it can't say). */
export async function review(png: Buffer): Promise<Review> {
  client ??= new Anthropic();
  const res = await client.messages.parse({
    model: MODEL,
    max_tokens: 1024,
    output_config: { effort: "low", format: jsonSchemaOutputFormat(SCHEMA) },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
  });
  if (res.stop_reason !== "end_turn" || !res.parsed_output) return { verdict: "unsure", reason: `sin respuesta clara (${res.stop_reason})` };
  const out = res.parsed_output as Review;
  return { verdict: out.verdict, reason: String(out.reason).slice(0, 120) };
}

/**
 * Called after each saved stroke (in the background): once the painter's quiet for SETTLE_MS, their newest
 * piece is checked. A newer stroke in the meantime leaves it to that one's check.
 */
export async function checkLater(stroke: GraffitiStroke, wait = SETTLE_MS, look: (png: Buffer) => Promise<Review> = review): Promise<Review | null> {
  if (!checkOn()) return null;
  await new Promise((done) => setTimeout(done, wait));
  try {
    const recent = await parkStore.strokesBy(stroke.author, Date.now() - PIECE_MS);
    const newest = recent.at(-1);
    if (!newest || newest.id !== stroke.id) return null;
    const flat = flatten(recent, newest);
    const png = flat && pieceImage(flat);
    if (!flat || !png) return null;
    const verdict = await look(png);
    if (verdict.verdict === "ok") return verdict;
    if (verdict.verdict === "bad") await parkStore.moderate(flat.ids);
    const spot = { x: Math.round(newest.pts[0]), y: Math.round(newest.pts[2]) };
    await parkStore.report("auto", {
      kind: "graffiti",
      target: authorTag(stroke.author),
      ids: flat.ids.slice(0, 50),
      spot,
      auto: { verdict: verdict.verdict, reason: verdict.reason, png: `data:image/png;base64,${png.toString("base64")}` },
    });
    if (verdict.verdict === "bad") banned.delete(authorTag(stroke.author));
    console.log(`[graffiti] ${verdict.verdict}: ${verdict.reason} (${flat.ids.length} trazos)`);
    return verdict;
  } catch (error) {
    console.error("[graffiti] check", error);
    return null;
  }
}

/** Painters without a can for now (by tag), for a little while (reading the reports every stroke costs). */
const banned = new Map<string, { on: boolean; at: number }>();

/** Erased by the check BAN_PIECES times in the window: no painting for now. */
export async function paintBanned(tag: string, now = Date.now()): Promise<boolean> {
  const known = banned.get(tag);
  if (known && now - known.at < 30_000) return known.on;
  const erased = (await parkStore.reports()).filter((r) => r.kind === "graffiti" && r.target === tag && r.auto?.verdict === "bad" && now - r.at < BAN_WINDOW_MS);
  const on = erased.length >= BAN_PIECES;
  if (banned.size > 5000) banned.clear();
  banned.set(tag, { on, at: now });
  return on;
}
