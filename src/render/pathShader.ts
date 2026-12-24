/**
 * GLSL for paths, in two passes per group of same-texture paths (see PathLayer).
 *
 * 1. Coverage: each path's ribbon (see pathRibbon.ts) is drawn into a screen-sized render texture
 *    with a MAX blend. Every ribbon fragment knows its exact distance to the path's smooth centre line,
 *    so it works out how far inside the (noise-wobbled) edge it is, and writes:
 *      R = coverage of a path with a bank,  G = how far inside its bank band it is (0 at the edge, 1 past it),
 *      B = coverage of a path without a bank.
 *    MAX combines overlapping paths as one shape: a crossing is never darker, shows no seam, and the bank
 *    follows the combined edge (inside another path, G or B is 1, so there is no bank).
 * 2. Composite: one pass over the part of the map the groups reach draws up to four groups, bottom to top:
 *    each group's texture is laid out from the map's first corner (as the ground's are), weighted by the group's coverage
 *    at the same screen pixel. One pass for several groups costs far less than a pass each in software
 *    rendering, where every pass over the screen has a large fixed cost per pixel.
 *
 * Both start with `#version 300 es` (fwidth, textureSize, flat varyings).
 */

const header = /* glsl */ `#version 300 es
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uOrigin;  // the map's first corner, in squares
`;

export const ribbonVertex = /* glsl */ `${header}
in vec2 aPosition;  // squares
in vec2 aLocal;     // offset whose length is the distance to the centre line, in squares
in vec4 aParams;    // half width, ragged amplitude, soft edge, bank width (0 = no bank)
out vec2 vMap;      // squares from the map's first corner
out vec2 vLocal;
flat out vec4 vParams;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vMap = aPosition - uOrigin;
  vLocal = aLocal;
  vParams = aParams;
}`;

export const ribbonFragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 vMap;
in vec2 vLocal;
flat in vec4 vParams;
out vec4 finalColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  float halfW = vParams.x;
  float amp = vParams.y;
  float soft = vParams.z;
  float bankW = vParams.w;
  // The wander is a function of the place, measured from the map's first corner, only; its features scale with the width.
  vec2 q = vMap / max(halfW, 0.25);
  float n = 0.65 * vnoise(q) + 0.35 * vnoise(q * 2.3 + vec2(17.1, 5.3));
  float inside = halfW - length(vLocal) + amp * (2.0 * n - 1.0);
  // Never sharper than a pixel.
  float px = max(fwidth(vMap.x), fwidth(vMap.y));
  float cov = clamp(inside / max(soft, px) + 0.5, 0.0, 1.0);
  finalColor = bankW > 0.0 ? vec4(cov, clamp(inside / bankW, 0.0, 1.0), 0.0, cov) : vec4(0.0, 0.0, cov, cov);
}`;

/** Groups one composite pass draws, bottom to top. */
export const GROUPS_PER_PASS = 4;

export const compositeVertex = /* glsl */ `${header}
in vec2 aPosition;   // squares
out vec2 vMap;       // squares from the map's first corner
out vec2 vCov;
uniform vec4 uCovXform;  // coverage texture pixel = position * xy + zw (the same for every group)
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vMap = aPosition - uOrigin;
  vCov = aPosition * uCovXform.xy + uCovXform.zw;
}`;

export const compositeFragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 vMap;
in vec2 vCov;
out vec4 finalColor;
uniform sampler2D uCov0; uniform sampler2D uCov1; uniform sampler2D uCov2; uniform sampler2D uCov3;
uniform sampler2D uTex0; uniform sampler2D uTex1; uniform sampler2D uTex2; uniform sampler2D uTex3;
uniform vec4 uTiles;     // squares per texture tile, per group
uniform vec4 uMissing;   // 1 = the group's texture is missing: plain grey
uniform float uCount;    // groups in this pass
uniform float uBankDark;
uniform float uLodBias;  // added to every mip level: 0 on screen, negative for export (see PathLayer)

// Mip level for a sample whose coordinate changes by dx, dy per pixel: the level texture() would pick
// (the GL rule without anisotropy), plus uLodBias, never below the full-size level. textureGrad does the
// same, but SwiftShader, the software renderer behind headless tests and some GPU-less machines, runs it
// several times slower than textureLod.
float mipLevel(sampler2D t, vec2 dx, vec2 dy) {
  vec2 size = vec2(textureSize(t, 0));
  return max(log2(max(max(length(dx * size), length(dy * size)), 1e-6)) + uLodBias, 0.0);
}

// One group over what is below it (premultiplied).
// dx, dy: derivatives of vMap, taken in main before any branch. Starter textures are mipmapped, so the
// sample needs them to pick its level, and implicit derivatives are undefined inside these branches.
vec4 group(vec4 below, sampler2D covTex, sampler2D tex, float tile, float missing, ivec2 px, vec2 dx, vec2 dy) {
  vec4 c = texelFetch(covTex, px, 0);
  float cov = max(c.r, c.b);
  if (cov <= 0.0) return below;
  vec3 col = missing > 0.5 ? vec3(128.0 / 255.0) : textureLod(tex, vMap / tile, mipLevel(tex, dx / tile, dy / tile)).rgb;
  cov = cov * cov * (3.0 - 2.0 * cov);
  // Darkest at the edge, fading inwards; none inside a path without a bank, or away from paths with one.
  float bank = (1.0 - smoothstep(0.0, 1.0, c.g)) * (1.0 - smoothstep(0.0, 1.0, c.b)) * clamp(c.r * 4.0, 0.0, 1.0);
  col *= 1.0 - uBankDark * bank;
  return vec4(col * cov, cov) + below * (1.0 - cov);
}

void main() {
  // The coverage pixel drawn for this very screen pixel (vCov is at its centre).
  ivec2 px = ivec2(floor(vCov));
  vec2 dx = dFdx(vMap), dy = dFdy(vMap);
  vec4 o = group(vec4(0.0), uCov0, uTex0, uTiles.x, uMissing.x, px, dx, dy);
  if (uCount > 1.5) o = group(o, uCov1, uTex1, uTiles.y, uMissing.y, px, dx, dy);
  if (uCount > 2.5) o = group(o, uCov2, uTex2, uTiles.z, uMissing.z, px, dx, dy);
  if (uCount > 3.5) o = group(o, uCov3, uTex3, uTiles.w, uMissing.w, px, dx, dy);
  finalColor = o;
}`;
