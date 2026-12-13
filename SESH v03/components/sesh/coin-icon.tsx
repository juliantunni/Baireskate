/**
 * The game's coin: a flat yellow disc with an ink outline and a lighter highlight
 * toward 145° (up and to the left). Used everywhere a price or a balance shows.
 */
export function CoinIcon({ className }: { className?: string }) {
  // 145°: cos = -0.82, sin = 0.57 (y goes down in SVG), so the highlight sits up-left of the center.
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9.5" fill="var(--accent)" />
      <circle cx="8.6" cy="9.6" r="3.4" fill="#ffe680" />
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="var(--ink)" strokeWidth="2.6" />
    </svg>
  );
}
