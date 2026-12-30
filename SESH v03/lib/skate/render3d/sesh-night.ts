import * as THREE from "three";
import { heightAt } from "../world";
import { noInk, toonMaterial } from "./toon";

/**
 * The SESH's night (Julián 30-dic): while the event is on, the park goes dark and stream-style spotlights (violet, blue, magenta)
 * light its spots; and from the sesh until the next dawn, a burning metal ring stands on the pyramid (x844 y267) and a few barrels
 * burn round the park. Riding through the ring sends you at the nitro's top speed with flames off your board (the engine does that:
 * `crossed`, `trail`).
 *
 * Cheap on phones: the stage's lights are as many as the night's lamps (which it hides); the barrels light the floor with a glow
 * drawn on it, not a light; every flame is a point of one shared particle pool.
 */

/** The ring: on the pyramid's flat top, facing its banks (you ride through it along x, up one bank and down the other). */
export const FIRE_RING = { x: 844, y: 267, r: 16 };
/** The rider's middle, above their feet: what has to go through the ring. */
const BODY_MID = 12;
/** The barrels: on flat ground at the park's edges, off the lines. */
export const FIRE_BARRELS: readonly (readonly [number, number])[] = [
  [190, 140],
  [460, 425],
  [1000, 435],
  [1150, 120],
  [1280, 380],
];
/** The spots the stage lights point at, with their colours. */
const STAGE: readonly { x: number; y: number; color: number }[] = [
  { x: 287, y: 232, color: 0x8a3cff },
  { x: 535, y: 160, color: 0x2f6bff },
  { x: 660, y: 192, color: 0xff2fb4 },
  { x: 843, y: 215, color: 0x8a3cff },
  { x: 1079, y: 254, color: 0x2f6bff },
  { x: 522, y: 303, color: 0xff2fb4 },
];
const LIGHT_H = 96;
const POOL = 640;

const glowTexture = (() => {
  let tex: THREE.Texture | null = null;
  return () => {
    if (tex) return tex;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,190,110,1)");
    grad.addColorStop(0.35, "rgba(255,120,40,0.55)");
    grad.addColorStop(1, "rgba(255,80,20,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
})();

/** Flames: one pool of points, each rising and cooling from yellow to red, then gone. */
class Flames {
  readonly points: THREE.Points;
  private pos = new Float32Array(POOL * 3);
  private vel = new Float32Array(POOL * 3);
  private age = new Float32Array(POOL).fill(1);
  private life = new Float32Array(POOL).fill(1);
  private size = new Float32Array(POOL);
  private heat = new Float32Array(POOL);
  private next = 0;
  private material: THREE.ShaderMaterial;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aHeat", new THREE.BufferAttribute(this.heat, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(700, 0, 280), 2000);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aHeat;
        uniform float uScale;
        varying float vHeat;
        void main() {
          vHeat = aHeat;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(1.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vHeat;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0 || vHeat <= 0.0) discard;
          vec3 hot = vec3(1.0, 0.9, 0.45);
          vec3 cool = vec3(0.95, 0.22, 0.02);
          vec3 col = mix(cool, hot, vHeat * vHeat);
          float a = smoothstep(1.0, 0.25, d) * min(1.0, vHeat * 1.8);
          gl_FragColor = vec4(col * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  setScale(px: number): void {
    this.material.uniforms.uScale!.value = px;
  }

  emit(x: number, h: number, y: number, vx: number, vh: number, vy: number, life: number, size: number): void {
    const i = this.next;
    this.next = (this.next + 1) % POOL;
    this.pos.set([x, h, y], i * 3);
    this.vel.set([vx, vh, vy], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
  }

  update(dt: number): void {
    for (let i = 0; i < POOL; i++) {
      if (this.age[i]! >= this.life[i]!) {
        this.heat[i] = 0;
        continue;
      }
      this.age[i]! += dt;
      const k = i * 3;
      this.pos[k]! += this.vel[k]! * dt;
      this.pos[k + 1]! += this.vel[k + 1]! * dt;
      this.pos[k + 2]! += this.vel[k + 2]! * dt;
      // (a flame narrows as it rises)
      this.vel[k]! *= 0.96;
      this.vel[k + 2]! *= 0.96;
      this.heat[i] = Math.max(0, 1 - this.age[i]! / this.life[i]!);
    }
    const geo = this.points.geometry;
    geo.attributes.position!.needsUpdate = true;
    geo.attributes.aSize!.needsUpdate = true;
    geo.attributes.aHeat!.needsUpdate = true;
  }
}

export interface SeshNight {
  group: THREE.Group;
  /** The event's stage (dark park, coloured spotlights). */
  stage(on: boolean): void;
  /** The ring and the barrels. */
  fire(on: boolean): void;
  readonly fireOn: boolean;
  tick(dt: number, t: number, pixelHeight: number): void;
  /** Did going from a to b pass through the ring (game coordinates: x, y on the floor, z up)? */
  crossed(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** Flames off the board, for a moment (where it is, and where it's going). */
  trail(x: number, y: number, z: number, dx: number, dy: number, dt: number): void;
}

export function buildSeshNight(): SeshNight {
  const group = new THREE.Group();
  group.name = "sesh-night";
  const flames = new Flames();
  // (no ink: flames and beams have no outline)
  group.add(noInk(flames.points));

  // The stage: a light over each spot and its beam, swinging slowly.
  const stageGroup = new THREE.Group();
  stageGroup.visible = false;
  const beams: { mesh: THREE.Mesh; light: THREE.PointLight; x: number; y: number; phase: number }[] = [];
  STAGE.forEach((spot, i) => {
    const floor = heightAt(spot.x, spot.y);
    const length = LIGHT_H - floor;
    const geo = new THREE.ConeGeometry(34, length, 20, 1, true);
    geo.translate(0, -length / 2, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(spot.color) } },
      vertexShader: /* glsl */ `
        varying float vUp;
        void main() {
          vUp = uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vUp;
        void main() {
          float a = 0.05 + 0.3 * vUp * vUp;
          gl_FragColor = vec4(uColor * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(spot.x, LIGHT_H, spot.y);
    mesh.renderOrder = 4;
    const light = new THREE.PointLight(spot.color, Math.PI * 0.45, 220, 0);
    light.position.set(spot.x, floor + 70, spot.y);
    // The lamp itself, up under the deck.
    const can = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 6, 10), toonMaterial(0x23232b));
    can.position.set(spot.x, LIGHT_H + 3, spot.y);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(4.4, 12), new THREE.MeshBasicMaterial({ color: spot.color }));
    lens.rotation.x = Math.PI / 2;
    lens.position.set(spot.x, LIGHT_H - 0.1, spot.y);
    stageGroup.add(noInk(mesh), light, can, lens);
    beams.push({ mesh, light, x: spot.x, y: spot.y, phase: i * 1.7 });
  });
  group.add(stageGroup);

  // The ring: rusty metal on two legs, a warm light at its heart.
  const fireGroup = new THREE.Group();
  fireGroup.visible = false;
  const ringFloor = heightAt(FIRE_RING.x, FIRE_RING.y);
  const ringCenter = ringFloor + FIRE_RING.r + 3;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(FIRE_RING.r, 1.5, 10, 48), toonMaterial(0x3a2e2a));
  ring.position.set(FIRE_RING.x, ringCenter, FIRE_RING.y);
  ring.rotation.y = Math.PI / 2;
  // (red-hot all round its outside)
  const ember = new THREE.Mesh(new THREE.TorusGeometry(FIRE_RING.r + 1.1, 0.55, 6, 48), new THREE.MeshBasicMaterial({ color: 0xff7a1e }));
  ember.position.copy(ring.position);
  ember.rotation.y = Math.PI / 2;
  fireGroup.add(ring, ember);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, FIRE_RING.r + 5, 6), toonMaterial(0x3a302b));
    leg.position.set(FIRE_RING.x, ringFloor + (FIRE_RING.r + 5) / 2, FIRE_RING.y + side * (FIRE_RING.r + 0.5));
    const foot = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 3), toonMaterial(0x3a302b));
    foot.position.set(FIRE_RING.x, ringFloor + 0.5, leg.position.z);
    fireGroup.add(leg, foot);
  }
  const ringLight = new THREE.PointLight(0xff8a3a, Math.PI * 0.9, 220, 0);
  ringLight.position.set(FIRE_RING.x, ringCenter + 6, FIRE_RING.y);
  fireGroup.add(ringLight);

  // The barrels: rusty, burning, with a warm glow drawn on the floor round them.
  const rust = toonMaterial(0x8a4626);
  const band = toonMaterial(0x5e2e19);
  const coals = new THREE.MeshBasicMaterial({ color: 0xff6a14 });
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.75 });
  const glows: THREE.Mesh[] = [];
  for (const [x, y] of FIRE_BARRELS) {
    const floor = heightAt(x, y);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 13, 14, 1, true), rust);
    body.position.set(x, floor + 6.5, y);
    (body.material as THREE.MeshToonMaterial).side = THREE.DoubleSide;
    const top = new THREE.Mesh(new THREE.CircleGeometry(4.2, 14), coals);
    top.rotation.x = -Math.PI / 2;
    top.position.set(x, floor + 11.5, y);
    for (const h of [3, 10]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.35, 4, 16), band);
      rib.rotation.x = Math.PI / 2;
      rib.position.set(x, floor + h, y);
      fireGroup.add(rib);
    }
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(x, floor + 0.25, y);
    glow.renderOrder = 3;
    glows.push(glow);
    fireGroup.add(body, top, noInk(glow));
  }
  group.add(fireGroup);

  let stageOn = false;
  let fireOn = false;
  let spawnRing = 0;
  let spawnBarrel = 0;
  let spawnTrail = 0;

  return {
    group,
    stage(on) {
      stageOn = on;
      stageGroup.visible = on;
    },
    fire(on) {
      fireOn = on;
      fireGroup.visible = on;
    },
    get fireOn() {
      return fireOn;
    },
    tick(dt, t, pixelHeight) {
      flames.setScale(pixelHeight * 0.9);
      if (stageOn) {
        for (const b of beams) {
          b.mesh.rotation.z = Math.sin(t * 0.45 + b.phase) * 0.22;
          b.mesh.rotation.x = Math.cos(t * 0.37 + b.phase) * 0.16;
          b.light.intensity = Math.PI * (0.42 + 0.08 * Math.sin(t * 1.3 + b.phase));
        }
      }
      if (fireOn) {
        ringLight.intensity = Math.PI * (0.85 + 0.12 * Math.sin(t * 17) + 0.08 * Math.sin(t * 7.3));
        const flicker = 0.68 + 0.08 * Math.sin(t * 13) + 0.05 * Math.sin(t * 5.1);
        glowMat.opacity = flicker;
        // Flames all round the ring, and up out of each barrel.
        spawnRing += dt * 160;
        while (spawnRing >= 1) {
          spawnRing -= 1;
          const a = Math.random() * Math.PI * 2;
          const r = FIRE_RING.r + (Math.random() - 0.5) * 1.6;
          flames.emit(FIRE_RING.x + (Math.random() - 0.5) * 2, ringCenter + Math.sin(a) * r, FIRE_RING.y + Math.cos(a) * r, (Math.random() - 0.5) * 3, 16 + Math.random() * 14, (Math.random() - 0.5) * 4, 0.35 + Math.random() * 0.35, 2.6 + Math.random() * 2.4);
        }
        spawnBarrel += dt * 22 * FIRE_BARRELS.length;
        while (spawnBarrel >= 1) {
          spawnBarrel -= 1;
          const [x, y] = FIRE_BARRELS[Math.floor(Math.random() * FIRE_BARRELS.length)]!;
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * 3.2;
          flames.emit(x + Math.cos(a) * r, heightAt(x, y) + 12, y + Math.sin(a) * r, (Math.random() - 0.5) * 3, 12 + Math.random() * 12, (Math.random() - 0.5) * 3, 0.5 + Math.random() * 0.5, 3 + Math.random() * 2.6);
        }
      }
      flames.update(dt);
    },
    crossed(ax, ay, az, bx, by, bz) {
      if (!fireOn) return false;
      const da = ax - FIRE_RING.x;
      const db = bx - FIRE_RING.x;
      if (da === db || Math.sign(da) === Math.sign(db) || Math.abs(da - db) > 40) return false;
      const k = da / (da - db);
      const y = ay + (by - ay) * k;
      const z = az + (bz - az) * k + BODY_MID;
      return Math.hypot(y - FIRE_RING.y, z - ringCenter) < FIRE_RING.r - 1;
    },
    trail(x, y, z, dx, dy, dt) {
      spawnTrail += dt * 120;
      while (spawnTrail >= 1) {
        spawnTrail -= 1;
        const side = (Math.random() - 0.5) * 6;
        flames.emit(x - dx * 3 - dy * side, z + 1 + Math.random() * 2, y - dy * 3 + dx * side, -dx * 14 + (Math.random() - 0.5) * 4, 6 + Math.random() * 8, -dy * 14 + (Math.random() - 0.5) * 4, 0.3 + Math.random() * 0.3, 2.2 + Math.random() * 1.8);
      }
    },
  };
}
