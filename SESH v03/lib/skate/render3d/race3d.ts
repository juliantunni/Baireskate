import * as THREE from "three";
import { RACE_PASSES, RACE_RINGS, RING_R, ringCentre, ringFacing, ringOfPass } from "../../comp/course";
import { terrainAt } from "../world";
import { noInk } from "./toon";

/**
 * The race on screen (Carrera): the course as a faint track painted on the
 * floor (down into the bowls too: it follows the floor, never the columns or ledges), the start / finish line, and the ring you're going for (the next one
 * after it fainter, to see where the course turns). Shown only while you race.
 */

/** Narrow, so it stays on the floor round the columns instead of running up them. */
const TRACK_W = 8;
const TRACK_COLOR = 0xf8b800;
const RING_COLOR = 0xf8b800;
const HIGH_COLOR = 0xe83c3c;
/** Lift off the floor, so the track doesn't flicker with it. */
const TRACK_LIFT = 0.35;

/** Points along a closed Catmull-Rom curve through the rings, every few units. */
function courseCurve(step = 4): { x: number; y: number }[] {
  const n = RACE_RINGS.length;
  const P = (i: number) => RACE_RINGS[((i % n) + n) % n]!;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    const steps = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / step));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return out;
}

function buildTrack(): THREE.Mesh {
  const pts = courseCurve();
  const pos: number[] = [];
  const index: number[] = [];
  const n = pts.length;
  pts.forEach((p, i) => {
    const a = pts[(i - 1 + n) % n]!;
    const b = pts[(i + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    for (const side of [-1, 1]) {
      const x = p.x + nx * side * (TRACK_W / 2);
      const y = p.y + ny * side * (TRACK_W / 2);
      pos.push(x, terrainAt(x, y) + TRACK_LIFT, y);
    }
    const j = i * 2;
    const k = ((i + 1) % n) * 2;
    index.push(j, k, j + 1, j + 1, k, k + 1);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  const mat = new THREE.MeshBasicMaterial({ color: TRACK_COLOR, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  return mesh;
}

/** A chequered strip across the course at the start / finish line. */
function buildLine(): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
    ctx.fillStyle = (x + y) % 2 ? "#181820" : "#f8f8f0";
    ctx.fillRect(x * 4, y * 4, 4, 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  const ring = RACE_RINGS[0]!;
  const f = ringFacing(0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(RING_R * 2.4, 6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false }));
  mesh.rotation.order = "YXZ";
  mesh.rotation.y = Math.atan2(f.x, f.y);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(ring.x, terrainAt(ring.x, ring.y) + TRACK_LIFT + 0.05, ring.y);
  mesh.renderOrder = 3;
  return mesh;
}

function ringMesh(): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({ color: RING_COLOR, transparent: true, opacity: 1 });
  return new THREE.Mesh(new THREE.TorusGeometry(RING_R, 1.5, 10, 40), mat);
}

export interface RaceView {
  /** Show the course (you're in a race). */
  on: boolean;
  /** The pass you're going for (null: done, or not racing yet). */
  pass: number | null;
}

export function buildRace(scene: THREE.Scene): { update(view: RaceView, elapsed: number): void } {
  const group = new THREE.Group();
  group.visible = false;
  group.add(noInk(buildTrack()));
  group.add(noInk(buildLine()));
  const next = ringMesh();
  const after = ringMesh();
  (after.material as THREE.MeshBasicMaterial).opacity = 0.3;
  group.add(noInk(next), noInk(after));
  scene.add(group);

  const place = (mesh: THREE.Mesh, pass: number) => {
    const ring = ringOfPass(pass);
    const i = RACE_RINGS.indexOf(ring);
    const f = ringFacing(i);
    mesh.position.set(ring.x, terrainAt(ring.x, ring.y) + ringCentre(ring), ring.y);
    mesh.rotation.set(0, Math.atan2(f.x, f.y), 0);
    (mesh.material as THREE.MeshBasicMaterial).color.setHex(ring.high ? HIGH_COLOR : RING_COLOR);
    mesh.visible = true;
  };

  return {
    update(view, elapsed) {
      group.visible = view.on;
      if (!view.on) return;
      if (view.pass === null) {
        next.visible = false;
        after.visible = false;
        return;
      }
      place(next, view.pass);
      // A slow pulse on the one to go for.
      next.scale.setScalar(1 + Math.sin(elapsed * 5) * 0.04);
      if (view.pass + 1 < RACE_PASSES) place(after, view.pass + 1);
      else after.visible = false;
    },
  };
}
