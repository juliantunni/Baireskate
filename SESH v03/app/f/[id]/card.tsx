import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cache } from "react";
import { ImageResponse } from "next/og";
import { GHOST_ID, GHOST_S } from "@/lib/ghost";
import { ghosts, type GhostCard } from "@/lib/server/ghosts";

/** Whose ghost and its points; null if it's gone (or the park doesn't answer: the link still opens the game). */
export const ghostCard = cache(async (id: string): Promise<GhostCard | null> => {
  if (!GHOST_ID.test(id)) return null;
  try {
    return await ghosts().card(id);
  } catch (error) {
    console.error("[ghost card]", error);
    return null;
  }
});

const read = (file: string, type: string) => readFile(join(process.cwd(), file), "base64").then((data) => `data:${type};base64,${data}`);

/** The link's picture: the challenge on the left, the game's own picture on the right. */
export async function ghostPicture(id: string, size: { width: number; height: number }): Promise<Response> {
  const [ghost, photo, logo, font] = await Promise.all([
    ghostCard(id),
    read("app/opengraph-image.jpg", "image/jpeg"),
    read("public/sesh-logo.svg", "image/svg+xml"),
    readFile(join(process.cwd(), "assets/rubik-black-italic.ttf")),
  ]);
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", fontFamily: "Rubik", color: "#181820" }}>
        <img src={photo} width={1200} height={630} alt="" style={{ position: "absolute", left: 0, top: 0 }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 786, height: 630, padding: "48px 40px 48px 56px", background: "#f8b800", borderRight: "12px solid #181820" }}>
          <img src={logo} width={209} height={70} alt="" />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 52, lineHeight: 1.1 }}>{ghost ? `${ghost.name} te desafía` : "Patiná con nosotros"}</div>
            {ghost ? <div style={{ display: "flex", fontSize: ghost.points >= 1_000_000 ? 124 : 156, lineHeight: 1.1, letterSpacing: -4 }}>{ghost.points.toLocaleString("es-AR")}</div> : null}
            {ghost ? <div style={{ display: "flex", fontSize: 40, lineHeight: 1.2 }}>{`puntos en ${GHOST_S} segundos`}</div> : null}
          </div>
          <div style={{ display: "flex", alignSelf: "flex-start", fontSize: 40, padding: "12px 28px", borderRadius: 18, background: "#181820", color: "#f8b800" }}>{ghost ? "¿Le ganás?" : "seshplay.com"}</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Rubik", data: font, weight: 900, style: "normal" }],
      // (a ghost never changes; an hour, so a deleted account's doesn't stay)
      headers: { "cache-control": ghost ? "public, max-age=3600, s-maxage=3600" : "no-store" },
    },
  );
}
