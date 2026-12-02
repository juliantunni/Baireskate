import * as THREE from "three";

/**
 * Low-resolution render + one full-screen pass: the 3D scene is drawn into a
 * small render target (that's the pixel-art look, and it's cheap on phones),
 * then stretched to the screen with nearest sampling through the skate-video
 * fisheye: gentle barrel distortion, the round lens rim cutting the corners,
 * a touch of colour fringing and grain.
 */
const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform vec2 uLowRes;
uniform float uAspect;
uniform float uTime;
uniform float uHit;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 aspect = vec2(uAspect, 1.0);
  float diag = length(aspect);
  vec2 q = (vUv - 0.5) * 2.0;
  float r2 = dot(q * aspect, q * aspect) / (diag * diag);
  float edge = max(aspect.x, aspect.y) / diag;
  const float strength = 0.16;
  vec2 src = q * (1.0 + strength * r2) / (1.0 + strength * edge * edge);
  vec2 uv = src * 0.5 + 0.5;

  // Snap to the low-res texel grid so the pixels stay square after the warp.
  vec2 texel = (floor(uv * uLowRes) + 0.5) / uLowRes;
  float split = (0.6 + uHit * 3.0) / uLowRes.x;
  vec3 color = vec3(
    texture2D(tScene, texel + vec2(split, 0.0)).r,
    texture2D(tScene, texel).g,
    texture2D(tScene, texel - vec2(split, 0.0)).b
  );

  float grain = hash(floor(vUv * uLowRes) + floor(uTime * 30.0)) - 0.5;
  color += grain * 0.05;

  float r = sqrt(r2);
  const float lensR = 0.955;
  float inside = step(abs(src.x), 1.0) * step(abs(src.y), 1.0);
  float lens = (1.0 - smoothstep(lensR - 0.035, lensR, r)) * inside;
  float shade = 1.0 - smoothstep(lensR - 0.4, lensR, r) * 0.4;
  vec3 rim = vec3(0.094, 0.094, 0.125);
  gl_FragColor = vec4(mix(rim, color * shade, lens), 1.0);
}
`;

/** Pixel height of the low-res frame: about the old 2.5D view's pixel size on a phone. */
const LOW_RES_HEIGHT = 300;

export class PostPass {
  readonly target: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: THREE.ShaderMaterial;
  private hitUntil = 0;

  constructor() {
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        tScene: { value: this.target.texture },
        uLowRes: { value: [4, 4] },
        uAspect: { value: 1 },
        uTime: { value: 0 },
        uHit: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    // The shader places it straight in clip space: never cull it.
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  resize(width: number, height: number): void {
    const h = Math.min(LOW_RES_HEIGHT, Math.max(1, Math.round(height)));
    const w = Math.max(1, Math.round((h * width) / Math.max(1, height)));
    this.target.setSize(w, h);
    this.material.uniforms.uLowRes.value = [w, h];
    this.material.uniforms.uAspect.value = width / Math.max(1, height);
  }

  /** A short colour tear on bails. */
  hit(elapsed: number): void {
    this.hitUntil = elapsed + 0.15;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, elapsed: number): void {
    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uHit.value = elapsed < this.hitUntil ? 1 : 0;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}
