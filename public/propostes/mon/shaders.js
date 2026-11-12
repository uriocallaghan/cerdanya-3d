// GLSL for «Món». Everything bends over the same paraboloid centred on the traveller: y = -|xz - focus|² · curv.
const HEAD = `#version 300 es
precision highp float;
`;

export const SKY_VS = HEAD + `
layout(location=0) in vec2 a_p; out vec2 v_p;
void main(){ v_p = a_p; gl_Position = vec4(a_p, 0.0, 1.0); }`;

export const SKY_FS = HEAD + `
in vec2 v_p; out vec4 o;
uniform vec3 u_fwd, u_right, u_up; uniform float u_shift, u_horizon, u_time; uniform sampler2D u_sky;
void main(){
  vec3 d = normalize(u_fwd + u_right * v_p.x + u_up * (v_p.y - u_shift));
  float t = asin(clamp(d.y, -1.0, 1.0)) - u_horizon;         // angle above the horizon
  vec3 haze = vec3(0.87, 0.93, 0.98), warm = vec3(0.99, 0.965, 0.87), mid = vec3(0.52, 0.76, 0.95), zen = vec3(0.235, 0.545, 0.875);
  vec3 col = mix(mix(haze, warm, smoothstep(-0.01, 0.035, t) * 0.55), mid, smoothstep(0.015, 0.2, t));
  col = mix(col, zen, smoothstep(0.12, 0.62, t));
  float az = atan(d.x, -d.z);
  vec2 uv = vec2(az / 6.2831853 * 2.0 + u_time * 0.0007, 1.0 - (t + 0.04) / 0.33);
  if (uv.y > 0.0 && uv.y < 1.0) {
    vec4 c = textureLod(u_sky, uv, 0.0);
    c.rgb = mix(c.rgb, haze * c.a, smoothstep(0.09, -0.02, t) * 0.55);
    col = col * (1.0 - c.a) + c.rgb;
  }
  o = vec4(col, 1.0);
}`;

export const GROUND_VS = HEAD + `
layout(location=0) in vec2 a_p;
uniform mat4 u_vp; uniform vec2 u_focus; uniform float u_ext, u_curv;
out vec2 v_w; out float v_d;
void main(){
  float r = max(abs(a_p.x), abs(a_p.y));
  vec2 q = a_p * (0.1 + 0.9 * r) * u_ext;                     // finer cells near the traveller
  v_w = u_focus + q; v_d = length(q);
  gl_Position = u_vp * vec4(v_w.x, -dot(q, q) * u_curv, v_w.y, 1.0);
}`;

export const GROUND_FS = HEAD + `
in vec2 v_w; in float v_d; out vec4 o;
uniform sampler2D u_ground, u_info, u_detail, u_flora; uniform vec2 u_size, u_fog; uniform vec3 u_haze; uniform float u_time, u_close;
void main(){
  vec2 uv = v_w / u_size;
  vec3 col = texture(u_ground, uv).rgb;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float land = texture(u_info, uv).r * inside;
  // brush grain: bristle marks when close, broad blotches always
  vec3 fine = texture(u_detail, v_w * 0.33).rgb, broad = texture(u_detail, v_w * 0.047 + 0.37).rgb;
  float g = (fine.r - 0.5) * 0.85 * u_close + (fine.g - 0.5) * 0.3 * u_close + (broad.g - 0.5) * 0.42;
  col *= 1.0 + g * 0.34;
  col += vec3(0.06, 0.05, 0.0) * max(0.0, fine.r - 0.62) * 3.0 * u_close;       // warm glints on the strokes
  // close to the ground the meadows show their tufts and flowers
  if (u_close > 0.02) {
    vec4 fl = texture(u_flora, v_w * 0.085);
    float green = smoothstep(1.04, 1.16, col.g / max(col.r, 0.01)) * smoothstep(1.25, 1.5, col.g / max(col.b, 0.01)) * smoothstep(0.42, 0.55, col.g);
    float k = u_close * green;
    col = col * (1.0 - fl.a * k) + fl.rgb * k;
  }
  // the sea of cloud the valley floats in
  vec2 m = v_w * 0.00085 + vec2(u_time * 0.0005, 0.0), l = vec2(-0.02, 0.011);
  float n0 = texture(u_detail, m).b * 0.62 + texture(u_detail, m.yx * 2.3 + 0.31).b * 0.38;
  float n1 = texture(u_detail, m + l).b * 0.62 + texture(u_detail, (m + l).yx * 2.3 + 0.31).b * 0.38;
  float sl = (n0 - n1) * 5.0;                                  // > 0 on the side of a billow turned away from the sun
  vec3 mist = mix(vec3(0.985, 0.99, 1.0), vec3(0.83, 0.88, 0.975), smoothstep(0.0, 0.34, sl));
  mist = mix(mist, vec3(0.75, 0.82, 0.96), smoothstep(0.34, 0.8, sl) * 0.5);
  mist = mix(mist, vec3(1.0, 0.99, 0.955), smoothstep(0.1, 0.5, -sl) * 0.6);
  float edge = smoothstep(0.3, 0.6, land + (broad.b - 0.5) * 0.5);
  col = mix(mist, col, edge);
  col = mix(col, u_haze, smoothstep(u_fog.x, u_fog.y, v_d) * 0.9);
  o = vec4(col, 1.0);
}`;

export const DECAL_VS = HEAD + `
layout(location=0) in vec2 a_c; layout(location=1) in vec4 a_ps; layout(location=2) in vec4 a_uv; layout(location=3) in vec2 a_ar;
uniform mat4 u_vp; uniform vec2 u_focus, u_fog; uniform float u_curv, u_scale, u_alpha;
out vec2 v_uv; out float v_a; out float v_fog;
void main(){
  float cs = cos(a_ar.y), sn = sin(a_ar.y); vec2 q = a_c * a_ps.zw * u_scale;
  vec2 w = a_ps.xy + vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs), rel = w - u_focus;
  gl_Position = u_vp * vec4(w.x, -dot(rel, rel) * u_curv, w.y, 1.0);
  v_uv = mix(a_uv.xy, a_uv.zw, a_c + 0.5); v_a = a_ar.x * u_alpha; v_fog = smoothstep(u_fog.x, u_fog.y, length(rel)) * 0.9;
}`;

export const DECAL_FS = HEAD + `
in vec2 v_uv; in float v_a; in float v_fog; out vec4 o;
uniform sampler2D u_atlas; uniform vec3 u_haze;
void main(){ vec4 c = texture(u_atlas, v_uv); c.rgb = mix(c.rgb, u_haze * c.a, v_fog); o = c * v_a * (1.0 - v_fog); }`;

export const SPRITE_VS = HEAD + `
layout(location=0) in vec2 a_c; layout(location=1) in float a_i;
uniform sampler2D u_inst; uniform mat4 u_vp; uniform vec2 u_focus, u_fog; uniform float u_curv, u_boost, u_time, u_dist, u_squash;
uniform vec3 u_right, u_up, u_eye, u_back; uniform vec2 u_fwd, u_travPos; uniform vec3 u_trav; // sin pitch, cos pitch, traveller height
out vec2 v_uv; out float v_fog; out float v_alpha;
void main(){
  int i = int(a_i + 0.5); ivec2 t = ivec2((i * 4) % 1024, (i * 4) / 1024);
  vec4 a = texelFetch(u_inst, t, 0), b = texelFetch(u_inst, t + ivec2(1, 0), 0), c = texelFetch(u_inst, t + ivec2(2, 0), 0), d = texelFetch(u_inst, t + ivec2(3, 0), 0);
  vec2 rel = a.xy - u_focus; float dist = length(rel);
  float s = 1.0 + (u_boost - 1.0) * c.x;                       // small things grow in the high view so the map stays readable
  float hh = a.z * s * mix(1.0, u_squash, d.y), ww = a.w * s;
  vec3 base = vec3(a.x, -dist * dist * u_curv + c.w, a.y);
  float sway = sin(u_time * 1.7 + a.x * 0.9 + a.y * 1.3) * c.y * a_c.y * a_c.y * hh;
  vec3 p = base + u_right * (a_c.x * ww + sway) + u_up * (a_c.y * hh + c.z * s) + u_back * 0.2;
  gl_Position = u_vp * vec4(p, 1.0);
  v_uv = vec2(mix(b.x, b.z, a_c.x + 0.5), mix(b.w, b.y, a_c.y));
  v_fog = smoothstep(u_fog.x, u_fog.y, dist) * 0.58;
  float depth = dot(base - u_eye, -u_back);
  // whatever stands between the eye and the traveller turns to glass; anything about to touch the lens melts away
  vec2 rt = a.xy - u_travPos; float front = -dot(rt, u_fwd), up = front * u_trav.x, lo = c.w * u_trav.y + c.z * s, hi = lo + hh;
  float cover = smoothstep(0.15, 0.9, front) * smoothstep(lo - u_trav.z * 1.1, lo - u_trav.z * 0.5, up) * (1.0 - smoothstep(hi - u_trav.z * 0.6, hi - u_trav.z * 0.3, up))
    * (1.0 - smoothstep(0.55, 1.0, abs(dot(rt, u_right.xz)) / (abs(ww) * 0.36 + u_trav.z * 0.3)));
  v_alpha = d.x * (1.0 - 0.94 * cover * d.z) * smoothstep(u_dist * 0.1, u_dist * 0.28, depth);
}`;

export const SPRITE_FS = HEAD + `
in vec2 v_uv; in float v_fog; in float v_alpha; out vec4 o;
uniform sampler2D u_atlas; uniform vec3 u_haze;
void main(){ vec4 c = texture(u_atlas, v_uv); c.rgb = mix(c.rgb, u_haze * c.a, v_fog); o = c * v_alpha; }`;
