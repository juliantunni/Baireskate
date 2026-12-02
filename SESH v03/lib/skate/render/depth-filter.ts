import { Filter, GlProgram, defaultFilterVert } from "pixi.js";

/**
 * Depth of field for the low chase camera: the far (top) part of the screen,
 * where the skyline sits, goes soft and washes into a pale haze; the near
 * bottom edge blurs a touch, and the band where the skater stands stays sharp.
 */
const fragment = /* glsl */ `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uInputClamp;
uniform float uFarBlur;
uniform float uNearBlur;
uniform float uPixel;
uniform vec3 uHaze;

const int TAPS = 12;
const float GOLDEN = 2.39996323;

void main() {
  vec2 uv = vTextureCoord;
  vec2 frameUv = uOutputFrame.zw * uInputSize.zw;
  float sy = (uv / frameUv).y;

  // Low camera: the skyline and the far plaza (top quarter) go soft; the skater's band stays sharp.
  float far = 1.0 - smoothstep(0.06, 0.27, sy);
  float near = smoothstep(0.9, 1.0, sy);
  float radius = (far * uFarBlur + near * uNearBlur) * uPixel;

  vec4 color = texture(uTexture, uv);
  if (radius > 0.25) {
    vec4 acc = color;
    float total = 1.0;
    for (int i = 0; i < TAPS; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / float(TAPS)) * radius;
      float a = fi * GOLDEN;
      vec2 offset = vec2(cos(a), sin(a)) * r * uInputSize.zw;
      acc += texture(uTexture, clamp(uv + offset, uInputClamp.xy, uInputClamp.zw));
      total += 1.0;
    }
    color = acc / total;
  }

  float haze = far * 0.38;
  color.rgb = mix(color.rgb, uHaze * color.a, haze);
  finalColor = color;
}
`;

const FAR_BLUR_PX = 5.5;
const NEAR_BLUR_PX = 1.2;

export class DepthFilter extends Filter {
  constructor(pixelRatio: number, haze: number) {
    const glProgram = GlProgram.from({ vertex: defaultFilterVert, fragment, name: "depth-filter" });
    super({
      glProgram,
      resolution: "inherit",
      resources: {
        depthUniforms: {
          uFarBlur: { value: FAR_BLUR_PX, type: "f32" },
          uNearBlur: { value: NEAR_BLUR_PX, type: "f32" },
          uPixel: { value: pixelRatio, type: "f32" },
          uHaze: { value: new Float32Array([((haze >> 16) & 255) / 255, ((haze >> 8) & 255) / 255, (haze & 255) / 255]), type: "vec3<f32>" },
        },
      },
    });
  }
}
