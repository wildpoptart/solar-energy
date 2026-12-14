import { SATURN_INDEX } from "./scene.js";

const CAMERA_UBO = /* glsl */ `
layout(std140) uniform Camera {
  mat4 viewProj;
  vec3 eye;
  float _pad;
  vec3 origin;
  float _pad2;
};
`;

const BODY_FETCH = /* glsl */ `
uniform sampler2D uBodies;
uniform int uBodyStride; // texels per body (6)
uniform int uTexWidth;
uniform int uInstanceBase;

vec4 bodyTexel(int index) {
  return texelFetch(uBodies, ivec2(index % uTexWidth, index / uTexWidth), 0);
}

int bodyInst() {
  return gl_InstanceID + uInstanceBase;
}

mat4 fetchModel(int inst) {
  int base = inst * uBodyStride;
  return mat4(
    bodyTexel(base + 0),
    bodyTexel(base + 1),
    bodyTexel(base + 2),
    bodyTexel(base + 3)
  );
}

vec4 fetchColor(int inst) {
  return bodyTexel(inst * uBodyStride + 4);
}

float fetchEmissive(int inst) {
  return bodyTexel(inst * uBodyStride + 5).x;
}
`;

export const SPHERE_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
${BODY_FETCH}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vEmissive;
void main() {
  int inst = bodyInst();
  mat4 model = fetchModel(inst);
  vec4 world = model * vec4(aPos, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize((model * vec4(aNormal, 0.0)).xyz);
  vColor = fetchColor(inst).xyz;
  vEmissive = fetchEmissive(inst);
  gl_Position = viewProj * vec4(world.xyz - origin, 1.0);
}
`;

export const SPHERE_FS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vEmissive;
out vec4 fragColor;
void main() {
  if (vEmissive > 0.5) {
    float glow = 1.15 + 0.2 * max(dot(normalize(vNormal), normalize(eye - vWorldPos)), 0.0);
    fragColor = vec4(vColor * glow, 1.0);
    return;
  }
  vec3 N = normalize(vNormal);
  vec3 L = normalize(-vWorldPos);
  vec3 V = normalize(eye - vWorldPos);
  float diffuse = max(dot(N, L), 0.0);
  float spec = pow(max(dot(N, normalize(L + V)), 0.0), 40.0) * 0.28;
  float ambient = 0.045;
  float night = 0.03 * max(dot(N, V), 0.0);
  vec3 lit = vColor * (ambient + night + diffuse * 0.95) + vec3(1.0, 0.95, 0.8) * spec;
  fragColor = vec4(lit, 1.0);
}
`;

export const RING_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
${BODY_FETCH}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
void main() {
  mat4 model = fetchModel(${SATURN_INDEX});
  vec4 world = model * vec4(aPos, 1.0);
  vWorldPos = world.xyz;
  vNormal = normalize((model * vec4(aNormal, 0.0)).xyz);
  vColor = vec3(0.78, 0.7, 0.52);
  gl_Position = viewProj * vec4(world.xyz - origin, 1.0);
}
`;

export const RING_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
out vec4 fragColor;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(-vWorldPos);
  float light = 0.12 + 0.75 * max(abs(dot(N, L)), 0.0);
  fragColor = vec4(vColor * light, 0.72);
}
`;

export const ARRAY_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
${BODY_FETCH}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
void main() {
  int inst = bodyInst();
  mat4 model = fetchModel(inst);
  vec3 rel = (model * vec4(aPos, 1.0)).xyz;
  vWorldPos = rel + origin;
  vNormal = normalize((model * vec4(aNormal, 0.0)).xyz);
  vUv = aPos.xy;
  gl_Position = viewProj * vec4(rel, 1.0);
}
`;

export const ARRAY_FS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec2 uv = vUv * 0.5 + 0.5;
  vec2 cell = fract(uv * 14.0);
  bool frame = cell.x < 0.1 || cell.y < 0.1;
  vec3 N = normalize(vNormal);
  vec3 Ldir = normalize(-vWorldPos);
  vec3 V = normalize(eye - vWorldPos);
  float light = 0.12 + 0.88 * max(dot(N, Ldir), 0.0);
  float spec = pow(max(dot(N, normalize(Ldir + V)), 0.0), 48.0) * 0.18;
  if (frame) {
    fragColor = vec4(vec3(0.62, 0.66, 0.72) * light, 0.95);
    return;
  }
  vec3 cellCol = vec3(0.07, 0.16, 0.36);
  fragColor = vec4(cellCol * light + vec3(spec), 0.92);
}
`;

export const DYSON_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aKind;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vKind;
void main() {
  vWorldPos = aPos + origin;
  vNormal = aNormal;
  vUv = aUv;
  vKind = aKind;
  gl_Position = viewProj * vec4(aPos, 1.0);
}
`;

export const DYSON_FS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in float vKind;
out vec4 fragColor;
void main() {
  vec2 uv = vUv * 0.5 + 0.5;
  vec2 cell = fract(uv * 14.0);
  bool frame = cell.x < 0.1 || cell.y < 0.1;
  vec3 N = normalize(vNormal);
  vec3 Ldir = normalize(-vWorldPos);
  vec3 V = normalize(eye - vWorldPos);
  float light = 0.12 + 0.88 * max(dot(N, Ldir), 0.0);
  float spec = pow(max(dot(N, normalize(Ldir + V)), 0.0), 48.0) * 0.18;
  if (frame) {
    fragColor = vec4(vec3(0.62, 0.66, 0.72) * light, 0.95);
    return;
  }
  vec3 cellCol = vec3(0.07, 0.16, 0.36);
  if (vKind > 0.5) cellCol = vec3(0.16, 0.07, 0.12);
  fragColor = vec4(cellCol * light + vec3(spec), 0.92);
}
`;

export const HW_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
${BODY_FETCH}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out float vEmissive;
void main() {
  int inst = bodyInst();
  mat4 model = fetchModel(inst);
  vec3 rel = (model * vec4(aPos, 1.0)).xyz;
  vWorldPos = rel + origin;
  vNormal = normalize((model * vec4(aNormal, 0.0)).xyz);
  vColor = fetchColor(inst).xyz;
  vEmissive = fetchEmissive(inst);
  gl_Position = viewProj * vec4(rel, 1.0);
}
`;

export const HW_FS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in float vEmissive;
out vec4 fragColor;
void main() {
  if (vEmissive > 0.5) {
    float glow = 1.15 + 0.2 * max(dot(normalize(vNormal), normalize(eye - vWorldPos)), 0.0);
    fragColor = vec4(vColor * glow, 1.0);
    return;
  }
  vec3 N = normalize(vNormal);
  vec3 L = normalize(-vWorldPos);
  vec3 V = normalize(eye - vWorldPos);
  float diffuse = max(dot(N, L), 0.0);
  float spec = pow(max(dot(N, normalize(L + V)), 0.0), 40.0) * 0.45;
  float ambient = 0.12;
  vec3 lit = vColor * (ambient + diffuse * 0.9) + vec3(1.0, 0.95, 0.85) * spec;
  fragColor = vec4(lit, 1.0);
}
`;

export const LINE_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aScale;
void main() {
  gl_Position = viewProj * vec4(aPos * aScale - origin, 1.0);
}
`;

export const LINE_FS = /* glsl */ `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.28, 0.34, 0.42, 0.35);
}
`;

export const STAR_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aBright;
out float vBright;
void main() {
  vBright = aBright;
  gl_Position = viewProj * vec4(aPos - origin, 1.0);
}
`;

export const STAR_FS = /* glsl */ `#version 300 es
precision highp float;
in float vBright;
out vec4 fragColor;
void main() {
  fragColor = vec4(vec3(0.85, 0.9, 1.0) * vBright, 1.0);
}
`;

export const RAY_VS = /* glsl */ `#version 300 es
precision highp float;
${CAMERA_UBO}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = viewProj * vec4(aPos - origin, 1.0);
}
`;

export const RAY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;
void main() {
  fragColor = vColor;
}
`;
