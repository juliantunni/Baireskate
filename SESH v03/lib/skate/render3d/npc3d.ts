import * as THREE from "three";
import { buildSkater, poseSkater } from "./skater3d";
import { toonMaterial } from "./toon";

/**
 * Christian, the instructor at the entrance: a person in the riders' toon style,
 * at their size. Leather jacket worn open over his bare, hairy chest, black leather captain's cap, straight black hair down to the
 * shoulders, a heavy black unibrow and two dot eyes under it. He faces +x.
 */

const SKIN = 0xf2cdb0;
const LEATHER = 0x2f2420;
const LEATHER_LIGHT = 0x4a3a32;
const JEANS = 0x3c4a66;
const BOOTS = 0x1c1614;
const BLACK = 0x141418;
/** The cap's leather: a hair lighter than his hair, so its shape reads. */
const CAP = 0x1f1f24;

const mat = (color: number) => toonMaterial(color);

function ball(r: number, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

function capsule(r: number, length: number, color: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, length, 4, 10), mat(color));
  m.position.set(x, y, z);
  return m;
}

export interface NpcRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  /** Their own idle motion (smoke, a bobbing head…), every frame. */
  tick?: (time: number) => void;
}

export function buildProfe(): NpcRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Legs in jeans, boots.
  for (const side of [-1, 1]) {
    body.add(capsule(0.72, 2.6, JEANS, 0, 2.2, side * 0.95));
    body.add(ball(0.85, BOOTS, 0.35, 0.45, side * 0.95, 1.5, 0.55, 1));
  }
  // The leather jacket: a rounded torso, wide open with nothing under it, its collar up.
  body.add(ball(2.3, LEATHER, 0, 5.6, 0, 0.85, 1.15, 1));
  // His bare chest in the opening…
  const CHEST = { x: 1.5, y: 5.9, r: 1.2, sx: 0.55, sy: 1.35, sz: 0.78 };
  body.add(ball(CHEST.r, SKIN, CHEST.x, CHEST.y, 0, CHEST.sx, CHEST.sy, CHEST.sz));
  // …and black hair on it: tufts across the pecs and a line down the belly, sitting on the skin.
  const onChest = (y: number, z: number): number => {
    const ny = (y - CHEST.y) / (CHEST.r * CHEST.sy);
    const nz = z / (CHEST.r * CHEST.sz);
    return CHEST.x + CHEST.r * CHEST.sx * Math.sqrt(Math.max(0, 1 - ny * ny - nz * nz));
  };
  const tufts: ReadonlyArray<readonly [number, number, number]> = [
    // y, z, size
    [6.75, 0, 0.3], [6.65, -0.32, 0.26], [6.65, 0.32, 0.26], [6.85, -0.55, 0.2], [6.85, 0.55, 0.2],
    [6.4, -0.18, 0.24], [6.4, 0.18, 0.24], [6.45, -0.48, 0.2], [6.45, 0.48, 0.2], [6.15, 0, 0.24],
    [5.85, 0.06, 0.2], [5.55, -0.04, 0.19], [5.25, 0.04, 0.18], [4.95, 0, 0.16],
  ];
  for (const [y, z, r] of tufts) body.add(ball(r, BLACK, onChest(y, z) - r * 0.35, y, z, 0.45, 1, 1.15));
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.2, 0.7), mat(LEATHER_LIGHT));
    lapel.position.set(1.75, 6.3, side * 1.0);
    lapel.rotation.x = side * 0.35;
    body.add(lapel);
  }
  body.add(ball(1.1, LEATHER, 0, 7.9, 0, 1, 0.45, 1.25));
  // Arms in the jacket's sleeves, hands at his sides (one in a pocket, the other relaxed).
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0, 7.2, side * 2.05);
    arm.add(capsule(0.55, 2.6, LEATHER, 0, -1.7, 0));
    if (side > 0) arm.add(ball(0.5, SKIN, 0.1, -3.45, 0));
    arm.rotation.x = side * -0.12;
    arms.push(arm);
    body.add(arm);
  }

  // The head: round, the face looking along +x.
  const head = new THREE.Group();
  head.position.set(0.1, 9.9, 0);
  head.add(ball(2.2, SKIN, 0, 0, 0, 1, 1.08, 0.95));
  // Straight black hair to the shoulders: a cap over the back and sides, hanging down behind the ears.
  head.add(ball(2.32, BLACK, -0.35, 0.35, 0, 0.98, 1.02, 1.02));
  for (const side of [-1, 1]) {
    const hang = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.4, 0.7), mat(BLACK));
    hang.position.set(-0.55, -1.45, side * 1.75);
    hang.rotation.x = side * 0.06;
    head.add(hang);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.6, 3.6), mat(BLACK));
  back.position.set(-1.65, -1.3, 0);
  head.add(back);
  // The face in front of the hair: skin again where the hair would cover it.
  head.add(ball(1.95, SKIN, 0.55, -0.2, 0, 0.9, 1.05, 0.95));
  // Black sideburns down each cheek, from the hair in front of the ears to about the mouth.
  for (const side of [-1, 1]) head.add(ball(0.5, BLACK, 1.05, -0.45, side * 1.62, 0.75, 1.7, 0.45));
  // A black leather captain's cap (cadet style): a straight band round the head, a flat top a
  // little wider and tipped forward, a strap at the bottom, and a short curved brim over the brow.
  const cap = new THREE.Group();
  cap.position.set(-0.15, 1.5, 0);
  cap.rotation.z = -0.08;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.42, 2.36, 1.1, 24), mat(CAP));
  band.scale.z = 0.95;
  cap.add(band);
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 0.24, 24), mat(BLACK));
  strap.position.y = -0.4;
  strap.scale.z = 0.96;
  cap.add(strap);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(2.62, 2.42, 0.85, 24), mat(CAP));
  crown.position.set(0.1, 0.95, 0);
  crown.rotation.z = -0.06;
  crown.scale.z = 0.95;
  cap.add(crown);
  // The brim: half a thin disc out the front (+x), tipped down.
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.14, 20, 1, false, 0, Math.PI), mat(BLACK));
  brim.position.set(1.95, -0.42, 0);
  brim.scale.set(1, 1, 1.35);
  brim.rotation.z = -0.28;
  cap.add(brim);
  head.add(cap);
  // The unibrow: one heavy black bar right across the forehead…
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 2.3), mat(BLACK));
  brow.position.set(2.2, 0.5, 0);
  head.add(brow);
  // …and under it two dot eyes.
  for (const side of [-1, 1]) head.add(ball(0.22, BLACK, 2.3, -0.1, side * 0.62));
  // A small nose.
  head.add(ball(0.32, 0xd9a07c, 2.45, -0.6, 0, 1, 0.9, 0.8));
  body.add(head);

  root.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return { root, body, head };
}

/** Idle: breathing, and his head and body turning toward the player when they're near. */
export function animateProfe(rig: NpcRig, time: number, look: number, lookAmount: number): void {
  rig.body.scale.y = 1 + Math.sin(time * 1.6) * 0.012;
  rig.head.rotation.y = look * lookAmount;
  rig.head.rotation.z = Math.sin(time * 0.7) * 0.04;
}

const INK = 0x1c1a22;

function finishNpc(root: THREE.Group): void {
  root.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
}

/**
 * The rat at the back: the riders' rat, standing, in a purple beanie and baggy
 * black pants. Faces +x.
 */
export function buildRataNpc(): NpcRig {
  const PURPLE = 0x6b3fa0;
  const PURPLE_DARK = 0x4e2c78;
  const PANTS = 0x1b1b21;
  const rig = buildSkater("rata");
  // Standing, nothing under the feet, legs side by side.
  poseSkater(rig, { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 }, 0, 1);
  rig.frontLeg.position.set(1.05, 2.9, 0.2);
  rig.backLeg.position.set(-1.05, 2.9, 0.2);
  rig.frontArm.rotation.z = 0.35;
  rig.backArm.rotation.z = -0.35;
  // Looking where the chest faces.
  rig.head.rotation.y = -Math.PI / 2 + 0.25;
  // Baggy pants: wide legs hanging over the feet, and the seat.
  for (const leg of [rig.frontLeg, rig.backLeg]) {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 2.5, 12), mat(PANTS));
    cuff.position.y = -1.15;
    leg.add(cuff);
  }
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.25, 1.7, 16), mat(PANTS));
  seat.position.set(0, 2.85, 0.1);
  seat.scale.z = 0.9;
  rig.body.add(seat);
  // The beanie: a dome over the top of the head, a rolled band and a pompom.
  const beanie = new THREE.Group();
  beanie.position.set(-0.2, 0.75, 0);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.6, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(PURPLE));
  dome.scale.y = 1.15;
  beanie.add(dome);
  const roll = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.42, 8, 24), mat(PURPLE_DARK));
  roll.rotation.x = Math.PI / 2;
  beanie.add(roll);
  beanie.add(ball(0.6, PURPLE_DARK, 0, 3.05, 0));
  rig.head.add(beanie);
  // The whole rat turned to look along +x (the rig's chest faces +z).
  const root = new THREE.Group();
  const turn = new THREE.Group();
  turn.rotation.y = Math.PI / 2;
  turn.add(rig.root);
  root.add(turn);
  finishNpc(root);
  return {
    root,
    body: rig.body,
    head: rig.head,
    tick: (t) => {
      rig.tail.rotation.x = 0.15 + Math.sin(t * 2.4) * 0.12;
    },
  };
}

/**
 * The fly: standing up like a person, big red eyes, see-through wings, and a
 * cigarette in one hand, smoking. Faces +x.
 */
export function buildMoscaNpc(): NpcRig {
  const SHELL = 0x2c3442;
  const SHELL_LIGHT = 0x46536a;
  const EYE = 0xc8262e;
  const root = new THREE.Group();
  // Hovering a hand off the floor, at the rat's size.
  const hover = new THREE.Group();
  hover.scale.setScalar(FLY_SCALE);
  root.add(hover);
  const body = new THREE.Group();
  hover.add(body);
  // Two thin legs, dangling, and little feet.
  for (const side of [-1, 1]) {
    body.add(capsule(0.28, 2.4, INK, 0, 1.6, side * 0.75));
    body.add(ball(0.42, INK, 0.25, 0.25, side * 0.75, 1.5, 0.5, 1));
  }
  // Abdomen (striped) and thorax.
  body.add(ball(1.9, SHELL, -0.2, 4.4, 0, 0.95, 1.15, 0.95));
  for (const y of [3.7, 4.5, 5.2]) {
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(1.72 - Math.abs(y - 4.4) * 0.5, 0.16, 6, 20), mat(SHELL_LIGHT));
    stripe.rotation.x = Math.PI / 2;
    stripe.position.set(-0.2, y, 0);
    body.add(stripe);
  }
  body.add(ball(1.55, SHELL_LIGHT, 0, 6.6, 0, 1, 0.95, 1));
  // Arms: one down, one up at the mouth with the cigarette.
  const down = new THREE.Group();
  down.position.set(0.2, 6.9, -1.35);
  down.add(capsule(0.22, 2.2, INK, 0, -1.3, 0));
  down.rotation.x = 0.25;
  body.add(down);
  const smoker = new THREE.Group();
  smoker.position.set(0.3, 6.9, 1.35);
  smoker.rotation.set(-0.35, 0, 1.75);
  smoker.add(capsule(0.22, 2.1, INK, 0, -1.25, 0));
  body.add(smoker);
  // The head: round, two huge red eyes, a short trunk.
  const head = new THREE.Group();
  head.position.set(0.2, 8.6, 0);
  head.add(ball(1.45, SHELL, 0, 0, 0));
  for (const side of [-1, 1]) {
    head.add(ball(1.05, EYE, 0.75, 0.35, side * 0.95, 0.9, 1.05, 0.9));
    head.add(ball(0.28, 0xffffff, 1.5, 0.75, side * 0.85));
  }
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 0.9, 8), mat(INK));
  trunk.rotation.z = Math.PI / 2 - 0.4;
  trunk.position.set(1.35, -0.75, 0);
  head.add(trunk);
  // The cigarette, in the corner of the mouth: white, a filter, a glowing tip.
  const cig = new THREE.Group();
  cig.position.set(1.5, -0.55, 0.45);
  cig.rotation.set(0.5, 0, -0.2);
  const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.3, 8), mat(0xf4f2ec));
  paper.rotation.z = Math.PI / 2;
  paper.position.x = 0.65;
  cig.add(paper);
  // (all white, with a glowing red tip)
  const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.35, 8), mat(0xe6e3dc));
  filter.rotation.z = Math.PI / 2;
  filter.position.x = 0.1;
  cig.add(filter);
  const ember = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.16, 8), new THREE.MeshBasicMaterial({ color: 0xe8261e }));
  ember.rotation.z = Math.PI / 2;
  ember.position.x = 1.37;
  cig.add(ember);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0xff5a2a, transparent: true, opacity: 0.55, depthWrite: false }));
  glow.scale.setScalar(0.55);
  glow.position.x = 1.45;
  cig.add(glow);
  head.add(cig);
  body.add(head);
  // Wings: two thin see-through leaves on the back.
  const wingMat = new THREE.MeshBasicMaterial({ color: 0xdfe9ff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  const wings: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), wingMat);
    w.scale.set(2.4, 0.12, 1.1);
    w.position.set(-1.9, 6.8, side * 1.1);
    w.rotation.set(side * 0.5, 0, -0.9);
    body.add(w);
    wings.push(w);
  }
  // Smoke: soft round puffs (sprites) leaving the tip, swelling, drifting and fading, one after another.
  const PUFFS = 7;
  const puffs = Array.from({ length: PUFFS }, () => {
    const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0xe9e9ee, transparent: true, opacity: 0, depthWrite: false }));
    root.add(p);
    return p;
  });
  const tipAt = new THREE.Vector3();
  finishNpc(root);
  for (const p of [...puffs, glow]) p.castShadow = false;
  return {
    root,
    body,
    head,
    tick: (t) => {
      // Floating: a slow bob, and a buzz in the wings.
      hover.position.y = FLY_LIFT + Math.sin(t * 2.2) * 0.45;
      hover.rotation.z = Math.sin(t * 1.3) * 0.04;
      for (const w of wings) w.rotation.y = Math.sin(t * 55) * 0.35;
      (glow.material as THREE.SpriteMaterial).opacity = 0.4 + Math.sin(t * 3) * 0.2;
      root.updateMatrixWorld();
      ember.getWorldPosition(tipAt);
      root.worldToLocal(tipAt);
      puffs.forEach((p, i) => {
        const k = (t * 0.32 + i / PUFFS) % 1;
        // Up and a little back, curling side to side as it goes.
        p.position.set(tipAt.x + k * 1.2 + Math.sin(k * 5 + i * 1.7) * 0.5 * k, tipAt.y + 0.2 + k * 4.5, tipAt.z + Math.cos(k * 4 + i) * 0.6 * k);
        p.scale.setScalar(0.35 + k * 2.4);
        (p.material as THREE.SpriteMaterial).opacity = 0.55 * Math.min(1, k * 6) * (1 - k) ** 1.4;
        (p.material as THREE.SpriteMaterial).rotation = i + k * 1.5;
      });
    },
  };
}

/** How big the fly is (the rat's size), and how high it hovers off the floor. */
const FLY_SCALE = 1.2;
const FLY_LIFT = 2.4;

/** A soft round dot (white middle fading out), for smoke and glows. */
let dot: THREE.Texture | null = null;
function softDot(): THREE.Texture {
  if (dot) return dot;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  dot = new THREE.CanvasTexture(c);
  return dot;
}

/** The pigeon: grey, a shiny green and purple neck, orange eyes and feet; it bobs its head. Faces +x. */
export function buildPalomaNpc(): NpcRig {
  const GREY = 0x8d939e;
  const GREY_DARK = 0x5f6570;
  const NECK_GREEN = 0x3f8f6a;
  const NECK_PURPLE = 0x7a4f9a;
  const FEET = 0xe0705a;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  for (const side of [-1, 1]) {
    body.add(capsule(0.16, 1.1, FEET, 0, 0.75, side * 0.6));
    body.add(ball(0.35, FEET, 0.3, 0.12, side * 0.6, 1.6, 0.35, 1.1));
  }
  // A plump body, tipped a little nose-up, and the tail behind.
  body.add(ball(2.2, GREY, 0, 3.1, 0, 1.25, 0.95, 0.9));
  body.add(ball(1.5, GREY_DARK, -0.6, 3.6, 0, 1.1, 0.55, 1.05));
  const tail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.25, 1.6), mat(GREY_DARK));
  tail.position.set(-3, 2.7, 0);
  tail.rotation.z = 0.25;
  body.add(tail);
  // Wings folded on the sides, with dark bars.
  for (const side of [-1, 1]) {
    body.add(ball(1.4, GREY, -0.4, 3.3, side * 1.45, 1.5, 0.7, 0.3));
    for (const k of [0, 1]) body.add(ball(0.5, GREY_DARK, -0.6 - k * 0.9, 3.1, side * 1.7, 1.4, 0.18, 0.2));
  }
  // The head on a shiny neck.
  const head = new THREE.Group();
  head.position.set(1.7, 5.1, 0);
  head.add(ball(1.15, NECK_GREEN, -0.5, -0.95, 0, 0.95, 1.05, 0.95));
  head.add(ball(1.0, NECK_PURPLE, -0.55, -1.3, 0, 1.05, 0.7, 1.05));
  head.add(ball(1.0, GREY, 0, 0, 0));
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.0, 8), mat(0x3a3a40));
  beak.rotation.z = -Math.PI / 2;
  beak.position.set(1.25, -0.15, 0);
  head.add(beak);
  head.add(ball(0.22, 0xf0ece4, 0.85, 0.05, 0, 1.2, 0.8, 1.4));
  for (const side of [-1, 1]) {
    head.add(ball(0.3, 0xf08a1c, 0.55, 0.3, side * 0.72));
    head.add(ball(0.13, INK, 0.72, 0.32, side * 0.84));
  }
  body.add(head);
  finishNpc(root);
  return {
    root,
    body,
    head,
    tick: (t) => {
      // The pigeon's bob: head forward and back, now and then a peck.
      head.position.x = 1.7 + Math.max(0, Math.sin(t * 5)) * 0.5;
      head.rotation.z = Math.sin(t * 0.6) > 0.92 ? -0.6 : 0;
    },
  };
}

/** Idle for any of them: breathing, their own motion, the head toward the player when they're near. */
export function animateNpc(rig: NpcRig, time: number, look: number): void {
  rig.body.scale.y = 1 + Math.sin(time * 1.6) * 0.012;
  rig.tick?.(time);
  void look;
}
