/**
 * Moderators giving a player another name (/api/admin/renames): from /admin and from the player's
 * menu in the park. Everyone sees it in the ranking and crews at once, and in the park within a
 * minute (the live server asks the game every minute); the player is told.
 */
export type RenameResult = { ok: true } | { ok: false; error: string };

const post = async (body: object): Promise<RenameResult> => {
  try {
    const res = await fetch("/api/admin/renames", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true };
    const answer = (await res.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, error: res.status === 401 ? "Tenés que entrar a /admin como moderador" : (answer?.error ?? "No se pudo") };
  } catch {
    return { ok: false, error: "No se pudo" };
  }
};

/** `was`: their name till now, for the list in /admin. */
export const renamePlayer = (tag: string, name: string, was?: string) => post({ tag, name, was });
/** Their own name back. */
export const restoreName = (tag: string) => post({ tag, off: true });
