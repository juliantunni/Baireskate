import { Filter, GlProgram, defaultFilterVert } from "pixi.js";

/**
 * Skate-video fisheye: a gentle barrel distortion (lines bow outward toward
 * the edges, the center keeps its size) and the round edge of the lens cutting
 * into the corners of the frame, like a VX1000 with a fisheye on.
 */
const fragment = /* glsl */ `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uInputClamp;
uniform float uStrength;
uniform float uLens;
uniform vec3 uRim;

void main() {
  vec2 frameUv = uOutputFrame.zw * uInputSize.zw;
  vec2 screen = vTextureCoord / frameUv;
  vec2 aspect = vec2(uOutputFrame.z / max(uOutputFrame.w, 1.0), 1.0);
  float diag = length(aspect);

  vec2 q = (screen - 0.5) * 2.0;
  // Radius normalized so the corners are at 1 whatever the aspect ratio.
  float r2 = dot(q * aspect, q * aspect) / (diag * diag);
  // Keep the middle of the longest edge exactly on the frame: only the corners fall outside.
  float edge = max(aspect.x, aspect.y) / diag;
  float norm = 1.0 + uStrength * edge * edge;
  vec2 src = q * (1.0 + uStrength * r2) / norm;

  vec2 uv = (src * 0.5 + 0.5) * frameUv;
  vec4 color = texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));

  float r = sqrt(r2);
  float inside = step(abs(src.x), 1.0) * step(abs(src.y), 1.0);
  float lens = (1.0 - smoothstep(uLens - 0.035, uLens, r)) * inside;
  // Light falls off toward the rim of the lens.
  float shade = 1.0 - smoothstep(uLens - 0.4, uLens, r) * 0.4;
  vec3 rgb = mix(uRim, color.rgb * shade, lens);
  finalColor = vec4(rgb, 1.0);
}
`;

/** Barrel strength: enough to read as a fisheye without warping the plaza much. */
const STRENGTH = 0.16;
/** Lens rim radius (corners of the screen = 1): the rim clips the four corners. */
const LENS_RADIUS = 0.955;

export class FisheyeFilter extends Filter {
  constructor(rim: number) {
    const glProgram = GlProgram.from({ vertex: defaultFilterVert, fragment, name: "fisheye-filter" });
    super({
      glProgram,
      resolution: "inherit",
      resources: {
        fisheyeUniforms: {
          uStrength: { value: STRENGTH, type: "f32" },
          uLens: { value: LENS_RADIUS, type: "f32" },
          uRim: { value: new Float32Array([((rim >> 16) & 255) / 255, ((rim >> 8) & 255) / 255, (rim & 255) / 255]), type: "vec3<f32>" },
        },
      },
    });
  }
}
