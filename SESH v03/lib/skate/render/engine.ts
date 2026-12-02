import { Application, Container, RendererType, TextureSource } from "pixi.js";
import { attachPlayfieldInput } from "../playfield-input";
import { sfx } from "../audio/sfx";
import { SESSION_SECONDS } from "../constants";
import { hud } from "../hud-store";
import { controls } from "../input";
import { clamp } from "../math";
import { SkaterSim, horizontalSpeed, type SkateEvent } from "../physics";
import { ComboTracker } from "../score";
import { session } from "../session";
import { THEME, WORLD_H, WORLD_W, isSlow } from "../world";
import { Camera } from "./camera";
import { CrtFilter } from "./crt-filter";
import { DepthFilter } from "./depth-filter";
import { FisheyeFilter } from "./fisheye-filter";
import { SkateFx } from "./fx";
import { Backdrop, Buildings, City, GroundPlane, HighwayDeck, MetalBars, ObstacleMeshes, PoolMask, type SortFocus } from "./scene";
import { createSkaterTextures, destroySkaterTextures, SPRITE_H } from "./skater-sprite";
import { INK, SkaterView, WARN } from "./skater-view";
import { createParkTextures, destroyParkTextures } from "./textures";

const STEP = 1 / 120;
const MAX_STEPS = 8;
/** Pale distance haze the far edge of the 2.5D view fades into (Ragnarena's). */
const WORLD_HAZE = 0xdce4d4;
const LOOK_AHEAD_S = 0.22;
/** Underside of the highway over the Villa Luro park (about 7.5 m up). */
const HIGHWAY_Z = 115;

export interface SkateEngine {
  destroy(): void;
}

export async function createSkateEngine(container: HTMLElement, fontFamily: string): Promise<SkateEngine> {
  TextureSource.defaultOptions.scaleMode = "nearest";
  const app = new Application();
  await app.init({
    resizeTo: container,
    preference: "webgl",
    background: INK,
    antialias: false,
    roundPixels: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
  });
  app.canvas.style.display = "block";
  app.canvas.style.touchAction = "none";
  app.canvas.setAttribute("aria-label", THEME === "kitchen" ? "Cocina para patinar" : "Skatepark bajo la autopista");
  app.canvas.setAttribute("role", "img");
  container.appendChild(app.canvas);

  const textures = createParkTextures();
  const skaterTextures = createSkaterTextures();
  const backdrop = new Backdrop(THEME);
  const ground = new GroundPlane(textures.ground);
  const entities = new Container({ sortableChildren: true });
  // Far scenery behind everything: the city around the underpass.
  const far = new Container({ sortableChildren: true });
  // Sunken pools: drawn after the floor, clipped to their opening at floor level.
  const pools = new Container({ sortableChildren: true });
  const poolMask = new PoolMask();
  const obstacles = new ObstacleMeshes(textures.atlas, entities, pools);
  const bars = new MetalBars(entities);
  const kitchen = THEME === "kitchen" ? new Buildings(entities) : null;
  const city = THEME === "underpass" ? new City(far) : null;
  const deck = THEME === "underpass" ? new HighwayDeck(HIGHWAY_Z, -260, -120, WORLD_W + 260, WORLD_H + 120) : null;
  const skater = new SkaterView(skaterTextures, fontFamily);
  entities.addChild(skater.shadow, skater.root);
  const world = new Container();
  world.addChild(backdrop.g, far, ground.mesh);
  if (deck) world.addChild(deck.g);
  if (!poolMask.empty) {
    world.addChild(pools, poolMask.g);
    pools.mask = poolMask.g;
  }
  world.addChild(entities);
  const fx = new SkateFx(fontFamily);
  const overlay = new Container();
  overlay.addChild(skater.overlay, fx.layer);
  app.stage.addChild(world, overlay);

  const crt = app.renderer.type === RendererType.WEBGL ? new CrtFilter(app.renderer.resolution) : null;
  if (crt) {
    // Fisheye first so the lens rim gets the same grain and fringing as the picture.
    app.stage.filters = [new FisheyeFilter(INK), crt];
    app.stage.filterArea = app.screen;
    world.filters = [new DepthFilter(app.renderer.resolution, WORLD_HAZE)];
    world.filterArea = app.screen;
  }

  const camera = new Camera();
  const focus: SortFocus = { x: 0, y: 0, z: 0, key: 0 };
  camera.resize(app.screen.width, app.screen.height);
  const onResize = (width: number, height: number) => camera.resize(width, height);
  app.renderer.on("resize", onResize);

  const sim = new SkaterSim();
  const combo = new ComboTracker();
  let timeLeft = SESSION_SECONDS;
  let accumulator = 0;
  let elapsed = 0;

  // --- Keyboard ---------------------------------------------------------------
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLElement && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA")) return;
    const phase = hud.getSnapshot().phase;
    if (event.code === "KeyR" && phase === "playing") {
      camera.recenter(sim.s.heading);
      return;
    }
    if (event.code === "Escape" || event.code === "KeyP") {
      if (phase === "playing") session.pause();
      else if (phase === "paused") session.resume();
      return;
    }
    if (phase !== "playing") return;
    if (event.repeat && event.code === "Space") {
      event.preventDefault();
      return;
    }
    if (controls.keyDown(event.code)) event.preventDefault();
  };
  const onKeyUp = (event: KeyboardEvent) => controls.keyUp(event.code);
  const onBlur = () => {
    controls.releaseAll();
    session.pause();
  };
  const onVisibility = () => {
    if (document.hidden) onBlur();
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);

  // --- Playfield: drag = right stick; with a mouse, right button = push + left stick --
  const playfield = attachPlayfieldInput(app.canvas, {
    playing: () => hud.getSnapshot().phase === "playing",
    now: () => elapsed,
    recenter: () => camera.recenter(sim.s.heading),
    unlock: () => sfx.unlock(),
  });
  const trail = playfield.trail;

  // --- Events -> audio, effects, score -----------------------------------------
  const headLift = SPRITE_H + 6;
  const handle = (event: SkateEvent) => {
    combo.handle(event);
    const s = sim.s;
    switch (event.type) {
      case "pop":
        sfx.play("pop");
        fx.dust(s.x, s.y, s.z, 5, 0.7);
        break;
      case "trick":
        if (event.trick.roll !== 0 || event.trick.yaw !== 0) sfx.play("flip");
        fx.label(event.trick.name, s.x, s.y, s.z + 2);
        break;
      case "land":
        sfx.play("land");
        fx.dust(s.x, s.y, s.z, event.hard ? 12 : 7, event.hard ? 1.4 : 1);
        if (event.spin) fx.label(event.spin.name, s.x, s.y, s.z + 2, WARN);
        if (event.hard) camera.shake();
        break;
      case "stance":
        sfx.play("select");
        fx.label(`${event.switchStance ? "Switch" : "Regular"} · ${event.stance === "nollie" ? "Nollie" : "Ollie"}`, s.x, s.y, s.z + 2);
        break;
      case "manualStart":
      case "grabStart":
        fx.label(event.name, s.x, s.y, s.z + 2, WARN);
        break;
      case "grindStart":
        sfx.play("grindIn");
        fx.label(event.name, s.x, s.y, s.z + 2, WARN);
        fx.sparks(s.x, s.y, s.z, Math.cos(s.heading), Math.sin(s.heading), 10);
        break;
      case "bail":
        sfx.play("bail");
        crt?.hit();
        camera.shake();
        fx.dust(s.x, s.y, s.z, 14, 1.5);
        break;
      case "wallTap":
        sfx.play("hit");
        break;
      default:
        break;
    }
  };

  const resetRun = () => {
    sim.reset();
    camera.snapYaw(sim.s.heading);
    combo.reset();
    timeLeft = SESSION_SECONDS;
    accumulator = 0;
    controls.releaseAll();
    hud.update({ timeLeft: SESSION_SECONDS });
  };

  const frame = (dtMs: number) => {
    elapsed += dtMs / 1000;
    crt?.tick(dtMs);
    if (session.consumeReset()) resetRun();

    const phase = hud.getSnapshot().phase;
    const playing = phase === "playing";
    if (phase !== "paused") {
      accumulator = Math.min(accumulator + dtMs / 1000, STEP * MAX_STEPS);
      while (accumulator >= STEP) {
        sim.step(STEP, playing);
        for (const event of sim.drain()) handle(event);
        combo.tick(STEP, sim.s.mode);
        accumulator -= STEP;
      }
    }

    const s = sim.s;
    if (playing) {
      timeLeft -= dtMs / 1000;
      if (timeLeft <= 0) {
        timeLeft = 0;
        combo.finish(s.mode);
        controls.releaseAll();
        sfx.silenceLoops();
        sfx.play("fanfare");
        hud.update({ phase: "over", timeLeft: 0 });
      } else {
        hud.update({ timeLeft: Math.ceil(timeLeft) });
      }
    }

    hud.update({
      grinding: playing && s.mode === "grind",
      manualing: playing && s.mode === "ride" && s.manual !== null,
      stance: s.stance,
      switchStance: s.switchStance,
    });

    // Wheel and truck textures follow the simulation.
    if (playing) {
      const speed = horizontalSpeed(s);
      const rolling = s.mode === "ride" && speed > 8;
      sfx.setLoop("roll", rolling && !s.powerslide ? clamp(speed / 220, 0, 1) * (isSlow(s.x, s.y) ? 0.25 : 0.75) : 0);
      const grind = s.mode === "grind" ? s.grind : null;
      const powerslide = s.mode === "ride" && s.powerslide && speed > 10;
      sfx.setLoop("grind", grind && grind.style !== "slide" && grind.style !== "stall" ? 0.45 + clamp(grind.speed / 400, 0, 0.5) : 0);
      sfx.setLoop("slide", grind && grind.style === "slide" ? 0.5 + clamp(grind.speed / 400, 0, 0.5) : powerslide ? 0.3 + clamp(speed / 400, 0, 0.4) : 0);
      if (powerslide && Math.random() < 0.5) fx.dust(s.x, s.y, s.z, 1, 0.5);
      if (grind && grind.style !== "stall" && Math.random() < clamp(grind.speed / 140, 0.25, 1)) {
        const dirX = Math.cos(s.heading);
        const dirY = Math.sin(s.heading);
        fx.sparks(s.x, s.y, s.z, dirX, dirY, grind.style === "slide" ? 1 : 2);
      }
    }

    camera.update(dtMs);
    // Chase cam: swing around behind the direction of travel. Hold still while bailing or on a vert air.
    camera.steer(s.vx, s.vy, s.mode === "air", s.mode === "bail" || (s.mode === "air" && s.vert));
    camera.follow(s.x + s.vx * LOOK_AHEAD_S, s.y + s.vy * LOOK_AHEAD_S, s.z, s.mode === "air" || s.mode === "bail");
    focus.x = s.x;
    focus.y = s.y;
    focus.z = s.z;
    focus.key = camera.sortKey(s.x, s.y);
    backdrop.update(camera);
    ground.update(camera);
    kitchen?.update(camera);
    city?.update(camera);
    deck?.update(camera);
    if (!poolMask.empty) poolMask.update(camera);
    obstacles.update(camera, focus);
    bars.update(camera, focus);
    skater.update(s, camera, elapsed);
    fx.update(dtMs, camera, headLift);

    while (trail.length > 0 && elapsed - (trail[0]?.t ?? elapsed) > 0.35) trail.shift();
    fx.drawTrail(trail.map((point) => ({ x: point.x, y: point.y, age: elapsed - point.t })));
  };

  app.ticker.add((ticker) => frame(ticker.deltaMS));

  return {
    destroy() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      playfield.detach();
      document.removeEventListener("visibilitychange", onVisibility);
      app.renderer.off("resize", onResize);
      sfx.silenceLoops();
      skater.destroy();
      fx.destroy();
      obstacles.destroy();
      bars.destroy();
      kitchen?.destroy();
      city?.destroy();
      deck?.destroy();
      poolMask.destroy();
      backdrop.destroy();
      app.destroy({ removeView: true }, { children: true });
      destroyParkTextures(textures);
      destroySkaterTextures(skaterTextures);
    },
  };
}
