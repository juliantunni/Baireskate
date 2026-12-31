import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ParkTest } from "@/components/export/park-test";

/** Skate a park made in Blender (tools/blender/sesh_parks) before it's in the game. Only on your computer and the previews: production answers 404. */
export const metadata: Metadata = {
  title: "SESH · Probar un park",
  robots: { index: false, follow: false },
};

export default function ParksPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <ParkTest />;
}
