import * as THREE from "three";
import { BOARD_ART_H, BOARD_ART_W, DEFAULT_BOARD, type BoardDesign } from "../../legacy/types";
import { deckFlat, deckProfile, deckWidth, factoryBottom } from "../board-art";
import { toonMaterial } from "./toon";

/**
 * The skateboard as a little 3D object (so flips, shuvs and manuals rotate it
 * for real), dressed in a board design from the player's collection: the grip
 * tape on top and the deck's graphic underneath, each its colour plus whatever
 * was drawn on it with a marker; and the wheels' colour.
 *
 * Both sides are painted from a picture of the whole board seen from above
 * (BOARD_ART_W x BOARD_ART_H, nose on the right): each slab of the deck takes
 * its texture coordinates from where it sits along the board, so a drawing
 * runs across the kicks without a break.
 */

export const BOARD_LENGTH = 12;
export const BOARD_WIDTH = 3.4;
const KICK = 0.38;
const KICK_LEN = 2.4;
/** From the board's middle down to the deck's underside (the graphic slab: 0.4 thick, centred at -0.15). */
const DECK_BOTTOM = 0.35;

/** The grip sheet's thickness. */
const GRIP_THICK = 0.18;

/** A box or a cylinder (axis along its z) placed as in the model: centre, rotation, size. */
function part(geometry: THREE.BufferGeometry, material: THREE.Material, pos: [number, number, number], quat: [number, number, number, number], size: [number, number, number]): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...pos);
  m.quaternion.set(...quat);
  m.scale.set(...size);
  return m;
}
const cylinderZ = () => new THREE.CylinderGeometry(0.5, 0.5, 1, 10).rotateX(Math.PI / 2);

/**
 * The tail's truck (x < 0), Julián's model (SKATE01.blend, converted to the board's frame: 15 = 1 m):
 * the baseplate under the deck and the hanger, a wedge slanting out and down to the axle, as he made
 * them (vertices as they are); the axle across and the bushing, round.
 */
const PLATE_AND_HANGER = {
  pos: [-2.22, -0.355, 0.693, -2.22, -0.355, -0.68, -2.22, -0.707, 0.693, -2.22, -0.707, -0.68, -3.328, -0.355, -0.68, -3.328, -0.355, 0.693, -3.328, -0.707, -0.68, -3.328, -0.707, 0.693, -2.288, -0.662, 0.155, -2.288, -0.662, -0.16, -3.437, -1.233, 0.684, -3.437, -1.233, -0.689, -3.304, -0.643, -0.316, -3.304, -0.643, 0.311, -3.663, -1.122, -0.689, -3.663, -1.122, 0.684],
  index: [0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5, 4, 5, 1, 5, 0, 1, 7, 6, 2, 6, 3, 2, 5, 7, 0, 7, 2, 0, 1, 3, 4, 3, 6, 4, 8, 10, 9, 10, 11, 9, 12, 14, 13, 14, 15, 13, 12, 13, 9, 13, 8, 9, 15, 14, 10, 14, 11, 10, 13, 15, 8, 15, 10, 8, 9, 11, 12, 11, 14, 12],
};
function truckModel(material: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const shell = new THREE.BufferGeometry();
  shell.setAttribute("position", new THREE.Float32BufferAttribute(PLATE_AND_HANGER.pos, 3));
  shell.setIndex(PLATE_AND_HANGER.index);
  // (flat faces, like the model)
  const flat = shell.toNonIndexed();
  shell.dispose();
  flat.computeVertexNormals();
  g.add(
    new THREE.Mesh(flat, material),
    // Axle, across the board.
    part(cylinderZ(), material, [-3.6, -1.305, 0], [0, 0, 0, 1], [0.417, 0.438, 2.041]),
    // Bushing, upright between the baseplate and the hanger.
    part(new THREE.CylinderGeometry(0.5, 0.5, 1, 10), material, [-2.692, -0.852, 0], [0, 0, 0, 1], [0.729, 0.373, 0.729]),
  );
  return g;
}

/** One slab of the deck: the outline extruded to `thickness`, lying flat (x along the board, y up). */
function deckSlab(shape: THREE.Shape, thickness: number, material: THREE.Material, uv: (x: number, z: number) => [number, number]): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 10 });
  // Extruded along z: lay it down so the outline is in x-z and the thickness is y.
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness / 2, 0);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = uv(pos.getX(i), pos.getZ(i));
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return new THREE.Mesh(geo, material);
}

/** Drawings already read, for a board that has to come out finished at once (the podium's photo). */
const artRead = new Map<string, HTMLImageElement>();
/** Reads these drawings, so the boards built until `release` have them from the start. */
export async function readArt(drawings: readonly (string | null)[]): Promise<{ release: () => void }> {
  const mine = drawings.filter((d): d is string => !!d);
  await Promise.all(
    mine.map(async (src) => {
      const img = new Image();
      img.src = src;
      // (one that can't be read: the plain board)
      if (await img.decode().then(() => true, () => false)) artRead.set(src, img);
    }),
  );
  return { release: () => mine.forEach((src) => artRead.delete(src)) };
}

/** A side's picture: its colour, the board's own graphic (if it has one), and the drawing over them once they've loaded. */
function artTexture(color: string, drawing: string | null, base: string | null = null): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = BOARD_ART_W;
  canvas.height = BOARD_ART_H;
  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  if (!ctx) return texture;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const layers = [base, drawing].filter((d): d is string => !!d);
  const ready = layers.map((src) => artRead.get(src));
  if (ready.every(Boolean)) ready.forEach((img) => ctx.drawImage(img!, 0, 0, canvas.width, canvas.height));
  else {
    // (in their order, once they've all loaded: the graphic under the marker)
    void Promise.all(
      layers.map(
        (src) =>
          new Promise<HTMLImageElement | null>((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
          }),
      ),
    ).then((imgs) => {
      imgs.forEach((img) => img && ctx.drawImage(img, 0, 0, canvas.width, canvas.height));
      texture.needsUpdate = true;
    });
  }
  return texture;
}

export interface BoardModel {
  group: THREE.Group;
  dispose(): void;
}

/** The board, at full size (12 long): scale the group to taste. */
export function buildBoardModel(design: BoardDesign = DEFAULT_BOARD): BoardModel {
  const board = new THREE.Group();
  const gripMap = artTexture(design.grip, design.top);
  const deckMap = artTexture(design.deck, design.bottom, factoryBottom(design.id));
  // The texture is the toon colour: white base, so the picture shows as drawn.
  const grip = toonMaterial(0xffffff, { side: THREE.DoubleSide, map: gripMap });
  const graphic = toonMaterial(0xffffff, { side: THREE.DoubleSide, map: deckMap });
  // Where a point of the board falls on its picture: along the board (tail 0 → nose 1), across it.
  // From below, the picture is seen mirrored across the board, so the bottom flips across.
  const width = BOARD_WIDTH * deckWidth(design.shape);
  const top = (bx: number, z: number): [number, number] => [bx / BOARD_LENGTH + 0.5, 1 - (z / width + 0.5)];
  const bottom = (bx: number, z: number): [number, number] => [bx / BOARD_LENGTH + 0.5, z / width + 0.5];

  // Flat middle, plus nose and tail kicked up: three pieces, each with grip on top and the graphic below.
  const middleLen = BOARD_LENGTH - KICK_LEN * 2;
  const profile = deckProfile(design.shape);
  // A shaped deck, from one point of the board to another (its x from `from`): cut straight where the kicks bend.
  const cut = (from: number, to: number, x: (bx: number) => number): THREE.Shape => {
    const points = profile!.map(([u, half]) => [(u - 0.5) * BOARD_LENGTH, (half * width) / 2] as const);
    const halfAt = (bx: number) => {
      const i = Math.max(1, points.findIndex(([px]) => px >= bx));
      const [a, b] = [points[i - 1]!, points[i]!];
      return a[1] + ((b[1] - a[1]) * (bx - a[0])) / (b[0] - a[0]);
    };
    const side: (readonly [number, number])[] = [[from, halfAt(from)], ...points.filter(([px]) => px > from && px < to), [to, halfAt(to)]];
    const shape = new THREE.Shape();
    shape.setFromPoints([...side.map(([px, z]) => new THREE.Vector2(x(px), -z)), ...side.filter(([, z]) => z > 0.001).reverse().map(([px, z]) => new THREE.Vector2(x(px), z))]);
    return shape;
  };
  // (the seventies' has no nose or tail: the whole deck is the middle, flat from end to end)
  const flat = deckFlat(design.shape);
  const half = flat ? BOARD_LENGTH / 2 : middleLen / 2;
  const middle = profile ? cut(-half, half, (bx) => bx) : new THREE.Shape();
  if (!profile) {
    middle.moveTo(-middleLen / 2, -BOARD_WIDTH / 2);
    middle.lineTo(middleLen / 2, -BOARD_WIDTH / 2);
    middle.lineTo(middleLen / 2, BOARD_WIDTH / 2);
    middle.lineTo(-middleLen / 2, BOARD_WIDTH / 2);
    middle.closePath();
  }
  const piece = (shape: THREE.Shape, toBoard: (x: number) => number) => {
    const g = new THREE.Group();
    // The grip: a thin sheet laid on the deck (Julián's model, skate.glb: 0.18 thick, on the deck's top at 0.05).
    const t = deckSlab(shape, GRIP_THICK, grip, (x, z) => top(toBoard(x), z));
    t.position.y = 0.05 + GRIP_THICK / 2;
    const b = deckSlab(shape, 0.4, graphic, (x, z) => bottom(toBoard(x), z));
    b.position.y = -0.15;
    g.add(t, b);
    return g;
  };
  board.add(piece(middle, (x) => x));
  // Nose and tail: a rounded end, hinged where it meets the middle.
  const end = new THREE.Shape();
  const r = BOARD_WIDTH / 2;
  end.moveTo(0, -r);
  end.lineTo(KICK_LEN - r, -r);
  end.absarc(KICK_LEN - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
  end.lineTo(0, r);
  end.closePath();
  for (const side of flat ? [] : [1, -1]) {
    // Hinged on the deck's underside, so the bottom and the edges stay joined where the kick bends up
    // (hinged at mid-thickness it opened a notch in the edge); on top the kick laps over the middle.
    const hinge = new THREE.Group();
    hinge.position.set((side * middleLen) / 2, -DECK_BOTTOM, 0);
    hinge.rotation.z = side * KICK;
    // Mirrored for the tail; its x along the board runs the other way.
    const tip = profile ? (side > 0 ? cut(middleLen / 2, BOARD_LENGTH / 2, (bx) => bx - middleLen / 2) : cut(-BOARD_LENGTH / 2, -middleLen / 2, (bx) => -bx - middleLen / 2)) : end;
    const p = piece(tip, (x) => side * (middleLen / 2 + x));
    p.scale.x = side;
    p.position.y = DECK_BOTTOM;
    hinge.add(p);
    board.add(hinge);
  }
  const wheel = toonMaterial(new THREE.Color(design.wheels).getHex());
  const truck = toonMaterial(new THREE.Color(design.trucks ?? DEFAULT_BOARD.trucks ?? "#a8b0c8").getHex());
  // The trucks (Julián's model, skate.glb): baseplate under the deck, the hanger slanting out and down
  // to the axle, the bushing between; the tail's, and the nose's mirrored. The wheels on the axle's ends.
  for (const side of [-1, 1]) {
    const t = truckModel(truck);
    t.scale.x = side;
    board.add(t);
    for (const z of [-1.4, 1.4]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.9, 10), wheel);
      w.rotation.x = Math.PI / 2;
      w.position.set(side * 3.6, -1.3, z);
      board.add(w);
    }
  }
  board.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
  });
  return {
    group: board,
    dispose() {
      board.traverse((child: THREE.Object3D) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
      for (const m of [grip, graphic, wheel, truck]) m.dispose();
      gripMap.dispose();
      deckMap.dispose();
    },
  };
}
