/** Web Mercator helpers, identical to MapLibre's own, so an anchor can be
 * projected without allocating a MercatorCoordinate for every place, every
 * frame. x and y never change for a fixed place; only the altitude does. */
const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6371008.8;
export const mercatorX = (lng: number) => (180 + lng) / 360;
export const mercatorY = (lat: number) =>
  (180 -
    (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) /
  360;
/** Mercator z per metre of altitude at a latitude: a constant per place. */
export const mercatorZPerMetre = (lat: number) =>
  1 / (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180));

const VERTEX = `#version 300 es
in vec3 a_position;
in vec4 a_color;
uniform mat4 u_matrix;
uniform float u_size;
out vec4 v_color;
void main() {
  gl_Position = u_matrix * vec4(a_position, 1.0);
  gl_PointSize = u_size;
  v_color = a_color;
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 v_color;
uniform vec3 u_tint;
uniform float u_opacity;
out vec4 fragColor;
void main() {
  fragColor = vec4(v_color.rgb * u_tint, v_color.a * u_opacity);
}`;

const compile = (
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader => {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw Error(gl.getShaderInfoLog(shader) ?? 'shader');
  return shader;
};

/** The village markers: one vertical stem per place plus a dot at its foot.
 *
 * Two vertices per place live in one pair of buffers; the dots reuse the foot
 * vertex through a static index buffer, so a frame uploads each coordinate
 * once and issues two draw calls for the whole field. MapLibre resets its own
 * GL state cache around a custom layer, so the state set here is local. */
export class StemField {
  /** 2 vertices (foot, top) x 3 floats, written in place by the caller. */
  readonly positions: Float32Array;
  /** 2 vertices x RGBA bytes. */
  readonly colors: Uint8Array;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private positionBuffer: WebGLBuffer;
  private colorBuffer: WebGLBuffer;
  private indexBuffer: WebGLBuffer;
  private matrixLocation: WebGLUniformLocation;
  private sizeLocation: WebGLUniformLocation;
  private tintLocation: WebGLUniformLocation;
  private opacityLocation: WebGLUniformLocation;
  constructor(gl: WebGL2RenderingContext, capacity: number) {
    this.gl = gl;
    this.positions = new Float32Array(capacity * 6);
    this.colors = new Uint8Array(capacity * 8);
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX),
      fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram()!;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program) ?? 'program');
    this.program = program;
    this.matrixLocation = gl.getUniformLocation(program, 'u_matrix')!;
    this.sizeLocation = gl.getUniformLocation(program, 'u_size')!;
    this.tintLocation = gl.getUniformLocation(program, 'u_tint')!;
    this.opacityLocation = gl.getUniformLocation(program, 'u_opacity')!;
    const position = gl.getAttribLocation(program, 'a_position'),
      color = gl.getAttribLocation(program, 'a_color');
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.positionBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.positions.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);
    this.colorBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.colors.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(color);
    gl.vertexAttribPointer(color, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    // Every foot vertex, so the dots draw from the stems' own coordinates.
    const feet = new Uint16Array(capacity);
    for (let i = 0; i < capacity; i++) feet[i] = i * 2;
    this.indexBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, feet, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  /** Sends only the vertices actually in use this frame. */
  upload(count: number) {
    const gl = this.gl;
    if (!count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.positions.subarray(0, count * 6));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.colors.subarray(0, count * 8));
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  draw(
    matrix: Float32Array,
    count: number,
    pointSize: number,
    dot: readonly number[],
  ) {
    if (!count) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniformMatrix4fv(this.matrixLocation, false, matrix);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.uniform1f(this.sizeLocation, 1);
    gl.uniform3f(this.tintLocation, 1, 1, 1);
    gl.uniform1f(this.opacityLocation, 0.85);
    gl.drawArrays(gl.LINES, 0, count * 2);
    gl.uniform1f(this.sizeLocation, pointSize);
    gl.uniform3f(this.tintLocation, dot[0], dot[1], dot[2]);
    gl.uniform1f(this.opacityLocation, 0.95);
    gl.drawElements(gl.POINTS, count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }
  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.positionBuffer);
    gl.deleteBuffer(this.colorBuffer);
    gl.deleteBuffer(this.indexBuffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}
/** `out = a * translate(x, y, 0)`, in double precision like MapLibre's own
 * camera maths, downcast once for the uniform. */
export function translateMatrix(
  out: Float32Array,
  a: ArrayLike<number>,
  x: number,
  y: number,
) {
  for (let i = 0; i < 12; i++) out[i] = a[i];
  for (let i = 0; i < 4; i++) out[12 + i] = a[i] * x + a[4 + i] * y + a[12 + i];
}
