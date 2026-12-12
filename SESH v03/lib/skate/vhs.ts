/**
 * The VHS look for clips (clip-ui.tsx previews it, clip.ts records it): a
 * strong fisheye with dark rounded edges, colours bleeding sideways, soft
 * tape blur, scanlines, noise, a wobbling tracking band, and the camcorder's
 * PLAY mark and date. Drawn with WebGL into its own canvas, then the text on
 * a 2D canvas on top (`canvas` is the one to show or record).
 */
const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() {
  uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tex;
uniform float time;
uniform vec2 size;

float rand(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }

vec2 barrel(vec2 q, float k) {
  vec2 c = q - 0.5;
  float r2 = dot(c, c);
  return 0.5 + c * (1.0 + k * r2 + k * 0.6 * r2 * r2);
}

void main() {
  // Fisheye, much stronger than the game camera's.
  vec2 q = barrel(uv, 0.55);
  // Tape wobble: each line slides a little, more inside the rolling tracking band.
  float band = smoothstep(0.06, 0.0, abs(fract(time * 0.11) - (1.0 - uv.y)));
  float line = floor(uv.y * size.y * 0.5);
  q.x += (rand(vec2(line, floor(time * 30.0))) - 0.5) * (0.0016 + band * 0.012);
  q.x += sin(uv.y * 9.0 + time * 1.7) * 0.0012;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  // Colour bleeds to the right and the picture is soft (tape blur along each line).
  vec2 px = vec2(1.0 / size.x, 0.0);
  vec3 c = vec3(0.0);
  c.r = texture2D(tex, q + px * 3.0).r * 0.5 + texture2D(tex, q + px * 6.0).r * 0.5;
  c.g = texture2D(tex, q).g * 0.6 + texture2D(tex, q + px * 2.0).g * 0.4;
  c.b = texture2D(tex, q - px * 3.0).b * 0.5 + texture2D(tex, q - px * 1.0).b * 0.5;
  // Washed out and a bit warm, blacks lifted.
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 0.78);
  c = c * vec3(1.06, 1.0, 0.9) * 0.92 + 0.045;
  // Scanlines, noise and the tracking band's snow.
  c *= 0.9 + 0.1 * sin(uv.y * size.y * 1.6);
  float n = rand(uv * size + time * 60.0);
  c += (n - 0.5) * (0.07 + band * 0.35);
  // Dark rounded edges (an old tube's corners).
  vec2 e = abs(uv - 0.5) * 2.0;
  float corner = pow(e.x, 6.0) + pow(e.y, 6.0);
  c *= smoothstep(1.05, 0.55, corner) * (1.0 - 0.35 * dot(uv - 0.5, uv - 0.5) * 2.0);
  gl_FragColor = vec4(c, 1.0);
}`;

export class VhsFilter {
  /** What to show or record: the filtered picture with the camcorder text on top. */
  readonly canvas: HTMLCanvasElement;
  private readonly glCanvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly timeLoc: WebGLUniformLocation | null;
  private readonly sizeLoc: WebGLUniformLocation | null;
  private readonly texture: WebGLTexture | null;
  private readonly date: string;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.glCanvas = document.createElement("canvas");
    const gl = this.glCanvas.getContext("webgl", { preserveDrawingBuffer: true, premultipliedAlpha: false });
    const ctx = this.canvas.getContext("2d");
    if (!gl || !ctx) throw new Error("vhs: sin WebGL");
    this.gl = gl;
    this.ctx = ctx;
    const shader = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("vhs: shader");
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.timeLoc = gl.getUniformLocation(program, "time");
    this.sizeLoc = gl.getUniformLocation(program, "size");
    const now = new Date();
    const months = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
    this.date = `${months[now.getMonth()]} ${String(now.getDate()).padStart(2, "0")} 1997`;
  }

  /** Draws this frame of `video` (at `t` seconds into the clip, for the timestamp) through the filter. */
  render(video: HTMLVideoElement, t: number): HTMLCanvasElement {
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const { gl, ctx } = this;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = this.glCanvas.width = w;
      this.canvas.height = this.glCanvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    } catch {
      // (no frame yet)
    }
    gl.uniform1f(this.timeLoc, t + performance.now() / 1000);
    gl.uniform2f(this.sizeLoc, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    ctx.drawImage(this.glCanvas, 0, 0);
    // The camcorder's on-screen text, slightly blurred and shadowed.
    const u = Math.min(w, h) / 20;
    ctx.save();
    ctx.font = `bold ${Math.round(u * 1.1)}px "VT323", "Courier New", monospace`;
    ctx.fillStyle = "rgba(240,240,230,0.92)";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowOffsetX = u * 0.08;
    ctx.shadowOffsetY = u * 0.08;
    ctx.shadowBlur = u * 0.12;
    ctx.textBaseline = "top";
    ctx.fillText("PLAY ▶", u * 2.2, u * 1.8);
    const secs = Math.max(0, Math.floor(t));
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(`${this.date}`, w - u * 2.2, h - u * 3.2);
    ctx.fillText(`0:00:${String(secs % 60).padStart(2, "0")}`, w - u * 2.2, h - u * 1.9);
    ctx.restore();
    return this.canvas;
  }
}

/** Can this browser draw the filter? */
export function vhsSupported(): boolean {
  if (typeof document === "undefined") return false;
  try {
    return !!document.createElement("canvas").getContext("webgl");
  } catch {
    return false;
  }
}
