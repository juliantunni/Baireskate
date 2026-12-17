"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";
import { cn } from "@/lib/utils";
import { CHARACTERS, type CharacterId } from "@/lib/skate/prefs";
import {
  DEFAULT_POSTURES,
  PIECES,
  POSES_KEY,
  POSTURE_IDS,
  POSTURE_INFO,
  postures,
  type Joint,
  type PieceId,
  type Posture,
  type PostureId,
} from "@/lib/skate/poses";
import type { SkaterPoseInput, SkaterRig } from "@/lib/skate/render3d/skater3d";

/** The object a piece is in the stage: the board, the body's own torso group, or the rig's piece. */
const objectOf = (rig: SkaterRig, board: THREE.Object3D, p: PieceId): THREE.Object3D =>
  p === "board" ? board : p === "torso" ? ((rig.body.userData.torso as THREE.Object3D | undefined) ?? rig.body) : rig[p];
import { STALL_BOARD } from "@/lib/skate/physics";

/** Where the game puts the board (and lifts the rider) for this moment, before the posture's own change (engine3d, physics boardPose). */
function boardBase(input: SkaterPoseInput): { along: number; lift: number; pitch: number; roll: number; riderLift: number } {
  if (input.stall) {
    const b = STALL_BOARD[input.stall];
    const lift = b.lift;
    return {
      along: b.along,
      lift,
      pitch: b.pitch,
      roll: b.roll ?? 0,
      riderLift: input.stall === "invert" ? 0 : input.stall === "tail" || input.stall === "blunt" ? lift : lift * 0.4,
    };
  }
  if (input.airborne && input.grabbing) return { along: 0, lift: 5, pitch: 0, roll: 0, riderLift: 2 };
  if (input.ticTac) return { along: 0, lift: 0, pitch: 1.1, roll: 0, riderLift: 0 };
  return { along: 0, lift: 0, pitch: 0, roll: 0, riderLift: 0 };
}

/**
 * The postures editor (only on your computer and the previews): pick a posture and a piece (or click
 * it on the rider), turn and move it with the sliders and see it live, on any rider or the model being
 * tried. "Ver en movimiento" plays the game's own mixing around it. The edits stay in this browser;
 * "Probar en el park" opens the game with them (only you see them), and "Copiar JSON" hands them over.
 */

type Table = Record<PostureId, Posture>;
const PIECE_NAMES: Record<PieceId, string> = {
  body: "Cuerpo",
  head: "Cabeza",
  tail: "Cola",
  frontArm: "Brazo adelante",
  backArm: "Brazo atrás",
  frontLeg: "Pierna adelante",
  backLeg: "Pierna atrás",
  torso: "Torso",
  board: "Tabla",
};
const FIELDS: { k: keyof Joint; name: string; min: number; max: number; step: number }[] = [
  { k: "rx", name: "Giro X°", min: -180, max: 180, step: 1 },
  { k: "ry", name: "Giro Y°", min: -180, max: 180, step: 1 },
  { k: "rz", name: "Giro Z°", min: -180, max: 180, step: 1 },
  { k: "px", name: "Mover X", min: -8, max: 8, step: 0.05 },
  { k: "py", name: "Mover Y", min: -8, max: 14, step: 0.05 },
  { k: "pz", name: "Mover Z", min: -8, max: 8, step: 0.05 },
  { k: "sy", name: "Estirar", min: 0.3, max: 1.8, step: 0.01 },
];
const STRIDE = 14;
const BASE: SkaterPoseInput = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 };
const STALL_OF: Partial<Record<PostureId, SkaterPoseInput["stall"]>> = {
  stallTail: "tail",
  stallNose: "nose",
  stallRock: "rock",
  stallDisaster: "disaster",
  stallBlunt: "blunt",
  stallInvert: "invert",
  stallAxle: "axle",
};

/** What the game would be doing to show this posture alone (still), or around it (moving, at time t). */
function inputFor(id: PostureId, moving: boolean, t: number): SkaterPoseInput {
  const w = moving ? t : 0;
  const input: SkaterPoseInput = { ...BASE, time: w };
  const wave = (Math.sin(t * 2) + 1) / 2;
  switch (id) {
    case "crouch":
      return { ...input, crouch: moving ? wave : 1 };
    case "pushStart":
    case "pushKick":
      return { ...input, pushing: true, pushClock: moving ? t * 0.6 : id === "pushKick" ? Math.PI / 22 : 0 };
    case "air":
      return { ...input, airborne: true, crouch: moving ? wave * 0.5 : 0 };
    case "grab":
      return { ...input, grabbing: true, airborne: true };
    case "lean":
      return { ...input, lean: moving ? Math.sin(t * 1.5) : 1 };
    case "ticTac":
      return { ...input, ticTac: true };
    case "bail":
      return { ...input, bail: moving ? (t % 2) * 0.3 : 1 };
    case "walkA":
    case "walkB":
      return { ...input, walking: true, speed: 35, pushClock: moving ? t * 20 : id === "walkA" ? STRIDE / 4 : (3 * STRIDE) / 4 };
    case "walkAir":
      return { ...input, walking: true, airborne: true };
    default: {
      const stall = STALL_OF[id];
      return stall ? { ...input, stall, crouch: moving ? wave * 0.4 : 0 } : input;
    }
  }
}

/** Where a piece's joint sits in the body (its own position before the posture moves it). */
function jointBase(rig: SkaterRig, p: PieceId): THREE.Vector3 {
  if (p === "torso") {
    const t = rig.body.userData.torso as THREE.Object3D | undefined;
    return new THREE.Vector3(0, (t?.userData.hip as number | undefined) ?? 0, 0);
  }
  if (p === "board") return new THREE.Vector3();
  const o = rig[p];
  return ((o.userData.rest as THREE.Vector3 | undefined) ?? o.position).clone();
}

/** A piece's place and turn in the body for a joint (no stretching). */
function jointMatrix(rig: SkaterRig, p: PieceId, j: Joint): THREE.Matrix4 {
  const pos = jointBase(rig, p).add(new THREE.Vector3(j.px, j.py, j.pz));
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((j.rx * Math.PI) / 180, (j.ry * Math.PI) / 180, (j.rz * Math.PI) / 180, "XYZ"));
  return new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1));
}

const clone = (t: Table) => JSON.parse(JSON.stringify(t)) as Table;
const round = (v: number) => Math.round(v * 100) / 100;

/** Only what differs from the game's postures (what to hand over). */
function changes(t: Table) {
  const out: Partial<Record<PostureId, Partial<Record<PieceId, Partial<Joint>>>>> = {};
  for (const id of POSTURE_IDS)
    for (const piece of PIECES)
      for (const f of FIELDS) {
        const v = t[id][piece][f.k];
        if (Math.abs(v - DEFAULT_POSTURES[id][piece][f.k]) > 1e-6) ((out[id] ??= {})[piece] ??= {})[f.k] = round(v);
      }
  return out;
}

export function PoseEditorPanel() {
  const [table, setTable] = useState<Table>(() => clone(DEFAULT_POSTURES));
  const [id, setId] = useState<PostureId>("stand");
  const [piece, setPiece] = useState<PieceId | null>("frontArm");
  /** Pieces picked with shift after the active one: they move with it, as if hung from it. */
  const [followers, setFollowers] = useState<PieceId[]>([]);
  /** The rig on stage (where each piece's joint is, for moving the followers). */
  const rigRef = useRef<SkaterRig | null>(null);
  const [kind, setKind] = useState<CharacterId | "pj">("gato");
  const [hasPj, setHasPj] = useState(false);
  const [moving, setMoving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ id, piece, followers, moving, table });
  live.current = { id, piece, followers, moving, table };
  /** Picks a piece: alone, or (shift) added to the group following the active one; null clears. */
  const pick = (p: PieceId | null, shift: boolean) => {
    const { piece: active, followers: group } = live.current;
    if (!p) {
      setPiece(null);
      setFollowers([]);
      return;
    }
    if (!shift || !active) {
      setPiece(p);
      setFollowers([]);
      return;
    }
    if (p === active) return;
    if (p === "board" || active === "board") return setNote("La tabla no se agrupa con el cuerpo: movela sola.");
    if (active === "body") return setNote("El cuerpo ya mueve todo lo que cuelga de él. Para agrupar, activá \"Solo el torso\".");
    if (p === "body") p = "torso";
    if (p === active) return;
    setNote(null);
    setFollowers(group.includes(p) ? group.filter((q) => q !== p) : [...group, p]);
  };

  // The edits kept in this browser, and whether there's a model being tried.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(POSES_KEY);
      if (raw) {
        postures.set(JSON.parse(raw));
        setTable(clone(postures.get()));
      }
    } catch {
      // Nothing kept.
    }
    void import("@/lib/skate/render3d/custom-rider").then(async ({ loadTestRider }) => setHasPj(!!(await loadTestRider())));
    return () => postures.reset();
  }, []);
  useEffect(() => {
    postures.set(table);
    try {
      localStorage.setItem(POSES_KEY, JSON.stringify(changes(table)));
    } catch {
      // No storage: only for now.
    }
  }, [table]);

  // The stage: the rider on its board, dragged to turn, a click picks the piece under it.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let stop = false;
    let cleanup = () => {};
    void (async () => {
      const [{ buildSkater, poseSkater, boardOffset }, { buildBoardModel }, { ToonPost }, custom] = await Promise.all([
        import("@/lib/skate/render3d/skater3d"),
        import("@/lib/skate/render3d/board-model"),
        import("@/lib/skate/render3d/toon"),
        import("@/lib/skate/render3d/custom-rider"),
      ]);
      let rig: SkaterRig = buildSkater(kind === "pj" ? "gato" : kind);
      rigRef.current = rig;
      if (kind === "pj") {
        const stored = await custom.loadTestRider();
        const parsed = stored ? await custom.parseRider(stored.data) : null;
        if (parsed && !parsed.report.error) rig = rigRef.current = parsed.build();
      }
      if (stop) return;
      THREE.ColorManagement.enabled = false;
      const renderer = new THREE.WebGLRenderer({ canvas: c, antialias: false });
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = () => ({ w: c.clientWidth || 640, h: c.clientHeight || 480 });
      let { w: W, h: H } = size();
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
      // The floor: a soft round shadow (a grid would be inked into a mess).
      const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12, depthWrite: false }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = 0.02;
      scene.add(floor);
      const camera = new THREE.PerspectiveCamera(30, W / H, 1, 300);
      const post = new ToonPost({ fxaa: true });
      post.resize(W, H, dpr);
      const BOARD_SCALE = 0.85;
      const DECK = (3 - 1.2 + 0.5) * BOARD_SCALE;
      const stage = new THREE.Group();
      scene.add(stage);
      stage.add(rig.root);
      const board = buildBoardModel();
      board.group.scale.setScalar(BOARD_SCALE);
      board.group.position.y = 1.8 * BOARD_SCALE;
      stage.add(board.group);
      // The active piece glows orange, the ones following it a lighter orange (their own meshes, not
      // the pieces hung under them).
      let lit = "";
      const originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
      const own = (p: PieceId) => {
        const out: THREE.Mesh[] = [];
        const others = new Set(PIECES.filter((q) => q !== p && !(p === "body" && q === "torso")).map((q) => objectOf(rig, board.group, q)));
        const walk = (o: THREE.Object3D) => {
          if (others.has(o)) return;
          if (o instanceof THREE.Mesh) out.push(o);
          o.children.forEach(walk);
        };
        walk(objectOf(rig, board.group, p));
        return out;
      };
      const light = (p: PieceId | null, group: readonly PieceId[]) => {
        const key = `${p}|${group.join(",")}`;
        if (key === lit) return;
        for (const [m, mat] of originals) m.material = mat;
        originals.clear();
        const paint = (q: PieceId, hex: number) => {
          for (const m of own(q)) {
            if (originals.has(m)) continue;
            originals.set(m, m.material);
            const tint = (mat: THREE.Material) => {
              const c = mat.clone() as THREE.MeshToonMaterial;
              if (c.emissive) c.emissive.setHex(hex);
              return c;
            };
            m.material = Array.isArray(m.material) ? m.material.map(tint) : tint(m.material);
          }
        };
        if (p) paint(p, 0xc05000);
        for (const q of group) paint(q, 0xa07850);
        lit = key;
      };
      let yaw = 0.5;
      let pitch = 0.18;
      let dist = 46;
      const place = () => {
        camera.aspect = W / H;
        camera.updateProjectionMatrix();
        camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, 7 + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
        camera.lookAt(0, 7, 0);
      };
      place();
      // Drag to turn round, wheel to zoom, a click (no drag) picks a piece.
      let drag: { x: number; y: number; moved: boolean } | null = null;
      const down = (e: PointerEvent) => {
        drag = { x: e.clientX, y: e.clientY, moved: false };
        c.setPointerCapture(e.pointerId);
      };
      const move = (e: PointerEvent) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        yaw -= dx * 0.01;
        pitch = Math.max(-0.4, Math.min(1.3, pitch + dy * 0.01));
        drag.x = e.clientX;
        drag.y = e.clientY;
        place();
      };
      const up = (e: PointerEvent) => {
        if (drag && !drag.moved) {
          const r = c.getBoundingClientRect();
          const ray = new THREE.Raycaster();
          ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
          const hit = ray.intersectObjects([rig.root, board.group], true)[0];
          let found: PieceId | null = null;
          for (let o: THREE.Object3D | null = hit?.object ?? null; o && !found; o = o.parent) found = PIECES.find((p) => objectOf(rig, board.group, p) === o) ?? null;
          // The torso's meshes are the body's: picked as the body unless "solo el torso" is on. Off
          // the rider: nothing picked.
          if (found === "torso" && live.current.piece !== "torso" && !e.shiftKey) found = "body";
          pick(found, e.shiftKey);
        }
        drag = null;
      };
      const wheel = (e: WheelEvent) => {
        e.preventDefault();
        dist = Math.max(18, Math.min(90, dist * (1 + Math.sign(e.deltaY) * 0.1)));
        place();
      };
      c.addEventListener("pointerdown", down);
      c.addEventListener("pointermove", move);
      c.addEventListener("pointerup", up);
      c.addEventListener("wheel", wheel, { passive: false });
      const observer = new ResizeObserver(() => {
        ({ w: W, h: H } = size());
        renderer.setSize(W, H, false);
        post.resize(W, H, dpr);
        place();
      });
      observer.observe(c);
      let raf = 0;
      const frame = (now: number) => {
        const { id: pid, piece: pp, followers: fl, moving: mv } = live.current;
        const input = inputFor(pid, mv, now / 1000);
        const base = boardBase(input);
        poseSkater(rig, { ...input, x: base.along, lift: base.riderLift }, input.walking ? 0 : DECK, 1);
        board.group.visible = !input.walking;
        board.group.position.set(base.along, 1.8 * BOARD_SCALE + base.lift, 0);
        board.group.rotation.set(0, 0, 0);
        board.group.rotateX(base.roll);
        if (base.pitch) board.group.rotateZ(base.pitch * 0.32);
        boardOffset(rig, board.group, false);
        light(pp, fl);
        post.render(renderer, scene, camera, now / 1000);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      cleanup = () => {
        cancelAnimationFrame(raf);
        observer.disconnect();
        c.removeEventListener("pointerdown", down);
        c.removeEventListener("pointermove", move);
        c.removeEventListener("pointerup", up);
        c.removeEventListener("wheel", wheel);
        board.dispose();
        post.dispose();
        renderer.dispose();
      };
    })();
    return () => {
      stop = true;
      cleanup();
    };
  }, [kind]);

  const info = POSTURE_INFO[id];
  const walking = id.startsWith("walk");
  const usable = piece !== null && !(walking && piece === "board");
  const joint = piece ? table[id][piece] : null;
  const edited = useMemo(() => changes(table), [table]);
  const set = (k: keyof Joint, v: number) =>
    setTable((t) => {
      if (!piece) return t;
      const next = clone(t);
      const before = t[id][piece];
      next[id][piece][k] = v;
      // The followers move with the active piece, as if hung from it (turns and moves, not stretching).
      const rig = rigRef.current;
      if (rig && followers.length) {
        const D = jointMatrix(rig, piece, next[id][piece]).multiply(jointMatrix(rig, piece, before).invert());
        for (const f of followers) {
          const m = D.clone().multiply(jointMatrix(rig, f, t[id][f]));
          const pos = new THREE.Vector3();
          const q = new THREE.Quaternion();
          m.decompose(pos, q, new THREE.Vector3());
          const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
          const at = jointBase(rig, f);
          const j = next[id][f];
          j.rx = round((e.x * 180) / Math.PI);
          j.ry = round((e.y * 180) / Math.PI);
          j.rz = round((e.z * 180) / Math.PI);
          j.px = round(pos.x - at.x);
          j.py = round(pos.y - at.y);
          j.pz = round(pos.z - at.z);
        }
      }
      return next;
    });
  const resetThis = () =>
    setTable((t) => {
      const next = clone(t);
      next[id] = JSON.parse(JSON.stringify(DEFAULT_POSTURES[id])) as Posture;
      return next;
    });
  const json = JSON.stringify(edited, null, 1);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setNote("JSON copiado: pegalo en el chat.");
    } catch {
      setNote("No pude copiar: usá Descargar.");
    }
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = "posturas.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <GbcPanel className="flex flex-col gap-3 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl uppercase leading-none">Posturas</h2>
        <span className="text-sm text-muted-foreground">Arrastrá para girar la vista, rueda para zoom, click en una pieza para elegirla.</span>
        <span className="flex-1" />
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as CharacterId | "pj")}
          className="rounded-lg border-[3px] border-ink bg-card px-2 py-1.5 font-display text-[13px] uppercase text-card-foreground"
          aria-label="Personaje"
        >
          {CHARACTERS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          {hasPj ? <option value="pj">Tu modelo</option> : null}
        </select>
      </header>
      <div className="flex flex-col gap-3 lg:flex-row">
        <ul className="flex flex-row flex-wrap gap-1 lg:w-48 lg:flex-col">
          {POSTURE_IDS.map((p) => (
            <li key={p}>
              <button
                type="button"
                onClick={() => setId(p)}
                className={cn(
                  "w-full rounded-md border-2 border-ink px-2 py-1 text-left text-sm leading-tight",
                  p === id ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground",
                )}
              >
                {POSTURE_INFO[p].name}
                {edited[p] ? " •" : ""}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-1 flex-col gap-2">
          <canvas ref={canvas} className="aspect-[4/3] w-full touch-none rounded-lg border-[3px] border-ink" />
          <p className="text-sm leading-snug">
            <b>{info.name}.</b> {info.text}

          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={moving} onChange={(e) => setMoving(e.target.checked)} />
            Ver en movimiento (como la mezcla el juego)
          </label>
        </div>
        <div className="flex flex-col gap-2 lg:w-80">
          <div className="flex flex-wrap gap-1">
            {PIECES.filter((p) => p !== "torso").map((p) => (
              <button
                key={p}
                type="button"
                onClick={(e) => pick(p, e.shiftKey)}
                className={cn(
                  "rounded-md border-2 border-ink px-2 py-1 text-sm",
                  p === piece || (p === "body" && piece === "torso")
                    ? "bg-primary text-primary-foreground"
                    : followers.includes(p) || (p === "body" && followers.includes("torso"))
                      ? "bg-primary/35 text-card-foreground"
                      : "bg-card text-card-foreground",
                )}
              >
                {PIECE_NAMES[p]}
              </button>
            ))}
          </div>
          {piece === "body" || piece === "torso" ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={piece === "torso"}
                onChange={(e) => {
                  setPiece(e.target.checked ? "torso" : "body");
                  setFollowers([]);
                }}
              />
              Solo el torso: gira desde la cadera sin mover cabeza, brazos, piernas ni cola
            </label>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Shift + click suma piezas que siguen a la activa (naranja), como si colgaran de ella. Click afuera del muñeco deselecciona.
          </p>
          {piece === null ? <p className="text-sm text-primary">Elegí una pieza.</p> : null}
          {piece === null || usable ? null : <p className="text-sm text-primary">Caminando, la tabla va bajo el brazo: no se mueve desde acá.</p>}
          {piece === "board" && usable ? (
            <p className="text-sm text-muted-foreground">Se suma a donde el juego ya pone la tabla en ese momento. X va hacia la nariz, Y hacia arriba.</p>
          ) : null}
          {FIELDS.filter((f) => !(piece === "board" && f.k === "sy")).map((f) => (
            <label key={f.k} className={cn("flex items-center gap-2 text-sm", !usable && "opacity-50")}>
              <span className="w-20 shrink-0">{f.name}</span>
              <input type="range" disabled={!usable} min={f.min} max={f.max} step={f.step} value={joint?.[f.k] ?? 0} onChange={(e) => set(f.k, Number(e.target.value))} className="min-w-0 flex-1" />
              <input
                type="number"
                step={f.step}
                value={round(joint?.[f.k] ?? 0)}
                disabled={!usable}
                onChange={(e) => set(f.k, Number(e.target.value))}
                className="w-16 rounded border-2 border-ink bg-card px-1 text-right text-card-foreground"
              />
            </label>
          ))}
          <div className="mt-1 flex flex-wrap gap-2">
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={resetThis}>
              Restablecer esta
            </PixelButton>
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => setTable(clone(DEFAULT_POSTURES))}>
              Restablecer todas
            </PixelButton>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={kind === "pj" ? "/?poses&pj" : "/?poses"}
              className="rounded-lg border-[3px] border-ink bg-primary px-3 py-2 font-display text-[13px] uppercase text-primary-foreground shadow-[3px_3px_0_0_var(--ink)]"
            >
              Probar en el park
            </a>
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => void copy()} disabled={!Object.keys(edited).length}>
              Copiar JSON
            </PixelButton>
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={download} disabled={!Object.keys(edited).length}>
              Descargar
            </PixelButton>
          </div>
          {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
          <p className="text-sm text-muted-foreground">
            Los cambios quedan en este navegador. En el park los ves solo vos; para que queden en el juego, pasame el JSON.
          </p>
        </div>
      </div>
    </GbcPanel>
  );
}
