import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { GRIND_LINES, heightAt } from "../lib/skate/world";

/** Headless physics check: `npx tsx scripts/sim-check.ts`. */
const sim = new SkaterSim();
const dt = 1 / 120;
const run = (seconds: number, fn?: () => void) => {
  for (let t = 0; t < seconds; t += dt) {
    fn?.();
    sim.step(dt, true);
    for (const e of sim.drain()) {
      if (e.type === "kick" || e.type === "trick") continue;
      const spin = e.type === "land" && e.spin ? ` ${e.spin.name}` : "";
      console.log("   ", e.type + ("name" in e ? ` ${e.name}` : "") + ("reason" in e ? ` ${e.reason}` : "") + spin);
    }
  }
};
const log = (label: string) => {
  const s = sim.s;
  console.log(label.padEnd(18), s.mode.padEnd(6), `x=${s.x.toFixed(0)} y=${s.y.toFixed(0)} z=${s.z.toFixed(1)} v=${Math.hypot(s.vx, s.vy).toFixed(0)}`);
};
const fresh = (state: Partial<typeof sim.s>) => {
  sim.reset();
  controls.releaseAll();
  Object.assign(sim.s, state);
  sim.s.z = state.z ?? heightAt(sim.s.x, sim.s.y);
};
const kicks = (n: number, gap: number) => {
  for (let i = 0; i < n; i++) {
    controls.kick();
    run(gap);
  }
};

console.log("grind lines", GRIND_LINES.length);

fresh({ x: 560, y: 560, heading: -Math.PI / 2 });
kicks(1, 1);
log("1 kick, 1s");
fresh({ x: 560, y: 560, heading: -Math.PI / 2 });
kicks(5, 0.3);
log("5 quick kicks");

// Drop into the bowl off the deck and let it flow: airs should grow, then cap.
fresh({ x: 230, y: 364, heading: Math.PI / 2, vx: 0, vy: 40 });
let top = 0;
run(10, () => (top = Math.max(top, sim.s.z)));
log("bowl 10s");
console.log("   highest", top.toFixed(1));

// Square into the coping holding the right stick: stall, then drop back in.
fresh({ x: 230, y: 470, heading: Math.PI / 2, vx: 0, vy: 170 });
controls.flickBegin();
run(1);
log("stall");
controls.flickEnd();
run(0.6);
log("dropped in");

// At an angle: grind the rim.
fresh({ x: 170, y: 410, heading: 0.25, vx: 200 * Math.cos(0.25), vy: 200 * Math.sin(0.25) });
controls.flickBegin();
run(1.2);
log("rim grind");
controls.flickEnd();
run(0.8);

// Left stick forward at the lip: ride out of the bowl.
fresh({ x: 230, y: 470, heading: Math.PI / 2, vx: 0, vy: 170 });
controls.setStick(0, -1);
run(1.2);
log("exit bowl");
controls.setStick(0, 0);

// Rail: pop and press the right stick on the way down.
fresh({ x: 530, y: 470, heading: 0, vx: 150, vy: 0 });
run(0.33);
controls.queueTrick("ollie");
let pressed = false;
run(1.4, () => {
  if (!pressed && sim.s.mode === "air" && sim.s.vz < 60) {
    controls.flickBegin();
    pressed = true;
  }
});
controls.flickEnd();
log("knife rail");
