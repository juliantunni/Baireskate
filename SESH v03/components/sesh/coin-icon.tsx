import { useId } from "react";

/**
 * The game's coin: a yellow disc with an ink outline and a bevel, a lighter crescent
 * along the upper-left edge (the light comes from 145°). Used everywhere a price or a balance shows.
 */
export function CoinIcon({ className }: { className?: string }) {
  const face = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={face}>
          <circle cx="12" cy="12" r="9.5" />
        </clipPath>
      </defs>
      {/* The lit rim, then the face pushed toward -35° (down-right) so only a crescent of it shows. */}
      <circle cx="12" cy="12" r="9.5" fill="#ffe680" />
      <circle cx="13.4" cy="13.3" r="7.6" fill="var(--accent)" clipPath={`url(#${face})`} />
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="var(--ink)" strokeWidth="2.6" />
    </svg>
  );
}
