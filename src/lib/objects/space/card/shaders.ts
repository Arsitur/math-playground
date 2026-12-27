/**
 * What the graphics card does with every corner and every pixel. Places come in the measure of the
 * box, and `lens` puts them on the picture. Colours stay what the theme says they are: nothing is
 * converted on the way.
 */

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
`;

/** What is further away is a little closer to the paper: it helps to see what is in front. */
const HAZE = /* glsl */ `
uniform vec3 paper;
/** How far the middle of the box is from the eye. Its corners are 1 closer or further away. */
uniform float far;

vec3 hazy(vec3 color, float away) {
  return mix(color, paper, 0.5 * smoothstep(-0.55, 1.0, away - far));
}
`;

/** A soft light over the left shoulder of whoever looks. Both sides of a surface are lit. */
const LIGHT = /* glsl */ `
uniform vec3 light;
uniform vec3 back;
/** How dark it gets where no light falls. */
uniform float shade;

vec3 lit(vec3 color, vec3 normal) {
  float size = length(normal);
  vec3 n = size > 1e-6 ? normal / size : back;
  float towards = dot(n, back);
  if (towards < 0.0) n = -n;
  float glow = 0.5 + 0.5 * dot(n, light);
  // a little darker where it turns away, so that one sees where one part is in front of another
  float edge = mix(0.8, 1.0, smoothstep(0.0, 0.42, abs(towards)));
  float shine = pow(max(0.0, dot(n, normalize(light + back))), 32.0);
  return color * mix(shade, 1.1, pow(glow, 1.9)) * edge + vec3(0.055) * shine;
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

/**
 * Numbers and names, each on a soft rim of paper. They come twice, after everything else: where they
 * are in front of it, and as a faint GHOST where something hides them.
 */
export const word = {
  vertex: /* glsl */ `${HEAD}
uniform vec2 pixels;
in vec2 corner;
in vec4 spot;
in vec2 stamp;
in float deep;
in vec4 ink;
out vec2 vAt;
out vec4 vInk;

void main() {
  vec2 at = (spot.xy + corner * spot.zw) / pixels * 2.0 - 1.0;
  gl_Position = vec4(at.x, -at.y, deep, 1.0);
  vAt = stamp + corner * spot.zw;
  vInk = ink;
}`,
  fragment: /* glsl */ `${HEAD}
uniform sampler2D words;
uniform vec3 paper;
uniform float fine;
in vec2 vAt;
in vec4 vInk;
out vec4 color;

void main() {
  ivec2 at = ivec2(vAt);
  float letter = texelFetch(words, at, 0).a * vInk.a;
#ifdef GHOST
  color = vec4(vInk.rgb, 0.2 * letter);
#else
  float rim = 0.0;
  int reach = min(5, int(ceil(2.2 * fine)));
  for (int i = -reach; i <= reach; i++) {
    for (int j = -reach; j <= reach; j++) {
      float near = 1.0 - smoothstep(0.5, 2.2, length(vec2(i, j)) / fine);
      rim = max(rim, texelFetch(words, at + ivec2(i, j), 0).a * near);
    }
  }
  rim *= 0.62 * vInk.a * (1.0 - letter);
  float all = letter + rim;
  if (all < 0.004) discard;
  color = vec4((vInk.rgb * letter + paper * rim) / all, all);
#endif
}`
};

/** Lines and the tips of arrows: they face whoever looks, and are as wide wherever they are. */
const ENDS = /* glsl */ `
uniform mat4 lens;
uniform vec2 pixels;
uniform float fine;
${HAZE}
in vec2 corner;
in vec3 a;
in vec3 b;
in vec4 ink;
in vec2 form;

/** A little towards the eye, so that a line on a surface can be seen. */
const float LIFT = 0.006;

struct Way { vec3 from; vec3 to; vec2 away; vec2 dir; float run; float wide; float tip; };

Way onPicture() {
  vec4 p = lens * vec4(a, 1.0);
  vec4 q = lens * vec4(b, 1.0);
  Way way;
  way.from = p.xyz / p.w;
  way.to = q.xyz / q.w;
  way.away = vec2(p.w, q.w);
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
  vInk = vec4(hazy(ink.rgb, mix(way.away.x, way.away.y, corner.x)), ink.a * min(1.0, way.wide));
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
  vInk = vec4(hazy(ink.rgb, way.away.y), ink.a);
}`,
  fragment: /* glsl */ `${HEAD}
in vec4 vInk;
out vec4 color;
void main() { color = vInk; }`
};

export const dot = {
  vertex: /* glsl */ `${HEAD}${HAZE}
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
  vInk = vec4(hazy(ink.rgb, p.w), ink.a);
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

/**
 * Complex domain coloring over a sampled RGBA32F grid (re, im, valid, 0). Uses NearestFilter
 * texelFetch with manual bilinear interpolation so mobile/iPad WebGL2 works without
 * OES_texture_float_linear.
 */
export const domain = {
  vertex: /* glsl */ `${HEAD}
in vec2 corner;
out vec2 vUv;

void main() {
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
  vUv = vec2(corner.x, 1.0 - corner.y);
}`,
  fragment: /* glsl */ `${HEAD}
uniform sampler2D field;
uniform ivec2 grid;
uniform float opacity;
in vec2 vUv;
out vec4 color;

const float PI = 3.14159265358979323846;
const float TAU = 6.28318530717958647692;

vec3 hsl2rgb(float h, float s, float l) {
  float c = (1.0 - abs(2.0 * l - 1.0)) * s;
  float hp = mod(h, 1.0) * 6.0;
  float x = c * (1.0 - abs(mod(hp, 2.0) - 1.0));
  vec3 rgb;
  if (hp < 1.0) rgb = vec3(c, x, 0.0);
  else if (hp < 2.0) rgb = vec3(x, c, 0.0);
  else if (hp < 3.0) rgb = vec3(0.0, c, x);
  else if (hp < 4.0) rgb = vec3(0.0, x, c);
  else if (hp < 5.0) rgb = vec3(x, 0.0, c);
  else rgb = vec3(c, 0.0, x);
  return rgb + vec3(l - 0.5 * c);
}

void main() {
  vec2 p = clamp(vUv * vec2(grid) - 0.5, vec2(0.0), vec2(grid - 1));
  ivec2 i0 = ivec2(floor(p));
  ivec2 i1 = min(i0 + ivec2(1), grid - 1);
  vec2 f = p - vec2(i0);

  vec4 s00 = texelFetch(field, i0, 0);
  vec4 s10 = texelFetch(field, ivec2(i1.x, i0.y), 0);
  vec4 s01 = texelFetch(field, ivec2(i0.x, i1.y), 0);
  vec4 s11 = texelFetch(field, i1, 0);

  float w00 = (1.0 - f.x) * (1.0 - f.y) * step(0.5, s00.z);
  float w10 = f.x * (1.0 - f.y) * step(0.5, s10.z);
  float w01 = (1.0 - f.x) * f.y * step(0.5, s01.z);
  float w11 = f.x * f.y * step(0.5, s11.z);
  float wSum = w00 + w10 + w01 + w11;
  if (wSum < 1e-4) {
    color = vec4(0.0);
    return;
  }

  vec2 w = (s00.xy * w00 + s10.xy * w10 + s01.xy * w01 + s11.xy * w11) / wSum;
  float mag = length(w);
  float arg = atan(w.y, w.x);
  float hue = mod(arg / TAU + 1.0, 1.0);
  float lit = (2.0 / PI) * atan(pow(mag, 0.55));
  vec3 rgb = hsl2rgb(hue, 0.88, lit);

  // subtle log2 modulus rings + 12-spoke phase lines (sin(6*arg) avoids the branch-cut seam)
  float logMag = mag > 1e-12 ? log2(mag) : -40.0;
  float rDist = abs(fract(logMag + 0.5) - 0.5);
  float rFw = max(fwidth(logMag), 1e-3);
  float rLine = (1.0 - smoothstep(0.0, 1.5 * rFw, rDist)) * (1.0 - smoothstep(0.18, 0.42, rFw));

  float pSin = sin(6.0 * arg);
  float pFw = max(fwidth(pSin), 1e-3);
  float pLine = (1.0 - smoothstep(0.0, 1.3 * pFw, abs(pSin))) * (1.0 - smoothstep(0.25, 0.65, pFw));

  float shade = 1.0 - 0.16 * max(rLine, 0.7 * pLine);
  color = vec4(rgb * shade, opacity);
}`
};
