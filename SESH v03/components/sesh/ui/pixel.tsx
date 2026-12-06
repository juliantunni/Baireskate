import { cn } from "@/lib/utils";

/** Comic panel: paper inside a heavy ink outline, rounded corners and a hard offset shadow. */
export function GbcPanel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[5px_5px_0_0_var(--ink)]",
        className,
      )}
      {...props}
    />
  );
}

export function PanelTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return <h2 className={cn("font-display text-base uppercase leading-tight tracking-wide", className)} {...props} />;
}

type ButtonTone = "primary" | "paper" | "accent";

const TONES: Record<ButtonTone, string> = {
  primary: "bg-primary text-primary-foreground",
  paper: "bg-card text-card-foreground",
  accent: "bg-accent text-accent-foreground",
};

export function PixelButton({
  tone = "primary",
  className,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & { tone?: ButtonTone }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg border-[3px] border-ink px-4 py-3 font-display text-[14px] uppercase leading-none shadow-[3px_4px_0_0_var(--ink)] transition-transform",
        "enabled:hover:-translate-y-0.5 enabled:active:translate-x-[3px] enabled:active:translate-y-1 enabled:active:shadow-none",
        "focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim",
        "disabled:cursor-not-allowed disabled:opacity-50",
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}

/** Gen 2's solid triangle menu cursor. Decorative: selection state is conveyed by aria attributes. */
export function MenuCursor({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-0 border-y-[6px] border-l-[8px] border-y-transparent border-l-ink", className)}
    />
  );
}

export function hpTone(ratio: number): string {
  if (ratio > 0.5) return "bg-accent";
  if (ratio > 0.2) return "bg-hp-warn";
  return "bg-primary";
}

/** Gold/Silver battle bar: an "HP:" tag on a thin ink rail with a flat fill. */
export function StatBar({
  label,
  value,
  max,
  tone,
  showNumbers = true,
  className,
}: {
  label: string;
  value: number;
  max: number;
  tone: string;
  showNumbers?: boolean;
  className?: string;
}) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-center">
        <span className="rounded-l-sm bg-ink px-1 py-0.5 font-display text-[11px] leading-none text-hp-warn">{label}:</span>
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={Math.round(value)}
          className="h-3 flex-1 rounded-r-sm border-2 border-l-0 border-ink bg-secondary"
        >
          <div className={cn("h-full", tone)} style={{ width: `${ratio * 100}%` }} />
        </div>
      </div>
      {showNumbers ? (
        <span className="self-end font-display text-[13px] leading-none tabular-nums">
          {Math.round(value)}/{max}
        </span>
      ) : null}
    </div>
  );
}
