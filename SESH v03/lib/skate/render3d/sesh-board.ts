import * as THREE from "three";
import { SESH_BOARD } from "../../sesh-board";
import { nextSesh, seshDays } from "../../weekly";
import { heightAt } from "../world";
import { noInk, shadows, toonMaterial } from "./toon";

const { width: W, tall: H } = SESH_BOARD;
const PX = 48;
const CARD = 0xdcd2b8;
const BLACK = "#1c1b20";
const RED = "#c8202c";

/** What's written on it now: the next meet-up as lib/weekly.ts says it, and the fixed ones under it. */
function words(): { top: string; when: string; days: string } {
  const next = nextSesh() ?? "";
  const when = next === "ahora" ? "¡AHORA!" : next.replace(/^el /, "").replace(/:00$/, " hs").toUpperCase();
  return { top: next === "ahora" ? "HAY SESH" : "PRÓXIMA SESH", when, days: seshDays().replace(/ h\b/g, " hs") };
}

/** Written by hand with a marker on a piece of cardboard: no line quite straight. */
function write(canvas: HTMLCanvasElement, font: string, { top, when, days }: ReturnType<typeof words>): void {
  const c = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = `#${CARD.toString(16)}`;
  c.fillRect(0, 0, w, h);
  c.textAlign = "center";
  c.textBaseline = "middle";
  const line = (text: string, y: number, size: number, color: string, lean: number) => {
    c.font = `${size}px ${font}`;
    const fit = Math.min(1, (w * 0.9) / Math.max(1, c.measureText(text).width));
    c.font = `${size * fit}px ${font}`;
    c.fillStyle = color;
    c.setTransform(Math.cos(lean), Math.sin(lean), -Math.sin(lean), Math.cos(lean), w / 2, h * y);
    c.fillText(text, 0, 0);
  };
  line(top, 0.22, h * 0.25, BLACK, -0.025);
  line(when, 0.53, h * 0.34, RED, 0.02);
  // (a stroke under it, gone over twice)
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.strokeStyle = RED;
  c.lineCap = "round";
  c.lineWidth = h * 0.02;
  c.beginPath();
  c.moveTo(w * 0.16, h * 0.735);
  c.quadraticCurveTo(w * 0.5, h * 0.7, w * 0.85, h * 0.725);
  c.quadraticCurveTo(w * 0.5, h * 0.725, w * 0.3, h * 0.755);
  c.stroke();
  line(days, 0.87, h * 0.12, BLACK, -0.01);
}

export interface SeshSign {
  group: THREE.Group;
  /** Writes it again if the next meet-up is another one by now ("mañana" is "hoy"…). */
  refresh(): void;
}

/** A piece of cardboard tied to the railing of the entrepiso's stairs, with the next meet-up written on it. */
export function buildSeshBoard(font: string): SeshSign {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * PX);
  canvas.height = Math.round(H * PX);
  let written = words();
  write(canvas, font, written);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  // (the page asks for the marker only when something is written with it: it may still be on its way)
  void document.fonts
    .load(`40px ${font}`, "PRÓXIMA")
    .then(() => {
      write(canvas, font, written);
      map.needsUpdate = true;
    })
    .catch(() => undefined);

  const g = new THREE.Group();
  g.name = "sesh-board";
  // Cut by hand: its corners a little off.
  const card = new THREE.BoxGeometry(W, H, 0.3);
  const at = card.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const right = at.getX(i) > 0;
    const up = at.getY(i) > 0;
    at.setXY(i, at.getX(i) + (right ? (up ? 0.2 : -0.25) : up ? 0.15 : -0.1), at.getY(i) + (right ? (up ? -0.15 : -0.3) : up ? 0.2 : 0.1));
  }
  const edge = toonMaterial(0xb9a883);
  // (a box's sides: +x, -x, +y, -y, front, back)
  g.add(new THREE.Mesh(card, [edge, edge, edge, edge, toonMaterial(0xffffff, { map }), edge]));
  // Two strings, up to the handrail and round it.
  const strings = new THREE.Group();
  const rope = toonMaterial(0x3a3630);
  const { rail } = SESH_BOARD;
  for (const side of [-1, 1]) {
    const from = new THREE.Vector3(side * W * 0.41, H / 2 - 0.7, 0.2);
    const to = new THREE.Vector3(side * W * 0.38, rail, -0.5);
    const length = from.distanceTo(to);
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, length, 5), rope);
    string.position.copy(from).lerp(to, 0.5);
    string.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.32, 6, 5), rope);
    knot.position.copy(from);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.13, 5, 10), rope);
    loop.position.set(to.x, rail, -1);
    loop.rotation.y = Math.PI / 2;
    strings.add(string, knot, loop);
  }
  g.add(noInk(strings));
  g.position.set(SESH_BOARD.x, heightAt(SESH_BOARD.x, SESH_BOARD.y) + SESH_BOARD.middle, SESH_BOARD.y);
  // (the park's headings turn from +x towards +y, which is three's +z; the card's face looks at +z)
  g.rotation.set(0, Math.PI / 2 - SESH_BOARD.heading, 0);
  return {
    group: shadows(g) as THREE.Group,
    refresh() {
      const now = words();
      if (now.top === written.top && now.when === written.when) return;
      written = now;
      write(canvas, font, now);
      map.needsUpdate = true;
    },
  };
}
