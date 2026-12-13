import type { QuestAction } from "./types";

/**
 * Something done on screen that a quest may be waiting for (a chat line sent, the shop opened, a board
 * saved, a competition started), told by whoever does it without importing the quests (window event).
 */
export const QUEST_ACTION = "sesh:quest-action";

export function questAction(action: QuestAction): void {
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") return;
  window.dispatchEvent(new CustomEvent<QuestAction>(QUEST_ACTION, { detail: action }));
}
