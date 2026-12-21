import { randomBytes } from "node:crypto";
import { cleanName } from "@/lib/profanity.mjs";
import { TRICK_BY_ID, TRICK_TOTAL } from "@/lib/progress/catalog";
import type { PlayerProfile } from "@/lib/legacy/types";
import { CREW_FOUND_SHARE, CREW_JOIN_SHARE, CREW_MAX, CREW_NAME_MAX, CREW_NAME_MIN, type CrewInvite, type CrewOp, type CrewView } from "@/lib/crew/types";
import { authorTag } from "./park-rules";

/** A crew as stored (player ids never leave the server). */
export interface StoredCrew {
  id: string;
  name: string;
  /** Player id of who made it (and invites). */
  boss: string;
  /** Changes when someone leaves or is taken out, so they stop getting the crew's chat. */
  key: string;
  /** Player id → their tag and name. */
  members: Record<string, { tag: string; name: string; at: number }>;
  /** Tag → name, invited by the boss. */
  invites: Record<string, { name: string; at: number }>;
  at: number;
}

/** What a crew rule needs from the store, inside one transaction. */
export interface CrewTx {
  /** The crew this player is in. */
  crewOf(player: string): Promise<StoredCrew | null>;
  crew(id: string): Promise<StoredCrew | null>;
  /** Crews that invited this tag. */
  invitesOf(tag: string): Promise<StoredCrew[]>;
  /** Tricks learned by a player (by id), or by tag; null when there's no such player. */
  tricksOf(player: string): Promise<number | null>;
  tricksOfTag(tag: string): Promise<number | null>;
  /** Is this tag in some crew? */
  tagInCrew(tag: string): Promise<boolean>;
  save(crew: StoredCrew): Promise<void>;
  remove(id: string): Promise<void>;
}

export const tricksIn = (profile: Partial<PlayerProfile> | undefined): number => (profile?.learned ?? []).filter((id) => TRICK_BY_ID.has(id)).length;
export const canFound = (tricks: number) => tricks >= Math.ceil(TRICK_TOTAL * CREW_FOUND_SHARE);
export const canJoin = (tricks: number) => tricks >= Math.ceil(TRICK_TOTAL * CREW_JOIN_SHARE);

const newId = () => randomBytes(9).toString("base64url");
const newKey = () => randomBytes(18).toString("base64url");
const TAG = /^[0-9a-f]{16}$/;

/** A crew's name (or a refusal). */
export function crewName(raw: unknown): string {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if ([...name].length < CREW_NAME_MIN || [...name].length > CREW_NAME_MAX) throw new Error(`El nombre de la crew va de ${CREW_NAME_MIN} a ${CREW_NAME_MAX} letras`);
  if (!/^[\p{L}\p{N} ._'!-]+$/u.test(name)) throw new Error("Solo letras, números y espacios");
  if (!cleanName(name)) throw new Error("Ese nombre no va");
  return name;
}
const playerName = (raw: unknown) => cleanName(String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 16)) || "Skater";

export function viewOf(crew: StoredCrew, player: string): CrewView {
  return {
    id: crew.id,
    name: crew.name,
    key: crew.key,
    boss: crew.boss === player,
    members: Object.entries(crew.members)
      .sort((a, b) => (a[0] === crew.boss ? -1 : b[0] === crew.boss ? 1 : a[1].at - b[1].at))
      .map(([id, m]) => ({ tag: m.tag, name: m.name, boss: id === crew.boss })),
    invited: Object.entries(crew.invites).map(([tag, i]) => ({ tag, name: i.name })),
  };
}
const inviteOf = (crew: StoredCrew): CrewInvite => ({ id: crew.id, name: crew.name, by: crew.members[crew.boss]?.name ?? "", byTag: crew.members[crew.boss]?.tag ?? "" });

/** Applies one crew request (throws a message for the player when it's refused). */
export async function applyCrewOp(tx: CrewTx, op: CrewOp): Promise<{ crew: CrewView | null; invites: CrewInvite[]; tricks: number }> {
  const player = op.player;
  const tag = authorTag(player);
  const now = Date.now();
  let mine = await tx.crewOf(player);
  switch (op.op) {
    case "get":
      break;
    case "create": {
      if (mine) throw new Error("Ya estás en una crew");
      const tricks = (await tx.tricksOf(player)) ?? 0;
      if (!canFound(tricks)) throw new Error("Para armar una crew tenés que ser Profesional");
      mine = { id: newId(), name: crewName(op.name), boss: player, key: newKey(), members: { [player]: { tag, name: playerName(op.me), at: now } }, invites: {}, at: now };
      // (invited elsewhere: those invitations go, you have your own crew now)
      for (const other of await tx.invitesOf(tag)) {
        delete other.invites[tag];
        await tx.save(other);
      }
      await tx.save(mine);
      break;
    }
    case "invite": {
      if (!mine || mine.boss !== player) throw new Error("Solo quien armó la crew invita");
      if (!TAG.test(op.tag) || op.tag === tag) throw new Error("Jugador inválido");
      if (Object.values(mine.members).some((m) => m.tag === op.tag)) throw new Error("Ya está en tu crew");
      if (Object.keys(mine.members).length + Object.keys(mine.invites).length >= CREW_MAX) throw new Error(`Una crew es de ${CREW_MAX} como mucho`);
      const tricks = await tx.tricksOfTag(op.tag);
      if (tricks === null) throw new Error("Tiene que entrar con Google para sumarse a una crew");
      if (!canJoin(tricks)) throw new Error("Tiene que ser al menos Amateur");
      if (await tx.tagInCrew(op.tag)) throw new Error("Ya está en otra crew");
      mine.invites[op.tag] = { name: playerName(op.name), at: now };
      await tx.save(mine);
      break;
    }
    case "uninvite": {
      if (!mine || mine.boss !== player) throw new Error("Solo quien armó la crew invita");
      delete mine.invites[op.tag];
      await tx.save(mine);
      break;
    }
    case "accept": {
      if (mine) throw new Error("Ya estás en una crew");
      const crew = await tx.crew(String(op.crew));
      if (!crew || !crew.invites[tag]) throw new Error("Esa invitación ya no está");
      const tricks = (await tx.tricksOf(player)) ?? 0;
      if (!canJoin(tricks)) throw new Error("Tenés que ser al menos Amateur");
      if (Object.keys(crew.members).length >= CREW_MAX) throw new Error("La crew está llena");
      delete crew.invites[tag];
      crew.members[player] = { tag, name: playerName(op.me), at: now };
      await tx.save(crew);
      // (one crew at a time: the other invitations go)
      for (const other of await tx.invitesOf(tag)) {
        delete other.invites[tag];
        await tx.save(other);
      }
      mine = crew;
      break;
    }
    case "decline": {
      const crew = await tx.crew(String(op.crew));
      if (crew?.invites[tag]) {
        delete crew.invites[tag];
        await tx.save(crew);
      }
      break;
    }
    case "leave": {
      if (!mine) break;
      delete mine.members[player];
      const left = Object.entries(mine.members).sort((a, b) => a[1].at - b[1].at);
      if (left.length === 0) await tx.remove(mine.id);
      else {
        // The boss leaves: the crew goes to whoever's been in it longest.
        if (mine.boss === player) mine.boss = left[0]![0];
        mine.key = newKey();
        await tx.save(mine);
      }
      mine = null;
      break;
    }
    case "kick": {
      if (!mine || mine.boss !== player) throw new Error("Solo quien armó la crew saca gente");
      const out = Object.entries(mine.members).find(([id, m]) => m.tag === op.tag && id !== player);
      if (!out) break;
      delete mine.members[out[0]];
      mine.key = newKey();
      await tx.save(mine);
      break;
    }
    case "rename": {
      const member = mine?.members[player];
      const name = playerName(op.me);
      if (!mine || !member || !name || member.name === name) break;
      member.name = name;
      await tx.save(mine);
      break;
    }
    case "title": {
      if (!mine || mine.boss !== player) throw new Error("Solo quien armó la crew le cambia el nombre");
      const name = crewName(op.name);
      if (mine.name === name) break;
      mine.name = name;
      await tx.save(mine);
      break;
    }
    default:
      throw new Error("operación desconocida");
  }
  const invites = mine ? [] : (await tx.invitesOf(tag)).map(inviteOf);
  return { crew: mine ? viewOf(mine, player) : null, invites, tricks: (await tx.tricksOf(player)) ?? 0 };
}
