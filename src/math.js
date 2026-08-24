export function mat4Multiply(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export function mat4Perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

export function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let zlen = 1 / Math.hypot(zx, zy, zz);
  zx *= zlen;
  zy *= zlen;
  zz *= zlen;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  let xlen = Math.hypot(xx, xy, xz) || 1;
  xx /= xlen;
  xy /= xlen;
  xz /= xlen;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

export function mat4TransformPoint(m, p) {
  const x = p[0], y = p[1], z = p[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (!(Math.abs(w) > 1e-8)) return null;
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
  ];
}

export function sampleArraySurface(a, u1, u2) {
  let lx;
  let ly;
  if (a.tadpole) {
    lx = u1 * 2 - 1;
    const w = Math.sin(((lx + 1) / 2) * Math.PI);
    ly = (u2 * 2 - 1) * w;
  } else {
    const r = Math.sqrt(u1);
    const phi = u2 * Math.PI * 2;
    lx = r * Math.cos(phi);
    ly = r * Math.sin(phi);
  }
  return [
    a.pos[0] + a.ax[0] * lx + a.ay[0] * ly,
    a.pos[1] + a.ax[1] * lx + a.ay[1] * ly,
    a.pos[2] + a.ax[2] * lx + a.ay[2] * ly,
  ];
}

export function sunFacingAxes(pos) {
  let zx = -pos[0], zy = -pos[1], zz = -pos[2];
  let zlen = Math.hypot(zx, zy, zz) || 1;
  zx /= zlen;
  zy /= zlen;
  zz /= zlen;
  const up = Math.abs(zy) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  let xlen = Math.hypot(xx, xy, xz) || 1;
  xx /= xlen;
  xy /= xlen;
  xz /= xlen;
  return {
    x: [xx, xy, xz],
    y: [zy * xz - zz * xy, zz * xx - zx * xz, zx * xy - zy * xx],
    z: [zx, zy, zz],
  };
}

export function mat4SunFacing(pos, sx, sy, origin = [0, 0, 0]) {
  const a = sunFacingAxes(pos);
  return new Float32Array([
    a.x[0] * sx, a.x[1] * sx, a.x[2] * sx, 0,
    a.y[0] * sy, a.y[1] * sy, a.y[2] * sy, 0,
    a.z[0], a.z[1], a.z[2], 0,
    pos[0] - origin[0], pos[1] - origin[1], pos[2] - origin[2], 1,
  ]);
}

function axesFromNormal(n) {
  const z = normalize(n);
  const up = Math.abs(z[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  const x = normalize(cross(up, z));
  const y = cross(z, x);
  return { x, y, z };
}

export function mat4Frame(pos, normal, sx, sy, sz = 1, origin = [0, 0, 0]) {
  const a = axesFromNormal(normal);
  return new Float32Array([
    a.x[0] * sx, a.x[1] * sx, a.x[2] * sx, 0,
    a.y[0] * sy, a.y[1] * sy, a.y[2] * sy, 0,
    a.z[0] * sz, a.z[1] * sz, a.z[2] * sz, 0,
    pos[0] - origin[0], pos[1] - origin[1], pos[2] - origin[2], 1,
  ]);
}

export function bisectorNormal(prev, pos, next) {
  return normalize([
    (prev[0] - pos[0]) + (next[0] - pos[0]),
    (prev[1] - pos[1]) + (next[1] - pos[1]),
    (prev[2] - pos[2]) + (next[2] - pos[2]),
  ]);
}

/** Which rim (± long axis) faces `target` in the array plane. `along` is in [-1, 1]. */
export function boomPlaneSign(axes, rx, ry, center, target) {
  const to = [target[0] - center[0], target[1] - center[1], target[2] - center[2]];
  const u = to[0] * axes.x[0] + to[1] * axes.x[1] + to[2] * axes.x[2];
  const v = to[0] * axes.y[0] + to[1] * axes.y[1] + to[2] * axes.y[2];
  const along = rx >= ry ? u : v;
  const plen = Math.hypot(u, v) || 1;
  return { sign: along >= 0 ? 1 : -1, along: along / plen };
}

/** Fixed boom tip on the anti-sun face, past one rim (`sign` ±1 along the long in-plane axis). */
export function boomTipFixed(center, axes, rx, ry, sign, reflR = 0) {
  const back = [-axes.z[0], -axes.z[1], -axes.z[2]];
  const u = rx >= ry ? sign : 0;
  const v = rx >= ry ? 0 : sign;
  const span = Math.max(rx, ry);
  const clearance = reflR + span * 0.08;
  const rim = 1 + clearance / Math.max(rx, 1e-12);
  const backLen = span * 0.22 + reflR;
  return [
    center[0] + axes.x[0] * u * rx * rim + axes.y[0] * v * ry * rim + back[0] * backLen,
    center[1] + axes.x[1] * u * rx * rim + axes.y[1] * v * ry * rim + back[1] * backLen,
    center[2] + axes.x[2] * u * rx * rim + axes.y[2] * v * ry * rim + back[2] * backLen,
  ];
}

/** Boom tip on the anti-sun face, past the rim on the side toward `target`. */
export function boomTip(center, axes, rx, ry, target, reflR = 0) {
  return boomTipFixed(center, axes, rx, ry, boomPlaneSign(axes, rx, ry, center, target).sign, reflR);
}

export function mat4FromTRS(tx, ty, tz, rx, ry, rz, sx, sy, sz) {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);

  const r00 = cy * cz;
  const r01 = sxr * syr * cz - cx * szr;
  const r02 = cx * syr * cz + sxr * szr;
  const r10 = cy * szr;
  const r11 = sxr * syr * szr + cx * cz;
  const r12 = cx * syr * szr - sxr * cz;
  const r20 = -syr;
  const r21 = sxr * cy;
  const r22 = cx * cy;

  return new Float32Array([
    r00 * sx, r10 * sx, r20 * sx, 0,
    r01 * sy, r11 * sy, r21 * sy, 0,
    r02 * sz, r12 * sz, r22 * sz, 0,
    tx, ty, tz, 1,
  ]);
}

export function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function randomDir(rng) {
  const z = rng() * 2 - 1;
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return [r * Math.cos(a), z, r * Math.sin(a)];
}

export function coneDir(axis, cosAlpha, u1, u2) {
  const cosT = cosAlpha + (1 - cosAlpha) * u1;
  const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
  const phi = u2 * Math.PI * 2;
  const helper = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t0 = normalize(cross(axis, helper));
  const t1 = cross(axis, t0);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  return [
    t0[0] * cp * sinT + t1[0] * sp * sinT + axis[0] * cosT,
    t0[1] * cp * sinT + t1[1] * sp * sinT + axis[1] * cosT,
    t0[2] * cp * sinT + t1[2] * sp * sinT + axis[2] * cosT,
  ];
}

export function raySphere(rd, cx, cy, cz, r) {
  const b = -(cx * rd[0] + cy * rd[1] + cz * rd[2]);
  const c = cx * cx + cy * cy + cz * cz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  const t0 = -b - s;
  const t1 = -b + s;
  if (t0 > 1e-5) return t0;
  if (t1 > 1e-5) return t1;
  return Infinity;
}
