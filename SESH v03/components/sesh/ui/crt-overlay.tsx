/** Purely decorative: a faint comic halftone at the screen edges; never intercepts input. */
export function CrtOverlay() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <div className="comic-vignette absolute inset-0 opacity-40" />
    </div>
  );
}
