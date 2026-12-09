import type { Metadata } from "next";
import { ModelExport } from "@/components/export/model-export";

/** The characters' 3D models as .glb, for Blender or Nomad. Not linked from the game. */
export const metadata: Metadata = {
  title: "SESH · Modelos 3D",
  robots: { index: false, follow: false },
};

export default function ExportPage() {
  return <ModelExport />;
}
