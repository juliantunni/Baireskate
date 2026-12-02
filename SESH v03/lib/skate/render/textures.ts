import { Texture } from "pixi.js";
import { ATLAS_H, ATLAS_W, GROUND_H, GROUND_W, TREE_SIZE, paintAtlas, paintGround, paintTree } from "./park-art";

function paintCanvas(width: number, height: number, paint: (data: Uint8ClampedArray) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const image = ctx.createImageData(width, height);
    paint(image.data);
    ctx.putImageData(image, 0, 0);
  }
  const texture = Texture.from(canvas);
  texture.source.scaleMode = "nearest";
  return texture;
}

export interface ParkTextures {
  ground: Texture;
  atlas: Texture;
  tree: Texture;
}

/** Painted once per engine; Pixi textures die with their renderer, so each mount builds its own. */
export function createParkTextures(): ParkTextures {
  return {
    ground: paintCanvas(GROUND_W, GROUND_H, paintGround),
    atlas: paintCanvas(ATLAS_W, ATLAS_H, paintAtlas),
    tree: paintCanvas(TREE_SIZE.width, TREE_SIZE.height, paintTree),
  };
}

export function destroyParkTextures(textures: ParkTextures): void {
  textures.ground.destroy(true);
  textures.atlas.destroy(true);
  textures.tree.destroy(true);
}
