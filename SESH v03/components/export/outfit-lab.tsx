"use client";

import { useEffect, useRef } from "react";
import { OUTFIT_ITEMS } from "@/lib/outfit/catalog";
import type { Outfit } from "@/lib/outfit/types";
import type { CharacterId } from "@/lib/skate/prefs";

const RIDERS: CharacterId[] = ["gato_negro", "gato_gris", "gato_blanco", "gato_bru", "gato_persia", "gato_brunito", "gato_garfield", "gato_vaca"];

/** Outfits to look at: one of each category's pieces at a time, worn together (row k = the k-th of each). */
function rows(): Outfit[] {
  const out: Outfit[] = [{}];
  for (let k = 0; k < 7; k++) {
    const o: Outfit = {};
    for (const cat of ["gorra", "remera", "pantalon", "zapas"] as const) o[cat] = OUTFIT_ITEMS.filter((i) => i.category === cat)[k]?.id;
    out.push(o);
  }
  return out;
}

/** /ropa: every rider (columns) in each outfit (rows), from the front three-quarters and from behind. */
export function OutfitLab() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop = false;
    void (async () => {
      const THREE = await import("three");
      const { buildSkater, poseSkater, writePose } = await import("@/lib/skate/render3d/skater3d");
      const { DEFAULT_POSTURES } = await import("@/lib/skate/poses");
      // ?pose=crouch (any posture id): the clothes on that posture instead of standing.
      const poseId = new URLSearchParams(location.search).get("pose") as keyof typeof DEFAULT_POSTURES | null;
      const posture = poseId ? DEFAULT_POSTURES[poseId] : undefined;
      const { applyOutfit } = await import("@/lib/skate/render3d/outfit3d");
      await (await import("@/lib/skate/render3d/rider-models")).loadRiderModels();
      const canvas = ref.current;
      if (!canvas || stop) return;
      THREE.ColorManagement.enabled = false;
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      // ?row=5: only that outfit; ?cell=500: bigger pictures (both for a close look).
      const qs = new URLSearchParams(location.search);
      const only = qs.get("row");
      const outfits = only === null ? rows() : [rows()[Number(only)] ?? {}];
      const cell = Number(qs.get("cell")) || 220;
      // ?riders=cucaracha,gato_negro: other riders.
      const riders = (qs.get("riders")?.split(",") as CharacterId[] | undefined) ?? RIDERS;
      // ?views=0.05,0.85: the camera's turns round the rider, in half turns.
      const views = (qs.get("views") ?? "0.048,0.85").split(",").map(Number);
      const cols = riders.length * views.length;
      renderer.setSize(cell * cols, cell * outfits.length, false);
      renderer.setScissorTest(true);
      renderer.setClearColor(0xf4f2ec, 1);
      const scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.6));
      const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
      sun.position.set(-8, 14, 12);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
      const rest = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 };
      outfits.forEach((outfit, row) => {
        riders.forEach((kind, c) => {
          const rig = buildSkater(kind);
          poseSkater(rig, rest, 0, 1);
          if (posture) writePose(rig, posture);
          applyOutfit(rig, kind, outfit);
          scene.add(rig.root);
          views.forEach((turn, back) => {
            const a = Math.PI * turn;
            camera.position.set(Math.sin(a) * 34, Number(qs.get("h") ?? 12), Math.cos(a) * 34);
            camera.lookAt(0, 6, 0);
            const x = (c * views.length + back) * cell;
            const y = (outfits.length - 1 - row) * cell;
            renderer.setViewport(x, y, cell, cell);
            renderer.setScissor(x, y, cell, cell);
            renderer.render(scene, camera);
          });
          scene.remove(rig.root);
        });
      });
      canvas.dataset.ready = "1";
    })();
    return () => {
      stop = true;
    };
  }, []);
  return <canvas ref={ref} style={{ width: "100%", height: "auto", display: "block" }} />;
}
