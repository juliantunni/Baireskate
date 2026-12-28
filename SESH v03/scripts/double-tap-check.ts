// The menu round your skater: two taps in a row open it; one alone, tricks' drags and slow taps don't.
import { DoubleTap, isTap } from "../lib/skate/double-tap";
import { OPEN_MENU, openMenu } from "../lib/skate/device-words";

let ok = true;
const check = (name: string, cond: boolean) => { console.log(cond ? "ok  " : "FAIL", name); if (!cond) ok = false; };
const t = new DoubleTap();
check("one tap doesn't open it", !t.tap(1000));
check("a second one right after does", t.tap(1200));
check("a third is a new first", !t.tap(1300));
t.reset();
check("two slow ones don't", !t.tap(2000) && !t.tap(2600));
t.reset();
t.tap(3000);
t.reset();
check("nor with something else touched in between", !t.tap(3100));
check("a flick isn't a tap", !isTap(90, 40) && isTap(90, 3));
check("nor holding on", !isTap(600, 0));
check("the words say it's twice", [OPEN_MENU, openMenu].every((w) => /doble tap/i.test(w) && /doble click/i.test(w)));
console.log(ok ? "all passed" : "FAILED");
if (!ok) process.exit(1);
