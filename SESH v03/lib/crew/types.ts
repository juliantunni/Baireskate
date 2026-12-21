/**
 * Crews: a group of players with their own private chat (text and voice) who can film each other.
 * A Profesional (3/4 of the tricks learned) makes one and invites players who are at least Amateur
 * (1/4). Kept on the game's server (lib/server/crew-rules.ts); the live server only groups the
 * members who are online by the crew's key, which only members are given.
 */

export const CREW_MAX = 10;
export const CREW_NAME_MIN = 3;
export const CREW_NAME_MAX = 20;
/** Share of the tricks (catalog) to make a crew, and to be invited to one. */
export const CREW_FOUND_SHARE = 0.75;
export const CREW_JOIN_SHARE = 0.25;

export interface CrewMemberView {
  tag: string;
  name: string;
  /** Made the crew (and invites). */
  boss: boolean;
}

/** Your crew, as the game sees it. */
export interface CrewView {
  id: string;
  name: string;
  /** For the live server: who to share the crew's chat with. Only members get it. */
  key: string;
  members: CrewMemberView[];
  /** Invited and not answered yet. */
  invited: { tag: string; name: string }[];
  /** You made it: you invite and can take someone out. */
  boss: boolean;
}

/** A crew that invited you. */
export interface CrewInvite {
  id: string;
  name: string;
  by: string;
  /** The public tag of who invited you. */
  byTag: string;
}

export interface CrewState {
  crew: CrewView | null;
  invites: CrewInvite[];
  /** Tricks you've learned on the server (what the levels count). */
  tricks: number;
}

/** Requests to the crew server (POST /api/crew), always as yourself. */
export type CrewOp =
  | { op: "get"; player: string }
  | { op: "create"; player: string; name: string; me: string }
  | { op: "invite"; player: string; tag: string; name: string }
  | { op: "uninvite"; player: string; tag: string }
  | { op: "accept"; player: string; crew: string; me: string }
  | { op: "decline"; player: string; crew: string }
  | { op: "leave"; player: string }
  | { op: "kick"; player: string; tag: string }
  /** Your name as it is now (you changed it since you joined). */
  | { op: "rename"; player: string; me: string }
  /** The crew's new name (whoever made it). */
  | { op: "title"; player: string; name: string };
