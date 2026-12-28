import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

const read = (file: string, type: string) => readFile(join(process.cwd(), file), "base64").then((data) => `data:${type};base64,${data}`);

export interface LinkPicture {
  title: string;
  /** The number everyone looks at. */
  big?: string;
  small?: string;
  tag: string;
  /** Kept an hour (false: asked again each time). */
  keep: boolean;
}

/** The picture of a link that's shared: what it says on the left, the game's own picture on the right. */
export async function linkPicture({ title, big, small, tag, keep }: LinkPicture, size: { width: number; height: number }): Promise<Response> {
  const [photo, logo, font] = await Promise.all([
    read("app/opengraph-image.jpg", "image/jpeg"),
    read("public/sesh-beta-logo.svg", "image/svg+xml"),
    readFile(join(process.cwd(), "assets/rubik-black-italic.ttf")),
  ]);
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", fontFamily: "Rubik", color: "#181820" }}>
        <img src={photo} width={1200} height={630} alt="" style={{ position: "absolute", left: 0, top: 0 }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 786, height: 630, padding: "48px 40px 48px 56px", background: "#f8b800", borderRight: "12px solid #181820" }}>
          <img src={logo} width={209} height={70} alt="" />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 52, lineHeight: 1.1 }}>{title}</div>
            {big ? <div style={{ display: "flex", fontSize: big.length > 8 ? 124 : 156, lineHeight: 1.1, letterSpacing: -4 }}>{big}</div> : null}
            {small ? <div style={{ display: "flex", fontSize: 40, lineHeight: 1.2 }}>{small}</div> : null}
          </div>
          <div style={{ display: "flex", alignSelf: "flex-start", fontSize: 40, padding: "12px 28px", borderRadius: 18, background: "#181820", color: "#f8b800" }}>{tag}</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Rubik", data: font, weight: 900, style: "normal" }],
      headers: { "cache-control": keep ? "public, max-age=3600, s-maxage=3600" : "no-store" },
    },
  );
}
