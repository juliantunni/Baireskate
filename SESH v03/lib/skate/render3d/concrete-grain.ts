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

/** The grain on a material (after its colour and texture). */
export function concreteGrain<M extends THREE.Material>(material: M): M {
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    grainShader(shader);
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", "#include <map_fragment>\n" + GRAIN_GLSL);
  };
  material.customProgramCacheKey = () => "concrete-grain";
  return material;
}
