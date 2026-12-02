import { bowl, box, perimeter, ramp, type MapDef, type Obstacle, type Rail } from "./types";

const WIDTH = 896;
const HEIGHT = 704;

/**
 * The kitchen, "Rats" style: you're a mouse on the kitchen floor and the
 * obstacles are everyday things at giant scale. Levels climb in ollie-sized
 * steps: floor (0) -> cutting board (6) -> cookbooks (18, 34) -> toaster
 * (52). The salad bowl is a deep skate bowl with metal coping: a ladle leads
 * up to its deck on one side, stacked boxes climb to it on the other.
 */
const obstacles: readonly Obstacle[] = [
  // Plinth of the kitchen cabinets all around (too tall to ollie).
  ...perimeter("plinth", WIDTH, HEIGHT),

  // Baking trays bent up against the plinth: the quarter pipes.
  ramp("tray-north", 256, 16, 520, 92, 40, "n", "quarter", 12, "tray"),
  ramp("tray-west", 16, 100, 92, 300, 40, "w", "quarter", 12, "tray"),

  // The salad bowl: deep, steep walls, coping on the rim and a flat deck around it.
  bowl("salad-bowl", 230, 470, 100, 12, 140, 40, 48, 4),
  // Ladle lying against it from the north: ride up the handle onto the deck.
  ramp("ladle", 200, 190, 260, 362, 46, "s", "kicker", 30, "steel"),
  // Boxes stacked against it from the east: ollie up the steps.
  box("box-step-3", 344, 445, 384, 495, 46, "teabox", "teabox", true),
  box("box-step-2", 384, 440, 424, 500, 30, "cardboard", "cardboard", true),
  box("box-step-1", 424, 435, 464, 505, 14, "teabox", "teabox", true),

  // Cookbooks stacked up to the toaster, with a spatula as the first kicker.
  ramp("spatula", 540, 170, 600, 230, 16, "e", "kicker", 0, "wood"),
  box("book-1", 600, 150, 740, 250, 18, "bookBlue", "bookBlue", true),
  box("book-2", 640, 165, 740, 235, 34, "bookRed", "bookRed", true),
  box("toaster", 740, 140, 850, 240, 52, "steel", "steel", true),

  // Low stuff for manuals and ledges.
  box("cereal-box", 330, 620, 450, 680, 28, "cardboard", "cardboard", true),
  ramp("board-kicker", 450, 626, 510, 674, 22, "w", "kicker", 0, "wood"),
  box("cutting-board", 140, 630, 290, 680, 6, "wood", "wood", true),
  box("sponge", 360, 230, 450, 256, 12, "sponge", "sponge", true),
  box("tea-box", 480, 300, 530, 350, 22, "teabox", "teabox", true),
  box("mug", 800, 340, 850, 390, 40, "ceramic", "ceramic", false),
  bowl("plate", 620, 600, 36, 0, 48, 24, 6, 3),
];

const rails: readonly Rail[] = [
  { id: "fork", ax: 100, ay: 316, bx: 190, by: 316, h: 10, material: "steel" },
  { id: "knife", ax: 600, ay: 470, bx: 760, by: 470, h: 12, material: "steel" },
  { id: "chopsticks", ax: 380, ay: 130, bx: 540, by: 130, h: 8, material: "wood" },
  { id: "wooden-spoon", ax: 700, ay: 235, bx: 700, by: 330, h: 34, material: "wood" },
];

export const KITCHEN: MapDef = {
  id: "kitchen",
  name: "La Cocina",
  width: WIDTH,
  height: HEIGHT,
  theme: "kitchen",
  obstacles,
  rails,
  // Dish towel on the floor: the cloth slows you down hard.
  slowZones: [{ x0: 720, y0: 560, x1: 870, y1: 680 }],
  spawn: { x: 560, y: 560, heading: -Math.PI / 2 },
};
