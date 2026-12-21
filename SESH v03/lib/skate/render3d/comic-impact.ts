import * as THREE from "three";

/**
 * A comic book hit ("¡PAF!") where a fall lands. It is a burst with a word in it, a sprite facing the
 * camera and drawn over everything. It pops in big, settles, holds a moment and fades. The harder the
 * fall, the bigger it is.
 */

const WORDS = ["¡PAF!", "¡PUM!", "¡CRASH!", "¡PLAF!", "¡ZAS!"];
const POP_S = 0.1;
const HOLD_S = 0.3;
const FADE_S = 0.3;

let textures: THREE.CanvasTexture[] | null = null;

function burstTexture(word: string, seed: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const cx = size / 2;
  const rand = (k: number) => {
    const x = Math.sin(seed * 91.7 + k * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };
  // Speed lines out from the middle.
  g.strokeStyle = "#111";
  g.lineCap = "round";
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * Math.PI * 2 + rand(k) * 0.2;
    const r0 = size * (0.36 + rand(k + 40) * 0.04);
    const r1 = size * (0.45 + rand(k + 80) * 0.04);
    g.lineWidth = 4 + rand(k + 120) * 5;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cx + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cx + Math.sin(a) * r1);
    g.stroke();
  }
  // The burst: a jagged star, outlined thick, a white one inside.
  const star = (outer: number, inner: number, spikes: number) => {
    g.beginPath();
    for (let k = 0; k < spikes * 2; k++) {
      const a = (k / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = (k % 2 === 0 ? outer * (0.86 + rand(k) * 0.14) : inner * (0.9 + rand(k + 7) * 0.2)) * size;
      const x = cx + Math.cos(a) * r;
      const y = cx + Math.sin(a) * r * 0.82;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
  };
  star(0.36, 0.24, 13);
  g.fillStyle = "#ffd23a";
  g.fill();
  g.lineJoin = "round";
  g.lineWidth = 12;
  g.strokeStyle = "#111";
  g.stroke();
  star(0.27, 0.19, 11);
  g.fillStyle = "#fff6d0";
  g.fill();
  // The word, tilted, in black with a red shadow.
  g.save();
  g.translate(cx, cx);
  g.rotate((rand(200) - 0.5) * 0.3);
  const fit = word.length > 5 ? 92 : 112;
  g.font = `900 ${fit}px Impact, "Arial Black", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 14;
  g.strokeStyle = "#111";
  g.fillStyle = "#e8322b";
  g.strokeText(word, 6, 8);
  g.fillText(word, 6, 8);
  g.lineWidth = 10;
  g.strokeText(word, 0, 0);
  g.fillStyle = "#fff";
  g.fillText(word, 0, 0);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Burst {
  sprite: THREE.Sprite;
  age: number;
  size: number;
}

export class ComicImpacts {
  private bursts: Burst[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  /** A hit at `at` (three), `strength` 0..1. */
  spawn(at: THREE.Vector3, strength: number): void {
    textures ??= WORDS.map((w, i) => burstTexture(w, i + 1));
    const tex = textures[Math.floor(Math.random() * textures.length)]!;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    mat.rotation = (Math.random() - 0.5) * 0.35;
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 999;
    // (up and to the side of the hit, so it doesn't hide the fall)
    sprite.center.set(0.5 + (Math.random() - 0.5) * 0.3, 0.2);
    sprite.position.copy(at).add(new THREE.Vector3(0, 2, 0));
    sprite.scale.setScalar(0.01);
    this.scene.add(sprite);
    this.bursts.push({ sprite, age: 0, size: 15 + 11 * strength });
  }

  update(dt: number): void {
    for (const b of this.bursts) {
      b.age += dt;
      const t = b.age;
      // Pops in past its size, settles back, then grows a little as it fades.
      const s =
        t < POP_S ? (t / POP_S) * 1.2 : t < POP_S * 2 ? 1.2 - ((t - POP_S) / POP_S) * 0.2 : 1 + (t - POP_S * 2) * 0.15;
      b.sprite.scale.setScalar(b.size * s);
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
