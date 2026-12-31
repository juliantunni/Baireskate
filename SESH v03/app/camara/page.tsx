import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SeshApp } from "@/components/sesh/sesh-app";

/** Moderators filming a SESH (Julián 31-dic): drone, fixed camera, the rider on turn. Not linked from the game. */
export const metadata: Metadata = {
  title: "SESH · Cámara",
  robots: { index: false, follow: false },
};

export default function CameraPage() {
  // Internal tool: only on your computer and the previews, until Julián says it goes to production.
  if (process.env.VERCEL_ENV === "production") notFound();
  return <SeshApp camera />;
}
