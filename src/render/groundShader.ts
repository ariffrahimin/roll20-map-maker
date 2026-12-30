/**
 * GLSL for the ground layer: tiled textures blended by two splat maps, plus ragged texture borders.
 * Both start with `#version 300 es`: without it Pixi compiles them as WebGL1 shaders, which have no
 * texelFetch, textureSize or fwidth.
 */

export const groundVertex = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

/*
 * Borders: where a square solidly painted with slot S touches squares solidly painted with a
 * higher slot T, T reaches into the S square by a noise-wobbled distance, with a soft shadow
 * just beyond its edge. Edge neighbours are joined with a smooth minimum, so inner corners fill
 * in; diagonal neighbours with a plain minimum, so outer corners round off and straight edges
 * stay straight. Mixed (soft-brushed) squares and the outside of the map take no part; next to a
 * mixed square the border tapers to nothing instead of ending in a hard notch. A solid square uses
 * its own texture outright, so the linear splat lookup doesn't tint it along the old square edge.
 * Walls on grid lines stop borders: a neighbour across a walled edge, or a diagonal one whose shared
 * corner has a walled edge, is treated like the outside of the map.
 */
export const groundFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uSplat0;
uniform sampler2D uSplat1;
uniform sampler2D uSolid;  // per square: R = solid slot + 1 (0 = mixed); G = 1 when a neighbour across no wall has a higher solid slot;
                           // B = walled edges (1 left, 2 top, 4 right, 8 bottom)
uniform sampler2D uTex0; uniform sampler2D uTex1; uniform sampler2D uTex2; uniform sampler2D uTex3;
uniform sampler2D uTex4; uniform sampler2D uTex5; uniform sampler2D uTex6; uniform sampler2D uTex7;
uniform vec2 uMapSize;   // squares
uniform vec2 uOrigin;    // the map's first corner, in squares: textures and ragged edges are laid out from there
uniform vec4 uTileA;     // squares per texture tile, slots 0-3
uniform vec4 uTileB;     // slots 4-7
uniform vec4 uUseA;      // 1 = the slot holds a texture, slots 0-3; an empty slot reads as white (the blank texture) without a sample
uniform vec4 uUseB;      // slots 4-7
uniform float uBorders;  // 1 = draw borders
uniform float uLodBias;  // added to every mip level: 0 on screen, negative for export (see GroundLayer)
uniform float uCoverage; // 1 = an upper paint layer: alpha is the summed weight; 0 = the base layer, always opaque
uniform float uOpen;     // 1 = slot 0 counts as nothing: what lies beneath shows there (needs uCoverage)

const float REACH = 0.22;       // squares the upper texture reaches into the lower one, on average
const float WOBBLE = 0.12;      // +/- variation of that reach (so 0.10 - 0.34)
const float K = 0.3;            // inner-corner rounding
const float SHADOW_W = 0.12;    // squares
const float SHADOW_DARK = 0.35;
// Per neighbour (left, right, top, bottom, then the diagonals TL, TR, BL, BR): the square's own wall
// bits that cut it off, and the neighbour's wall bits that do (those meeting the shared corner).
const int OWN_WALLS[8] = int[8](1, 4, 2, 8, 3, 6, 9, 12);
const int FAR_WALLS[8] = int[8](0, 0, 0, 0, 12, 9, 6, 3);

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

// 0..1, in grid units, so the edge stays put when panning and zooming.
float edgeNoise(vec2 p) {
  return 0.65 * vnoise(p * 3.0) + 0.35 * vnoise(p * 7.0 + 31.7);
}

bool inMap(ivec2 c) {
  return c.x >= 0 && c.y >= 0 && c.x < int(uMapSize.x) && c.y < int(uMapSize.y);
}

// Distance from f (inside the unit square at 0,0) to the unit square at offset o.
float boxDist(vec2 f, vec2 o) {
  vec2 q = max(abs(f - (o + 0.5)) - 0.5, 0.0);
  return length(q);
}

float smin(float a, float b) {
  float h = max(K - abs(a - b), 0.0) / K;
  return min(a, b) - h * h * K * 0.25;
}

// Mip level for a sample whose coordinate changes by dx, dy per pixel: the level texture() would pick
// (the GL rule without anisotropy), plus uLodBias, never below the full-size level. textureGrad does the
// same, but SwiftShader, the software renderer behind headless tests and some GPU-less machines, runs it
// several times slower than textureLod.
float mipLevel(sampler2D t, vec2 dx, vec2 dy) {
  vec2 size = vec2(textureSize(t, 0));
  return max(log2(max(max(length(dx * size), length(dy * size)), 1e-6)) + uLodBias, 0.0);
}

void main() {
  vec4 a = texture(uSplat0, vUV);
  vec4 b = texture(uSplat1, vUV);
  a.r *= 1.0 - uOpen;
  vec2 sq = vUV * uMapSize;
  vec2 at = sq - uOrigin;
  // Starter textures are mipmapped. Each slot's mip level comes from the derivatives taken here, before
  // any branch, so it is well defined wherever the samples are used (see mipLevel).
  vec2 dx = dFdx(sq), dy = dFdy(sq);
  float aa = max(fwidth(sq.x), fwidth(sq.y));
  float total = dot(a, vec4(1.0)) + dot(b, vec4(1.0));
  // Nothing painted here on an upper layer: fully see-through, and no texture needs sampling.
  if (uCoverage > 0.5 && total <= 0.0) {
    finalColor = vec4(0.0);
    return;
  }
  // Only slots holding a texture are sampled: in software rendering each sample costs a full-map pass.
  vec3 col[8];
  for (int i = 0; i < 8; i++) col[i] = vec3(1.0);
  if (uUseA.x > 0.5) col[0] = textureLod(uTex0, at / uTileA.x, mipLevel(uTex0, dx / uTileA.x, dy / uTileA.x)).rgb;
  if (uUseA.y > 0.5) col[1] = textureLod(uTex1, at / uTileA.y, mipLevel(uTex1, dx / uTileA.y, dy / uTileA.y)).rgb;
  if (uUseA.z > 0.5) col[2] = textureLod(uTex2, at / uTileA.z, mipLevel(uTex2, dx / uTileA.z, dy / uTileA.z)).rgb;
  if (uUseA.w > 0.5) col[3] = textureLod(uTex3, at / uTileA.w, mipLevel(uTex3, dx / uTileA.w, dy / uTileA.w)).rgb;
  if (uUseB.x > 0.5) col[4] = textureLod(uTex4, at / uTileB.x, mipLevel(uTex4, dx / uTileB.x, dy / uTileB.x)).rgb;
  if (uUseB.y > 0.5) col[5] = textureLod(uTex5, at / uTileB.y, mipLevel(uTex5, dx / uTileB.y, dy / uTileB.y)).rgb;
  if (uUseB.z > 0.5) col[6] = textureLod(uTex6, at / uTileB.z, mipLevel(uTex6, dx / uTileB.z, dy / uTileB.z)).rgb;
  if (uUseB.w > 0.5) col[7] = textureLod(uTex7, at / uTileB.w, mipLevel(uTex7, dx / uTileB.w, dy / uTileB.w)).rgb;
  vec3 c = col[0] * a.r + col[1] * a.g + col[2] * a.b + col[3] * a.a
         + col[4] * b.r + col[5] * b.g + col[6] * b.b + col[7] * b.a;
  vec3 color = c / max(total, 0.0001);
  // Upper paint layers are see-through where their weights sum to less than full (premultiplied alpha).
  float cov = uCoverage > 0.5 ? clamp(total, 0.0, 1.0) : 1.0;
  finalColor = vec4(color * cov, cov);
  if (uBorders < 0.5) return;

  vec2 cellF = floor(sq);
  ivec2 cell = ivec2(cellF);
  vec2 f = sq - cellF;
  vec4 own = texelFetch(uSolid, cell, 0);
  int S = int(own.r * 255.0 + 0.5) - 1;
  if (S < 0) return;
  color = col[S];
  finalColor = vec4(color * cov, cov);
  if (own.g < 0.5) return;   // no higher texture next to this square: nothing to draw

  vec2 off[8];
  off[0] = vec2(-1.0, 0.0); off[1] = vec2(1.0, 0.0); off[2] = vec2(0.0, -1.0); off[3] = vec2(0.0, 1.0);
  off[4] = vec2(-1.0, -1.0); off[5] = vec2(1.0, -1.0); off[6] = vec2(-1.0, 1.0); off[7] = vec2(1.0, 1.0);
  int nb[8];
  int top = S;
  float dMixed = 1000.0;  // distance to the nearest mixed (soft-brushed) square
  int ownWalls = int(own.b * 255.0 + 0.5);
  for (int i = 0; i < 8; i++) {
    // Slot that solidly fills the neighbour; -1 for a mixed square, -2 outside the map or behind a wall.
    ivec2 c = cell + ivec2(off[i]);
    nb[i] = -2;
    if (inMap(c) && (ownWalls & OWN_WALLS[i]) == 0) {
      vec4 n = texelFetch(uSolid, c, 0);
      if ((int(n.b * 255.0 + 0.5) & FAR_WALLS[i]) == 0) nb[i] = int(n.r * 255.0 + 0.5) - 1;
    }
    top = max(top, nb[i]);
    if (nb[i] == -1) dMixed = min(dMixed, boxDist(f, off[i]));
  }
  if (top == S) return;
  float taper = smoothstep(0.0, REACH, dMixed);

  for (int t = 0; t < 8; t++) {
    if (t <= S) continue;
    float d = 1000.0;
    for (int i = 0; i < 4; i++) if (nb[i] == t) d = smin(d, boxDist(f, off[i]));
    for (int i = 4; i < 8; i++) if (nb[i] == t) d = min(d, boxDist(f, off[i]));
    if (d > 100.0) continue;
    float r = taper * (REACH + WOBBLE * (2.0 * edgeNoise(at + float(t) * vec2(17.3, 9.1)) - 1.0));
    float shadow = taper * (1.0 - smoothstep(0.0, SHADOW_W, d - r));
    color *= 1.0 - SHADOW_DARK * shadow;
    float alpha = 1.0 - smoothstep(-aa, aa, d - r);
    color = mix(color, col[t], alpha);
  }
  finalColor = vec4(color * cov, cov);
}`;
