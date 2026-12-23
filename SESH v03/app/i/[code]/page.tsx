import type { Metadata } from "next";
import { INVITE_CODE, INVITE_COINS, INVITE_PARAM } from "@/lib/invite";

export const dynamic = "force-dynamic";

const title = "Te invitaron a patinar en SESH";
const description = `Entrá y se llevan ${INVITE_COINS} monedas del juego cada uno.`;

/** What the link shows where it's shared (with the game's own picture). */
export const metadata: Metadata = {
  title,
  description,
  robots: { index: false },
  openGraph: { title, description, siteName: "Sesh Play!", type: "website", locale: "es_AR" },
  twitter: { card: "summary_large_image", title, description },
};

/** An invitation's link: on to the game, which keeps who invited you until you sign in. */
export default async function InviteLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const to = INVITE_CODE.test(code) ? `/?${INVITE_PARAM}=${code}` : "/";
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <script dangerouslySetInnerHTML={{ __html: `location.replace(${JSON.stringify(to)})` }} />
      <a href={to} className="font-display text-base uppercase underline underline-offset-4">
        Ir al park
      </a>
    </main>
  );
}
