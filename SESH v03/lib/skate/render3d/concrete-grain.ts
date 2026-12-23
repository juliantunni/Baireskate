import * as THREE from "three";

/**
 * The concrete's grain (public/concrete.png) over a material: laid from the three sides by the
 * surface's slope (triplanar, in world space), so floors, walls, the cradle's ball and the obstacles
 * all get it without stretching. One shared 100 KB texture.
 */

/** World units one tile of it spans (15 are a metre), its average grey, how much its grain is drawn up, and its opacity. */
const TILE = 60;
const MEAN = 0.4;
const GAIN = 5;
const OPACITY = 0.6;

let concrete: { value: THREE.Texture } | null = null;
const mean = { value: 1 };

/** concrete.png, shared (until it loads, a plain white one: no grain). */
function texture(): { value: THREE.Texture } {
  if (concrete) return concrete;
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.needsUpdate = true;
  concrete = { value: blank };
  new THREE.TextureLoader().load("/concrete.png", (t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
    concrete!.value = t;
    mean.value = MEAN;
  });
  return concrete;
}

/**
 * Floor wear (wear.ts) as concrete-grain materials see it: the same tiles, seen from above, laid on
 * whatever faces up (the tops of the cajón, the hubbas, the ramps, the cradle's floor), so the grime
 * they gather matches the floor's. Filled in once the wear layer is built; white until then.
 */
const WEAR_TILES = 8;
/** The blur of "the floor round about" (mip levels down: 7 is about 128 texels, some 40 units) and how much it's drawn up (the obstacle's own footprint is clean, and pulls it down). */
const AROUND_BIAS = 7;
const AROUND_GAIN = 1.4;
const blankWear = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
blankWear.needsUpdate = true;
const wearMaps = Array.from({ length: WEAR_TILES }, () => ({ value: blankWear as THREE.Texture }));
const wearRects = { value: Array.from({ length: WEAR_TILES }, () => new THREE.Vector4(0, 0, 1, 1)) };
/** Tiles across, tile size (park units). */
const wearGrid = { value: new THREE.Vector4(1, 1, 1e9, 1e9) };

/** The wear layer's tiles (row by row, `cols` across, each `tw` × `th` without its padding). */
export function setWearTiles(tiles: { texture: THREE.Texture; x0: number; y0: number; x1: number; y1: number }[], cols: number, rows: number, tw: number, th: number): void {
  tiles.slice(0, WEAR_TILES).forEach((t, i) => {
    wearMaps[i]!.value = t.texture;
    wearRects.value[i]!.set(t.x0, t.y0, t.x1 - t.x0, t.y1 - t.y0);
  });
  wearGrid.value.set(cols, rows, tw, th);
}

/** How a wear value (1 clean, 0 worn through) darkens: easing into a ceiling, never black, a little warm. */
export const WEAR_CAP = 0.36;
export const WEAR_SHADE_GLSL = /* glsl */ `
vec3 wearShade(float v) {
  float d = 1.0 - v;
  float dark = ${WEAR_CAP.toFixed(2)} * (1.0 - exp(-d / ${WEAR_CAP.toFixed(2)}));
  return vec3(1.0) - dark * vec3(0.9, 1.0, 1.15);
}
`;

const WEAR_LOOKUP_GLSL = /* glsl */ `
uniform sampler2D uWear0, uWear1, uWear2, uWear3, uWear4, uWear5, uWear6, uWear7;
uniform vec4 uWearRect[${WEAR_TILES}];
uniform vec4 uWearGrid;
float wearAt(vec2 p, float bias) {
  int tx = int(clamp(floor(p.x / uWearGrid.z), 0.0, uWearGrid.x - 1.0));
  int ty = int(clamp(floor(p.y / uWearGrid.w), 0.0, uWearGrid.y - 1.0));
  int k = ty * int(uWearGrid.x) + tx;
  vec4 r = uWearRect[k];
  vec2 uv = (p - r.xy) / r.zw;
  if (k == 0) return texture2D(uWear0, uv, bias).r;
  if (k == 1) return texture2D(uWear1, uv, bias).r;
  if (k == 2) return texture2D(uWear2, uv, bias).r;
  if (k == 3) return texture2D(uWear3, uv, bias).r;
  if (k == 4) return texture2D(uWear4, uv, bias).r;
  if (k == 5) return texture2D(uWear5, uv, bias).r;
  if (k == 6) return texture2D(uWear6, uv, bias).r;
  return texture2D(uWear7, uv, bias).r;
}
`;

/** The GLSL that multiplies diffuseColor by the grain (needs vGrainP, vGrainN). */
export const GRAIN_GLSL = /* glsl */ `
  {
    vec3 an = abs(normalize(vGrainN));
    an /= an.x + an.y + an.z;
    vec3 gp = vGrainP / ${TILE.toFixed(1)};
    float gc = texture2D(uConcrete, gp.xz).g * an.y + texture2D(uConcrete, gp.xy).g * an.z + texture2D(uConcrete, gp.zy).g * an.x;
    float grain = clamp(1.0 + (gc - uConcreteMean) * ${GAIN.toFixed(1)}, 0.8, 1.15);
    diffuseColor.rgb *= mix(1.0, grain, ${OPACITY.toFixed(2)});
  }
`;

/** Adds the varyings and uniforms the grain needs to a material's shaders (in its onBeforeCompile). */
export function grainShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uConcrete = texture();
  shader.uniforms.uConcreteMean = mean;
  shader.vertexShader = shader.vertexShader
    .replace("void main() {", "varying vec3 vGrainP;\nvarying vec3 vGrainN;\nvoid main() {")
    .replace(
      "#include <project_vertex>",
      "#include <project_vertex>\n  vGrainP = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vGrainN = mat3(modelMatrix) * normal;",
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    "void main() {",
    "uniform sampler2D uConcrete;\nuniform float uConcreteMean;\nvarying vec3 vGrainP;\nvarying vec3 vGrainN;\nvoid main() {",
  );
}

/**
 * The floor's grime over paint (graffiti-paint.ts): what was laid after it was painted (painting clears
 * the wear under it, WearLayer.cover), as it is on the concrete there. The marks, sharp, on what faces up
 * (as on the floor); on walls, the blur of the floor round about (as on an obstacle's sides).
 */
export function wearOver<M extends THREE.Material>(material: M): M {
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    grainShader(shader);
    wearMaps.forEach((u, i) => (shader.uniforms[`uWear${i}`] = u));
    shader.uniforms.uWearRect = wearRects;
    shader.uniforms.uWearGrid = wearGrid;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", WEAR_SHADE_GLSL + WEAR_LOOKUP_GLSL + "void main() {")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
  {
    float up = smoothstep(0.55, 0.8, abs(normalize(vGrainN).y));
    float around = clamp(1.0 - (1.0 - wearAt(vGrainP.xz, ${AROUND_BIAS.toFixed(1)})) * ${AROUND_GAIN.toFixed(2)}, 0.0, 1.0);
    diffuseColor.rgb *= mix(wearShade(around), wearShade(wearAt(vGrainP.xz, 0.0)), up);
  }`,
      );
  };
  return material;
}

/** The grain on a material (after its colour and texture), and the floor's grime on what faces up. */
export function concreteGrain<M extends THREE.Material>(material: M): M {
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    grainShader(shader);
    wearMaps.forEach((u, i) => (shader.uniforms[`uWear${i}`] = u));
    shader.uniforms.uWearRect = wearRects;
    shader.uniforms.uWearGrid = wearGrid;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", WEAR_SHADE_GLSL + WEAR_LOOKUP_GLSL + "void main() {")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
${GRAIN_GLSL}
  {
    // The grime of the floor round about (the wear, blurred over a metre or two), on every face:
    // obstacles in a well-worn corner are as grubby as the floor there.
    float around = 1.0 - (1.0 - wearAt(vGrainP.xz, ${AROUND_BIAS.toFixed(1)})) * ${AROUND_GAIN.toFixed(2)};
    diffuseColor.rgb *= wearShade(clamp(around, 0.0, 1.0));
    // And the marks themselves, sharp, on what faces up (seen from above they'd smear down a wall).
    float up = smoothstep(0.55, 0.8, normalize(vGrainN).y);
    if (up > 0.0) diffuseColor.rgb *= mix(vec3(1.0), wearShade(wearAt(vGrainP.xz, 0.0)), up);
  }`,
      );
  };
  material.customProgramCacheKey = () => "concrete-grain";
  return material;
}
