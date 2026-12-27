/** World units are texels: one tile is 16 wide, like the Ragnarena arena. */
export const TILE = 16;
export const PARK_COLS = 56;
export const PARK_ROWS = 44;
export const PARK_W = PARK_COLS * TILE;
export const PARK_H = PARK_ROWS * TILE;
/** Lawn and trees painted around the plaza so the tilted camera never sees the void. */
export const MARGIN_TILES = 20;

export const SESSION_SECONDS = 180;
export const SKATER_NAME = "nesk";

/**
 * Riding feel, tuned in the skate 2.5 prototype: pushing gives speed only up
 * to a cruising cap, letting go of the stick coasts and slowly stops, and
 * carving never adds speed. Only gravity (ramps) can take you past the cap.
 */
export const PHYS = {
  /**
   * Pulls you along slopes and transitions: kept strong so riding down a
   * bowl wall or a bank feels heavy and pumps speed, like Skate 3.
   */
  gravity: 590,
  /**
   * In the air gravity is lighter: airs float longer (more time for tricks
   * and a feeling of control) while launches are scaled down to keep the
   * heights in check.
   */
  airGravity: 165,
  /** Riding a full pipe or cradle: the most it can be and still let a fast line (about top speed) loop the tube. */
  shellGravity: 130,
  /** Share of a ramp, lip or transition's throw that becomes vertical speed (ramp airs lower, much longer). */
  launchScale: 0.56,
  /** Speed kept when landing flat; landing on a down-slope also turns part of the fall into speed. */
  landKeep: 0.96,
  /** Up a wall ride the climb tops out here (before the wall takes its share). */
  wallRideMaxClimb: 170,
  /** One kick (button above the left stick): a single tap rolls you off slowly... */
  kickGain: 27.5,
  /** ...and kicks in quick succession (within kickCadence) build speed fast. */
  kickGainFast: 43,
  kickCadence: 0.55,
  /** Each kick's speed is added over this long (also the kick animation). */
  kickSeconds: 0.28,
  /** Kicking can't take you past this; ramps and transitions can. */
  pushTopSpeed: 98,
  /** "Modo chill" (pause menu): the top speed (and the tube's) times this (no nitro either). */
  chillSpeed: 0.85,
  /** "Modo chill": the push top speed times this, and each push's strength times this. */
  chillPush: 0.85,
  chillKick: 1,
  /** Absolute speed cap, so the mouse stays controllable. */
  maxSpeed: 115,
  /** Top speed in the tube and the cradle (gravity takes you there): kept as before the lower speeds of 25-dic, so the tube can still be looped. */
  shellTopSpeed: 148,
  /** Nitro (races): seconds it lasts, how fast it can take you and how hard it pushes; after it, the extra speed fades over nitroFade s. */
  nitroSeconds: 3,
  // (40% less of a push than it used to be: 215 and 220)
  nitroTopSpeed: 162,
  nitroAccel: 132,
  nitroFade: 1.2,
  /** Combo nitro (engine3d): each trick added to a combo this much faster (up to maxSpeed); landing it a
   * last boost, all the way to comboTopSpeed only for a combo of comboFull points or more. */
  comboTrickBoost: 0.3,
  comboTopSpeed: 154,
  comboFull: 180_000,
  /** On nitro (any), hitting a wall square on at least this fast is a fall. */
  nitroBailImpact: 90,
  /** How much a manual scrubs speed, times the usual rolling friction (0 = it doesn't slow you). */
  manualFriction: 0,
  /** Smooth floor tiles: speed holds a good while and bleeds off gently. */
  rollFriction: 10,
  /** Riding down a quarter pipe or bowl wall pulls harder than a flat ramp (pumping). */
  transitionPump: 1.4,
  /** Going up a ramp or a bowl wall, gravity holds you back only this much: you climb out with less speed. */
  uphillEase: 0.54,
  /** Most vertical speed a lip can throw you up with. */
  maxLaunch: 95,
  grassFriction: 210,
  /** Quadratic drag so very fast lines bleed speed. */
  drag: 0.0011,
  /** Left stick held all the way down: foot brake when slow, powerslide when fast. */
  footBrakeDecel: 190,
  powerslideDecel: 290,
  /** Above this speed the brake is a powerslide. */
  powerslideMinSpeed: 85,
  /** Turn rate (rad/s) standing still vs at cruising speed. */
  turnRateSlow: 5.2,
  turnRateFast: 2.5,
  /** Share of the velocity that follows the board when it turns; the rest is scrubbed by the wheels. */
  carveKeep: 0.96,
  /** How fast the wheels kill sideways sliding. */
  grip: 11,
  /** In-air spin rate when steering: a 540 fits in a good quarter-pipe air. */
  spinRate: 8,
  /** Ollie a bit lower than before (1.4 m) but hanging about a second. */
  ollieSpeed: 81,
  nollieSpeed: 70,
  /** Height you can roll up without popping (bricks, low curbs). */
  step: 3,
  /** Impact speed into a wall that knocks you off the board. */
  bailImpact: 165,
  /** Falling faster than this hurts. */
  bailFall: 230,
  /** Landing with the board this far off the direction of travel is a bail (radians). */
  bailLandAngle: (55 * Math.PI) / 180,
  bailSeconds: 1.35,
  /** Down this long, a tap (or W, or the pad's push) gets you up at once, pushing off... */
  bailGetUp: 0.6,
  /** ...also one made this much before it. */
  bailGetUpEarly: 0.2,

  /** A flip flicked this close to landing (s) has no time to turn: it's kept and pops as you land. */
  landBufferFlip: 0.2,
  /** The same for an ollie or a nollie (they only pop off the ground). */
  landBufferPop: 0.15,
  /** Just rolled off an edge (s): a trick still pops as if you were on it. */
  coyote: 0.1,
  /** A landing this straight (radians off the way you're going) is a clean one... */
  cleanAngle: (14 * Math.PI) / 180,
  /** ...and past this, one you barely saved. */
  sketchyAngle: (35 * Math.PI) / 180,

  grindSnap: 6.5,
  grindFriction: 14,
  slideFriction: 24,
  grindMinSpeed: 5,
  /** Grind vs slide: board within this of the line is a grind, past slideAngle it slides (radians). */
  grindAngle: (32 * Math.PI) / 180,
  slideAngle: (58 * Math.PI) / 180,
  /** Balance drift that grows the longer you hold the grind. */
  balanceDrift: 1.25,
  balanceGrowth: 0.32,
  balanceControl: 3.4,
  /** Stalls use the same balance, growing harder faster: ~3 s hands-off, ~5 s correcting, ~8 s correcting well. */
  stallBalanceGrowth: 0.7,
  regrindCooldown: 0.3,
  /** The right stick must be pressed at most this long before touching the obstacle to lock in. */
  grindPressWindow: 0.35,

  /** Manuals: same unstable pendulum as grinds, a little calmer. */
  manualDrift: 1.35,
  manualGrowth: 0.22,
  /** Each manual already in the combo makes the next one start this much shakier (added to manualDrift). */
  manualFatigue: 0.5,
  manualControl: 3.0,
};
