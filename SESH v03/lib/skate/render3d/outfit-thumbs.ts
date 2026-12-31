import * as THREE from "three";
import type { OutfitItem } from "../../outfit/catalog";
import type { CharacterId } from "../prefs";
import { applyOutfit, wearerFor } from "./outfit3d";
import { loadRiderModel } from "./rider-models";
import { buildSkater, poseSkater } from "./skater3d";
import { ToonPost } from "./toon";

/**
 * The shop's thumbnails: each piece's own 3D model (outfit3d.ts) worn by your rider, the camera framed
 * on the piece, three-quarters, cel-shaded and inked like the game. Drawn once per piece and rider on one small
 * offscreen renderer and kept as a picture.
 */

const SIZE = 256;
/** The shop tiles' paper (--card): the ink pass draws an opaque picture. */
const PAPER = 0xf8f8f0;

const REST = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 } as const;

let stage: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; post: ToonPost } | null = null;
const cache = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

function getStage() {
  if (stage) return stage;
  THREE.ColorManagement.enabled = false;
  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAPER);
  // The menus' light (preview.ts).
  scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.6));
  const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
  sun.position.set(8, 14, 12);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.2);
  fill.position.set(-10, 6, -6);
  scene.add(fill);
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 400);
  const post = new ToonPost();
  post.resize(SIZE, SIZE, 1);
  stage = { renderer, scene, camera, post };
  return stage;
}

function draw(item: OutfitItem, kind: CharacterId): string {
  const { renderer, scene, camera, post } = getStage();
  const rig = buildSkater(kind);
  poseSkater(rig, REST, 0, 1);
  // Worn by your rider (it reads as what it is), the camera framed on the piece.
  const bare = new Set<THREE.Object3D>();
  rig.root.traverse((o) => bare.add(o));
  applyOutfit(rig, kind, { [item.category]: item.id });
  scene.add(rig.root);
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  rig.root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.visible && !bare.has(o)) box.expandByObject(o);
  });
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  let radius = Math.max(0.5, Math.max(size.x, size.y, size.z) * 0.8);
  // Front three-quarters, a little from above (the chest faces +z, the nose +x).
  const dir = new THREE.Vector3(0.75, 0.42, 1).normalize();
  // A hat on a model rider: the face looking at us, eyes and all under it.
  const face = (rig.root.userData.fitFrames as { head?: THREE.Object3D } | undefined)?.head;
  if (item.category === "gorra" && face) {
    const q = face.getWorldQuaternion(new THREE.Quaternion());
    dir.set(1, 0.06, 0.3).applyQuaternion(q).normalize();
    // (the crown is small: from further off and lower, or there'd be only a forehead under it)
    const small = item.style === "crown";
    centre.y -= size.y * (small ? 0.75 : 0.16);
    radius = Math.max(size.x, size.y, size.z) * (small ? 1.2 : 0.68);
  }
  const distance = radius / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.copy(centre).addScaledVector(dir, distance);
  camera.near = 0.5;
  camera.far = distance + 60;
  camera.updateProjectionMatrix();
  camera.lookAt(centre);
  post.render(renderer, scene, camera, 0);
  const url = renderer.domElement.toDataURL("image/png");
  scene.remove(rig.root);
  applyOutfit(rig, kind, {});
  return url;
}

/** The piece's picture (a data URL), drawn on the rider it's for. */
export function outfitThumb(item: OutfitItem, rider: CharacterId): Promise<string> {
  const kind = wearerFor(rider);
  const key = `${kind}:${item.id}`;
  let done = cache.get(key);
  if (!done) {
    // One at a time, a frame apart, so opening the shop doesn't stall the game.
    // (once their model is in: the picture is kept)
    done = Promise.all([queue, loadRiderModel(kind)]).then(
      () =>
        new Promise<string>((resolve) =>
          requestAnimationFrame(() => {
            try {
              resolve(draw(item, kind));
            } catch {
              resolve("");
            }
          }),
        ),
    );
    queue = done;
    cache.set(key, done);
  }
  return done;
}
