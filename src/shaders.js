import { SATURN_INDEX } from "./scene.js";

export const SPHERE_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}

struct Body {
  model : mat4x4<f32>,
  color : vec4<f32>,
  emissive : f32,
  _p0 : f32,
  _p1 : f32,
  _p2 : f32,
}

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<storage, read> bodies : array<Body>;

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) color : vec3<f32>,
  @location(3) emissive : f32,
}

@vertex
fn vs(@location(0) pos : vec3<f32>, @location(1) normal : vec3<f32>, @builtin(instance_index) inst : u32) -> VSOut {
  let body = bodies[inst];
  let world = body.model * vec4<f32>(pos, 1.0);
  var out : VSOut;
  out.position = camera.viewProj * vec4<f32>(world.xyz - camera.origin, 1.0);
  out.worldPos = world.xyz;
  out.normal = normalize((body.model * vec4<f32>(normal, 0.0)).xyz);
  out.color = body.color.xyz;
  out.emissive = body.emissive;
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  if (in.emissive > 0.5) {
    let glow = 1.15 + 0.2 * max(dot(normalize(in.normal), normalize(camera.eye - in.worldPos)), 0.0);
    return vec4<f32>(in.color * glow, 1.0);
  }
  let N = normalize(in.normal);
  let L = normalize(-in.worldPos);
  let V = normalize(camera.eye - in.worldPos);
  let diffuse = max(dot(N, L), 0.0);
  let spec = pow(max(dot(N, normalize(L + V)), 0.0), 40.0) * 0.28;
  let ambient = 0.045;
  let night = 0.03 * max(dot(N, V), 0.0);
  let lit = in.color * (ambient + night + diffuse * 0.95) + vec3<f32>(1.0, 0.95, 0.8) * spec;
  return vec4<f32>(lit, 1.0);
}
`;

export const RING_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}
struct Body {
  model : mat4x4<f32>,
  color : vec4<f32>,
  emissive : f32,
  _p0 : f32,
  _p1 : f32,
  _p2 : f32,
}
@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<storage, read> bodies : array<Body>;

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) color : vec3<f32>,
}

@vertex
fn vs(@location(0) pos : vec3<f32>, @location(1) normal : vec3<f32>) -> VSOut {
  let body = bodies[${SATURN_INDEX}u];
  let world = body.model * vec4<f32>(pos, 1.0);
  var out : VSOut;
  out.position = camera.viewProj * vec4<f32>(world.xyz - camera.origin, 1.0);
  out.worldPos = world.xyz;
  out.normal = normalize((body.model * vec4<f32>(normal, 0.0)).xyz);
  out.color = vec3<f32>(0.78, 0.7, 0.52);
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  let N = normalize(in.normal);
  let L = normalize(-in.worldPos);
  let light = 0.12 + 0.75 * max(abs(dot(N, L)), 0.0);
  return vec4<f32>(in.color * light, 0.72);
}
`;

export const ARRAY_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}
struct Body {
  model : mat4x4<f32>,
  color : vec4<f32>,
  emissive : f32,
  _p0 : f32,
  _p1 : f32,
  _p2 : f32,
}
@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<storage, read> bodies : array<Body>;

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) uv : vec2<f32>,
}

@vertex
fn vs(@location(0) pos : vec3<f32>, @location(1) normal : vec3<f32>, @builtin(instance_index) inst : u32) -> VSOut {
  let body = bodies[inst];
  let rel = (body.model * vec4<f32>(pos, 1.0)).xyz;
  var out : VSOut;
  out.position = camera.viewProj * vec4<f32>(rel, 1.0);
  out.worldPos = rel + camera.origin;
  out.normal = normalize((body.model * vec4<f32>(normal, 0.0)).xyz);
  out.uv = pos.xy;
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  let uv = in.uv * 0.5 + 0.5;
  let cell = fract(uv * 14.0);
  let frame = cell.x < 0.1 || cell.y < 0.1;
  let N = normalize(in.normal);
  let Ldir = normalize(-in.worldPos);
  let V = normalize(camera.eye - in.worldPos);
  let light = 0.12 + 0.88 * max(dot(N, Ldir), 0.0);
  let spec = pow(max(dot(N, normalize(Ldir + V)), 0.0), 48.0) * 0.18;
  if (frame) {
    return vec4<f32>(vec3<f32>(0.62, 0.66, 0.72) * light, 0.95);
  }
  let cellCol = vec3<f32>(0.07, 0.16, 0.36);
  return vec4<f32>(cellCol * light + vec3<f32>(spec), 0.92);
}
`;

export const DYSON_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}
@group(0) @binding(0) var<uniform> camera : Camera;

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) uv : vec2<f32>,
  @location(3) kind : f32,
}

@vertex
fn vs(
  @location(0) pos : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) uv : vec2<f32>,
  @location(3) kind : f32,
) -> VSOut {
  var out : VSOut;
  out.position = camera.viewProj * vec4<f32>(pos, 1.0);
  out.worldPos = pos + camera.origin;
  out.normal = normal;
  out.uv = uv;
  out.kind = kind;
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  let uv = in.uv * 0.5 + 0.5;
  let cell = fract(uv * 14.0);
  let frame = cell.x < 0.1 || cell.y < 0.1;
  let N = normalize(in.normal);
  let Ldir = normalize(-in.worldPos);
  let V = normalize(camera.eye - in.worldPos);
  let light = 0.12 + 0.88 * max(dot(N, Ldir), 0.0);
  let spec = pow(max(dot(N, normalize(Ldir + V)), 0.0), 48.0) * 0.18;
  if (frame) {
    return vec4<f32>(vec3<f32>(0.62, 0.66, 0.72) * light, 0.95);
  }
  var cellCol = vec3<f32>(0.07, 0.16, 0.36);
  if (in.kind > 0.5) {
    cellCol = vec3<f32>(0.16, 0.07, 0.12);
  }
  return vec4<f32>(cellCol * light + vec3<f32>(spec), 0.92);
}
`;

export const HW_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}
struct Body {
  model : mat4x4<f32>,
  color : vec4<f32>,
  emissive : f32,
  _p0 : f32,
  _p1 : f32,
  _p2 : f32,
}
@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<storage, read> bodies : array<Body>;

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) color : vec3<f32>,
  @location(3) emissive : f32,
}

@vertex
fn vs(@location(0) pos : vec3<f32>, @location(1) normal : vec3<f32>, @builtin(instance_index) inst : u32) -> VSOut {
  let body = bodies[inst];
  let rel = (body.model * vec4<f32>(pos, 1.0)).xyz;
  var out : VSOut;
  out.position = camera.viewProj * vec4<f32>(rel, 1.0);
  out.worldPos = rel + camera.origin;
  out.normal = normalize((body.model * vec4<f32>(normal, 0.0)).xyz);
  out.color = body.color.xyz;
  out.emissive = body.emissive;
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  if (in.emissive > 0.5) {
    let glow = 1.15 + 0.2 * max(dot(normalize(in.normal), normalize(camera.eye - in.worldPos)), 0.0);
    return vec4<f32>(in.color * glow, 1.0);
  }
  let N = normalize(in.normal);
  let L = normalize(-in.worldPos);
  let V = normalize(camera.eye - in.worldPos);
  let diffuse = max(dot(N, L), 0.0);
  let spec = pow(max(dot(N, normalize(L + V)), 0.0), 40.0) * 0.45;
  let ambient = 0.12;
  let lit = in.color * (ambient + diffuse * 0.9) + vec3<f32>(1.0, 0.95, 0.85) * spec;
  return vec4<f32>(lit, 1.0);
}
`;

export const LINE_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}
@group(0) @binding(0) var<uniform> camera : Camera;

@vertex
fn vs(@location(0) pos : vec3<f32>, @location(1) scale : f32) -> @builtin(position) vec4<f32> {
  return camera.viewProj * vec4<f32>(pos * scale - camera.origin, 1.0);
}

@fragment
fn fs() -> @location(0) vec4<f32> {
  return vec4<f32>(0.28, 0.34, 0.42, 0.35);
}
`;

export const STAR_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}
@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<storage, read> stars : array<vec4<f32>>;

const CORNERS = array<vec2<f32>, 6>(
  vec2<f32>(-1.0, -1.0),
  vec2<f32>( 1.0, -1.0),
  vec2<f32>( 1.0,  1.0),
  vec2<f32>(-1.0, -1.0),
  vec2<f32>( 1.0,  1.0),
  vec2<f32>(-1.0,  1.0),
);

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) brightness : f32,
}

@vertex
fn vs(@builtin(vertex_index) vid : u32) -> VSOut {
  let star = stars[vid / 6u];
  let corner = CORNERS[vid % 6u];
  let forward = normalize(camera.eye - star.xyz);
  var up = vec3<f32>(0.0, 1.0, 0.0);
  if (abs(dot(forward, up)) > 0.95) {
    up = vec3<f32>(1.0, 0.0, 0.0);
  }
  let right = normalize(cross(up, forward));
  up = cross(forward, right);
  let size = 2.0 * star.w;
  let world = star.xyz + right * corner.x * size + up * corner.y * size;
  var out : VSOut;
  out.position = camera.viewProj * vec4<f32>(world - camera.origin, 1.0);
  out.brightness = star.w;
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  return vec4<f32>(vec3<f32>(0.85, 0.9, 1.0) * in.brightness, 1.0);
}
`;

export const RAY_SHADER = /* wgsl */ `
struct Camera {
  viewProj : mat4x4<f32>,
  eye : vec3<f32>,
  _pad : f32,
  origin : vec3<f32>,
  _pad2 : f32,
}
@group(0) @binding(0) var<uniform> camera : Camera;

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) color : vec4<f32>,
}

@vertex
fn vs(@location(0) pos : vec3<f32>, @location(1) color : vec4<f32>) -> VSOut {
  var out : VSOut;
  out.position = camera.viewProj * vec4<f32>(pos - camera.origin, 1.0);
  out.color = color;
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  return in.color;
}
`;
