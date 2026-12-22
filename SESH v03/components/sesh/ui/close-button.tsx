import { cn } from "@/lib/utils";

/** The one way to close anything: pink, ink outline, a white cross. Its touch area is 44 px, bigger than it looks. */
export function CloseButton({ label = "Cerrar", className, ...props }: Omit<React.ComponentProps<"button">, "children" | "type"> & { label?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-lg border-[3px] border-black bg-[#ff0b6d] text-white active:scale-95",
        "after:absolute after:-inset-[7px] after:content-[''] focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim",
        className,
      )}
      {...props}
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="square" aria-hidden="true">
        <path d="M6 6 L18 18 M18 6 L6 18" />
      </svg>
    </button>
  );
}
