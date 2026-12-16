/**
 * The race course round the park: rings in order (park x, y; `high` ones are
 * up in the air, you ollie through them). The first is the start / finish
 * line by the entrance. Same list as the game's lib/comp/course.ts (its check
 * script compares them): the server only uses it to tell a real pass from a
 * made-up one.
 */
export const RACE_RINGS = [
  { x: 1248, y: 160, high: false },
  { x: 1188, y: 35, high: false },
  { x: 1065, y: 108, high: false },
  { x: 1077, y: 375, high: false },
  { x: 1046, y: 459, high: true },
  { x: 857, y: 500, high: false },
  { x: 713, y: 441, high: false },
  { x: 531, y: 457, high: false },
  { x: 402, y: 506, high: false },
  { x: 264, y: 454, high: false },
  { x: 184, y: 360, high: false },
  { x: 102, y: 244, high: false },
  { x: 159, y: 113, high: false },
  { x: 312, y: 49, high: false },
  { x: 485, y: 49, high: false },
  { x: 627, y: 56, high: false },
  { x: 771, y: 95, high: false },
  { x: 843, y: 126, high: true },
  { x: 928, y: 153, high: false },
  { x: 1029, y: 178, high: false },
  { x: 1179, y: 199, high: false },
];
export const RACE_LAPS = 2;

/**
 * Where racers line up: all behind the start line (the course runs through it
 * from the last ring to the first), two rows of four across it, each facing
 * the first ring (heading in radians).
 */
const LINE = RACE_RINGS[0];
const FROM = RACE_RINGS[RACE_RINGS.length - 1];
const TO = RACE_RINGS[1];
const along = (() => {
  const dx = TO.x - FROM.x;
  const dy = TO.y - FROM.y;
  const len = Math.hypot(dx, dy);
  return { x: dx / len, y: dy / len };
})();
const across = { x: -along.y, y: along.x };
export const RACE_GRID = [
  [22, -12],
  [22, 12],
  [22, -34],
  [22, 34],
  [44, -12],
  [44, 12],
  [44, -34],
  [44, 34],
]
  .map(([back, side]) => ({ x: Math.round(LINE.x - along.x * back + across.x * side), y: Math.round(LINE.y - along.y * back + across.y * side) }))
  .map((p) => ({ ...p, heading: Math.atan2(TO.y - p.y, TO.x - p.x) }));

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
