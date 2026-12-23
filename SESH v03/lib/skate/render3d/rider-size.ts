/**
 * The riders' size against the park (you, the others and the boards): ?escala=N on the address
 * (0.3 to 1.5, ?chicos = 0.7), kept on this device. Only how they're drawn: physics and NPCs as built.
 */
/** Riders at 0.6 of their built size (Julián, 22-dic), so the park feels bigger. */
export const RIDER_SIZE_DEFAULT = 0.6;
export const RIDER_SIZE = (() => {
  if (typeof window === "undefined") return 1;
  try {
    const q = new URLSearchParams(window.location.search);
    const asked = q.has("chicos") ? 0.7 : q.has("escala") ? Number(q.get("escala")) : NaN;
    if (Number.isFinite(asked) && asked >= 0.3 && asked <= 1.5) {
      if (asked === RIDER_SIZE_DEFAULT) localStorage.removeItem("sesh-escala");
      else localStorage.setItem("sesh-escala", String(asked));
      return asked;
    }
    const kept = Number(localStorage.getItem("sesh-escala"));
    return Number.isFinite(kept) && kept >= 0.3 && kept <= 1.5 ? kept : RIDER_SIZE_DEFAULT;
  } catch {
    return RIDER_SIZE_DEFAULT;
  }
})();
