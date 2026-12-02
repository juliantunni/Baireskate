const FLICKS: ReadonlyArray<readonly [string, string, string]> = [
  ["↓ ↑", "Ollie", "K"],
  ["↑ ↓", "Nollie", "I"],
  ["↓ ↖", "Kickflip", "J"],
  ["↓ ↗", "Heelflip", "L"],
  ["↓ ←", "Pop Shuvit", "U"],
  ["↓ ← ↑", "360 Flip", "O"],
  ["↓ → ↑", "Hardflip", "H"],
];

/** Flick-it gestures for the right stick, with the keyboard key for each. */
export function TrickTable() {
  return (
    <table className="w-full border-collapse text-left text-xs">
      <caption className="sr-only">Gestos del stick derecho y teclas equivalentes</caption>
      <thead>
        <tr className="font-display text-[8px] uppercase">
          <th scope="col" className="border-b-2 border-ink pb-1">
            Flick
          </th>
          <th scope="col" className="border-b-2 border-ink pb-1">
            Truco
          </th>
          <th scope="col" className="border-b-2 border-ink pb-1 text-right">
            Tecla
          </th>
        </tr>
      </thead>
      <tbody>
        {FLICKS.map(([gesture, trick, key]) => (
          <tr key={trick}>
            <td className="py-0.5 font-display text-[10px]">{gesture}</td>
            <td className="py-0.5">{trick}</td>
            <td className="py-0.5 text-right text-muted-foreground">{key}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
