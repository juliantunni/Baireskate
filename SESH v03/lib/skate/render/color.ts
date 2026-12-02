export type RGB = readonly [number, number, number];

export function hexToRgb(hex: string): RGB {
  const raw = hex.replace("#", "");
  const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
  const value = Number.parseInt(full, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function channel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** Multiplies each channel; < 1 darkens. */
export function shade(rgb: RGB, factor: number): RGB {
  return [channel(rgb[0] * factor), channel(rgb[1] * factor), channel(rgb[2] * factor)];
}

/** Mixes toward white by `amount` (0..1). */
export function lighten(rgb: RGB, amount: number): RGB {
  return [
    channel(rgb[0] + (255 - rgb[0]) * amount),
    channel(rgb[1] + (255 - rgb[1]) * amount),
    channel(rgb[2] + (255 - rgb[2]) * amount),
  ];
}

/** Snaps to the Game Boy Color's 5-bit-per-channel palette, replicating the high bits like the hardware. */
export function gbcColor(rgb: RGB): RGB {
  const snap = (c: number) => {
    const five = channel(c) >> 3;
    return (five << 3) | (five >> 2);
  };
  return [snap(rgb[0]), snap(rgb[1]), snap(rgb[2])];
}

export function rgbToNumber(rgb: RGB): number {
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

export function rgbToCss(rgb: RGB): string {
  return `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`;
}
