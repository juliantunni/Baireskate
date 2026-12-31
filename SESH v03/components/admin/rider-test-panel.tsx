"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";
import type { CustomRider } from "@/lib/skate/render3d/custom-rider";

/**
 * Try a rider made by hand (only on your computer and the previews): pick its .glb, see what it has
 * (pieces, triangles, height, colours) and it turning on the board beside the cat, at the game's
 * sizes, then ride the park with it (only you see it: the others see your usual rider).
 */

const LIMITS = { triangles: 10000, minH: 0.8, maxH: 1.05, kb: 500, materials: 6 };
const REST = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 } as const;

const POSES = [
  { name: "Parado", p: {} },
  { name: "Agachado", p: { crouch: 1 } },
  { name: "Empujando", p: { pushing: true } },
  { name: "En el aire", p: { airborne: true, crouch: 0.4 } },
  { name: "Grab", p: { grabbing: true, airborne: true } },
  { name: "Curva", p: { lean: 1 } },
  { name: "Caminando", p: { walking: true, speed: 30 } },
] as const;

export function RiderTestPanel() {
  const [pose, setPose] = useState("Parado");
  const [rider, setRider] = useState<{ name: string; parsed: CustomRider } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  const open = async (name: string, data: ArrayBuffer, store: boolean) => {
    const { parseRider, saveTestRider } = await import("@/lib/skate/render3d/custom-rider");
    try {
      const parsed = await parseRider(data);
      setRider({ name, parsed });
      setError(null);
      if (store && !parsed.report.error) await saveTestRider({ name, data });
    } catch (e) {
      setRider(null);
      setError(`No pude leer el archivo: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  useEffect(() => {
    void (async () => {
      const { loadTestRider } = await import("@/lib/skate/render3d/custom-rider");
      const stored = await loadTestRider();
      if (stored) await open(stored.name, stored.data, false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The turntable: the model and the cat, each on a board, turning together.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !rider || rider.parsed.report.error) return;
    let raf = 0;
    let stop = false;
    let cleanup = () => {};
    void (async () => {
      const [{ buildSkater, poseSkater }, { buildBoardModel }, { ToonPost }] = await Promise.all([
        import("@/lib/skate/render3d/skater3d"),
        import("@/lib/skate/render3d/board-model"),
        import("@/lib/skate/render3d/toon"),
      ]);
      // (the black cat beside it, as in the park)
      await (await import("@/lib/skate/render3d/rider-models")).loadRiderModels();
      if (stop) return;
      THREE.ColorManagement.enabled = false;
      const renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false });
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = c.clientWidth || 640;
      const H = c.clientHeight || 360;
      renderer.setPixelRatio(dpr);
      renderer.setSize(W, H, false);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xf8f8f0);
      scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.6));
      const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
      sun.position.set(-8, 14, 12);
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.2);
      fill.position.set(10, 6, -6);
      scene.add(fill);
      const camera = new THREE.PerspectiveCamera(30, W / H, 1, 300);
      camera.position.set(0, 11, 46);
      camera.lookAt(0, 7.5, 0);
      const post = new ToonPost({ fxaa: true });
      post.resize(W, H, dpr);
      // As in the game (engine3d.ts): the board at 0.85, the rider on its deck.
      const BOARD_SCALE = 0.85;
      const DECK = (3 - 1.2 + 0.5) * BOARD_SCALE;
      const stands: THREE.Group[] = [];
      const rigs: ReturnType<typeof buildSkater>[] = [];
      const boards: { dispose(): void }[] = [];
      for (const [x, rig] of [
        [-9, rider.parsed.build()],
        [9, buildSkater("gato_negro")],
      ] as const) {
        const stand = new THREE.Group();
        stand.position.x = x;
        poseSkater(rig, REST, DECK, 1);
        rigs.push(rig);
        stand.add(rig.root);
        const board = buildBoardModel();
        board.group.scale.setScalar(BOARD_SCALE);
        board.group.position.y = 1.8 * BOARD_SCALE;
        stand.add(board.group);
        boards.push(board);
        scene.add(stand);
        stands.push(stand);
      }
      const frame = (now: number) => {
        for (const s of stands) s.rotation.y = now / 1600;
        // The game's poses in turn, to see the joints open up (or not).
        const k = Math.floor(now / 1800) % POSES.length;
        const t = now / 1000;
        for (const rig of rigs) poseSkater(rig, { ...REST, ...POSES[k]!.p, time: t, pushClock: t }, DECK, 1);
        setPose(POSES[k]!.name);
        post.render(renderer, scene, camera, now / 1000);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      cleanup = () => {
        cancelAnimationFrame(raf);
        boards.forEach((b) => b.dispose());
        post.dispose();
        renderer.dispose();
      };
    })();
    return () => {
      stop = true;
      cleanup();
    };
  }, [rider]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    await open(file.name, await file.arrayBuffer(), true);
  };
  const clear = async () => {
    const { saveTestRider } = await import("@/lib/skate/render3d/custom-rider");
    await saveTestRider(null);
    setRider(null);
  };

  const r = rider?.parsed.report;
  const row = (ok: boolean, text: string) => (
    <li className="flex gap-2">
      <span aria-hidden="true">{ok ? "✓" : "✗"}</span>
      <span className={ok ? "" : "text-primary"}>{text}</span>
    </li>
  );
  return (
    <GbcPanel className="flex flex-col gap-3 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl uppercase leading-none">Probar personaje</h2>
        <span className="text-sm text-muted-foreground">Solo en tu compu y la preview. En el park lo ves solo vos.</span>
        <span className="flex-1" />
        <label className="cursor-pointer rounded-lg border-[3px] border-ink bg-card px-3 py-2 font-display text-[13px] uppercase text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
          Elegir .glb
          <input type="file" accept=".glb,model/gltf-binary" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      </header>
      {error ? <p className="text-base text-primary">{error}</p> : null}
      {rider && r ? (
        <div className="flex flex-col gap-3 md:flex-row">
          <div className="flex flex-col gap-1 md:w-80">
            <p className="font-display text-sm uppercase">{rider.name}</p>
            <ul className="flex flex-col gap-0.5 text-sm leading-snug">
              {r.error ? row(false, r.error) : row(true, `Piezas: ${r.found.join(", ")}${r.missing.includes("tail") ? " (sin cola: se agrega vacía)" : ""}`)}
              {row(r.height >= LIMITS.minH && r.height <= LIMITS.maxH, `Alto: ${r.height.toFixed(2)} m (entre ${LIMITS.minH} y ${LIMITS.maxH})`)}
              {row(r.triangles <= LIMITS.triangles, `${Math.round(r.triangles).toLocaleString("es-AR")} triángulos (tope ${LIMITS.triangles.toLocaleString("es-AR")})`)}
              {row(r.materials <= LIMITS.materials, `${r.materials} materiales (tope ${LIMITS.materials})`)}
              {row(r.textured === 0, r.textured ? `${r.textured} con textura: uso su color promedio` : "Solo colores")}
              {row(r.bytes <= LIMITS.kb * 1024, `${Math.round(r.bytes / 1024)} KB (tope ${LIMITS.kb})`)}
            </ul>
            <p className="text-sm text-muted-foreground">La tabla del archivo no se usa: va la del juego. La ropa se le prueba abajo, en el Probador de ropa (recargá la página después de elegir otro .glb).</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {r.error ? null : (
                <a href="/?pj" className="rounded-lg border-[3px] border-ink bg-primary px-3 py-2 font-display text-[13px] uppercase text-primary-foreground shadow-[3px_3px_0_0_var(--ink)]">
                  Patinar con este
                </a>
              )}
              <PixelButton tone="paper" className="px-3 py-2" onClick={() => void clear()}>
                Quitar
              </PixelButton>
            </div>
          </div>
          {r.error ? null : (
            <figure className="flex flex-1 flex-col gap-1">
              <canvas ref={canvas} className="aspect-video w-full rounded-lg border-[3px] border-ink" />
              <figcaption className="text-sm text-muted-foreground">Izquierda: tu modelo. Derecha: el gato del juego. Mismo tamaño de tabla que en el park. Pose: {pose}.</figcaption>
            </figure>
          )}
        </div>
      ) : (
        <p className="text-base text-muted-foreground">Elegí el .glb exportado desde Blender (armado sobre el maniquí). Queda guardado en este navegador.</p>
      )}
    </GbcPanel>
  );
}
