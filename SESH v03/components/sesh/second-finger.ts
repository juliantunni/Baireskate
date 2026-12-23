import type { MouseEvent, PointerEvent } from "react";

/** The button a second finger went down on, and the last one pressed for it. */
let down: { id: number; button: HTMLButtonElement } | null = null;
let pressed: { button: HTMLButtonElement; at: number } | null = null;

/**
 * Buttons that answer with another finger already on the screen (a thumb on the stick). Browsers only make a
 * `click` out of a lone finger, so a second one's tap is turned into it here. Goes on any element round them.
 */
export const secondFinger = {
  onPointerDown(event: PointerEvent<HTMLElement>): void {
    // (alone, or a mouse: the browser's own click)
    if (event.pointerType !== "touch" || event.isPrimary) return;
    const button = (event.target as Element).closest("button");
    down = button ? { id: event.pointerId, button } : null;
  },
  onPointerUp(event: PointerEvent<HTMLElement>): void {
    if (!down || event.pointerId !== down.id) return;
    const { button } = down;
    down = null;
    const r = button.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) return;
    // (first the press, so the click it makes goes through below)
    button.click();
    pressed = { button, at: performance.now() };
  },
  onPointerCancel(event: PointerEvent<HTMLElement>): void {
    if (event.pointerId === down?.id) down = null;
  },
  /** A browser that does make its own click of it: not twice. */
  onClickCapture(event: MouseEvent<HTMLElement>): void {
    if (!event.nativeEvent.isTrusted || !pressed || performance.now() - pressed.at > 500) return;
    if (pressed.button.contains(event.target as Node)) event.stopPropagation();
    pressed = null;
  },
};
