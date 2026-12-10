import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ModelExport } from "@/components/export/model-export";

/** The 3D models (characters, NPCs, the park) as .glb, for Blender or Nomad. Only on your computer and the previews: production answers 404. */
export const metadata: Metadata = {
  title: "SESH · Modelos 3D",
  robots: { index: false, follow: false },
};

export default function ExportPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <ModelExport />;
}
