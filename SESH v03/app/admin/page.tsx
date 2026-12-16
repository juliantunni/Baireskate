import type { Metadata } from "next";
import { AdminApp } from "@/components/admin/admin-app";

/** The moderators' page: not linked from the game; log in with ADMIN_PASSWORD. */
export const metadata: Metadata = {
  title: "SESH · Moderación",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  // Internal tools (trying a hand-made rider) only on your computer and the previews.
  return <AdminApp tools={process.env.VERCEL_ENV !== "production"} />;
}
