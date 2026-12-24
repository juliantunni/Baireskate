import { INVITE_COINS } from "@/lib/invite";
import { linkPicture } from "@/lib/server/link-picture";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "Te invitaron a patinar en SESH";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return linkPicture({ title: "Vení a patinar", big: String(INVITE_COINS), small: "monedas para cada uno", tag: "¡Dale!", keep: true }, size);
}
