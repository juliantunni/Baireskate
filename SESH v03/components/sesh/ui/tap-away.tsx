"use client";

/**
 * Behind a menu the player opened: a tap anywhere outside it closes it (and goes no further: the
 * gesture zone or the game don't take it as a push or a trick). Put it right before the menu, which
 * needs `relative` to sit over it.
 */
export function TapAway({ onClose }: { onClose: () => void }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-auto fixed inset-0"
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    />
  );
}
