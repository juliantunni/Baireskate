import { quests } from "./tracker";

/**
 * The panel with what there is to do (the day's challenges, your missions): open or put away in the HUD's
 * target button. It comes up by itself once a visit, as you get into the park.
 */
let open = false;
let greeted = false;
let waiting = false;
let quietUntil = Infinity;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** After putting it away, this long before any other notice comes up (ms). */
const QUIET_MS = 10_000;
/** On the first mission, the other notices leave it alone this long (ms). */
const FIRST_QUIET_MS = 90_000;

const quiet = (ms: number) => {
  quietUntil = Date.now() + ms;
  clearTimeout(timer);
  timer = setTimeout(emit, ms + 20);
  emit();
};

export const goalsPanel = {
  isOpen: (): boolean => open,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Whether it still has to come up by itself this visit. */
  pending: (): boolean => !greeted,
  /** About to come up by itself: anything else holds on a moment. */
  coming: (): boolean => !greeted && !waiting,
  /** Someone new: it comes up after the first mission, not over it. */
  postponed: (): boolean => waiting,
  postpone(): void {
    if (greeted || waiting) return;
    waiting = true;
    quiet(FIRST_QUIET_MS);
  },
  /** Its turn went by (nothing left to do today, or you came for something else). */
  skip(): void {
    if (greeted) return;
    greeted = true;
    goalsPanel.rest();
  },
  /** Looked at during the tutorial, with the challenges still locked, it comes up again once it's over. */
  open(): void {
    greeted ||= quests.tutorialOver();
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
    quiet(QUIET_MS);
  },
  /** Something else is said over the park ("Misión cumplida"): the other notices wait for it, whatever was left to wait. */
  hold(ms: number): void {
    if (Date.now() + ms > quietUntil) quiet(ms);
  },
  /** The other notices of the park (the present, the week's news) can come up now: one thing at a time. */
  clear: (): boolean => !open && Date.now() >= quietUntil,
};
