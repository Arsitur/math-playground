/**
 * What the graphics card does with every corner and every pixel. Places come in the measure of the
 * box, and `lens` puts them on the picture. Colours stay what the theme says they are: nothing is
 * converted on the way.
 */

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
`;

/** A soft light over the left shoulder of whoever looks. Both sides of a surface are lit. */
const LIGHT = /* glsl */ `
uniform vec3 light;
uniform vec3 back;

vec3 lit(vec3 color, vec3 normal) {
  float size = length(normal);
  vec3 n = size > 1e-6 ? normal / size : back;
  if (dot(n, back) < 0.0) n = -n;
  float glow = 0.5 + 0.5 * dot(n, light);
  float shine = pow(max(0.0, dot(n, normalize(light + back))), 28.0);
  return color * mix(0.42, 1.06, smoothstep(0.08, 0.96, glow)) + vec3(0.09) * shine;
}
`;

export const skin = {
  vertex: /* glsl */ `${HEAD}
uniform mat4 lens;
uniform vec3 size;
in vec3 at;
in vec3 normal;
in vec3 net;
in float bold;
in vec4 ink;
out vec3 vNormal;
out vec4 vNet;
out vec4 vInk;

void main() {
  gl_Position = lens * vec4(at, 1.0);
  vNormal = normal / size;
  vNet = vec4(net, bold);
  vInk = ink;
}`,
  fragment: /* glsl */ `${HEAD}${LIGHT}
uniform vec3 thread;
uniform float fine;
in vec3 vNormal;
in vec4 vNet;
in vec4 vInk;
out vec4 color;

void main() {
  vec3 base = lit(vInk.rgb, vNormal);
  vec3 wide = fwidth(vNet.xyz);
  vec3 off = abs(fract(vNet.xyz - 0.5) - 0.5);
  // on a flat place that lies on a line altogether there is no line at all
  vec3 lines = (1.0 - smoothstep(0.35 * fine, 0.95 * fine, off / max(wide, 1e-6))) * step(1e-5, wide);
  // too close to each other to be told apart
  lines *= 1.0 - smoothstep(0.12, 0.3, wide);
  float line = max(lines.x, max(lines.y, lines.z)) * vNet.w;
  color = vec4(mix(base, thread, line), mix(vInk.a, 1.0, 0.5 * line));
}`
};

/** Lines and the tips of arrows: they face whoever looks, and are as wide wherever they are. */
const ENDS = /* glsl */ `
uniform mat4 lens;
uniform vec2 pixels;
uniform float fine;
in vec2 corner;
in vec3 a;
in vec3 b;
in vec4 ink;
in vec2 form;

/** A little towards the eye, so that a line on a surface can be seen. */
const float LIFT = 0.006;

struct Way { vec3 from; vec3 to; vec2 dir; float run; float wide; float tip; };

Way onPicture() {
  vec4 p = lens * vec4(a, 1.0);
  vec4 q = lens * vec4(b, 1.0);
  Way way;
  way.from = p.xyz / p.w;
  way.to = q.xyz / q.w;
  vec2 over = (way.to.xy - way.from.xy) * pixels * 0.5;
  way.run = length(over);
  way.dir = way.run > 1e-4 ? over / way.run : vec2(1.0, 0.0);
  // a short arrow has a small tip, so that it never points the wrong way
  way.tip = min(form.y * fine, way.run * 0.62);
  way.wide = abs(form.x) * fine;
  if (form.y > 0.0) way.wide = min(way.wide, way.tip * 0.42);
  return way;
}

vec4 placed(Way way, float along, float aside) {
  vec2 at = way.from.xy * pixels * 0.5 + way.dir * along + vec2(-way.dir.y, way.dir.x) * aside;
  float part = way.run > 1e-4 ? clamp(along / way.run, 0.0, 1.0) : 0.0;
  return vec4(at / (pixels * 0.5), mix(way.from.z, way.to.z, part) - LIFT, 1.0);
}
`;

export const stroke = {
  vertex: /* glsl */ `${HEAD}${ENDS}
out vec4 vInk;
out vec2 vAt;
flat out vec3 vForm;

void main() {
  Way way = onPicture();
  float rim = 0.5 * max(way.wide, 1.0);
  // into the tip a little, or a hairline shows between the two
  float end = form.y > 0.0 ? way.run - way.tip * 0.8 : way.run + rim;
  float along = mix(-rim, end, corner.x);
  float aside = corner.y * rim;
  gl_Position = placed(way, along, aside);
  vInk = vec4(ink.rgb, ink.a * min(1.0, way.wide));
  vAt = vec2(along, aside);
  vForm = vec3(form.y > 0.0 ? 1e9 : way.run, rim, form.x < 0.0 ? fine : 0.0);
}`,
  fragment: /* glsl */ `${HEAD}
in vec4 vInk;
in vec2 vAt;
flat in vec3 vForm;
out vec4 color;

void main() {
  // round at both ends, so that one line goes over into the next
  float over = max(-vAt.x, vAt.x - vForm.x);
  if (over > 0.0 && length(vec2(over, vAt.y)) > vForm.y) discard;
  if (vForm.z > 0.0 && mod(vAt.x, 7.0 * vForm.z) > 3.2 * vForm.z) discard;
  color = vInk;
}`
};

export const tip = {
  vertex: /* glsl */ `${HEAD}${ENDS}
out vec4 vInk;

void main() {
  Way way = onPicture();
  gl_Position = placed(way, way.run - way.tip * corner.x, way.tip * 0.38 * corner.y);
  vInk = ink;
}`,
  fragment: /* glsl */ `${HEAD}
in vec4 vInk;
out vec4 color;
void main() { color = vInk; }`
};

export const dot = {
  vertex: /* glsl */ `${HEAD}
uniform mat4 lens;
uniform vec2 pixels;
uniform float fine;
in vec2 corner;
in vec3 at;
in float wide;
in vec4 ink;
out vec4 vInk;
out vec2 vAt;

void main() {
  vec4 p = lens * vec4(at, 1.0);
  vec2 off = corner * max(wide * fine, 0.8) / (pixels * 0.5);
  gl_Position = vec4(p.xy / p.w + off, p.z / p.w - 0.009, 1.0);
  vInk = ink;
  vAt = corner;
}`,
  fragment: /* glsl */ `${HEAD}
in vec4 vInk;
in vec2 vAt;
out vec4 color;

void main() {
  // a little round, like a ball
  float glow = clamp(dot(vec3(vAt, sqrt(max(0.0, 1.0 - dot(vAt, vAt)))), vec3(-0.33, 0.45, 0.83)), 0.0, 1.0);
  color = vec4(vInk.rgb * mix(0.72, 1.05, glow), vInk.a);
}`
};

export const block = {
  vertex: /* glsl */ `${HEAD}
uniform mat4 lens;
in vec3 corner;
in vec3 side;
in vec2 face;
in vec3 start;
in vec3 far;
in vec4 ink;
out vec3 vNormal;
out vec2 vFace;
out vec4 vInk;

void main() {
  gl_Position = lens * vec4(start + far * corner, 1.0);
  vNormal = side;
  vFace = face;
  vInk = ink;
}`,
  fragment: /* glsl */ `${HEAD}${LIGHT}
uniform vec3 paper;
uniform float fine;
in vec3 vNormal;
in vec2 vFace;
in vec4 vInk;
out vec4 color;

void main() {
  vec2 pixel = max(fwidth(vFace), 1e-6);
  vec2 off = min(vFace, 1.0 - vFace) / pixel;
  // a line of paper between them, as long as they are wide enough for it
  float room = smoothstep(3.0, 9.0, 1.0 / (max(pixel.x, pixel.y) * fine));
  float edge = (1.0 - smoothstep(0.25 * fine, 0.9 * fine, min(off.x, off.y))) * room;
  color = vec4(mix(lit(vInk.rgb, vNormal), paper, 0.62 * edge), vInk.a);
}`
};

export const floor = {
  vertex: /* glsl */ `${HEAD}
uniform mat4 lens;
uniform float level;
in vec2 corner;
out vec2 vAt;

void main() {
  gl_Position = lens * vec4(corner, level, 1.0);
  vAt = corner;
}`,
  fragment: /* glsl */ `${HEAD}
uniform vec4 strong;
uniform vec4 weak;
uniform vec4 strongInk;
uniform vec4 weakInk;
uniform float fine;
in vec2 vAt;
out vec4 color;

float lines(vec4 grid) {
  vec2 at = grid.xy + grid.zw * vAt;
  vec2 wide = max(fwidth(at), 1e-6);
  vec2 off = abs(fract(at - 0.5) - 0.5) / wide;
  // seen from the side they come closer and closer, until there is only an even grey
  vec2 line = (1.0 - smoothstep(0.2 * fine, 0.9 * fine, off)) * (1.0 - smoothstep(0.1, 0.4, wide));
  return max(line.x, line.y);
}

void main() {
  float a = lines(strong) * strongInk.a;
  float b = lines(weak) * weakInk.a;
  color = a > b ? vec4(strongInk.rgb, a) : vec4(weakInk.rgb, b);
}`
};
