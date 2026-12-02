/** Purely decorative screen effect layered over everything; never intercepts input. */
export function CrtOverlay() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <div className="crt-flicker absolute inset-0" />
      <div className="crt-roll absolute inset-x-0 top-0" />
      <div className="crt-scanlines absolute inset-0" />
      <div className="crt-vignette absolute inset-0" />
    </div>
  );
}
