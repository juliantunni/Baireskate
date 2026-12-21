/**
 * Diagnostics (previews and local only): ?diag turns on the test switches (?diag&logro, ?diag&mision…).
 * The console over the picture (WebGL details, frames drawn, every error and warning, so a phone's
 * problem can be read off a screenshot) only with ?diag&consola: on its own it covered the game.
 */
const PROD_HOSTS = new Set(["seshplay.com", "www.seshplay.com", "seshplay.vercel.app", "villaluroskate.vercel.app"]);

export function diagEnabled(): boolean {
  if (typeof window === "undefined" || !window.location) return false;
  if (PROD_HOSTS.has(window.location.hostname)) return false;
  return new URLSearchParams(window.location.search).has("diag");
}

/** A switch for testing on a device: ?diag&nopost, ?diag&nopaint… (diag only). */
export function diagFlag(name: string): boolean {
  return diagEnabled() && new URLSearchParams(window.location.search).has(name);
}

let box: HTMLPreElement | null = null;
const lines: string[] = [];
let info = "";
let frames = 0;
let status = "";

/** A line of live state (the engine's, every half second). */
export function diagStatus(text: string): void {
  status = text;
}

function paint(): void {
  if (!box) return;
  box.textContent = `${info}\nframes ${frames}\n${status}\n${lines.slice(-30).join("\n")}`;
}

export function diagLog(text: string): void {
  if (!box) return;
  lines.push(`${(performance.now() / 1000).toFixed(1)}s ${text}`.slice(0, 400));
  paint();
}

export function installDiag(): void {
  if (box || !diagFlag("consola")) return;
  box = document.createElement("pre");
  Object.assign(box.style, {
    position: "fixed", left: "0", top: "0", right: "0", maxHeight: "70vh", overflow: "hidden", zIndex: "99999",
    pointerEvents: "none", margin: "0", padding: "6px", font: "10px/1.25 monospace", color: "#0f0",
    background: "rgba(0,0,0,0.72)", whiteSpace: "pre-wrap", wordBreak: "break-all",
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(box);
  window.addEventListener("error", (e) => diagLog(`ERROR ${e.message} @ ${e.filename?.split("/").pop()}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as { message?: string; stack?: string } | undefined;
    diagLog(`REJECT ${r?.stack ?? r?.message ?? String(e.reason)}`);
  });
  for (const level of ["error", "warn"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      diagLog(`${level.toUpperCase()} ${args.map((a) => (a instanceof Error ? a.stack ?? a.message : String(a))).join(" ")}`);
      orig(...args);
    };
  }
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const ctx = (getContext as (...a: unknown[]) => unknown).apply(this, args);
    const kind = String(args[0]);
    if (ctx && kind.startsWith("webgl")) {
      const gl = ctx as WebGL2RenderingContext;
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      info = `${kind} · ${gpu} · ${this.width}x${this.height} · dpr ${window.devicePixelRatio} · maxTex ${gl.getParameter(gl.MAX_TEXTURE_SIZE)} · vtxTex ${gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS)} · fragTex ${gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)} · fragUni ${gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)} · vtxUni ${gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)}`;
      this.addEventListener("webglcontextlost", () => diagLog("WEBGL CONTEXT LOST"));
      this.addEventListener("webglcontextrestored", () => diagLog("webgl context restored"));
      paint();
      const tick = () => {
        frames += 1;
        if (frames % 30 === 0) {
          const err = gl.isContextLost() ? -1 : gl.getError();
          if (err) diagLog(`gl error ${err}`);
          paint();
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    return ctx;
  } as typeof HTMLCanvasElement.prototype.getContext;
  diagLog(`diag on · ${navigator.userAgent}`);
}
