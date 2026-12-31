"use client";

import { L } from "@/lib/i18n";
import { CalendarPlus } from "lucide-react";
import { track } from "@/lib/metrics";
import { addSeshToCalendar } from "@/lib/sesh-calendar";
import { nextSesh } from "@/lib/weekly";
import { cn } from "@/lib/utils";
import { PixelButton } from "./ui/pixel";

/**
 * The next meet-up into the player's calendar (nothing while one's going on, or without any). `from`: where it
 * was pressed, for the metric. `named`: says which one it is (where nothing else does).
 */
export function AgendaButton({ from, named = false, className }: { from: "cartel" | "novedad"; named?: boolean; className?: string }) {
  const when = nextSesh();
  if (!when || when === "ahora") return null;
  return (
    <PixelButton
      tone="paper"
      className={cn(className)}
      onClick={(e) => {
        // (in the park the space bar is the ollie, not this button again)
        e.currentTarget.blur();
        track("sesh_agenda", { from });
        addSeshToCalendar();
      }}
    >
      <CalendarPlus className="size-5 shrink-0" aria-hidden="true" />
      {named ? L(`Agendar sesh: ${when}`, `Add sesh to calendar: ${when}`) : L("Agendarla", "Add to calendar")}
    </PixelButton>
  );
}
