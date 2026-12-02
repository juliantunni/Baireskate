import { Texture } from "pixi.js";
import { createSkaterCanvases } from "./skater-art";

export * from "./skater-art";

export type SkaterTextures = Map<string, Texture>;

/** Pixi textures for every pose (the 2.5D engine). */
export function createSkaterTextures(): SkaterTextures {
  const map: SkaterTextures = new Map();
  createSkaterCanvases().forEach((canvas, key) => {
    const texture = Texture.from(canvas);
    texture.source.scaleMode = "nearest";
    map.set(key, texture);
  });
  return map;
}

export function destroySkaterTextures(textures: SkaterTextures): void {
  textures.forEach((texture) => texture.destroy(true));
  textures.clear();
}
