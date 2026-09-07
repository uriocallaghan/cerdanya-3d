/** Minimal WebGL renderer for the village stems and their base dots.
 *
 * The overlay only ever draws `n` two-vertex line segments plus one point at
 * each segment's base, so a full scene graph costs far more than it returns: a
 * general renderer re-validates its whole GL state twice per frame and drags
 * hundreds of kilobytes into the map chunk. This module keeps one interleaved
 * buffer (position + colour), uploads only the slice actually in use and
 * touches the eight GL states MapLibre lets a custom layer change.
 */
const VERTEX_FLOATS = 7; // x, y, z, r, g, b, a
const VERTEX_BYTES = VERTEX_FLOATS * 4;

const vertexSource = `
attribute vec3 a_pos;
attribute vec4 a_color;
uniform mat4 u_matrix;
uniform float u_size;
varying vec4 v_color;
void main() {
  gl_Position = u_matrix * vec4(a_pos, 1.0);
  gl_PointSize = u_size;
  v_color = a_color;
}`;

// The previous renderer wrote linear colour into an sRGB target, which lifted
// every channel on output. Reproduce that transfer so the palette is unchanged.
const fragmentSource = `
precision mediump float;
uniform vec3 u_tint;
uniform float u_opacity;
varying vec4 v_color;
void main() {
  vec3 linear = v_color.rgb * u_tint;
  vec3 encoded = mix(
    pow(linear, vec3(0.41666)) * 1.055 - vec3(0.055),
    linear * 12.92,
    vec3(lessThanEqual(linear, vec3(0.0031308)))
  );
  gl_FragColor = vec4(encoded, v_color.a * u_opacity);
}`;

const compile = (gl: WebGLRenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw Error(gl.getShaderInfoLog(shader) ?? 'Shader');
  return shader;
};

export type StemRenderer = {
  /** Interleaved vertex data: two vertices (base, top) per label. */
  readonly vertices: Float32Array;
  draw: (matrix: Float32Array, count: number) => void;
  destroy: () => void;
};

export function createStemRenderer(
  gl: WebGLRenderingContext,
  capacity: number,
): StemRenderer {
  const vertices = new Float32Array(capacity * 2 * VERTEX_FLOATS);
  // Points reuse the line buffer; the index list picks out every base vertex.
  const baseIndices = new Uint16Array(capacity);
  for (let i = 0; i < capacity; i++) baseIndices[i] = i * 2;

  const program = gl.createProgram()!;
  const vertexShader = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? 'Program');
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  const aPos = gl.getAttribLocation(program, 'a_pos');
  const aColor = gl.getAttribLocation(program, 'a_color');
  const uMatrix = gl.getUniformLocation(program, 'u_matrix');
  const uSize = gl.getUniformLocation(program, 'u_size');
  const uTint = gl.getUniformLocation(program, 'u_tint');
  const uOpacity = gl.getUniformLocation(program, 'u_opacity');

  const vertexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, baseIndices, gl.STATIC_DRAW);

  const gl2 = gl as WebGL2RenderingContext;
  const hasVertexArrays = typeof gl2.bindVertexArray === 'function';

  return {
    vertices,
    draw(matrix, count) {
      if (count <= 0) return;
      if (hasVertexArrays) gl2.bindVertexArray(null);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        vertices.subarray(0, count * 2 * VERTEX_FLOATS),
      );
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, VERTEX_BYTES, 0);
      gl.enableVertexAttribArray(aColor);
      gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, VERTEX_BYTES, 12);
      gl.uniformMatrix4fv(uMatrix, false, matrix);

      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA,
      );
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.STENCIL_TEST);

      gl.uniform1f(uSize, 0);
      gl.uniform3f(uTint, 1, 1, 1);
      gl.uniform1f(uOpacity, 0.85);
      gl.drawArrays(gl.LINES, 0, count * 2);

      // Base dots: the former points material tinted #f2edc2 in linear space.
      gl.uniform1f(uSize, 4);
      gl.uniform3f(uTint, 0.887923, 0.846873, 0.539479);
      gl.uniform1f(uOpacity, 0.95);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.drawElements(gl.POINTS, count, gl.UNSIGNED_SHORT, 0);

      gl.depthMask(true);
      gl.disableVertexAttribArray(aPos);
      gl.disableVertexAttribArray(aColor);
    },
    destroy() {
      gl.deleteBuffer(vertexBuffer);
      gl.deleteBuffer(indexBuffer);
      gl.deleteProgram(program);
    },
  };
}
