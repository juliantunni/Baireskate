"use client";

import { useEffect, useState } from "react";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DEFAULT_BOARD } from "@/lib/legacy/types";
import { buildBoardModel } from "@/lib/skate/render3d/board-model";
import { buildNpc, loadNpcModel } from "@/lib/skate/render3d/npc-models";
import { buildBars, buildGround, buildObstacles, buildScenery, setCeilingVisible } from "@/lib/skate/render3d/scenery";
import { buildSkater, poseSkater } from "@/lib/skate/render3d/skater3d";
import { blenderScene } from "./blender-scene";

/**
 * The game's characters as .glb files (Blender: File → Import → glTF 2.0; Nomad:
 * open the file). Built by the game's own code, in meters (the game works in
 * 15 units to the meter), standing still. Each body part is its own mesh, named
 * as in the game, so they're easy to pick apart or rig. Colours come as plain
 * materials (the game's toon shading and ink lines are done on screen, not in
 * the model); the board keeps its graphics as textures.
 */

const UNITS_PER_METER = 15;

const STILL = {
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  switchStance: false,
  crouch: 0,
  pushing: false,
  pushClock: 0,
  lean: 0,
  grabbing: false,
  airborne: false,
  bail: null,
  lift: 0,
  speed: 0,
  ticTac: false,
  stall: null,
  time: 0,
} as const;

interface Model {
  id: string;
  name: string;
  build: () => THREE.Object3D;
}

const rider = (kind: "ardilla" | "rata" | "gato" | "cucaracha") => () => {
  const rig = buildSkater(kind);
  poseSkater(rig, STILL, 0, 1);
  return rig.root;
};

/** The whole park as the game draws it: floor and bowls, obstacles, rails and bars, the surroundings and the highway over it. */
const park = () => {
  setCeilingVisible(true);
  const root = new THREE.Group();
  root.name = "Villa Luro";
  const part = (name: string, o: THREE.Object3D) => {
    o.name = name;
    root.add(o);
  };
  part("Piso y bowls", buildGround());
  part("Obstaculos", buildObstacles());
  part("Barandas y rails", buildBars());
  part("Entorno", buildScenery());
  return root;
};

const MODELS: readonly Model[] = [
  { id: "park", name: "Park completo (Villa Luro)", build: park },
  { id: "cucaracha", name: "Cucaracha", build: rider("cucaracha") },
  { id: "rata", name: "Rata", build: rider("rata") },
  { id: "gato", name: "Gato", build: rider("gato") },
  { id: "ardilla", name: "Ardilla", build: rider("ardilla") },
  {
    id: "tabla",
    name: "Tabla",
    build: () => buildBoardModel(DEFAULT_BOARD).group,
  },
  { id: "npc-christian", name: "Christian (NPC)", build: () => buildNpc("christian").root },
  { id: "npc-rata", name: "Rata del graffiti (NPC)", build: () => buildNpc("rata").root },
  { id: "npc-mosca", name: "Mosca (NPC)", build: () => buildNpc("mosca").root },
  { id: "npc-paloma", name: "Paloma (NPC)", build: () => buildNpc("paloma").root },
];

/** Many copies of one shape (fence posts, beams…) as one ordinary mesh, which every program opens. */
function flattenInstances(root: THREE.Object3D): void {
  const found: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) found.push(o as THREE.InstancedMesh);
  });
  const m = new THREE.Matrix4();
  for (const inst of found) {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, m);
      parts.push(inst.geometry.clone().applyMatrix4(m));
    }
    const merged = parts.length ? mergeGeometries(parts) : null;
    if (!merged) {
      inst.parent?.remove(inst);
      continue;
    }
    const mesh = new THREE.Mesh(merged, inst.material);
    mesh.name = inst.name;
    mesh.position.copy(inst.position);
    mesh.quaternion.copy(inst.quaternion);
    mesh.scale.copy(inst.scale);
    mesh.visible = inst.visible;
    inst.parent?.add(mesh);
    inst.parent?.remove(inst);
  }
}

/** Plain materials glTF understands (the toon ones carry their colour, vertex colours and texture over). */
function toExportable(root: THREE.Object3D): void {
  flattenInstances(root);
  const drop: THREE.Object3D[] = [];
  root.traverse((o) => {
    // Sprites (the fly's smoke) aren't meshes: left out.
    if ((o as THREE.Sprite).isSprite) {
      drop.push(o);
      return;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material): THREE.Material => {
      const src = m as THREE.MeshToonMaterial;
      const out = new THREE.MeshStandardMaterial({
        name: src.name || undefined,
        color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
        map: src.map ?? null,
        vertexColors: src.vertexColors,
        transparent: src.transparent,
        opacity: src.opacity,
        side: src.side,
        roughness: 0.85,
        metalness: 0,
      });
      return out;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  for (const o of drop) o.parent?.remove(o);
}

async function exportGlb(model: Model): Promise<Blob> {
  const scene = new THREE.Scene();
  const holder = new THREE.Group();
  holder.name = model.name;
  holder.scale.setScalar(1 / UNITS_PER_METER);
  // (the regulars that come from a file)
  await Promise.all([loadNpcModel("christian"), loadNpcModel("mosca"), loadNpcModel("rata")]);
  const object = model.build();
  object.name = object.name || model.id;
  holder.add(object);
  scene.add(holder);
  toExportable(holder);
  scene.updateMatrixWorld(true);
  const data = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true });
  return new Blob([data as ArrayBuffer], { type: "model/gltf-binary" });
}

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ModelExport() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  // (for checking the exports from the console without downloading: __seshExportSize("rata"))
  useEffect(() => {
    (window as unknown as { __seshExportSize?: typeof exportSize }).__seshExportSize = exportSize;
  }, []);

  const one = async (m: Model) => {
    setBusy(m.id);
    setError(null);
    try {
      const blob = await exportGlb(m);
      setSizes((s) => ({ ...s, [m.id]: blob.size }));
      save(blob, `sesh-${m.id}.glb`);
    } catch (e) {
      setError(`No se pudo exportar ${m.name}: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  const [step, setStep] = useState("");
  /** Park, riders with their clothes, postures: the file tools/blender/sesh_blender.py builds the .blend from. */
  const scene = async () => {
    setBusy("escena");
    setError(null);
    try {
      save(await blenderScene(setStep), "sesh-escena.sesh");
    } catch (e) {
      setError(`No se pudo exportar la escena: ${(e as Error).message}`);
    } finally {
      setBusy(null);
      setStep("");
    }
  };

  const all = async () => {
    for (const m of MODELS) {
      if (m.id !== "park") await one(m);
      // (a moment between downloads, or the browser may block the rest)
      await new Promise((r) => setTimeout(r, 400));
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-5 bg-card p-6 text-card-foreground">
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-2xl uppercase">Modelos 3D</h1>
        <p className="text-sm leading-snug">El park completo pesa más (varios MB): tarda unos segundos en armarse.</p>
        <p className="text-sm leading-snug">
          Los personajes del juego en .glb, en metros. En Blender: Archivo → Importar → glTF 2.0. En Nomad: abrí el archivo. Cada parte del cuerpo es una pieza aparte, con su nombre, lista para
          separar o riggear. Los colores van como materiales simples: el sombreado y la línea de tinta del juego se dibujan en pantalla, no están en el modelo.
        </p>
      </header>
      <section className="flex flex-col gap-2">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void scene()}
          data-model="escena"
          className="rounded-lg border-[3px] border-ink bg-primary px-4 py-3 font-display text-sm uppercase shadow-[3px_3px_0_0_var(--ink)] disabled:opacity-60"
        >
          {busy === "escena" ? step || "…" : "Escena completa para Blender"}
        </button>
        <p className="text-sm leading-snug">
          El park como está ahora en producción (graffitis y marcas del piso), los personajes con toda la ropa y las posturas. Baja sesh-escena.sesh: tools/blender/sesh_blender.py lo convierte en un .blend con el look del juego.
        </p>
      </section>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void all()}
        className="rounded-lg border-[3px] border-ink bg-primary px-4 py-3 font-display text-sm uppercase shadow-[3px_3px_0_0_var(--ink)] disabled:opacity-60"
      >
        Descargar todos los personajes
      </button>
      <ul className="flex flex-col gap-2">
        {MODELS.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 rounded-lg border-[3px] border-ink bg-card px-3 py-2 shadow-[3px_3px_0_0_var(--ink)]">
            <span className="flex flex-col">
              <span className="font-semibold">{m.name}</span>
              <span className="text-xs text-muted-foreground">
                sesh-{m.id}.glb{sizes[m.id] ? ` · ${(sizes[m.id]! / 1024).toFixed(0)} KB` : ""}
              </span>
            </span>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void one(m)}
              className="rounded-md border-[3px] border-ink bg-secondary px-3 py-1.5 font-display text-xs uppercase disabled:opacity-60"
              data-model={m.id}
            >
              {busy === m.id ? "…" : "Descargar"}
            </button>
          </li>
        ))}
      </ul>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </main>
  );
}

/** For checking: builds one without saving it (its size in bytes). */
async function exportSize(id: string): Promise<number> {
  const m = MODELS.find((x) => x.id === id);
  return m ? (await exportGlb(m)).size : -1;
}
