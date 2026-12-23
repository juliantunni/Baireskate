import { ghostPicture } from "./card";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "Un desafío en SESH: superá su línea";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  return ghostPicture((await params).id, size);
}
