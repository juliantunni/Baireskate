import type { Metadata } from "next";
import { GHOST_ID, GHOST_PARAM, GHOST_S } from "@/lib/ghost";
import { ghostCard } from "./card";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

/** What the link shows where it's shared (the picture is opengraph-image.tsx). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const ghost = await ghostCard(id);
  const title = ghost ? `${ghost.name} te desafía en SESH` : "Sesh Play!";
  const description = ghost ? `${ghost.points.toLocaleString("es-AR")} puntos en ${GHOST_S} segundos. ¿Le ganás?` : "Multijugador online de skate.";
  return {
    title,
    description,
    robots: { index: false },
    openGraph: { title, description, url: `/f/${id}`, siteName: "Sesh Play!", type: "website", locale: "es_AR" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** A ghost's link: whoever opens it goes on to the game, with the challenge. */
export default async function GhostLink({ params }: Props) {
  const { id } = await params;
  const to = GHOST_ID.test(id) ? `/?${GHOST_PARAM}=${id}` : "/";
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <script dangerouslySetInnerHTML={{ __html: `location.replace(${JSON.stringify(to)})` }} />
      <a href={to} className="font-display text-base uppercase underline underline-offset-4">
        Ir al park
      </a>
    </main>
  );
}
