import type { BrainLayout, BrainShape, Vec3 } from './brain.ts';

/** How far the camera is from the middle of the brain. */
const DISTANCE = 4.6;
/** The middle of the shape is a little below and behind its origin. */
const CENTER: Vec3 = [0, 0.1, 0.03];

const CAMERA = `uniform mat3 turn; uniform vec2 scale;
vec4 project(vec3 p) {
  vec3 q = turn * (p + vec3(${CENTER.map((value) => value.toFixed(2)).join(', ')}));
  float w = ${DISTANCE.toFixed(1)} - q.z;
  return vec4(q.xy * scale, 1.94 * w - 7.34, w);
}`;
const VERSION = '#version 300 es\nprecision highp float;\n';

/** From points of the brain to pixels of the page, for the items and names on top of the dots. */
export interface BrainView {
  /** x and y in pixels, and the depth: a larger one is nearer. */
  project: (point: Vec3) => Vec3;
  /** 1 when a direction points at the viewer, and below 0 on the far side. */
  facing: (direction: Vec3) => number;
  /** Pixels per unit at the middle of the brain. */
  scale: number;
}

export interface BrainCamera {
  yaw: number;
  pitch: number;
  zoom: number;
}

export function viewOf({ yaw, pitch, zoom }: BrainCamera, width: number, height: number): BrainView & { turn: number[] } {
  const [a, b, c, d] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const rows: [Vec3, Vec3, Vec3] = [[a, 0, b], [b * d, c, -a * d], [-b * c, d, a * c]];
  const dot = (row: Vec3, v: Vec3) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2];
  const scale = Math.min(width * 0.44, height * (0.62 - 0.17 * Math.abs(d))) * zoom;
  return {
    turn: rows.flat(),
    scale,
    facing: (direction) => dot(rows[2], direction),
    project: (point) => {
      const p: Vec3 = [point[0] + CENTER[0], point[1] + CENTER[1], point[2] + CENTER[2]];
      const depth = dot(rows[2], p);
      const near = (scale * DISTANCE) / (DISTANCE - depth);
      return [width / 2 + dot(rows[0], p) * near, height / 2 - dot(rows[1], p) * near, depth];
    },
  };
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('The graphics driver gave no shader.');
    gl.shaderSource(shader, VERSION + source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'No program.');
  return { program, uniform: (name: string) => gl.getUniformLocation(program, name) };
}

/** Draws the small dots. Returns null when this computer cannot do WebGL 2, and the page then shows a list. */
export function createBrainRenderer(canvas: HTMLCanvasElement, shape: BrainShape) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;

  const surface = link(gl, `in vec3 position; ${CAMERA} void main() { gl_Position = project(position); }`, 'out vec4 o; void main() { o = vec4(0.); }');
  const dots = link(
    gl,
    `in vec3 position; in vec3 normal; in vec3 color; in float light; ${CAMERA}
    uniform float size; out vec3 dotColor; out float dotLight;
    void main() {
      float facing = (turn * normal).z;
      dotColor = color;
      dotLight = light * smoothstep(.12, .45, facing);
      gl_Position = project(position + normal * .006);
      gl_PointSize = light < .01 ? 0. : size * (.55 + .45 * facing) * (${DISTANCE.toFixed(1)} / gl_Position.w);
    }`,
    `in vec3 dotColor; in float dotLight; out vec4 o;
    void main() {
      float alpha = dotLight * (1. - smoothstep(.34, .5, length(gl_PointCoord - .5)));
      if (alpha < .02) discard;
      o = vec4(dotColor * alpha, alpha);
    }`,
  );

  function attribute(program: WebGLProgram, name: string, size: number, data: Float32Array) {
    if (!gl) return null;
    const buffer = gl.createBuffer();
    const location = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    return buffer;
  }
  function refill(buffer: WebGLBuffer | null, data: Float32Array) {
    gl?.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl?.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  const surfaceArray = gl.createVertexArray();
  gl.bindVertexArray(surfaceArray);
  attribute(surface.program, 'position', 3, shape.positions);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, shape.triangles, gl.STATIC_DRAW);

  const count = shape.parts.length;
  const lights = new Float32Array(count).fill(1);
  const dotArray = gl.createVertexArray();
  gl.bindVertexArray(dotArray);
  attribute(dots.program, 'position', 3, shape.dots);
  attribute(dots.program, 'normal', 3, shape.normals);
  const colorBuffer = attribute(dots.program, 'color', 3, new Float32Array(count * 3).fill(0.4));
  const lightBuffer = attribute(dots.program, 'light', 1, lights);
  gl.bindVertexArray(null);
  gl.enable(gl.DEPTH_TEST);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    setColors: ({ colors }: BrainLayout) => refill(colorBuffer, colors),
    /** `lit` holds the ids that stand out, or is null when nothing does. */
    setLights({ owners, items }: BrainLayout, lit: ReadonlySet<string> | null) {
      const byItem = items.map(({ id }) => (lit === null || lit.has(id) ? 1 : 0.07));
      owners.forEach((owner, dot) => {
        lights[dot] = byItem[owner] ?? (lit === null ? 0.7 : 0.1);
      });
      refill(lightBuffer, lights);
    },
    draw({ turn, scale }: { turn: number[]; scale: number }, width: number, height: number, pixels: number) {
      const [w, h] = [Math.round(width * pixels), Math.round(height * pixels)];
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const use = ({ program, uniform }: typeof surface) => {
        gl.useProgram(program);
        gl.uniformMatrix3fv(uniform('turn'), true, turn);
        gl.uniform2f(uniform('scale'), (scale * DISTANCE * 2) / width, (scale * DISTANCE * 2) / height);
      };
      use(surface);
      gl.disable(gl.BLEND);
      gl.colorMask(false, false, false, false);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      gl.bindVertexArray(surfaceArray);
      gl.drawElements(gl.TRIANGLES, shape.triangles.length, gl.UNSIGNED_INT, 0);
      gl.colorMask(true, true, true, true);

      use(dots);
      gl.uniform1f(dots.uniform('size'), Math.max(1.6, scale * 0.0135) * pixels);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.bindVertexArray(dotArray);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.depthMask(true);
    },
    /** A page can have only a few contexts at once, so this one goes with its canvas. */
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}

export type BrainRenderer = NonNullable<ReturnType<typeof createBrainRenderer>>;
