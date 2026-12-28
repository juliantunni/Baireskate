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
  ALL_POSTURE_IDS,
  POSTURE_IDS,
  POSTURE_INFO,
  type PostureTable,
  type TrickKeys,
  type TrickPosture,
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
import { TRICKS, type TrickId } from "@/lib/skate/tricks";
import { grindBoardTurn, type GrindFamily } from "@/lib/skate/poses";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";

/** Where the game puts the board (and lifts the rider) for this moment, before the posture's own change (engine3d, physics boardPose). */
export function boardBase(input: SkaterPoseInput): { along: number; lift: number; pitch: number; roll: number; riderLift: number; yaw?: number } {
  if (input.grind) {
    // (on the edge the trucks sit lower; slides go across it, crooked-type grinds a little turned,
    // tail and noseslides with only that end on it: physics boardPose)
    const f = input.grind;
    const drop = -0.5 * 0.85;
    const across = f === "Boardslide" || f === "Lipslide" || f === "Noseslide" || f === "Tailslide";
    const turned = f === "Crooked" || f === "Overcrook" || f === "Feeble" || f === "Smith";
    const along = f === "Tailslide" ? 4.5 : f === "Noseslide" ? -4.5 : 0;
    const pitch = f === "Tailslide" ? 0.45 : f === "Noseslide" ? -0.45 : 0;
    // (the way the game turns it for a regular rider, BS or FS: poses grindBoardTurn)
    const turn = grindBoardTurn(f, !!input.grindFS);
    return { along, lift: drop, pitch, roll: 0, riderLift: drop, yaw: across ? (Math.PI / 2) * turn : turned ? 0.55 * turn : 0 };
  }
  if (input.manual) return { along: 0, lift: 0, pitch: input.manual === "nose" ? -1 : 1, roll: 0, riderLift: 0 };
  if (input.trick) {
    // (physics boardPose, a regular rider: a kickflip rolls one full turn, a shove-it spins half a turn)
    const p = Math.min(1, Math.max(0, input.trick.t));
    const eased = 1 - (1 - p) * (1 - p);
    const lift = Math.sin(p * Math.PI) * 4;
    const def = TRICKS[input.trick.id];
    return { along: 0, lift, pitch: 0, roll: -def.roll * Math.PI * 2 * eased, riderLift: lift * 0.4, yaw: def.yaw * Math.PI * 2 * eased };
  }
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
  // (powersliding the game puts the board sideways: physics boardPose)
  if (input.powerslide) return { along: 0, lift: 0, pitch: 0, roll: 0, riderLift: 0, yaw: Math.PI / 2 };
  return { along: 0, lift: 0, pitch: 0, roll: 0, riderLift: 0 };
}

/**
 * The postures editor (only on your computer and the previews): pick a posture and a piece (or click
 * it on the rider), turn and move it with the sliders and see it live, on any rider or the model being
 * tried. "Ver en movimiento" plays the game's own mixing around it. The edits stay in this browser;
 * "Probar en el park" opens the game with them (only you see them), and "Copiar JSON" hands them over.
 */

type Table = PostureTable;
/** The trick a posture is (or is the in-between keyframe of). */
const trickOf = (id: PostureId): TrickPosture | null => (id.startsWith("trick_") ? ((id.endsWith("_mid") ? id.slice(0, -4) : id) as TrickPosture) : null);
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
  { k: "sy", name: "Estirar Y", min: 0.3, max: 1.8, step: 0.01 },
  { k: "sx", name: "Estirar X", min: 0.3, max: 1.8, step: 0.01 },
  { k: "sz", name: "Estirar Z", min: 0.3, max: 1.8, step: 0.01 },
];
const SCALES: (keyof Joint)[] = ["sx", "sy", "sz"];
const STRIDE = 14;
type Axis = "x" | "y" | "z";
/** The Blender-style move under way (G, R or S, then maybe an axis): where it started. */
type Modal = {
  mode: "g" | "r" | "s";
  /** The axis: in the parent's space (once) or the piece's own (twice); `plane`: Shift + axis, the other two. */
  axis: Axis | null;
  local: boolean;
  plane: boolean;
  piece: PieceId;
  start: Joint;
  table: Table;
  mouse: { x: number; y: number };
};
const MODE_NAME = { g: "Mover", r: "Girar", s: "Estirar" } as const;
const BASE: SkaterPoseInput = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 };
const STALL_OF: Partial<Record<PostureId, SkaterPoseInput["stall"]>> = {
  stallTail: "tail",
  stallNose: "nose",
  stallRock: "rock",
  stallDisaster: "disaster",
  stallBlunt: "blunt",
  stallNoseblunt: "noseblunt",
  stallInvert: "invert",
  stallAxle: "axle",
};

/** What the game would be doing to show this posture alone (still), or around it (moving, at time t). */
export function inputFor(id: PostureId, moving: boolean, t: number, keys?: TrickKeys): SkaterPoseInput {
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
    case "powerslideFS":
    case "powerslideBS":
      return { ...input, powerslide: id === "powerslideFS" ? 1 : -1, speed: 120 };
    case "manual":
    case "noseManual":
      return { ...input, manual: id === "manual" ? "tail" : "nose" };
    case "land":
      return { ...input, landing: moving ? Math.max(0, 1 - (t % 1.2) / 0.4) ** 2 : 1 };
    case "bail":
      return { ...input, bail: moving ? (t % 2) * 0.3 : 1 };
    case "walkA":
    case "walkB":
      return { ...input, walking: true, speed: 35, pushClock: moving ? t * 20 : id === "walkA" ? STRIDE / 4 : (3 * STRIDE) / 4 };
    case "walkAir":
      return { ...input, walking: true, airborne: true };
    default: {
      if (id.startsWith("grind_FS_")) return { ...input, grind: id.slice(9) as GrindFamily, grindFS: true };
      if (id.startsWith("grind_")) return { ...input, grind: id.slice(6) as GrindFamily };
      if (id.startsWith("grab_")) return { ...input, grabbing: true, airborne: true, grabName: id.slice(5) };
      if (id.startsWith("trick_")) {
        // Still: halfway through (where its posture counts all the way), or when its in-between keyframe
        // comes; moving: the trick over and over.
        const base = trickOf(id)!;
        const trick = base.slice(6) as TrickId;
        const still = id.endsWith("_mid") ? (keys?.[base]?.at ?? 0.25) : 0.5;
        return { ...input, airborne: true, trick: { id: trick, t: moving ? (t / (TRICKS[trick].duration * 2.5)) % 1.3 : still } };
      }
      const stall = STALL_OF[id];
      // (a noseblunt: the game turns the rider round on the board)
      return stall ? { ...input, stall, heading: stall === "noseblunt" ? Math.PI : 0, crouch: moving ? wave * 0.4 : 0 } : input;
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

const DEG = Math.PI / 180;
const HUD_KEY = "sesh-poses-hud";
const clone = (t: Table) => JSON.parse(JSON.stringify(t)) as Table;
const round = (v: number) => Math.round(v * 100) / 100;

/** Only what differs from the game's postures (what to hand over). */
function changes(t: Table) {
  const out: Partial<Record<PostureId, Partial<Record<PieceId, Partial<Joint>>>>> & { _keys?: TrickKeys } = {};
  if (t._keys) out._keys = t._keys;
  for (const id of ALL_POSTURE_IDS)
    for (const piece of PIECES)
      for (const f of FIELDS) {
        const v = t[id][piece][f.k];
        if (Math.abs(v - DEFAULT_POSTURES[id][piece][f.k]) > 1e-6) ((out[id] ??= {})[piece] ??= {})[f.k] = round(v);
      }
  return out;
}

export function PoseEditorPanel() {
  const initial = useRef<Table | null>(null);
  const [table, setTable] = useState<Table>(() => (initial.current ??= clone(DEFAULT_POSTURES)));
  const [id, setId] = useState<PostureId>("stand");
  const [piece, setPiece] = useState<PieceId | null>("frontArm");
  /** Pieces picked with shift after the active one: they move with it, as if hung from it. */
  const [followers, setFollowers] = useState<PieceId[]>([]);
  /** The rig on stage (where each piece's joint is, for moving the followers). */
  const rigRef = useRef<SkaterRig | null>(null);
  const [kind, setKind] = useState<CharacterId | "pj">("gato_negro");
  const [hasPj, setHasPj] = useState(false);
  const [moving, setMoving] = useState(false);
  // A trick seen at another moment of it (0..1), rider and board as the game moves them; null: its posture's own.
  const [scrub, setScrub] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** The view's switches (the HUD over it). */
  const [hud, setHud] = useState({ axes: true, xray: false, ends: true, dark: false });
  // The HUD's switches and the gizmo's mode, kept in this browser.
  const hudLoaded = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HUD_KEY);
      if (raw) {
        const v = JSON.parse(raw) as { hud?: Partial<typeof hud>; gizmo?: "rotate" | "translate" | "off" };
        if (v.hud) setHud((h) => ({ ...h, ...v.hud }));
        if (v.gizmo) setGizmo(v.gizmo);
      }
    } catch {
      // Nothing kept.
    }
    hudLoaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** The gizmo on the active piece: turning or moving it. */
  const [gizmo, setGizmo] = useState<"rotate" | "translate" | "off">("rotate");
  const hudFirst = useRef(true);
  useEffect(() => {
    // (not the first time: what was kept is still being read in)
    if (!hudLoaded.current || hudFirst.current) {
      hudFirst.current = false;
      return;
    }
    try {
      localStorage.setItem(HUD_KEY, JSON.stringify({ hud, gizmo }));
    } catch {
      // No storage.
    }
  }, [hud, gizmo]);
  const hudRef = useRef({ hud, gizmo });
  hudRef.current = { hud, gizmo };
  /** Undo and redo: the tables before (and after) each change (a slider's drag counts once). */
  const past = useRef<Table[]>([]);
  const future = useRef<Table[]>([]);
  const lastChange = useRef(0);
  /** A G/R/S move under way: "fresh" (its first change makes the undo step) or "held" (one step, already made). */
  const modalStep = useRef<"off" | "fresh" | "held">("off");
  const modalRef = useRef<Modal | null>(null);
  const [modalHint, setModalHint] = useState<string | null>(null);
  const [, setHistoryTick] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const loaded = useRef(false);
  // (another posture: back to its own moment)
  useEffect(() => setScrub(null), [id]);
  const live = useRef({ id, piece, followers, moving, table, scrub });
  live.current = { id, piece, followers, moving, table, scrub };
  /** Every edit goes through here: kept for undo (edits in quick succession as one). */
  const change = (fn: (t: Table) => Table) =>
    setTable((t) => {
      const next = fn(t);
      if (next === t) return t;
      const now = performance.now();
      const step = modalStep.current;
      if (step === "fresh" || (step === "off" && now - lastChange.current > 600)) {
        if (step === "fresh") modalStep.current = "held";
        past.current.push(t);
        if (past.current.length > 200) past.current.shift();
      }
      lastChange.current = now;
      future.current = [];
      setHistoryTick((n) => n + 1);
      return next;
    });
  const undo = () =>
    setTable((t) => {
      const prev = past.current.pop();
      if (!prev) return t;
      future.current.push(t);
      lastChange.current = 0;
      setHistoryTick((n) => n + 1);
      return prev;
    });
  const redo = () =>
    setTable((t) => {
      const next = future.current.pop();
      if (!next) return t;
      past.current.push(t);
      lastChange.current = 0;
      setHistoryTick((n) => n + 1);
      return next;
    });
  const undoRef = useRef({ undo, redo });
  undoRef.current = { undo, redo };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") && (el as HTMLInputElement).type !== "range" && (el as HTMLInputElement).type !== "checkbox") return;
      // (G, R, S: the stage's own keys, below)
      if (!(e.ctrlKey || e.metaKey) || modalRef.current) return;
      const k = e.key.toLowerCase();
      if (k === "c" || k === "v") {
        // Ctrl+C / Ctrl+V: the piece's parameters (not when there's text selected to copy).
        if (k === "c" && (window.getSelection()?.toString() ?? "")) return;
        e.preventDefault();
        if (k === "c") paramsRef.current.copy();
        else paramsRef.current.paste();
        return;
      }
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undoRef.current.undo();
      } else if (k === "y" || (k === "z" && e.shiftKey)) {
        e.preventDefault();
        undoRef.current.redo();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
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
      loaded.current = true;
    } catch {
      // Nothing kept.
    }
    void import("@/lib/skate/render3d/custom-rider").then(async ({ loadTestRider }) => setHasPj(!!(await loadTestRider())));
    return () => postures.reset();
  }, []);
  useEffect(() => {
    postures.set(table);
    // (not before what was kept has been read: it'd be written over with the defaults)
    if (!loaded.current || table === initial.current) return;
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
      const [{ buildSkater, poseSkater, boardOffset, carryBoard, WALK_STANDOFF }, { buildBoardModel }, { ToonPost }, custom] = await Promise.all([
        import("@/lib/skate/render3d/skater3d"),
        import("@/lib/skate/render3d/board-model"),
        import("@/lib/skate/render3d/toon"),
        import("@/lib/skate/render3d/custom-rider"),
      ]);
      await (await import("@/lib/skate/render3d/rider-models")).loadRiderModels();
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
      // Drawn over the inked picture (not inked): axes, the board's ends, the gizmo.
      const overlay = new THREE.Scene();
      const axes = new THREE.AxesHelper(12);
      overlay.add(axes);
      const pieceAxes = new THREE.AxesHelper(3);
      overlay.add(pieceAxes);
      const label = (text: string, color: string) => {
        const cv = document.createElement("canvas");
        cv.width = 128;
        cv.height = 48;
        const g = cv.getContext("2d")!;
        g.fillStyle = color;
        g.beginPath();
        g.roundRect(4, 4, 120, 40, 10);
        g.fill();
        g.fillStyle = "#fff";
        g.font = "bold 26px sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(text, 64, 25);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
        sp.scale.set(3.2, 1.2, 1);
        overlay.add(sp);
        return sp;
      };
      const noseTag = label("NOSE", "#e8731a");
      const tailTag = label("TAIL", "#3a3f5c");
      const gz = new TransformControls(camera, c);
      gz.setSize(0.8);
      gz.setSpace("local");
      overlay.add(gz.getHelper());
      // The gizmo works on a stand-in placed on the active piece each frame; what it does to it is
      // put into the piece's joint (so the posture, not the frame, changes).
      const proxy = new THREE.Object3D();
      proxy.userData.notTorso = true;
      scene.add(proxy);
      let proxyParent: THREE.Object3D | null = null;
      const proxyStart = { q: new THREE.Quaternion(), p: new THREE.Vector3() };
      gz.addEventListener("mouseDown", () => {
        // (each drag of the gizmo is its own undo step)
        lastChange.current = 0;
        proxyStart.q.copy(proxy.quaternion);
        proxyStart.p.copy(proxy.position);
      });
      gz.addEventListener("objectChange", () => {
        const pp = live.current.piece;
        if (!pp) return;
        // The change since the last frame, in the piece's own frame (turns) and its parent's (moves).
        const dq = proxyStart.q.clone().invert().multiply(proxy.quaternion);
        const dp = proxy.position.clone().sub(proxyStart.p);
        proxyStart.q.copy(proxy.quaternion);
        proxyStart.p.copy(proxy.position);
        applyRef.current(pp, (j) => {
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(j.rx * DEG, j.ry * DEG, j.rz * DEG, "XYZ")).multiply(dq);
          const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
          if (pp === "board") {
            // (the board's move is in its own frame, at its scale)
            const parentInv = proxy.quaternion.clone().invert();
            dp.applyQuaternion(parentInv).divideScalar(board.group.scale.x);
          }
          return { ...j, rx: round(e.x / DEG), ry: round(e.y / DEG), rz: round(e.z / DEG), px: round(j.px + dp.x), py: round(j.py + dp.y), pz: round(j.pz + dp.z) };
        });
      });
      // (for tests: where the active piece is on screen)
      (window as unknown as { __poseEd?: unknown }).__poseEd = {
        screenOf: () => {
          const v = proxy.getWorldPosition(new THREE.Vector3()).project(camera);
          const r = c.getBoundingClientRect();
          return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
        },
      };
      // Blender's G / R / S (mouse over the view), then X / Y / Z (once: the parent's axis, twice: the
      // piece's own, Shift: the other two). The mouse does it; click applies, right click or Esc undoes.
      const mouse = { x: 0, y: 0 };
      const track = (e: PointerEvent) => {
        mouse.x = e.clientX;
        mouse.y = e.clientY;
        if (modalRef.current) modalMove();
      };
      const AX: Record<Axis, THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
      const jq = (j: Joint) => new THREE.Quaternion().setFromEuler(new THREE.Euler(j.rx * DEG, j.ry * DEG, j.rz * DEG, "XYZ"));
      /** At the start: the joint's space in the world (moves), where the piece is, on screen. */
      let space = { L: new THREE.Matrix3(), Linv: new THREE.Matrix3(), frameQ: new THREE.Quaternion(), at: new THREE.Vector3(), center: { x: 0, y: 0 } };
      const toScreen = (w: THREE.Vector3) => {
        const v = w.clone().project(camera);
        const r = c.getBoundingClientRect();
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      };
      const rayAt = (x: number, y: number) => {
        const r = c.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
        return ray.ray;
      };
      const measure = (pp: PieceId, j: Joint) => {
        const target = objectOf(rig, board.group, pp);
        rig.root.updateMatrixWorld(true);
        board.group.updateMatrixWorld(true);
        const M = new THREE.Matrix4();
        const frameQ = new THREE.Quaternion();
        if (pp === "board") {
          // (the board's change is in its frame before the change, at its scale: boardOffset)
          frameQ.copy(board.group.quaternion).multiply(jq(j).invert());
          M.compose(new THREE.Vector3(), frameQ, new THREE.Vector3().setScalar(board.group.scale.x));
        } else {
          const parent = target.parent ?? scene;
          M.copy(parent.matrixWorld);
          parent.getWorldQuaternion(frameQ);
        }
        const L = new THREE.Matrix3().setFromMatrix4(M);
        const at = target.getWorldPosition(new THREE.Vector3());
        space = { L, Linv: L.clone().invert(), frameQ, at, center: toScreen(at) };
      };
      const hint = () => {
        const m = modalRef.current;
        if (!m) return setModalHint(null);
        const j = live.current.table[live.current.id][m.piece];
        const axis = m.axis ? `${m.plane ? "Shift+" : ""}${m.axis.toUpperCase()}${m.local ? " (propio)" : ""}` : "libre";
        const val =
          m.mode === "g"
            ? `X ${round(j.px)} · Y ${round(j.py)} · Z ${round(j.pz)}`
            : m.mode === "r"
              ? `${round(j.rx)}° · ${round(j.ry)}° · ${round(j.rz)}°`
              : `X ${round(j.sx ?? 1)} · Y ${round(j.sy)} · Z ${round(j.sz ?? 1)}`;
        setModalHint(`${MODE_NAME[m.mode]} · ${axis} · ${val} — click aplica, click derecho o Esc cancela`);
      };
      /** The joint the mouse says, from where the move started. */
      const modalJoint = (m: Modal): Joint => {
        const s = m.start;
        const dx = mouse.x - m.mouse.x;
        const dy = mouse.y - m.mouse.y;
        const axisJ = m.axis ? (m.local ? AX[m.axis].clone().applyQuaternion(jq(s)) : AX[m.axis].clone()) : null;
        if (m.mode === "g") {
          let d = new THREE.Vector3();
          if (axisJ && !m.plane) {
            // Along the axis: how far the mouse went along it, on screen.
            const w = axisJ.clone().applyMatrix3(space.L);
            const a = toScreen(space.at);
            const b = toScreen(space.at.clone().add(w));
            const sx = b.x - a.x;
            const sy = b.y - a.y;
            const len2 = sx * sx + sy * sy;
            if (len2 > 1e-4) d = axisJ.clone().multiplyScalar((dx * sx + dy * sy) / len2);
          } else {
            // Free (on the view's plane) or on the plane of the other two axes.
            const view = camera.getWorldDirection(new THREE.Vector3());
            let n = axisJ ? axisJ.clone().applyMatrix3(space.L).normalize() : view;
            if (Math.abs(n.dot(view)) < 0.08) n = view;
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, space.at);
            const p0 = rayAt(m.mouse.x, m.mouse.y).intersectPlane(plane, new THREE.Vector3());
            const p1 = rayAt(mouse.x, mouse.y).intersectPlane(plane, new THREE.Vector3());
            if (p0 && p1) {
              d = p1.sub(p0).applyMatrix3(space.Linv);
              if (axisJ) d.addScaledVector(axisJ, -d.dot(axisJ));
            }
          }
          return { ...s, px: round(s.px + d.x), py: round(s.py + d.y), pz: round(s.pz + d.z) };
        }
        const c0 = space.center;
        if (m.mode === "r") {
          // Round the piece's spot on screen: the angle the mouse turned.
          const a0 = Math.atan2(-(m.mouse.y - c0.y), m.mouse.x - c0.x);
          const a1 = Math.atan2(-(mouse.y - c0.y), mouse.x - c0.x);
          let ang = a1 - a0;
          ang = Math.atan2(Math.sin(ang), Math.cos(ang));
          const toCam = camera.getWorldDirection(new THREE.Vector3()).negate();
          // The axis in the joint's space (none: the view's), turned the way the mouse goes round it.
          const local = axisJ ?? toCam.clone().applyQuaternion(space.frameQ.clone().invert());
          const world = local.clone().applyQuaternion(space.frameQ);
          const sign = axisJ ? (world.dot(toCam) >= 0 ? 1 : -1) : 1;
          const q = new THREE.Quaternion().setFromAxisAngle(local.normalize(), ang * sign).multiply(jq(s));
          const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
          return { ...s, rx: round(e.x / DEG), ry: round(e.y / DEG), rz: round(e.z / DEG) };
        }
        // S: how much farther from the piece's spot the mouse is than when it started.
        const r0 = Math.max(24, Math.hypot(m.mouse.x - c0.x, m.mouse.y - c0.y));
        const f = Math.max(0.05, Math.hypot(mouse.x - c0.x, mouse.y - c0.y) / r0);
        const which = m.axis ? (m.plane ? (["x", "y", "z"] as Axis[]).filter((a) => a !== m.axis) : [m.axis]) : (["x", "y", "z"] as Axis[]);
        const out = { ...s };
        for (const a of which) {
          const k = `s${a}` as "sx" | "sy" | "sz";
          out[k] = round(Math.max(0.1, Math.min(4, (s[k] ?? 1) * f)));
        }
        return out;
      };
      const modalMove = () => {
        const m = modalRef.current;
        if (!m) return;
        const j = modalJoint(m);
        applyRef.current(m.piece, () => j);
        requestAnimationFrame(hint);
      };
      const modalEnd = (apply: boolean) => {
        const m = modalRef.current;
        if (!m) return;
        modalRef.current = null;
        if (!apply) {
          // Back to how it was (and the undo step it made, gone).
          if (modalStep.current === "held") past.current.pop();
          setTable(m.table);
          setNote("Cancelado.");
        }
        modalStep.current = "off";
        lastChange.current = 0;
        setHistoryTick((n) => n + 1);
        setModalHint(null);
      };
      const modalKey = (e: KeyboardEvent) => {
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") && (el as HTMLInputElement).type !== "range" && (el as HTMLInputElement).type !== "checkbox") return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.toLowerCase();
        const m = modalRef.current;
        if (m) {
          if (k === "escape") modalEnd(false);
          else if (k === "enter") modalEnd(true);
          else if (k === "x" || k === "y" || k === "z") {
            if (m.mode === "s" && m.piece === "board") return;
            // Same axis again: the piece's own; a third time: free. Shift: the other two.
            if (m.axis === k && m.plane === e.shiftKey) {
              if (m.local) m.axis = null;
              m.local = !m.local && m.axis !== null;
            } else {
              m.axis = k;
              m.local = false;
              m.plane = e.shiftKey;
            }
            if (!m.axis) {
              m.local = false;
              m.plane = false;
            }
            // (R with Shift + axis: turning on the other two's plane is turning round that axis)
            modalMove();
          } else if (k === "g" || k === "r" || k === "s") {
            if (k === "s" && m.piece === "board") return;
            m.mode = k;
            m.axis = null;
            m.local = m.plane = false;
            // (from where it started)
            applyRef.current(m.piece, () => m.start);
            modalMove();
          } else return;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (k !== "g" && k !== "r" && k !== "s") return;
        const r = c.getBoundingClientRect();
        if (mouse.x < r.left || mouse.x > r.right || mouse.y < r.top || mouse.y > r.bottom) return;
        const { piece: pp, id: pid, table: tb } = live.current;
        e.preventDefault();
        if (!pp) return setNote("Elegí una pieza primero (click en el muñeco).");
        if (pp === "board" && k === "s") return setNote("La tabla no se estira.");
        const start = { ...tb[pid][pp] };
        measure(pp, start);
        modalRef.current = { mode: k, axis: null, local: false, plane: false, piece: pp, start, table: tb, mouse: { ...mouse } };
        modalStep.current = "fresh";
        hint();
      };
      // Click: applies (and nothing else: no picking, no turning the view). Right click: cancels.
      const modalDown = (e: PointerEvent) => {
        if (!modalRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        modalEnd(e.button === 0);
        if (e.button === 2) eatMenu = true;
      };
      let eatMenu = false;
      const menu = (e: MouseEvent) => {
        if (modalRef.current || eatMenu) e.preventDefault();
        if (modalRef.current) modalEnd(false);
        eatMenu = false;
      };
      window.addEventListener("pointermove", track);
      window.addEventListener("keydown", modalKey, true);
      window.addEventListener("pointerdown", modalDown, true);
      window.addEventListener("contextmenu", menu, true);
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
        // On the gizmo: it's the gizmo's drag.
        if (gz.axis) return;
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
        const input = inputFor(pid, mv, now / 1000, live.current.table._keys);
        // (the trick at the moment the "Ver el truco" slider says)
        if (!mv && input.trick && live.current.scrub !== null) input.trick = { ...input.trick, t: live.current.scrub };
        const base = boardBase(input);
        poseSkater(rig, { ...input, x: base.along, lift: base.riderLift }, input.walking ? 0 : DECK, 1);
        if (input.walking) {
          // Carried, as in the park (the rider's feet there stand WALK_STANDOFF over the floor).
          carryBoard(board.group, 0, 0, -WALK_STANDOFF, 0, input.pushClock);
        } else {
          board.group.position.set(base.along, 1.8 * BOARD_SCALE + base.lift, 0);
          board.group.rotation.set(0, -(base.yaw ?? 0), 0);
          board.group.rotateX(base.roll);
          if (base.pitch) board.group.rotateZ(base.pitch * 0.32);
        }
        boardOffset(rig, board.group, false, input.stall === "noseblunt");
        // A no comply 180: the game turns the rider and board round by itself (the posture doesn't), so
        // moving, the whole stage swings round as in the park (physics noComply, TURNAROUND_S).
        const nc = mv && input.trick && (input.trick.id === "no_comply" || input.trick.id === "fs_no_comply") ? input.trick : null;
        stage.rotation.y = nc ? -(nc.id === "no_comply" ? 1 : -1) * Math.PI * Math.min(1, (nc.t * TRICKS[nc.id].duration) / 0.22) : 0;
        light(pp, fl);
        // The HUD's switches.
        const { hud: h, gizmo: gmode } = hudRef.current;
        scene.background = new THREE.Color(h.dark ? 0x23252f : 0xf8f8f0);
        (floor.material as THREE.MeshBasicMaterial).color.setHex(h.dark ? 0xffffff : 0x000000);
        (floor.material as THREE.MeshBasicMaterial).opacity = h.dark ? 0.08 : 0.12;
        rig.root.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (m.transparent !== h.xray) {
              m.transparent = h.xray;
              m.needsUpdate = true;
            }
            m.opacity = h.xray ? 0.45 : 1;
            m.depthWrite = !h.xray;
          }
        });
        axes.visible = h.axes;
        const target = pp ? objectOf(rig, board.group, pp) : null;
        pieceAxes.visible = h.axes && !!target;
        rig.root.updateMatrixWorld(true);
        board.group.updateMatrixWorld(true);
        if (target) {
          target.getWorldPosition(pieceAxes.position);
          target.getWorldQuaternion(pieceAxes.quaternion);
        }
        noseTag.visible = tailTag.visible = h.ends && board.group.visible;
        board.group.localToWorld(noseTag.position.set(7.4, 0.6, 0));
        board.group.localToWorld(tailTag.position.set(-7.4, 0.6, 0));
        // The gizmo's stand-in, where the active piece is (unless it's being dragged).
        if (target && gmode !== "off" && !modalRef.current) {
          if (!gz.dragging) {
            const parent = target.parent ?? scene;
            if (proxyParent !== parent) {
              parent.add(proxy);
              proxyParent = parent;
            }
            proxy.position.copy(target.position);
            proxy.quaternion.copy(target.quaternion);
          }
          if (gz.object !== proxy) gz.attach(proxy);
          gz.setMode(gmode);
          gz.getHelper().visible = true;
        } else {
          if (gz.object) gz.detach();
          gz.getHelper().visible = false;
        }
        post.render(renderer, scene, camera, now / 1000);
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(overlay, camera);
        renderer.autoClear = true;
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
        window.removeEventListener("pointermove", track);
        window.removeEventListener("keydown", modalKey, true);
        window.removeEventListener("pointerdown", modalDown, true);
        window.removeEventListener("contextmenu", menu, true);
        modalRef.current = null;
        modalStep.current = "off";
        gz.detach();
        gz.dispose();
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
  // The trick's in-between keyframe: on (starting where the curve went through then) or off.
  const trick = trickOf(id);
  const trickKey = trick ? table._keys?.[trick] : undefined;
  const setTrickKey = (on: boolean) => {
    if (!trick) return;
    lastChange.current = 0;
    change((t) => {
      const next = clone(t);
      const keys = { ...(next._keys ?? {}) };
      if (on) {
        const at = 0.25;
        keys[trick] = { on: true, at };
        const k = Math.sin(at * Math.PI);
        const mid = {} as Posture;
        for (const p of PIECES) {
          const a = t.crouch[p];
          const b = t[trick][p];
          mid[p] = { ...a };
          for (const f of Object.keys(a) as (keyof Joint)[]) mid[p][f] = round((a[f] ?? 1) + ((b[f] ?? 1) - (a[f] ?? 1)) * k);
        }
        next[`${trick}_mid`] = mid;
      } else delete keys[trick];
      next._keys = keys;
      return next;
    });
    setId(on ? `${trick}_mid` : trick);
  };
  const setTrickAt = (at: number) => {
    if (!trick) return;
    change((t) => ({ ...t, _keys: { ...(t._keys ?? {}), [trick]: { on: true, at } } }));
  };
  const usable = piece !== null;
  const joint = piece ? table[id][piece] : null;
  const edited = useMemo(() => changes(table), [table]);
  const set = (k: keyof Joint, v: number) => {
    if (!piece) return;
    const j = { ...table[id][piece], [k]: v };
    applyJoint(piece, () => j);
  };
  /** The active piece's joint changed (`to` from what it was), the followers carried along. */
  const applyJoint = (active: PieceId, to: (before: Joint) => Joint) =>
    change((t) => {
      const { id, followers } = live.current;
      const next = clone(t);
      const before = t[id][active];
      next[id][active] = to(before);
      const piece = active;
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
  const applyRef = useRef(applyJoint);
  applyRef.current = applyJoint;
  const paramsRef = useRef({ copy: () => {}, paste: () => {} });
  /** Copied parameters: the selected pieces (or the whole posture with none picked), and where from. */
  const [copied, setCopied] = useState<{ from: PostureId; pieces: Partial<Posture> } | null>(null);
  const copyParams = () => {
    const sel = piece ? [piece, ...followers] : [...PIECES];
    const pieces: Partial<Posture> = {};
    for (const p of sel) pieces[p] = { ...table[id][p] };
    setCopied({ from: id, pieces });
    const names = piece ? sel.map((p) => PIECE_NAMES[p].toLowerCase()).join(", ") : "toda la postura";
    setNote(`Copiado de ${POSTURE_INFO[id].name}: ${names}.`);
  };
  const pasteParams = () => {
    if (!copied) return;
    change((t) => {
      const next = clone(t);
      for (const [p, j] of Object.entries(copied.pieces) as [PieceId, Joint][]) next[id][p] = { ...j };
      return next;
    });
    setNote(`Pegado en ${POSTURE_INFO[id].name}.`);
  };
  paramsRef.current = { copy: copyParams, paste: pasteParams };
  /**
   * "Copiar postura en…": pick the postures to get this one's parameters (all of them) in the list (a
   * click: that one; shift + click: several), then confirm.
   */
  const [copyTo, setCopyTo] = useState(false);
  const [targets, setTargets] = useState<PostureId[]>([]);
  const pickTarget = (p: PostureId, shift: boolean) => {
    if (p === id) return;
    setTargets((t) => (shift ? (t.includes(p) ? t.filter((q) => q !== p) : [...t, p]) : [p]));
  };
  const cancelCopy = () => {
    setCopyTo(false);
    setTargets([]);
  };
  const confirmCopy = () => {
    if (!targets.length) return;
    change((t) => {
      const next = clone(t);
      for (const target of targets) next[target] = JSON.parse(JSON.stringify(t[id])) as Posture;
      return next;
    });
    setNote(`${POSTURE_INFO[id].name} copiada en: ${targets.map((q) => POSTURE_INFO[q].name).join(", ")}.`);
    cancelCopy();
  };
  useEffect(() => {
    if (!copyTo) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelCopy();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [copyTo]);
  const resetThis = () =>
    change((t) => {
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
        <span className="text-sm text-muted-foreground">Arrastrá para girar la vista, rueda para zoom, click en una pieza para elegirla. Con el mouse sobre la vista: G mueve, R gira, S estira (después X, Y o Z; dos veces: el eje propio; Shift+eje: los otros dos). Click aplica, click derecho o Esc cancela. Ctrl+C / Ctrl+V copian y pegan parámetros.</span>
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
        <ul className="flex flex-row flex-wrap gap-1 lg:max-h-[42rem] lg:w-52 lg:flex-col lg:flex-nowrap lg:overflow-y-auto lg:pr-1">
          {POSTURE_IDS.map((p) => (
            <li key={p}>
              <button
                type="button"
                onClick={(e) => (copyTo ? pickTarget(p, e.shiftKey) : setId(p))}
                className={cn(
                  "w-full rounded-md border-2 border-ink px-2 py-1 text-left text-sm leading-tight",
                  p === id || `${p}_mid` === id ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground",
                  copyTo && p !== id && "border-dashed border-primary hover:bg-primary/20",
                  copyTo && targets.includes(p) && "border-solid bg-primary/35",
                )}
              >
                {POSTURE_INFO[p].name}
                {edited[p] || edited[`${p}_mid` as PostureId] ? " •" : ""}
                {table._keys?.[p as TrickPosture]?.on ? " ◆" : ""}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-1 flex-col gap-2">
          <div className="relative">
            <canvas ref={canvas} className="aspect-[4/3] w-full touch-none rounded-lg border-[3px] border-ink" />
            {modalHint ? (
              <div className="pointer-events-none absolute bottom-12 left-2 right-2 rounded-md bg-ink/80 px-2 py-1 text-center text-[12px] text-card">{modalHint}</div>
            ) : (
              <div className="pointer-events-none absolute bottom-12 right-2 rounded-md bg-ink/50 px-2 py-0.5 text-[11px] text-card">G mover · R girar · S estirar · X/Y/Z eje · Shift+eje: los otros dos</div>
            )}
            <div className="absolute left-2 top-2 flex flex-col gap-1 rounded-md bg-ink/70 p-1.5 text-[12px] text-card">
              {(
                [
                  ["axes", "Ejes"],
                  ["xray", "Transparente"],
                  ["ends", "Nose / tail"],
                  ["dark", "Fondo oscuro"],
                ] as const
              ).map(([k, name]) => (
                <label key={k} className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={hud[k]} onChange={(e) => setHud((h) => ({ ...h, [k]: e.target.checked }))} />
                  {name}
                </label>
              ))}
              {hud.axes ? (
                <span className="mt-0.5 leading-tight">
                  <span className="text-[#ff5050]">X</span> nariz · <span className="text-[#50ff50]">Y</span> arriba · <span className="text-[#6a8cff]">Z</span> pecho
                </span>
              ) : null}
            </div>
            <div className="absolute right-2 top-2 flex gap-1">
              {(
                [
                  ["rotate", "Gizmo: girar"],
                  ["translate", "Gizmo: mover"],
                  ["off", "Sin gizmo"],
                ] as const
              ).map(([m, name]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setGizmo(m)}
                  className={cn("rounded-md border-2 border-ink px-2 py-0.5 text-[12px]", gizmo === m ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground")}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="absolute bottom-2 right-2 flex gap-1">
              <button
                type="button"
                onClick={undo}
                disabled={!past.current.length}
                title="Deshacer (Ctrl+Z)"
                className="rounded-md border-2 border-ink bg-card px-2 py-0.5 text-[12px] text-card-foreground disabled:opacity-40"
              >
                ↶ Deshacer
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!future.current.length}
                title="Rehacer (Ctrl+Y)"
                className="rounded-md border-2 border-ink bg-card px-2 py-0.5 text-[12px] text-card-foreground disabled:opacity-40"
              >
                Rehacer ↷
              </button>
            </div>
          </div>
          <p className="text-sm leading-snug">
            <b>{info.name}.</b> {info.text}

          </p>
          {trick ? (
            <div className="flex flex-col gap-1.5 rounded-md border-2 border-ink p-2 text-sm">
              <label className="flex items-center gap-2">
                <span className="w-28 shrink-0">Ver el truco en</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round((scrub ?? (id.endsWith("_mid") ? (trickKey?.at ?? 0.25) : 0.5)) * 100)}
                  onChange={(e) => setScrub(Number(e.target.value) / 100)}
                  className="min-w-0 flex-1"
                />
                <span className="w-10 text-right">{Math.round((scrub ?? (id.endsWith("_mid") ? (trickKey?.at ?? 0.25) : 0.5)) * 100)}%</span>
              </label>
              {scrub !== null ? (
                <p className="text-[12px] leading-snug text-muted-foreground">
                  Viendo el truco al {Math.round(scrub * 100)}%: la tabla y el cuerpo como los mueve el juego en ese momento. Lo que edites cambia la postura (el 50%).{" "}
                  <button type="button" className="underline" onClick={() => setScrub(null)}>
                    Volver a la postura
                  </button>
                </p>
              ) : null}
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={!!trickKey?.on} onChange={(e) => setTrickKey(e.target.checked)} />
                Keyframe intermedio (para modular el movimiento)
              </label>
              {trickKey?.on ? (
                <>
                  <div className="flex gap-1">
                    {(
                      [
                        [`${trick}_mid`, `Intermedio (${Math.round(trickKey.at * 100)}%)`],
                        [trick, "Truco (50%)"],
                      ] as [PostureId, string][]
                    ).map(([k, name]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setId(k)}
                        className={cn("rounded-md border-2 border-ink px-2 py-0.5 text-[12px]", id === k ? "bg-primary text-primary-foreground" : "bg-card text-card-foreground")}
                      >
                        Editar: {name}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2">
                    <span className="w-28 shrink-0">Momento del truco</span>
                    <input type="range" min={5} max={95} step={1} value={Math.round(trickKey.at * 100)} onChange={(e) => setTrickAt(Number(e.target.value) / 100)} className="min-w-0 flex-1" />
                    <span className="w-10 text-right">{Math.round(trickKey.at * 100)}%</span>
                  </label>
                  <p className="text-[12px] leading-snug text-muted-foreground">
                    0% sale de Agachado, 50% es la postura del truco, 100% vuelve a Agachado. El intermedio va donde lo pongas (antes del 50%: en la subida; después: en la bajada), con una curva suave entre los cuatro.
                  </p>
                </>
              ) : null}
            </div>
          ) : null}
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
          {piece === "board" && usable ? (
            <p className="text-sm text-muted-foreground">Se suma a donde el juego ya pone la tabla en ese momento. X va hacia la nariz, Y hacia arriba.</p>
          ) : null}
          {FIELDS.filter((f) => !(piece === "board" && SCALES.includes(f.k))).map((f) => (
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
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={copyParams} title="Las piezas elegidas (o toda la postura si no hay ninguna)">
              Copiar parámetros
            </PixelButton>
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={pasteParams} disabled={!copied}>
              Pegar parámetros
            </PixelButton>
            <PixelButton tone={copyTo ? "primary" : "paper"} className="px-2.5 py-2 text-[12px]" onClick={() => (copyTo ? cancelCopy() : setCopyTo(true))}>
              {copyTo ? "Cancelar (Esc)" : "Copiar postura en…"}
            </PixelButton>
            {copyTo ? (
              targets.length ? (
                <PixelButton className="px-2.5 py-2 text-[12px]" onClick={confirmCopy}>
                  ¿Copiar en {targets.length === 1 ? POSTURE_INFO[targets[0]!].name : `${targets.length} posturas`}?
                </PixelButton>
              ) : (
                <span className="self-center text-sm text-muted-foreground">Elegí en la lista (shift: varias)</span>
              )
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={resetThis}>
              Restablecer esta
            </PixelButton>
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => change(() => clone(DEFAULT_POSTURES))}>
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
