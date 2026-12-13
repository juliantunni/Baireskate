import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OutfitLab } from "@/components/export/outfit-lab";

/** Every rider in every piece of the clothes shop, to check the fit. Only on your computer and the previews. */
export const metadata: Metadata = {
  title: "SESH · Ropa",
  robots: { index: false, follow: false },
};

export default function OutfitPage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <OutfitLab />;
}
