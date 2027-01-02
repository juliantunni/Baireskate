import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LevelPage } from "@/components/admin/level-page";
import { isAdmin } from "@/lib/server/admin";

export const metadata: Metadata = {
  title: "SESH · Nivel",
  robots: { index: false, follow: false },
};

/** A level from /admin, to skate on your own. Only for moderators (its files are too: app/api/admin/levels). */
export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  const cookie = (await headers()).get("cookie") ?? "";
  if (!isAdmin(new Request("http://admin", { headers: { cookie } }))) redirect("/admin");
  const { id } = await searchParams;
  if (typeof id !== "string") redirect("/admin");
  return <LevelPage id={id} />;
}
