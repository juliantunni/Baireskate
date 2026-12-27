/**
 * The park's achievements: what each is called, what it asks, and the coins it pays (once). Shared by
 * the game (lib/quests/achievements.ts watches for them) and the server (which pays them).
 */
export interface AchievementInfo {
  id: string;
  name: string;
  /** What to do, in a line. */
  text: string;
  coins: number;
  /** Hidden: the list shows "???" until you get it. */
  hidden?: boolean;
}

export const ACHIEVEMENTS: readonly AchievementInfo[] = [
  { id: "cuadrada", name: "La cuadrada", text: "Grindeá la barra cuadrada de punta a punta.", coins: 10 },
  { id: "circular", name: "La circular", text: "Grindeá la barra circular de punta a punta.", coins: 10 },
  { id: "escalera", name: "Bajada al alto", text: "Ollie bajando la escalera del piletón alto, y caé parado.", coins: 10 },
  { id: "hubba", name: "Hubba de la pirámide", text: "Bajá un hubba de la pirámide entero, en grind o slide.", coins: 15 },
  { id: "gradas", name: "Las gradas", text: "Grindeá 2,5 segundos seguidos el borde de las gradas.", coins: 15 },
  { id: "volcan", name: "El volcán", text: "Un stall en el borde del volcán.", coins: 10 },
  { id: "aire-alto", name: "Volando el alto", text: "Un aire de más de 1 segundo saliendo del piletón alto.", coins: 15 },
  { id: "pro-combo", name: "Dueño del pro", text: "Bancá un combo de 2.000 o más adentro del bowl pro.", coins: 20 },
  { id: "graffiti", name: "Tu firma", text: "Pintá tu primer graffiti en el park.", coins: 5 },
  { id: "clip", name: "Para las redes", text: "Compartí tu primer clip.", coins: 5 },
  { id: "compe", name: "Ganador", text: "Ganá una competencia.", coins: 15 },
  { id: "skate", name: "S.K.A.T.E", text: "Ganá un S.K.A.T.E.", coins: 20 },
  { id: "diogenes-30", name: "Discípulo", text: "Hablá con Diógenes 30 días seguidos.", coins: 20 },
  { id: "tunel", name: "Lavarropas", text: "Dá 3 vueltas completas en el túnel (sin caerte en el medio). Entrá con nitro.", coins: 15 },
  { id: "manual-20", name: "Equilibrista", text: "Un manual de 20 metros.", coins: 15 },
  { id: "misiones", name: "Misión cumplida", text: "Completá todas las misiones del park.", coins: 20 },
  // Hidden ones.
  { id: "golpes", name: "Cien golpes", text: "Golpeate 100 veces.", coins: 15, hidden: true },
  { id: "sisifo", name: "Sísifo", text: "Caete 10 veces seguidas sin bancar un combo.", coins: 10, hidden: true },
  { id: "trasnoche", name: "Trasnoche", text: "Patiná entre las 3 y las 5 de la mañana.", coins: 10, hidden: true },
];

export const ACHIEVEMENT_COINS: Readonly<Record<string, number>> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a.coins]));
export const ACHIEVEMENT_BY_ID: ReadonlyMap<string, AchievementInfo> = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
