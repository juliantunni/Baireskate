import * as THREE from "three";
import { NO_INK_LAYER } from "./toon";

/**
 * The comic book hit where a fall lands: two white jagged marks (golpe.svg), one on each
 * side of the rider and opening toward them. It is a sprite facing the camera, drawn over everything
 * and left out of the ink outlines. It pops in, shakes a moment and fades. The harder the fall, the
 * bigger it is.
 */

/** golpe.svg (Julián's assets, served from public/fx): one mark, an arch opening downward. */
const GOLPE_URL = "/fx/golpe.svg";
const GOLPE_ASPECT = 125.28 / 44.64;

const POP_S = 0.09;
const HOLD_S = 0.12;
const FADE_S = 0.2;

let texture: THREE.CanvasTexture | null = null;

/** Both marks on one square, drawn once the SVG has loaded: each turned to open toward the middle, leaning out a little at the top. */
function golpeTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const img = new Image();
  img.onload = () => {
    const g = c.getContext("2d")!;
    const w = size * 0.42;
    const h = w / GOLPE_ASPECT;
    for (const side of [-1, 1]) {
      g.save();
      g.translate(size / 2 + side * size * 0.33, size * 0.5);
      // (the arch opens downward: a quarter turn opens it toward the middle, a bit less leans it out)
      g.rotate(side * (Math.PI / 2 - 0.3));
      g.shadowColor = "rgba(0,0,0,0.35)";
      g.shadowBlur = 6;
      g.drawImage(img, -w / 2, -h / 2, w, h);
      g.restore();
    }
    t.needsUpdate = true;
  };
  img.src = GOLPE_URL;
  return t;
}

interface Burst {
  sprite: THREE.Sprite;
  age: number;
  size: number;
  /** Where it is from the rider (it goes along with them as they slide). */
  offset: THREE.Vector3;
}

export class ComicImpacts {
  private bursts: Burst[] = [];

  constructor(private readonly scene: THREE.Scene) {
    texture ??= golpeTexture();
  }

  /** A hit at `at` (three), `strength` 0..1, by the rider at `rider` (it follows them: update). */
  spawn(at: THREE.Vector3, strength: number, rider: THREE.Vector3): void {
    texture ??= golpeTexture();
    const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
    mat.rotation = (Math.random() - 0.5) * 0.25;
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 999;
    sprite.layers.set(NO_INK_LAYER);
    sprite.position.copy(at).add(new THREE.Vector3(0, 4, 0));
    sprite.scale.setScalar(0.01);
    this.scene.add(sprite);
    this.bursts.push({ sprite, age: 0, size: 22 + 10 * strength, offset: sprite.position.clone().sub(rider) });
  }

  /** `rider`: where the rider is now (the hits go along with them). */
  update(dt: number, rider?: THREE.Vector3): void {
    for (const b of this.bursts) {
      b.age += dt;
      if (rider) b.sprite.position.copy(rider).add(b.offset);
      const t = b.age;
      // Pops in past its size and settles back, with a shake while it's fresh.
      const s = t < POP_S ? 0.5 + (t / POP_S) * 0.75 : t < POP_S * 2 ? 1.25 - ((t - POP_S) / POP_S) * 0.25 : 1 + (t - POP_S * 2) * 0.1;
      const shake = t < POP_S * 2 + HOLD_S ? Math.sin(t * 90) * 0.04 : 0;
      b.sprite.scale.set(b.size * (s + shake), b.size * (s - shake), 1);
      const fade = Math.max(0, t - POP_S * 2 - HOLD_S) / FADE_S;
      (b.sprite.material as THREE.SpriteMaterial).opacity = 1 - Math.min(1, fade);
    }
    const done = this.bursts.filter((b) => b.age > POP_S * 2 + HOLD_S + FADE_S);
    for (const b of done) {
      this.scene.remove(b.sprite);
      b.sprite.material.dispose();
    }
    if (done.length) this.bursts = this.bursts.filter((b) => !done.includes(b));
  }
}
