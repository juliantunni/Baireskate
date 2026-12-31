import type { Metadata } from "next";
import { SeshApp } from "@/components/sesh/sesh-app";

/** Moderators filming a SESH (Julián 31-dic): drone, fixed camera, the rider on turn. Not linked from the game. */
export const metadata: Metadata = {
  title: "SESH · Cámara",
  robots: { index: false, follow: false },
};

export default function CameraPage() {
  // (in production too, Julián 31-dic: to film the seshes; the page itself asks for the /admin login)
  return <SeshApp camera />;
}
