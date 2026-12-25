/**
 * The panel with what there is to do (the day's challenges, your missions): open or put away in the HUD's
 * target button. It comes up by itself once a visit, as you get into the park.
 */
let open = false;
let greeted = false;
let quietUntil = Infinity;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** After putting it away, this long before any other notice comes up (ms). */
const QUIET_MS = 10_000;

export const goalsPanel = {
  isOpen: (): boolean => open,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Whether it still has to come up by itself this visit. */
  pending: (): boolean => !greeted,
  /** Its turn went by (nothing left to do today, or you came for something else). */
  skip(): void {
    if (greeted) return;
    greeted = true;
    goalsPanel.rest();
  },
  open(): void {
    greeted = true;
    if (open) return;
    open = true;
    emit();
  },
  close(): void {
    if (!open) return;
    open = false;
    goalsPanel.rest();
  },
  /** Starts the pause before the other notices. */
  rest(): void {
    quietUntil = Date.now() + QUIET_MS;
    clearTimeout(timer);
    timer = setTimeout(emit, QUIET_MS + 20);
    emit();
  },
  /** The other notices of the park (the present, the week's news) can come up now: one thing at a time. */
  clear: (): boolean => !open && Date.now() >= quietUntil,
};
