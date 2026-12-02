import { Filter, GlProgram, defaultFilterVert } from "pixi.js";

/**
 * Game-only half of the CRT look: chromatic fringing, grain, a slow
 * horizontal wobble and torn-signal glitches. Scanlines and the vignette live
 * in a DOM overlay so they also cover the HUD.
 */
const fragment = /* glsl */ `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uInputClamp;
uniform float uTime;
uniform float uGlitch;
uniform float uMotion;
uniform float uPixel;

float hash(float n) {
  return fract(sin(mod(n, 6283.0)) * 43758.5453);
}

vec4 sampleAt(vec2 uv) {
  return texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));
}

void main() {
  vec2 uv = vTextureCoord;
  vec2 frameUv = uOutputFrame.zw * uInputSize.zw;
  vec2 screen = uv / frameUv;
  float cssPx = uInputSize.z * uPixel;

  float wobble = sin(screen.y * 220.0 + uTime * 5.0) * 0.35 * uMotion;

  float band = floor(screen.y * 28.0);
  float tick = floor(uTime * 24.0);
  float torn = step(0.62, hash(band * 7.13 + tick));
  float tear = (hash(band * 3.71 + tick * 1.37) - 0.5) * 2.0;
  float shift = wobble + uGlitch * torn * tear * 18.0;
  uv.x += shift * cssPx;

  float split = (0.8 + uGlitch * 4.0) * cssPx;
  vec4 base = sampleAt(uv);
  float r = sampleAt(uv + vec2(split, 0.0)).r;
  float b = sampleAt(uv - vec2(split, 0.0)).b;
  vec3 color = vec3(r, base.g, b);

  float grainTime = floor(uTime * 30.0) * uMotion;
  float grain = hash(dot(floor(gl_FragCoord.xy / max(uPixel, 1.0)), vec2(12.9898, 78.233)) + grainTime * 17.0) - 0.5;
  color += grain * (0.06 + uGlitch * 0.1);

  float bleed = uGlitch * torn * step(0.85, hash(band + tick * 0.5));
  color = mix(color, color.gbr, bleed * 0.6);

  finalColor = vec4(color * base.a, base.a);
}
`;

const GLITCH_MIN_GAP_MS = 5_000;
const GLITCH_MAX_GAP_MS = 11_000;
const GLITCH_MS = 220;
const HIT_GLITCH_MS = 140;

export class CrtFilter extends Filter {
  private elapsed = 0;
  private nextGlitchAt = randomGap();
  private glitchUntil = 0;
  private readonly reducedMotion: boolean;

  constructor(pixelRatio: number) {
    const glProgram = GlProgram.from({ vertex: defaultFilterVert, fragment, name: "crt-filter" });
    super({
      glProgram,
      resolution: "inherit",
      resources: {
        crtUniforms: {
          uTime: { value: 0, type: "f32" },
          uGlitch: { value: 0, type: "f32" },
          uMotion: { value: 1, type: "f32" },
          uPixel: { value: pixelRatio, type: "f32" },
        },
      },
    });
    this.reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.uniforms.uMotion = this.reducedMotion ? 0 : 1;
  }

  private get uniforms(): Record<"uTime" | "uGlitch" | "uMotion" | "uPixel", number> {
    return this.resources.crtUniforms.uniforms;
  }

  /** A short tear when the local player gets hit doubles as damage feedback. */
  hit(): void {
    if (this.reducedMotion) return;
    this.glitchUntil = Math.max(this.glitchUntil, this.elapsed + HIT_GLITCH_MS);
  }

  tick(deltaMs: number): void {
    this.elapsed += deltaMs;
    this.uniforms.uTime = this.elapsed / 1000;
    if (this.reducedMotion) return;

    if (this.elapsed >= this.nextGlitchAt) {
      this.glitchUntil = this.elapsed + GLITCH_MS;
      this.nextGlitchAt = this.elapsed + randomGap();
    }
    const active = this.elapsed < this.glitchUntil;
    // Flicker on and off inside the burst so it reads as a bad signal, not a fade.
    this.uniforms.uGlitch = active && Math.random() > 0.25 ? 0.6 + Math.random() * 0.4 : 0;
  }
}

function randomGap(): number {
  return GLITCH_MIN_GAP_MS + Math.random() * (GLITCH_MAX_GAP_MS - GLITCH_MIN_GAP_MS);
}
