"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";
import { OUTFIT_ITEMS } from "@/lib/outfit/catalog";
import { OUTFIT_CATEGORIES, type Outfit, type OutfitCategory } from "@/lib/outfit/types";
import { PLAYER_CATS, type CharacterId } from "@/lib/skate/prefs";
import type { SkaterRig } from "@/lib/skate/render3d/skater3d";

/**
 * Admin (only your computer and the previews): any rider (the game's cats, or the .glb tried in "Probar
 * personaje") big on screen, in any posture, with any of the game's clothes on, to look at the technical
 * side up close (how each piece sits, follows the joints, clips). Drag to turn round it, wheel or pinch
 * to zoom; quick views for the whole body, the head and the feet.
 */

const CATEGORY_NAMES: Record<OutfitCategory, string> = { gorra: "Gorra", remera: "Remera", pantalon: "Pantalón", zapas: "Zapas" };
const REST = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 } as const;
/** Quick views: where the camera looks and how far it is, in the rider's heights. */
const VIEWS = { cuerpo: { y: 0.5, dist: 2.3 }, cabeza: { y: 0.8, dist: 0.9 }, torso: { y: 0.5, dist: 1.1 }, pies: { y: 0.08, dist: 0.9 } } as const;
type View = keyof typeof VIEWS;
/** The glb tried in "Probar personaje". */
const OWN = "propio";

export function OutfitTryPanel() {
  const [riderId, setRiderId] = useState<string>(PLAYER_CATS[0]?.id ?? "gato_negro");
  const [own, setOwn] = useState<{ name: string; build: () => SkaterRig } | null>(null);
  const [outfit, setOutfit] = useState<Outfit>({});
  const [posture, setPosture] = useState<string>("");
  const [postureIds, setPostureIds] = useState<string[]>([]);
  const [spin, setSpin] = useState(false);
  const [view, setView] = useState<View>("cuerpo");
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** What the drawing loop reads every frame (so changing the clothes doesn't rebuild the scene). */
  const live = useRef({ outfit, posture, spin, view, yaw: 0.35, pitch: 0.12, zoom: 1, dirty: true });
  live.current.outfit = outfit;
  live.current.posture = posture;
  live.current.spin = spin;
  const byCategory = useMemo(() => Object.fromEntries(OUTFIT_CATEGORIES.map((c) => [c, OUTFIT_ITEMS.filter((i) => i.category === c)])) as unknown as Record<OutfitCategory, typeof OUTFIT_ITEMS>, []);

  // The glb tried in "Probar personaje" (kept in this browser), and the postures' names.
  useEffect(() => {
    void (async () => {
      const [{ loadTestRider, parseRider }, { DEFAULT_POSTURES }] = await Promise.all([import("@/lib/skate/render3d/custom-rider"), import("@/lib/skate/poses")]);
      setPostureIds(Object.keys(DEFAULT_POSTURES).filter((k) => !k.startsWith("_")));
      const stored = await loadTestRider();
      if (!stored) return;
      try {
        const parsed = await parseRider(stored.data);
        if (!parsed.report.error) setOwn({ name: stored.name, build: () => parsed.build() });
      } catch {
        // (a broken file: "Probar personaje" says so)
      }
    })();
  }, []);

  // The scene: rebuilt when the rider changes; the clothes, posture and camera change in place.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let raf = 0;
    let stop = false;
    let cleanup = () => {};
    void (async () => {
      const [{ buildSkater, poseSkater, writePose }, { applyOutfit }, { ToonPost }, { postures }, { loadRiderModels }] = await Promise.all([
        import("@/lib/skate/render3d/skater3d"),
        import("@/lib/skate/render3d/outfit3d"),
        import("@/lib/skate/render3d/toon"),
        import("@/lib/skate/poses"),
        import("@/lib/skate/render3d/rider-models"),
      ]);
      await loadRiderModels();
      if (stop) return;
      let rig: SkaterRig;
      try {
        rig = riderId === OWN && own ? own.build() : buildSkater(riderId as CharacterId);
      } catch (e) {
        setError(`No pude armar el personaje: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
      setError(null);
      // (a model rider wears the clothes made for the black cat)
      const kind: CharacterId = riderId === OWN ? "gato_negro" : (riderId as CharacterId);
      THREE.ColorManagement.enabled = false;
      const renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false });
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xf4f2ec);
      scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.6));
      const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
      sun.position.set(-8, 14, 12);
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.2);
      fill.position.set(10, 6, -6);
      scene.add(fill);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshLambertMaterial({ color: 0xd9d4c8 }));
      floor.rotation.x = -Math.PI / 2;
      scene.add(floor);
      scene.add(rig.root);
      // (its height, standing, for the views)
      poseSkater(rig, REST, 0, 1);
      rig.root.updateMatrixWorld(true);
      const tall = Math.max(4, new THREE.Box3().setFromObject(rig.root).max.y);
      const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 300);
      const focus = new THREE.Vector3();
      const post = new ToonPost({ fxaa: true });
      let size = { w: 0, h: 0 };
      let worn = "";
      const frame = (now: number) => {
        const L = live.current;
        const w = c.clientWidth || 800;
        const h = c.clientHeight || 600;
        if (w !== size.w || h !== size.h) {
          size = { w, h };
          renderer.setPixelRatio(dpr);
          renderer.setSize(w, h, false);
          post.resize(w, h, dpr);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        }
        const t = now / 1000;
        // Standing (or walking, for the walk postures), then the posture picked written over it.
        const walking = L.posture.startsWith("walk");
        poseSkater(rig, { ...REST, walking, speed: walking ? 30 : 0, time: t, pushClock: t }, 0, 1);
        const p = L.posture ? (postures.get() as Record<string, unknown>)[L.posture] : undefined;
        if (p) writePose(rig, p as Parameters<typeof writePose>[1]);
        const key = JSON.stringify(L.outfit);
        if (key !== worn) {
          worn = key;
          applyOutfit(rig, kind, L.outfit);
        }
        if (L.spin) L.yaw += 0.006;
        const v = VIEWS[L.view];
        const dist = v.dist * tall * L.zoom;
        // (the head and the torso followed where the posture puts them)
        rig.root.updateMatrixWorld(true);
        const part = L.view === "cabeza" ? rig.head : L.view === "torso" ? rig.body : null;
        const y = part ? part.getWorldPosition(focus).y + (L.view === "cabeza" ? tall * 0.05 : 0) : v.y * tall;
        camera.position.set(Math.sin(L.yaw) * Math.cos(L.pitch) * dist, y + Math.sin(L.pitch) * dist, Math.cos(L.yaw) * Math.cos(L.pitch) * dist);
        camera.lookAt(0, y, 0);
        post.render(renderer, scene, camera, t);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      cleanup = () => {
        cancelAnimationFrame(raf);
        scene.remove(rig.root);
        post.dispose();
        renderer.dispose();
      };
    })();
    return () => {
      stop = true;
      cleanup();
    };
  }, [riderId, own]);

  // Drag to turn round, wheel to zoom (two fingers: pinch).
  const drag = useRef<{ x: number; y: number; pinch: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag.current = { x: e.clientX, y: e.clientY, pinch: 0 };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const L = live.current;
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (drag.current.pinch > 0) L.zoom = Math.min(3, Math.max(0.25, L.zoom * (drag.current.pinch / d)));
      drag.current.pinch = d;
      return;
    }
    L.yaw -= (e.clientX - drag.current.x) * 0.01;
    L.pitch = Math.min(1.2, Math.max(-0.6, L.pitch + (e.clientY - drag.current.y) * 0.006));
    drag.current.x = e.clientX;
    drag.current.y = e.clientY;
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) drag.current = null;
  };

  const pickView = (v: View) => {
    setView(v);
    live.current.view = v;
    live.current.zoom = 1;
  };
  const select = "min-h-9 min-w-0 flex-1 rounded-md border-2 border-ink bg-card px-2 text-sm";
  return (
    <GbcPanel className="flex flex-col gap-3 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl uppercase leading-none">Probador de ropa</h2>
        <span className="text-sm text-muted-foreground">Cualquier personaje, grande, con la ropa del juego. Arrastrá para girar, rueda o pellizco para acercar.</span>
      </header>
      {error ? <p className="text-base text-primary">{error}</p> : null}
      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="flex flex-col gap-2 lg:w-72">
          <label className="flex items-center gap-2 text-sm">
            <span className="w-20 shrink-0 font-bold">Personaje</span>
            <select value={riderId} onChange={(e) => setRiderId(e.target.value)} className={select}>
              {own ? <option value={OWN}>Tu .glb ({own.name})</option> : null}
              {PLAYER_CATS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
            </select>
          </label>
          {OUTFIT_CATEGORIES.map((cat) => (
            <label key={cat} className="flex items-center gap-2 text-sm">
              <span className="w-20 shrink-0 font-bold">{CATEGORY_NAMES[cat]}</span>
              <select value={outfit[cat] ?? ""} onChange={(e) => setOutfit({ ...outfit, [cat]: e.target.value || undefined })} className={select}>
                <option value="">Nada</option>
                {byCategory[cat].map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                    {i.model ? " (modelo)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <span className="w-20 shrink-0 font-bold">Postura</span>
            <select value={posture} onChange={(e) => setPosture(e.target.value)} className={select}>
              <option value="">Parado</option>
              {postureIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Vista">
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => pickView(v)}
                className={`min-h-9 flex-1 rounded-md border-2 border-ink px-2 text-xs font-bold capitalize ${view === v ? "bg-primary text-primary-foreground" : "bg-card"}`}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <PixelButton tone="paper" className="px-3 py-2" onClick={() => setSpin(!spin)}>
              {spin ? "Frenar giro" : "Girar solo"}
            </PixelButton>
            <PixelButton tone="paper" className="px-3 py-2" onClick={() => setOutfit({})}>
              Sacar todo
            </PixelButton>
          </div>
          {own ? null : <p className="text-sm text-muted-foreground">Para probar tu propio modelo, cargalo arriba en "Probar personaje" y aparece en la lista.</p>}
        </div>
        <canvas
          ref={canvas}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onWheel={(e) => {
            live.current.zoom = Math.min(3, Math.max(0.25, live.current.zoom * Math.exp(e.deltaY * 0.001)));
          }}
          className="h-[70vh] min-h-80 w-full flex-1 touch-none rounded-lg border-[3px] border-ink"
        />
      </div>
    </GbcPanel>
  );
}
