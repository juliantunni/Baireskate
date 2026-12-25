import * as THREE from "three";
import { SESH_BOARD } from "../../sesh-board";
import { SESH_TIMES, seshDay } from "../../weekly";
import { heightAt } from "../world";
import { shadows, toonMaterial } from "./toon";

/** Its face: width and height, and how far the two legs of the A lean. */
const W = 10.5;
const H = 13;
const LEAN = 0.2;
const PX = 40;

/** What's written on it: the days, as in lib/weekly.ts. */
function face(font: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = W * PX;
  canvas.height = H * PX;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#23262e";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.textAlign = "center";
  c.textBaseline = "middle";
  const line = (text: string, y: number, size: number, color: string) => {
    c.fillStyle = color;
    c.font = `900 ${size}px ${font}`;
    c.fillText(text, canvas.width / 2, y, canvas.width - 40);
  };
  line("PRÓXIMA", 70, 66, "#ffd23f");
  line("SESH", 172, 132, "#ffffff");
  const rows = SESH_TIMES.slice(0, 3);
  const step = Math.min(110, 250 / Math.max(1, rows.length));
  rows.forEach((t, i) => line(seshDay(t).toUpperCase(), 300 + step * i, Math.min(84, step * 0.8), "#7fd8ff"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A pavement sign (two boards in an A) by the entrance, with the days of the fixed meet-ups. */
export function buildSeshBoard(font: string): THREE.Group {
  const g = new THREE.Group();
  g.name = "sesh-board";
  const wood = toonMaterial(0xb98350);
  const written = toonMaterial(0xffffff, { map: face(font) });
  for (const side of [1, -1]) {
    const leg = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, H + 1.2, 0.5), wood);
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(W, H), written);
    sheet.position.z = 0.28;
    leg.add(frame, sheet);
    // (they lean on each other at the top)
    leg.position.set(0, (H + 1.2) / 2, side * Math.sin(LEAN) * ((H + 1.2) / 2 + 0.6));
    leg.rotation.set(side > 0 ? -LEAN : LEAN, side > 0 ? 0 : Math.PI, 0);
    g.add(leg);
  }
  g.position.set(SESH_BOARD.x, heightAt(SESH_BOARD.x, SESH_BOARD.y), SESH_BOARD.y);
  // (the park's headings turn from +x towards +y, which is three's +z; the board's face looks at +z)
  g.rotation.y = Math.PI / 2 - SESH_BOARD.heading;
  return shadows(g) as THREE.Group;
}
