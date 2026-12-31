import * as THREE from "three";
import { OUTFIT_BY_ID, type OutfitItem } from "../../outfit/catalog";
import type { Outfit } from "../../outfit/types";
import type { CharacterId } from "../prefs";
import { PELVIS, type SkaterRig } from "./skater3d";
import { toonMaterial } from "./toon";
import { dressWrapped, type WrapData } from "./outfit-wrap";

/**
 * Clothes on the riders, built like the riders themselves: a few simple toon shapes in flat colours
 * (no model files, no textures), sitting just over the body so the ink lines draw their edges.
 *
 * The four riders share the same frame (legs, arms, where the head sits: skater3d.ts `frame`), so
 * trousers, sleeves and shoes fit all of them as they are; only the torso and the skull differ, and
 * FIT has those per rider. Ears, antennae and the cockroach's wing cases come through on purpose.
 */

export interface Fit {
  /** The torso's ball: radius, height and scale (as built in skater3d.ts); x, z: off the middle. */
  torso: { r: number; y: number; x?: number; z?: number; s: [number, number, number] };
  /** The pelvis the legs hang from (the trousers' seat): skater3d PELVIS unless given. */
  pelvis?: { y: number; z: number; r: number; s: [number, number, number] };
  /** The skull, in the head group's own coordinates (the head looks along +x). */
  skull: { r: number; x: number; y: number; sy: number };
  /** Leg and arm radius. */
  leg: number;
  arm: number;
  /** A model rider (custom-rider.ts): the limbs' and the skull's clothes go in its measured frames. */
  framed?: boolean;
}

const FIT: Partial<Record<CharacterId, Fit>> = {
  ardilla: { torso: { r: 2.35, y: 4.6, s: [1, 1.12, 0.92] }, skull: { r: 3, x: 0, y: 0, sy: 0.94 }, leg: 0.75, arm: 0.5 },
  rata: { torso: { r: 2.25, y: 4.6, s: [1, 1.12, 0.92] }, skull: { r: 2.6, x: 0, y: 0.15, sy: 0.92 }, leg: 0.7, arm: 0.45 },
  gato: { torso: { r: 2.3, y: 4.6, s: [1, 1.12, 0.92] }, skull: { r: 2.85, x: 0, y: 0.25, sy: 0.9 }, leg: 0.7, arm: 0.45 },
  cucaracha: { torso: { r: 2.3, y: 5, s: [1, 1.45, 0.9] }, skull: { r: 2.4, x: -0.35, y: 0.6, sy: 0.82 }, leg: 0.7, arm: 0.45 },
};

/** What applyOutfit put on a rig (and what it hid), so the next call can take it off. */
interface Worn {
  added: THREE.Object3D[];
  hidden: THREE.Object3D[];
}

const materials = new Map<number, THREE.Material>();
function mat(color: number): THREE.Material {
  let m = materials.get(color);
  if (!m) {
    m = toonMaterial(color, { side: THREE.DoubleSide });
    materials.set(color, m);
  }
  return m;
}

function mesh(geometry: THREE.BufferGeometry, color: number): THREE.Mesh {
  const m = new THREE.Mesh(geometry, mat(color));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A band of a ball, from polar angle a to b (0 = top, 1 = bottom, as fractions of pi). */
function band(r: number, a: number, b: number, color: number): THREE.Mesh {
  return mesh(new THREE.SphereGeometry(r, 24, 14, 0, Math.PI * 2, Math.PI * a, Math.PI * (b - a)), color);
}

/** A tube hanging down a limb (its group pivots at the joint, the limb runs down -y). */
function sleeve(top: number, bottom: number, rTop: number, rBottom: number, color: number): THREE.Mesh {
  const m = mesh(new THREE.CylinderGeometry(rTop, rBottom, top - bottom, 16, 1, true), color);
  m.position.y = (top + bottom) / 2;
  return m;
}

/** A closing ring (cuffs, hems, the beanie's fold). */
function ring(y: number, r: number, h: number, color: number): THREE.Mesh {
  const m = mesh(new THREE.CylinderGeometry(r, r, h, 16, 1, false), color);
  m.position.y = y;
  return m;
}

/**
 * How far each layer stands off the torso (times its radius): trousers close to the body, the top well
 * outside them and reaching down past their waist, so the top always covers the trousers' top edge
 * and the two never fight for the same depth.
 */
const LAYER = { bottom: 1.05, top: 1.17 } as const;

function torsoPiece(fit: Fit, scale: number, a: number, b: number, color: number): THREE.Mesh {
  const { r, y, s } = fit.torso;
  const m = band(r * scale, a, b, color);
  m.position.set(fit.torso.x ?? 0, y, fit.torso.z ?? 0);
  m.scale.set(...s);
  return m;
}

/** A rolled edge round the torso where a piece ends (a collar, a hem, a waistband), so it reads as cloth over the body. */
function rim(fit: Fit, scale: number, at: number, tube: number, color: number): THREE.Mesh {
  const { r, y, s } = fit.torso;
  const R = r * scale * Math.sin(Math.PI * at);
  const m = mesh(new THREE.TorusGeometry(R, tube, 8, 28), color);
  m.rotation.x = Math.PI / 2;
  m.position.set(fit.torso.x ?? 0, y + r * scale * Math.cos(Math.PI * at) * s[1], fit.torso.z ?? 0);
  m.scale.set(s[0], s[2], 1);
  return m;
}

function headwear(item: OutfitItem, fit: Fit): THREE.Group {
  const g = new THREE.Group();
  const { r, x, y, sy } = fit.skull;
  g.position.set(x, y, 0);
  g.scale.set(1, sy, 1);
  // A little back on the head, as worn.
  g.rotation.z = 0.12;
  if (item.style === "cap" || item.style === "cap-back") {
    g.add(band(r * 1.06, 0, 0.38, item.color));
    // The visor: half a flat disc from the crown's rim, over the eyes (or over the neck, turned back).
    const visor = new THREE.Group();
    const brim = mesh(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.22, 24, 1, false, 0, Math.PI), item.accent);
    brim.position.x = r * 0.42;
    brim.scale.x = 1.05;
    visor.add(brim);
    visor.position.y = r * 0.38;
    visor.rotation.z = -0.14;
    if (item.style === "cap-back") visor.rotation.set(0, Math.PI, -0.1);
    g.add(visor);
    g.add(ring(r * 1.02, r * 0.12, r * 0.08, item.accent));
  } else if (item.style === "beanie") {
    g.add(band(r * 1.08, 0, 0.5, item.color));
    // The turned-up fold.
    const fold = ring(r * 0.08, r * 1.12, r * 0.36, item.accent);
    g.add(fold);
  } else if (item.style === "headphones") {
    // The band over the top of the head, ear to ear, and a cup on each side (the head looks along +x).
    g.rotation.z = 0;
    const arc = mesh(new THREE.TorusGeometry(r * 1.1, 0.24, 8, 24, Math.PI), item.color);
    arc.rotation.y = Math.PI / 2;
    arc.position.set(-r * 0.05, r * 0.05, 0);
    g.add(arc);
    for (const side of [-1, 1]) {
      const cup = mesh(new THREE.CylinderGeometry(r * 0.4, r * 0.4, 0.6, 18), item.color);
      cup.rotation.x = Math.PI / 2;
      cup.position.set(-r * 0.05, 0, side * r * 1.06);
      g.add(cup);
      const pad = mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, 0.2, 18), item.accent);
      pad.rotation.x = Math.PI / 2;
      pad.position.set(-r * 0.05, 0, side * (r * 1.06 + 0.38));
      g.add(pad);
    }
  } else if (item.style === "santa") {
    g.add(band(r * 1.08, 0, 0.5, item.color));
    g.add(ring(r * 0.08, r * 1.16, r * 0.36, item.accent));
    const peak = mesh(new THREE.ConeGeometry(r * 0.7, r * 1.1, 16), item.color);
    peak.position.y = r * 1.3;
    g.add(peak);
    const pom = mesh(new THREE.SphereGeometry(r * 0.22, 12, 10), item.accent);
    pom.position.y = r * 1.85;
    g.add(pom);
  } else if (item.style === "crown") {
    const crown = mesh(new THREE.CylinderGeometry(r * 0.6, r * 0.52, r * 0.36, 20, 1, true), item.color);
    crown.position.y = r * 1.02;
    g.add(crown);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const point = mesh(new THREE.ConeGeometry(r * 0.17, r * 0.4, 4), item.color);
      point.position.set(Math.cos(a) * r * 0.58, r * 1.36, Math.sin(a) * r * 0.58);
      const stone = mesh(new THREE.IcosahedronGeometry(r * 0.09, 0), item.accent);
      stone.position.set(Math.cos(a) * r * 0.6, r * 1.03, Math.sin(a) * r * 0.6);
      g.add(point, stone);
    }
  } else if (item.style === "bucket") {
    g.add(band(r * 1.06, 0, 0.44, item.color));
    // The brim all round, sloping down.
    const brim = mesh(new THREE.CylinderGeometry(r * 1.0, r * 1.5, r * 0.26, 24, 1, true), item.accent);
    brim.position.y = r * 0.24;
    g.add(brim);
  }
  return g;
}

function top(item: OutfitItem, fit: Fit, rig: SkaterRig, add: (parent: THREE.Object3D, o: THREE.Object3D) => void): void {
  if (item.style === "puffer") return puffer(item, fit, rig, add);
  const sleeves = item.style === "tee" ? "short" : item.style === "tank" ? null : "long";
  // Loose over the body, a collar at the neck and a hem that stands off it.
  const neck = item.style === "tank" ? 0.26 : 0.18;
  add(rig.body, torsoPiece(fit, LAYER.top, neck, 0.76, item.color));
  add(rig.body, rim(fit, LAYER.top, neck, 0.2, item.accent === item.color ? item.color : item.accent));
  add(rig.body, rim(fit, LAYER.top + 0.01, 0.76, 0.2, item.color));
  if (sleeves) {
    for (const arm of [rig.frontArm, rig.backArm]) {
      const a = fit.arm;
      if (sleeves === "short") {
        add(arm, sleeve(0.35, -0.8, a + 0.36, a + 0.42, item.color));
        add(arm, ring(-0.8, a + 0.44, 0.16, item.color));
      }
      else {
        add(arm, sleeve(0.35, -1.75, a + 0.3, a + 0.18, item.color));
        add(arm, ring(-1.75, a + 0.2, 0.32, item.accent));
      }
    }
  }
  if (item.style === "hoodie") {
    // The hood down on the back of the neck, and its two strings.
    const { r, y } = fit.torso;
    const hood = mesh(new THREE.TorusGeometry(r * 0.55, r * 0.26, 10, 20), item.color);
    hood.position.set(-r * 0.35, y + r * fit.torso.s[1] * 0.82, 0);
    hood.rotation.set(0, Math.PI / 2, 0.5);
    add(rig.body, hood);
    for (const side of [-1, 1]) {
      const string = mesh(new THREE.CapsuleGeometry(0.09, 1.1, 2, 6), item.accent);
      string.position.set(r * 0.55, y + r * 0.55, r * 0.75 + side * 0.4);
      add(rig.body, string);
    }
  }
}

/** The puffer jacket: fat, in quilted rings round the body and the arms, a high collar, the zip down the front. */
function puffer(item: OutfitItem, fit: Fit, rig: SkaterRig, add: (parent: THREE.Object3D, o: THREE.Object3D) => void): void {
  const L = LAYER.top + 0.1;
  add(rig.body, torsoPiece(fit, L, 0.16, 0.78, item.color));
  // The quilting: a ring every so often, a touch proud of it.
  for (const at of [0.34, 0.48, 0.62]) add(rig.body, rim(fit, L + 0.01, at, 0.22, item.color));
  add(rig.body, rim(fit, L, 0.16, 0.42, item.color));
  add(rig.body, rim(fit, L + 0.02, 0.78, 0.26, item.accent));
  const { r, y, s } = fit.torso;
  const zip = mesh(new THREE.BoxGeometry(0.16, r * s[1] * 1.15, 0.12), item.accent);
  zip.position.set(0, y - r * s[1] * 0.12, r * L * s[2] + 0.02);
  add(rig.body, zip);
  for (const arm of [rig.frontArm, rig.backArm]) {
    const a = fit.arm;
    add(arm, sleeve(0.35, -1.7, a + 0.55, a + 0.42, item.color));
    for (const y of [-0.3, -0.95]) add(arm, ring(y, a + 0.6, 0.22, item.color));
    add(arm, ring(-1.72, a + 0.3, 0.3, item.accent));
  }
}

function bottoms(item: OutfitItem, fit: Fit, rig: SkaterRig, add: (parent: THREE.Object3D, o: THREE.Object3D) => void, tucked: boolean): void {
  // One piece round the hips: the seat over the pelvis the legs come out of, up to the waist.
  add(rig.body, torsoPiece(fit, LAYER.bottom, 0.62, 1, item.color));
  const pelvis = fit.pelvis ?? PELVIS;
  const seat = mesh(new THREE.SphereGeometry(pelvis.r * 1.1, 24, 14), item.color);
  seat.position.set(fit.torso.x ?? 0, pelvis.y, pelvis.z);
  seat.scale.set(...pelvis.s);
  add(rig.body, seat);
  // A thin waistband, only when nothing's worn over it (a top hides it).
  if (!tucked) add(rig.body, rim(fit, LAYER.bottom + 0.005, 0.62, 0.1, item.accent));
  const l = fit.leg;
  for (const leg of [rig.frontLeg, rig.backLeg]) {
    if (item.style === "baggy") add(leg, sleeve(0.7, -1.95, l + 0.3, l + 0.55, item.color));
    else if (item.style === "cargo") {
      add(leg, sleeve(0.7, -1.9, l + 0.28, l + 0.38, item.color));
      // Side pockets.
      const pocket = mesh(new THREE.BoxGeometry(0.9, 0.8, 0.35), item.accent);
      pocket.position.set(0, -0.75, l + 0.42);
      add(leg, pocket);
    } else if (item.style === "shorts") add(leg, sleeve(0.7, -0.75, l + 0.3, l + 0.42, item.color));
    else if (item.style === "track") {
      // Track pants: slim, gathered at the ankle, a stripe down the outside of each leg.
      add(leg, sleeve(0.7, -1.75, l + 0.26, l + 0.16, item.color));
      add(leg, ring(-1.8, l + 0.2, 0.3, item.color));
      const out = (leg.userData.side as number | undefined) ?? (Math.sign(leg.position.x) || 1);
      const stripe = mesh(new THREE.BoxGeometry(0.22, 2.4, 0.16), item.accent);
      stripe.position.set(out * (l + 0.22), -0.5, 0);
      stripe.rotation.z = out * 0.04;
      add(leg, stripe);
    }
    else {
      // Jogger: slim, gathered at the ankle.
      add(leg, sleeve(0.7, -1.75, l + 0.24, l + 0.14, item.color));
      add(leg, ring(-1.8, l + 0.18, 0.3, item.accent));
    }
  }
}

function shoes(item: OutfitItem, fit: Fit, rig: SkaterRig, add: (parent: THREE.Object3D, o: THREE.Object3D) => void, hide: (o: THREE.Object3D) => void): void {
  const chunky = item.style === "chunky";
  for (const leg of [rig.frontLeg, rig.backLeg]) {
    // The bare foot (the leg's second piece) goes under the shoe.
    const foot = fit.framed ? null : leg.children[1];
    if (foot) hide(foot);
    const r = 0.95;
    const upper = mesh(new THREE.SphereGeometry(r, 16, 12), item.color);
    upper.position.set(0.35, chunky ? -2.35 : -2.48, 0.3);
    upper.scale.set(1.5, 0.62, 1.12);
    add(leg, upper);
    const sole = mesh(new THREE.SphereGeometry(r, 16, 8), item.accent === item.color ? 0xf4f2ec : item.accent);
    sole.position.set(0.35, chunky ? -2.72 : -2.7, 0.3);
    sole.scale.set(1.58, chunky ? 0.36 : 0.24, 1.18);
    add(leg, sole);
    if (item.style === "hightop") add(leg, sleeve(-1.6, -2.4, fit.leg + 0.24, fit.leg + 0.34, item.color));
    if (item.style === "slipon") {
      // The checked band round the sides.
      const stripe = mesh(new THREE.SphereGeometry(r, 16, 4, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.12), item.accent);
      stripe.position.copy(upper.position);
      stripe.scale.copy(upper.scale).multiplyScalar(1.02);
      add(leg, stripe);
    }
  }
}

/** Whose shape a piece is shown on in pictures: the cockroach (the guests') wears nothing, so a cat's. */
export const wearerFor = (kind: CharacterId): CharacterId => (kind === "cucaracha" ? "gato_negro" : kind);

/**
 * Dresses a rider: takes off whatever was on and puts on `outfit` (unknown ids are skipped).
 * Call it as often as the outfit changes: the player's rider, the others' and the shop's preview.
 */
export function applyOutfit(rig: SkaterRig, kind: CharacterId, outfit: Outfit, tryOn = false): void {
  // The cockroach (the guests') wears nothing, but for trying it on in the shop.
  if (kind === "cucaracha" && !tryOn) outfit = {};
  const worn = (rig.root.userData.outfit as Worn | undefined) ?? { added: [], hidden: [] };
  for (const o of worn.added) {
    o.removeFromParent();
    o.traverse((child) => {
      if (child instanceof THREE.Mesh && !child.userData.keepGeometry) child.geometry.dispose();
    });
  }
  for (const o of worn.hidden) o.visible = true;
  const next: Worn = { added: [], hidden: [] };
  const add = (parent: THREE.Object3D, o: THREE.Object3D) => {
    parent.add(o);
    next.added.push(o);
  };
  const hide = (o: THREE.Object3D) => {
    o.visible = false;
    next.hidden.push(o);
  };
  const fit = (rig.root.userData.fit as Fit | undefined) ?? FIT[kind] ?? FIT.ardilla!;
  // A model rider's limbs and head: the frames measured on it (custom-rider fitClothes).
  const frames = rig.root.userData.fitFrames as Partial<Record<"frontLeg" | "backLeg" | "frontArm" | "backArm" | "head", THREE.Group>> | undefined;
  const own = rig;
  if (frames) rig = { ...rig, ...frames };
  const get = (id: string | undefined) => (id ? OUTFIT_BY_ID.get(id) : undefined);
  // A model rider (the cats): clothes moulded on its own shape (outfit-wrap.ts).
  const wrap = rig.root.userData.wrap as WrapData | undefined;
  if (wrap) {
    dressWrapped(own, wrap, outfit, add, kind);
    rig.root.userData.outfit = next;
    return;
  }
  const hat = get(outfit.gorra);
  if (hat?.category === "gorra") add(rig.head, headwear(hat, fit));
  const shirt = get(outfit.remera);
  if (shirt?.category === "remera") top(shirt, fit, rig, add);
  const pants = get(outfit.pantalon);
  if (pants?.category === "pantalon") bottoms(pants, fit, rig, add, shirt?.category === "remera");
  const kicks = get(outfit.zapas);
  if (kicks?.category === "zapas") shoes(kicks, fit, rig, add, hide);
  rig.root.userData.outfit = next;
}
