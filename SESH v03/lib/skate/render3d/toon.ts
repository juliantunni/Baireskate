import * as THREE from "three";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";

/**
 * Toon look (cel shading), after the Shopify BFCM skate game: flat warm
 * colours, two or three hard shading steps, lavender shadows and thin dark ink
 * lines where surfaces fold or end.
 *
 *   - Materials: MeshToonMaterial with a 3-step ramp (shared).
 *   - Light: a warm sun with hard shadows, and a lavender ambient that is all
 *     a shadowed surface gets, so shadows read as soft purple, not black.
 *   - Ink: a post pass that finds edges in the depth and normals (ToonPost).
 */

let ramp: THREE.DataTexture | null = null;

/** Three hard steps: shade, mid, lit. */
function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const data = new Uint8Array([88, 88, 88, 255, 128, 128, 128, 255, 168, 168, 168, 255, 208, 208, 208, 255, 240, 240, 240, 255, 255, 255, 255, 255]);
  ramp = new THREE.DataTexture(data, 6, 1, THREE.RGBAFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

export function toonMaterial(color: number, options: { vertexColors?: boolean; transparent?: boolean; opacity?: number; side?: THREE.Side; map?: THREE.Texture } = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    map: options.map ?? null,
    gradientMap: toonRamp(),
    vertexColors: options.vertexColors ?? false,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
    depthWrite: !(options.transparent ?? false),
  });
}

/** Sun direction (from the target toward the sun), in three space (x, up, z). */
const SUN_DIR = new THREE.Vector3(-0.62, 1.15, 0.45).normalize();
const SHADOW_RANGE = 230;

export interface ToonLights {
  sun: THREE.DirectionalLight;
  ambient: THREE.AmbientLight;
  fill: THREE.DirectionalLight;
  /** Where the sun comes from (unit vector in three space, toward the sun). */
  sunDir: THREE.Vector3;
  /** Keep the shadow map centred on the action. */
  follow(x: number, h: number, y: number): void;
}

export function addToonLights(scene: THREE.Scene): ToonLights {
  // Light levels are in three's physical units (pi = full strength on a white surface).
  // What a surface in shadow still gets: a light lavender, like the reference's shadows.
  // Concrete under a highway: a modest ambient, a raking sun and a cool fill from the other side,
  // so every wall and transition shades from light to dark across its curve.
  const ambient = new THREE.AmbientLight(0xcfd0da, Math.PI * 0.56);
  scene.add(ambient);
  const sunDir = SUN_DIR.clone();
  const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.2);
  fill.position.set(0.75, 0.55, -0.6);
  scene.add(fill);
  const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera as THREE.OrthographicCamera;
  cam.left = -SHADOW_RANGE;
  cam.right = SHADOW_RANGE;
  cam.top = SHADOW_RANGE;
  cam.bottom = -SHADOW_RANGE;
  cam.near = 10;
  cam.far = 1400;
  // Enough offset that curved concrete never shades itself in stripes (shadow acne).
  sun.shadow.bias = -0.0015;
  sun.shadow.normalBias = 1.2;
  sun.shadow.radius = 3;
  scene.add(sun);
  scene.add(sun.target);
  return {
    sun,
    ambient,
    fill,
    sunDir,
    follow(x, h, y) {
      // Snap to shadow-map texels so the shadows don't shimmer as the camera moves.
      const texel = (SHADOW_RANGE * 2) / 2048;
      const sx = Math.round(x / texel) * texel;
      const sy = Math.round(y / texel) * texel;
      sun.target.position.set(sx, h, sy);
      sun.position.set(sx + sunDir.x * 600, h + sunDir.y * 600, sy + sunDir.z * 600);
      sun.target.updateMatrixWorld();
    },
  };
}

/** Layer for see-through things (glass, the mezzanine): drawn, but left out of the ink lines. */
export const NO_INK_LAYER = 1;

/**
 * Layer for cut-out things (the chain-link fence: wire and holes in one texture). They're inked
 * through their own normals material, which marks the wire (alpha 0) and keeps the holes: the lines
 * of what stands behind show through the holes only, never over the wire, and the wire gets none.
 */
export const CUTOUT_LAYER = 2;
let cutoutMap: THREE.Texture | null = null;

export function inkCutout(object: THREE.Object3D, map: THREE.Texture): THREE.Object3D {
  object.traverse((child: THREE.Object3D) => child.layers.set(CUTOUT_LAYER));
  cutoutMap = map;
  return object;
}

/** Keeps glass and other see-through things out of the ink pass. */
export function noInk(object: THREE.Object3D): THREE.Object3D {
  object.traverse((child: THREE.Object3D) => child.layers.set(NO_INK_LAYER));
  return object;
}

/** Everything in the group casts and receives shadows. */
export function shadows(object: THREE.Object3D, cast = true, receive = true): THREE.Object3D {
  object.traverse((child: THREE.Object3D) => {
    child.castShadow = cast;
    child.receiveShadow = receive;
  });
  return object;
}

// --- Ink lines ---------------------------------------------------------------------

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Where the fisheye takes a screen point from (the ink pass and the depth of field must agree). */
const fisheyeGlsl = /* glsl */ `
vec2 fisheyeUv(vec2 uv, float strength, float aspectX) {
  if (strength <= 0.0) return uv;
  vec2 aspect = vec2(aspectX, 1.0);
  float diag = length(aspect);
  vec2 q = (uv - 0.5) * 2.0;
  float r2 = dot(q * aspect, q * aspect) / (diag * diag);
  float edge = max(aspect.x, aspect.y) / diag;
  vec2 src = q * (1.0 + strength * r2) / (1.0 + strength * edge * edge);
  return src * 0.5 + 0.5;
}
`;

/** Where a point of the picture is in the world, and how far out of the map that is. */
const worldGlsl = /* glsl */ `
vec3 worldAt(vec2 uv, float d) {
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return (uCamWorld * vec4(v.xyz / v.w, 1.0)).xyz;
}
float outBy(vec3 w) {
  return length(max(max(-w.xz, w.xz - uMap.xy), 0.0));
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform vec3 uInk;
uniform float uHit;
uniform float uFisheye;
uniform float uAspect;
uniform float uInkScale;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uMap;
uniform vec3 uHaze;
uniform float uVeil;
/** Fog by distance from the camera (look panel): where it starts, where it's full, how much at full. */
uniform vec3 uFog;
uniform float uSpeedLines;
uniform float uTime;
/** The look panel (lib/skate/look.ts): brightness, contrast, saturation, warmth; vignette, chromatic aberration (px), grain, posterize steps. */
uniform vec4 uGrade;
uniform vec4 uFx;
varying vec2 vUv;
${worldGlsl}
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}

void main() {
  // Fisheye (chase cam): gentle barrel distortion, the lens rim darkening the corners.
  vec2 suv = vUv;
  float lens = 1.0;
  float shade = 1.0;
  if (uFisheye > 0.0) {
    vec2 aspect = vec2(uAspect, 1.0);
    float diag = length(aspect);
    vec2 q = (vUv - 0.5) * 2.0;
    float r2 = dot(q * aspect, q * aspect) / (diag * diag);
    float edge = max(aspect.x, aspect.y) / diag;
    float strength = uFisheye;
    vec2 src = q * (1.0 + strength * r2) / (1.0 + strength * edge * edge);
    suv = src * 0.5 + 0.5;
    float r = sqrt(r2);
    const float lensR = 0.97;
    lens = 1.0 - smoothstep(lensR - 0.03, lensR, r);
    shade = 1.0 - smoothstep(lensR - 0.45, lensR, r) * 0.35;
  }
  vec3 color = texture2D(tColor, suv).rgb;
  if (uFx.y > 0.0) {
    // (red and blue pulled apart toward the edges)
    vec2 off = (suv - 0.5) * uTexel * uFx.y * 2.0;
    color.r = texture2D(tColor, suv + off).r;
    color.b = texture2D(tColor, suv - off).b;
  }
  float z = viewZ(suv);
  vec4 n4 = texture2D(tNormal, suv);
  vec3 n = n4.xyz * 2.0 - 1.0;
  float depthEdge = 0.0;
  float normalEdge = 0.0;
  // Thicker lines up close, thinner far away.
  float w = mix(1.4, 0.8, smoothstep(150.0, 900.0, z)) * uInkScale;
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
    vec2 uv = suv + o * uTexel * w;
    // (a cut-out's wire next to it: no line along it)
    vec4 nn4 = texture2D(tNormal, uv);
    if (nn4.a < 0.5) continue;
    float zn = viewZ(uv);
    // Relative depth jump: silhouettes and the edges of boxes, rails, coping.
    depthEdge = max(depthEdge, (zn - z) / z);
    vec3 nn = nn4.xyz * 2.0 - 1.0;
    normalEdge = max(normalEdge, 1.0 - dot(n, nn));
  }
  float ink = max(smoothstep(0.035, 0.09, depthEdge), smoothstep(0.22, 0.5, normalEdge));
  // On a cut-out's wire: nothing of what's behind it drawn over it.
  if (n4.a < 0.5) ink = 0.0;
  // Fade the lines out into the distance and on the sky.
  ink *= 1.0 - smoothstep(1100.0, 2200.0, z);
  color = mix(color, uInk, ink * 0.85);
  // Out of the park the ground goes off into haze (what's tall still stands out of it).
  float depth = texture2D(tDepth, suv).x;
  if (uMap.z > 0.0 && depth < 0.9999) {
    vec3 at = worldAt(suv, depth);
    color = mix(color, uHaze, 0.9 * smoothstep(uMap.z * 0.4, uMap.z * 1.1, outBy(at)) * exp(-max(at.y, 0.0) / 60.0));
  }
  // Fog: what's far goes into the sky's haze (its lines with it; the sky is haze already).
  if (uFog.z > 0.0 && depth < 0.9999) color = mix(color, uHaze, uFog.z * smoothstep(uFog.x, uFog.y, z));
  color = mix(color, uHaze, uVeil);
  // Bail flash.
  color = mix(color, vec3(1.0, 0.45, 0.4), uHit * 0.35);
  // Speed lines: a few hairline white streaks rushing out from the middle with the camera (each lives
  // a moment, then another takes its place somewhere else), subtle and sparse.
  if (uSpeedLines > 0.0) {
    vec2 p = (vUv - 0.5) / uTexel;
    float R = length(p);
    float maxR = length(0.5 / uTexel);
    float turn = atan(p.y, p.x) / 6.2831853 + 0.5;
    const float bins = 64.0;
    float id = floor(turn * bins);
    const float life = 0.55;
    float h0 = fract(sin(id * 91.17) * 43758.5453);
    float cycle = uTime / life + h0;
    float c = floor(cycle);
    float f = fract(cycle);
    float h = fract(sin(id * 12.9898 + c * 78.233) * 43758.5453);
    float h2 = fract(sin(id * 39.3468 + c * 11.135) * 24634.6345);
    float lit = step(1.0 - 0.2 * uSpeedLines, h);
    // (its angle somewhere in its slice, its head running out and speeding up, a long thin tail)
    float a = ((id + 0.15 + 0.7 * h2) / bins - 0.5) * 6.2831853;
    float head = mix(0.25, 1.35, f * f) * maxR;
    float len = (0.22 + 0.25 * h) * maxR;
    float across = abs(p.x * sin(a) - p.y * cos(a));
    float onDir = step(0.0, p.x * cos(a) + p.y * sin(a));
    float alongK = clamp((R - (head - len)) / len, 0.0, 1.0) * step(R, head);
    float there = lit * onDir * alongK * smoothstep(0.22, 0.4, R / maxR) * sin(f * 3.14159) * uSpeedLines;
    // (a faint shade either side, so they read on the pale concrete too)
    float shadeK = there * (1.0 - smoothstep(1.0, 3.0, across)) * 0.18;
    float line = there * (1.0 - smoothstep(0.6, 1.4, across));
    color *= 1.0 - shadeK;
    color = mix(color, vec3(1.0), line * 0.9);
  }
  // The look panel's grade.
  color = (color - 0.5) * uGrade.y + 0.5 + uGrade.x;
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  color = mix(vec3(luma), color, uGrade.z);
  color += vec3(uGrade.w, uGrade.w * 0.2, -uGrade.w);
  if (uFx.w > 0.5) color = floor(color * uFx.w + 0.5) / uFx.w;
  if (uFx.z > 0.0) color += (fract(sin(dot(vUv * 913.7 + fract(uTime) * 37.1, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * uFx.z;
  if (uFx.x > 0.0) color *= 1.0 - uFx.x * smoothstep(0.35, 1.0, length((vUv - 0.5) * vec2(uAspect, 1.0)) / length(vec2(uAspect, 1.0) * 0.5));
  color = clamp(color, 0.0, 1.0);
  color = mix(vec3(0.07, 0.07, 0.09), color * shade, lens);
  gl_FragColor = vec4(color, 1.0);
}
`;

/**
 * Depth of field (pause and clips, graphics "Alta"): the inked picture blurred by how far each point is
 * from the focus (the skater). A gather over a golden-angle disc; a tap only counts if it is at least
 * about as blurred as the point, so the sharp skater doesn't smear a halo onto the background behind.
 */
const dofFragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform float uFisheye;
uniform float uAspect;
uniform float uFocus;
uniform float uSharpNear;
uniform float uSharpFar;
uniform float uFade;
uniform float uMaxBlur;
uniform float uAmount;
uniform float uOutside;
uniform float uTaps;
uniform vec3 uMap;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
varying vec2 vUv;
${worldGlsl}
${fisheyeGlsl}
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, fisheyeUv(uv, uFisheye, uAspect)).x;
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}
/** How far outside the park this point of the picture is (0 in it and just out of it, 1 at the limit; the sky is out). */
float outside(vec2 uv) {
  vec2 fuv = fisheyeUv(uv, uFisheye, uAspect);
  float d = texture2D(tDepth, fuv).x;
  if (d >= 0.9999) return 1.0;
  return smoothstep(uMap.z * 0.25, max(1.0, uMap.z), outBy(worldAt(fuv, d)));
}
float coc(vec2 uv) {
  float z = viewZ(uv);
  float far = (z - uFocus - uSharpFar) / uFade;
  float near = (uFocus - uSharpNear - z) / (uFade * 0.5);
  float c = clamp(max(far, near), 0.0, 1.0) * uAmount;
  if (uOutside > 0.0) c = max(c, outside(uv) * uOutside);
  return c;
}
void main() {
  float c = coc(vUv);
  vec3 sum = texture2D(tColor, vUv).rgb;
  float total = 1.0;
  if (c > 0.01) {
    float radius = c * uMaxBlur;
    for (int i = 1; i < 25; i++) {
      float fi = float(i);
      if (fi >= uTaps) break;
      float r = sqrt(fi / (uTaps - 1.0));
      float a = fi * 2.39996;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r * radius * uTexel;
      float w = smoothstep(c * 0.4, c * 0.8, coc(uv));
      sum += texture2D(tColor, uv).rgb * w;
      total += w;
    }
  }
  gl_FragColor = vec4(sum / total, 1.0);
}
`;

/** How the depth of field is set this frame (all in the game's units, 15 = 1 m). */
export interface DofSettings {
  /** 0 = off, 1 = full blur (the pause); in between while it eases. */
  amount: number;
  /** The distance in focus (camera to skater). */
  focus: number;
  /** Sharp this far nearer than the focus. */
  sharpNear: number;
  /** Sharp this far beyond the focus. */
  sharpFar: number;
  /** From sharp to fully blurred over this distance. */
  fade: number;
}

/**
 * Draws the scene, then its normals, then a full-screen pass that inks the
 * edges (same interface as the old pixel-art PostPass).
 */
export class ToonPost {
  private readonly color: THREE.WebGLRenderTarget;
  private readonly normal: THREE.WebGLRenderTarget;
  // Both sides: the pipe, the cradle and the ramps are open surfaces seen from either side; drawn one-sided
  // they'd be missing here, and the edges of whatever is behind them would be inked across them.
  private readonly normalMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  /** The normals of cut-out things: as MeshNormalMaterial, but nothing where their texture is clear. */
  private readonly cutoutMaterial = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { map: { value: null as THREE.Texture | null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        if (texture2D(map, vUv).a < 0.45) discard;
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        // (alpha 0 marks the wire: no ink on it, and no ink from it)
        gl_FragColor = vec4(n * 0.5 + 0.5, 0.0);
      }`,
  });
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private hitAt = -10;
  /** Antialiasing (FXAA) over the inked picture: the renderer has no MSAA, so lines and rails came out jagged. */
  private readonly inked: THREE.WebGLRenderTarget | null;
  private readonly fxaaMaterial: THREE.ShaderMaterial | null;
  private readonly fxaaScene = new THREE.Scene();
  /** Ink line width multiplier (supersampled "ultra": the drawn pixels per screen pixel). */
  get inkScale(): number {
    return Number(this.material.uniforms.uInkScale?.value ?? 1);
  }
  set inkScale(v: number) {
    if (this.material.uniforms.uInkScale) this.material.uniforms.uInkScale.value = v;
  }
  /** The look panel's grade (lib/skate/look.ts). */
  setGrade(g: { brightness: number; contrast: number; saturation: number; warmth: number; vignette: number; chroma: number; grain: number; posterize: number }): void {
    (this.material.uniforms.uGrade!.value as THREE.Vector4).set(g.brightness, g.contrast, g.saturation, g.warmth);
    (this.material.uniforms.uFx!.value as THREE.Vector4).set(g.vignette, g.chroma, g.grain, g.posterize);
  }
  /** Fog by distance (game units): starts at `near`, full (`amount` of the haze) at `far`; amount 0 = none. */
  setFog(near: number, far: number, amount: number): void {
    (this.material.uniforms.uFog!.value as THREE.Vector3).set(near, Math.max(near + 1, far), amount);
  }
  /** FXAA on or off right now (the graphics setting; only if it was built with it). */
  fxaaOn = true;
  /** Depth of field: the inked picture, then blurred (into `dofOut` when FXAA goes after it). */
  private readonly dofIn = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private readonly dofOut = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private readonly dofMaterial: THREE.ShaderMaterial;
  private readonly dofScene = new THREE.Scene();
  private height = 1;
  /** Set by the engine each frame (amount 0 = off: no extra passes at all). */
  dof: DofSettings = { amount: 0, focus: 100, sharpNear: 30, sharpFar: 30, fade: 200 };
  /** The depth of field's blur, this many times as wide. */
  blurScale = 1;
  /** The world outside the park, blurred this much while you play (0..1), more the further out. */
  outside = 0;
  /** The map's size, and how far out of it you can go (0: no haze round it). */
  readonly map = new THREE.Vector3();
  /** What the ground goes off into out there (the sky's haze). */
  readonly haze = new THREE.Color(0xffffff);
  /** The whole picture gone into it (0..1): at the limit, and as you come back in. */
  veil = 0;

  constructor(options: { fxaa?: boolean } = {}) {
    if (options.fxaa ?? true) {
      this.inked = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      this.fxaaMaterial = new THREE.ShaderMaterial({
        vertexShader: FXAAShader.vertexShader,
        fragmentShader: FXAAShader.fragmentShader,
        uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms),
        depthTest: false,
        depthWrite: false,
      });
      (this.fxaaMaterial.uniforms.tDiffuse as THREE.IUniform).value = this.inked.texture;
      this.fxaaScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fxaaMaterial));
    } else {
      this.inked = null;
      this.fxaaMaterial = null;
    }
    const depth = new THREE.DepthTexture(1, 1);
    this.color = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth, samples: 0 });
    this.normal = new THREE.WebGLRenderTarget(1, 1);
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        tColor: { value: this.color.texture },
        tNormal: { value: this.normal.texture },
        tDepth: { value: depth },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 3 },
        uFar: { value: 4000 },
        uInk: { value: new THREE.Color(0x2c2546) },
        uHit: { value: 0 },
        uFisheye: { value: 0 },
        uAspect: { value: 1 },
        uInkScale: { value: 1 },
        uMap: { value: this.map },
        uHaze: { value: this.haze },
        uVeil: { value: 0 },
        uFog: { value: new THREE.Vector3(0, 1, 0) },
        uSpeedLines: { value: 0 },
        uTime: { value: 0 },
        uGrade: { value: new THREE.Vector4(0, 1, 1, 0) },
        uFx: { value: new THREE.Vector4(0, 0, 0, 0) },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    this.dofMaterial = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: dofFragmentShader,
      uniforms: {
        tColor: { value: this.dofIn.texture },
        tDepth: { value: depth },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 3 },
        uFar: { value: 4000 },
        uFisheye: { value: 0 },
        uAspect: { value: 1 },
        uFocus: { value: 100 },
        uSharpNear: { value: 30 },
        uSharpFar: { value: 30 },
        uFade: { value: 200 },
        uMaxBlur: { value: 0 },
        uAmount: { value: 0 },
        uOutside: { value: 0 },
        uTaps: { value: 25 },
        uMap: { value: this.map },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.dofScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dofMaterial));
  }

  resize(width: number, height: number, pixelRatio: number): void {
    const w = Math.max(1, Math.round(width * pixelRatio));
    const h = Math.max(1, Math.round(height * pixelRatio));
    this.color.setSize(w, h);
    this.normal.setSize(w, h);
    this.inked?.setSize(w, h);
    this.dofIn.setSize(w, h);
    this.dofOut.setSize(w, h);
    this.height = h;
    (this.dofMaterial.uniforms.uTexel?.value as THREE.Vector2).set(1 / w, 1 / h);
    if (this.dofMaterial.uniforms.uAspect) this.dofMaterial.uniforms.uAspect.value = w / h;
    (this.fxaaMaterial?.uniforms.resolution?.value as THREE.Vector2 | undefined)?.set(1 / w, 1 / h);
    (this.material.uniforms.uTexel?.value as THREE.Vector2).set(1 / w, 1 / h);
    if (this.material.uniforms.uAspect) this.material.uniforms.uAspect.value = w / h;
  }

  /**
   * Where a point of the scene (NDC, -1..1) shows on the screen through the fisheye (NDC): the inverse of
   * fisheyeUv, so labels over the riders follow the bent picture. Also how much bigger it shows there.
   */
  throughLens(x: number, y: number): { x: number; y: number; grow: number } {
    const k = Number(this.material.uniforms.uFisheye?.value ?? 0);
    if (!(k > 0)) return { x, y, grow: 1 };
    const ax = Number(this.material.uniforms.uAspect?.value ?? 1);
    const d2 = ax * ax + 1;
    const edge = Math.max(ax, 1);
    const c = 1 + (k * edge * edge) / d2;
    // q (1 + k r2(q)) / c = p: solved by iterating q = p c / (1 + k r2(q)).
    let qx = x;
    let qy = y;
    for (let i = 0; i < 8; i++) {
      const r2 = (qx * qx * ax * ax + qy * qy) / d2;
      const f = c / (1 + k * r2);
      qx = x * f;
      qy = y * f;
    }
    const r2 = (qx * qx * ax * ax + qy * qy) / d2;
    return { x: qx, y: qy, grow: c / (1 + 3 * k * r2) };
  }

  /** The lens: off (0), or how strong its barrel is (the chase cams look through a fisheye; the close one more). */
  setFisheye(strength: number): void {
    if (this.material.uniforms.uFisheye) this.material.uniforms.uFisheye.value = Math.max(0, strength);
    if (this.dofMaterial.uniforms.uFisheye) this.dofMaterial.uniforms.uFisheye.value = Math.max(0, strength);
  }

  /** White speed lines from the edges: 0 (none) to 1 (going flat out). */
  setSpeedLines(amount: number, time: number): void {
    const u = this.material.uniforms;
    if (u.uSpeedLines) u.uSpeedLines.value = Math.max(0, Math.min(1, amount));
    if (u.uTime) u.uTime.value = time;
  }

  hit(now: number): void {
    this.hitAt = now;
  }

  /** `out`: where the finished picture goes (the canvas by default). */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, now: number, out: THREE.WebGLRenderTarget | null = null): void {
    const u = this.material.uniforms;
    if (u.uNear) u.uNear.value = camera.near;
    if (u.uFar) u.uFar.value = camera.far;
    if (u.uHit) u.uHit.value = Math.max(0, 1 - (now - this.hitAt) / 0.35);

    if (u.uVeil) u.uVeil.value = this.veil;

    camera.layers.enable(CUTOUT_LAYER);
    renderer.setRenderTarget(this.color);
    renderer.render(scene, camera);
    // (after drawing: the camera's matrices are this frame's)
    (u.uInvProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (u.uCamWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);

    // Normals pass: no sky, no shadows, transparent things left out.
    const background = scene.background;
    const fog = scene.fog;
    scene.background = null;
    scene.fog = null;
    scene.overrideMaterial = this.normalMaterial;
    camera.layers.disable(NO_INK_LAYER);
    camera.layers.disable(CUTOUT_LAYER);
    const shadowsOn = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.normal);
    renderer.setClearColor(0x8080ff, 1);
    renderer.clear();
    renderer.render(scene, camera);
    if (cutoutMap) {
      // The cut-out things over it, with their holes.
      const mask = camera.layers.mask;
      const autoClear = renderer.autoClear;
      camera.layers.set(CUTOUT_LAYER);
      this.cutoutMaterial.uniforms.map!.value = cutoutMap;
      scene.overrideMaterial = this.cutoutMaterial;
      renderer.autoClear = false;
      renderer.render(scene, camera);
      renderer.autoClear = autoClear;
      camera.layers.mask = mask;
    }
    renderer.shadowMap.autoUpdate = shadowsOn;
    camera.layers.enable(NO_INK_LAYER);
    camera.layers.enable(CUTOUT_LAYER);
    scene.overrideMaterial = null;
    scene.background = background;
    scene.fog = fog;

    if (this.dof.amount > 0.01 || this.outside > 0.01) {
      const d = this.dofMaterial.uniforms;
      const set = (k: string, v: number) => {
        if (d[k]) d[k].value = v;
      };
      set("uNear", camera.near);
      set("uFar", camera.far);
      set("uFocus", this.dof.focus);
      set("uSharpNear", this.dof.sharpNear);
      set("uSharpFar", this.dof.sharpFar);
      set("uFade", Math.max(1, this.dof.fade));
      // Up to 10 px of blur on a 1080-high picture, the same look at any resolution.
      set("uMaxBlur", 10 * this.blurScale * (this.height / 1080));
      set("uAmount", this.dof.amount);
      set("uOutside", this.outside);
      // (only the outside blurred: a lighter gather does, it's soft anyway)
      set("uTaps", this.dof.amount > 0.01 ? 25 : 13);
      (d.uInvProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      (d.uCamWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);
      renderer.setRenderTarget(this.dofIn);
      renderer.render(this.quadScene, this.quadCamera);
      const fxaa = this.inked && this.fxaaOn && this.fxaaMaterial;
      renderer.setRenderTarget(fxaa ? this.dofOut : out);
      renderer.render(this.dofScene, this.quadCamera);
      if (fxaa) {
        const t = this.fxaaMaterial.uniforms.tDiffuse as THREE.IUniform;
        t.value = this.dofOut.texture;
        renderer.setRenderTarget(out);
        renderer.render(this.fxaaScene, this.quadCamera);
        t.value = this.inked!.texture;
      }
    } else if (this.inked && this.fxaaOn) {
      renderer.setRenderTarget(this.inked);
      renderer.render(this.quadScene, this.quadCamera);
      renderer.setRenderTarget(out);
      renderer.render(this.fxaaScene, this.quadCamera);
    } else {
      renderer.setRenderTarget(out);
      renderer.render(this.quadScene, this.quadCamera);
    }
  }

  dispose(): void {
    this.color.dispose();
    this.normal.dispose();
    this.material.dispose();
    this.normalMaterial.dispose();
    this.cutoutMaterial.dispose();
    this.inked?.dispose();
    this.fxaaMaterial?.dispose();
    this.dofIn.dispose();
    this.dofOut.dispose();
    this.dofMaterial.dispose();
  }
}
