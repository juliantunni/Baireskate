/**
 * The race course round the park: rings in order (park x, y; `high` ones are
 * up in the air, you ollie through them). The first is the start / finish
 * line by the entrance. Same list as the game's lib/comp/course.ts (its check
 * script compares them): the server only uses it to tell a real pass from a
 * made-up one.
 */
export const RACE_RINGS = [
  { x: 1280, y: 225, high: false },
  { x: 1242, y: 118, high: false },
  { x: 1180, y: 40, high: false },
  { x: 1080, y: 38, high: true },
  { x: 990, y: 29, high: false },
  { x: 850, y: 27, high: false },
  { x: 705, y: 36, high: false },
  { x: 565, y: 52, high: true },
  { x: 420, y: 62, high: false },
  { x: 255, y: 72, high: false },
  { x: 150, y: 124, high: false },
  { x: 75, y: 200, high: false },
  { x: 140, y: 300, high: false },
  { x: 275, y: 455, high: false },
  { x: 385, y: 516, high: false },
  { x: 520, y: 516, high: true },
  { x: 720, y: 505, high: false },
  { x: 920, y: 497, high: true },
  { x: 1090, y: 452, high: false },
  { x: 1160, y: 410, high: false },
  { x: 1205, y: 300, high: false },
];
export const RACE_LAPS = 2;

/** Where racers line up, behind the start line, each facing the first ring (heading in radians). */
export const RACE_GRID = [
  { x: 1293, y: 200 },
  { x: 1293, y: 250 },
  { x: 1293, y: 225 },
  { x: 1293, y: 175 },
  { x: 1293, y: 275 },
  { x: 1308, y: 190 },
  { x: 1308, y: 260 },
  { x: 1308, y: 225 },
].map((p) => ({ ...p, heading: Math.atan2(RACE_RINGS[1].y - p.y, RACE_RINGS[1].x - p.x) }));

/** Mancha zombi: where the zombie starts (the entrance) and where everyone else does (open deck all round). */
export const ZOMBIE_START = { x: 1262, y: 225, heading: Math.PI };
export const HUMAN_STARTS = [
  { x: 720, y: 505, heading: 0 },
  { x: 420, y: 62, heading: Math.PI },
  { x: 1180, y: 40, heading: Math.PI },
  { x: 140, y: 300, heading: -Math.PI / 2 },
  { x: 990, y: 29, heading: Math.PI },
  { x: 275, y: 455, heading: 0 },
  { x: 1090, y: 452, heading: Math.PI },
  { x: 705, y: 36, heading: 0 },
];
