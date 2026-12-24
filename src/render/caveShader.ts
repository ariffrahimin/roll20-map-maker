/**
 * GLSL for the cave: a lip of broken stone around it, lit from the top left, its shadow on the floor, and the
 * rock around it. Everything is measured from the distance grid (see caveShape). `#version 300 es` as in
 * groundShader.
 */

export const caveVertex = /* glsl */ `#version 300 es
in vec2 aPosition;  // squares
in vec2 aUV;
out vec2 vMap;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vMap = aPosition;
}`;

export const caveFragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 vMap;
out vec4 finalColor;
uniform sampler2D uShape;  // r: squares to the edge, as (d + 1) / 2, positive in the cave; g: how squarely the edge faces away from the light, as (f + 1) / 2
uniform sampler2D uRooms;  // r: 1 in a room square
uniform sampler2D uStone;  // the lip
uniform sampler2D uRock;   // solid rock
uniform vec4 uShapeXform;  // uShape coordinate = squares * xy + zw
uniform vec2 uOrigin;      // the map's first corner, in squares: stone and rock are laid out from there
uniform vec2 uTiles;       // squares per tile: stone, rock
uniform vec2 uReady;       // 1 once the texture has loaded: stone, rock
uniform float uFill;       // 1: rock covers everything outside caves and rooms
uniform float uLodBias;

// As in groundShader and pathShader.
float mipLevel(sampler2D t, vec2 dx, vec2 dy) {
  vec2 size = vec2(textureSize(t, 0));
  return max(log2(max(max(length(dx * size), length(dy * size)), 1e-6)) + uLodBias, 0.0);
}
float edgeDistance(vec2 p) { return textureLod(uShape, p * uShapeXform.xy + uShapeXform.zw, 0.0).r * 2.0 - 1.0; }

void main() {
  vec2 dx = dFdx(vMap), dy = dFdy(vMap);
  float px = max(length(vec2(dx.x, dy.x)), length(vec2(dx.y, dy.y)));  // squares per pixel
  vec2 at = vMap - uOrigin;
  finalColor = vec4(0.0);
  // Rooms keep their own floor and walls.
  ivec2 square = clamp(ivec2(floor(vMap)), ivec2(0), textureSize(uRooms, 0) - 1);
  if (texelFetch(uRooms, square, 0).r > 0.5) return;
  vec2 s = textureLod(uShape, vMap * uShapeXform.xy + uShapeXform.zw, 0.0).rg * 2.0 - 1.0;
  float d = s.r;
  // Never thinner than a pixel, so lines don't break up when zoomed out.
  float edgeLine = 1.0 - smoothstep(0.02, 0.07 + px, abs(d));

  if (d > 0.0) {
    // The floor is the ground below: only shadow falls on it, longest from the lip's top left.
    float fromLip = 1.0 - smoothstep(-0.05, 0.42, edgeDistance(vMap - vec2(0.2, 0.28)));
    float close = 1.0 - smoothstep(0.0, 0.35, d);
    float shadow = min(0.62 * fromLip + 0.35 * close, 0.8);
    finalColor = vec4(0.0, 0.0, 0.0, 1.0 - (1.0 - shadow) * (1.0 - 0.9 * edgeLine));
    return;
  }

  vec4 around = vec4(0.0, 0.0, 0.0, 0.35 * smoothstep(-0.95, -0.45, d));
  if (uFill > 0.5) {
    vec3 rock = uReady.y > 0.5 ? textureLod(uRock, at / uTiles.y, mipLevel(uRock, dx / uTiles.y, dy / uTiles.y)).rgb : vec3(0.15);
    around = vec4(rock * (1.0 - around.a), 1.0);
  }
  if (d < -0.95) { finalColor = around; return; }

  vec3 stone = uReady.x > 0.5 ? textureLod(uStone, at / uTiles.x, mipLevel(uStone, dx / uTiles.x, dy / uTiles.x)).rgb * vec3(0.77, 0.74, 0.69) : vec3(0.33, 0.31, 0.28);
  // Brighter stones reach further out, so the outer edge is broken rather than a clean line.
  float width = 0.5 + 0.35 * (dot(stone, vec3(1.0 / 3.0)) - 0.4);
  float lip = 1.0 - smoothstep(-0.5 * px, 0.5 * px, -d - width);
  stone *= (1.0 - 0.38 * s.g) * (1.08 - 0.45 * clamp(-d / width, 0.0, 1.0));
  vec4 c = vec4(stone * lip, lip) + around * (1.0 - lip);
  float outerLine = 0.8 * (1.0 - smoothstep(0.02, 0.06 + px, abs(d + width)));
  float dark = 0.9 * max(edgeLine, outerLine);
  finalColor = vec4(c.rgb * (1.0 - dark), 1.0 - (1.0 - c.a) * (1.0 - dark));
}`;
