import { computeOrbitElements, eclipticToSim } from "./src/ephemeris.js";
import { PLANET_MASS_KG, sunPlanetLagrange, earthMoonLagrange, formatDist, collectorAreaKm2, collectorRadiusKm, collectorRSunAu, incidentPowerW, arrayKey, parseArrayKey, ARRAY_TECH, EARTH_ENERGY, arrayEconomics, arraySunlitFraction, l2PointSunlit, R_SUN_KM, BEAM_TECH, beamPath, beamDeliveredW, bendAroundSpheres } from "./src/lagrange.js";

const canvas = document.getElementById("gpu");
const errorEl = document.getElementById("error");
const pauseBtn = document.getElementById("pause");
const speedInput = document.getElementById("speed");
const speedLabel = document.getElementById("speed-label");
const showRaysEl = document.getElementById("show-rays");
const hideMissedEl = document.getElementById("hide-missed");
const hideAsteroidRaysEl = document.getElementById("hide-asteroid-rays");
const showBeltsEl = document.getElementById("show-belts");
const realSizeEl = document.getElementById("real-size");
const showStarsEl = document.getElementById("show-stars");
const hudHint = document.querySelector("#hud .hint");
const showArrayRaysEl = document.getElementById("show-array-rays");
const resetSampleBtn = document.getElementById("reset-sample");

function fail(message) {
  errorEl.textContent = message;
  errorEl.classList.add("visible");
}

const panelEl = document.getElementById("energy");
const panelToggle = document.getElementById("panel-toggle");
panelToggle.addEventListener("click", () => {
  const collapsed = panelEl.classList.toggle("collapsed");
  panelToggle.textContent = collapsed ? "+" : "–";
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
  panelToggle.title = collapsed ? "Expand" : "Collapse";
});
const arrayPanelEl = document.getElementById("arrays");
const arrayPanelToggle = document.getElementById("array-panel-toggle");
arrayPanelToggle.addEventListener("click", () => {
  const collapsed = arrayPanelEl.classList.toggle("collapsed");
  arrayPanelToggle.textContent = collapsed ? "+" : "–";
  arrayPanelToggle.setAttribute("aria-expanded", String(!collapsed));
  arrayPanelToggle.title = collapsed ? "Expand" : "Collapse";
});
panelEl.querySelectorAll(".tabs [data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    panelEl.querySelectorAll(".tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    panelEl.querySelectorAll(".tab-pane").forEach((pane) => {
      pane.hidden = pane.id !== `tab-${tab}`;
    });
  });
});
arrayPanelEl.querySelectorAll(".tabs [data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    arrayPanelEl.querySelectorAll(".tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    arrayPanelEl.querySelectorAll(".tab-pane").forEach((pane) => {
      pane.hidden = pane.id !== `tab-${tab}`;
    });
  });
});

// --- math (column-major) ---

function mat4Multiply(a, b) {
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

function mat4Perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4LookAt(eye, target, up) {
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

function mat4TransformPoint(m, p) {
  const x = p[0], y = p[1], z = p[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (!(Math.abs(w) > 1e-8)) return null;
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
  ];
}

function sampleArraySurface(a, u1, u2) {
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

function sunFacingAxes(pos) {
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

function mat4SunFacing(pos, sx, sy, origin = [0, 0, 0]) {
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

function mat4Frame(pos, normal, sx, sy, sz = 1, origin = [0, 0, 0]) {
  const a = axesFromNormal(normal);
  return new Float32Array([
    a.x[0] * sx, a.x[1] * sx, a.x[2] * sx, 0,
    a.y[0] * sy, a.y[1] * sy, a.y[2] * sy, 0,
    a.z[0] * sz, a.z[1] * sz, a.z[2] * sz, 0,
    pos[0] - origin[0], pos[1] - origin[1], pos[2] - origin[2], 1,
  ]);
}

function bisectorNormal(prev, pos, next) {
  return normalize([
    (prev[0] - pos[0]) + (next[0] - pos[0]),
    (prev[1] - pos[1]) + (next[1] - pos[1]),
    (prev[2] - pos[2]) + (next[2] - pos[2]),
  ]);
}

/** Which rim (± long axis) faces `target` in the array plane. `along` is in [-1, 1]. */
function boomPlaneSign(axes, rx, ry, center, target) {
  const to = [target[0] - center[0], target[1] - center[1], target[2] - center[2]];
  const u = to[0] * axes.x[0] + to[1] * axes.x[1] + to[2] * axes.x[2];
  const v = to[0] * axes.y[0] + to[1] * axes.y[1] + to[2] * axes.y[2];
  const along = rx >= ry ? u : v;
  const plen = Math.hypot(u, v) || 1;
  return { sign: along >= 0 ? 1 : -1, along: along / plen };
}

/** Fixed boom tip on the anti-sun face, past one rim (`sign` ±1 along the long in-plane axis). */
function boomTipFixed(center, axes, rx, ry, sign, reflR = 0) {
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
function boomTip(center, axes, rx, ry, target, reflR = 0) {
  return boomTipFixed(center, axes, rx, ry, boomPlaneSign(axes, rx, ry, center, target).sign, reflR);
}

function mat4FromTRS(tx, ty, tz, rx, ry, rz, sx, sy, sz) {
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

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function randomDir(rng) {
  const z = rng() * 2 - 1;
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return [r * Math.cos(a), z, r * Math.sin(a)];
}

function coneDir(axis, cosAlpha, u1, u2) {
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

function raySphere(rd, cx, cy, cz, r) {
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

const SUP = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];
function toSup(n) {
  return String(n).replace(/-/g, "⁻").replace(/\d/g, (d) => SUP[d]);
}
function formatSci(x, unit = "") {
  if (!(x > 0)) return `0${unit ? " " + unit : ""}`;
  const e = Math.floor(Math.log10(x));
  const m = x / 10 ** e;
  return `${m.toFixed(2)}×10${toSup(e)}${unit ? " " + unit : ""}`;
}
function formatFracPct(frac) {
  if (!(frac > 0)) return "0%";
  if (frac > 0.5) {
    const leftover = (1 - frac) * 100;
    if (leftover < 0.01) return `~100% − ${formatSci(leftover)}%`;
    return `${(frac * 100).toFixed(4)}%`;
  }
  const pct = frac * 100;
  if (pct >= 0.001) return `${pct.toFixed(4)}%`;
  return `${formatSci(pct)}%`;
}

const SCALE_NAMES = [
  "thousand", "million", "billion", "trillion", "quadrillion",
  "quintillion", "sextillion", "septillion", "octillion", "nonillion",
  "decillion", "undecillion", "duodecillion", "tredecillion",
  "quattuordecillion", "quindecillion", "sexdecillion", "septendecillion",
  "octodecillion", "novemdecillion", "vigintillion",
];
const YARD_KM = 0.9144 / 1000;
const ARRAY_SIZE_STEP_YD = 100;
const ARRAY_SIZE_SLIDER_MAX = 1000;

function formatNamedNumber(x) {
  if (!(x > 0)) return "0";
  if (x < 1e3) return Math.round(x).toLocaleString();
  let group = Math.floor(Math.log10(x) / 3);
  if (group > SCALE_NAMES.length) group = SCALE_NAMES.length;
  const scaled = x / 10 ** (group * 3);
  const n = scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
  return `${n} ${SCALE_NAMES[group - 1]}`;
}

function formatUsd(x) {
  if (!(x > 0)) return "$0";
  return `$${formatNamedNumber(x)}`;
}

function formatYards(yd) {
  const km = yd * YARD_KM;
  const ydText = yd < 1e6
    ? `${Math.round(yd).toLocaleString()} yd`
    : `${formatNamedNumber(yd)} yd`;
  let kmText;
  if (km < 1) kmText = `${Math.round(km * 1000)} m`;
  else if (km < 1000) kmText = `${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString()} km`;
  else kmText = `${formatNamedNumber(km)} km`;
  return `${ydText} · ${kmText}`;
}

function formatTWhYear(twh) {
  if (!(twh > 0)) return "0 TWh/yr";
  if (twh >= 1e6) return `${formatNamedNumber(twh)} TWh/yr`;
  if (twh >= 100) return `${Math.round(twh).toLocaleString()} TWh/yr`;
  if (twh >= 1) return `${twh.toFixed(1)} TWh/yr`;
  if (twh >= 0.01) return `${twh.toFixed(2)} TWh/yr`;
  return `${twh.toPrecision(2)} TWh/yr`;
}

function formatVsEarth(collectedWh, earthWh) {
  if (!(earthWh > 0) || !(collectedWh > 0)) return "0%";
  const ratio = collectedWh / earthWh;
  if (ratio >= 10) return `${formatNamedNumber(ratio)}×`;
  if (ratio >= 1) return `${ratio.toFixed(2)}×`;
  return formatFracPct(ratio);
}

// --- geometry ---

function createSphere(latBands, lonBands) {
  const positions = [];
  const indices = [];
  for (let lat = 0; lat <= latBands; lat++) {
    const theta = (lat * Math.PI) / latBands;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let lon = 0; lon <= lonBands; lon++) {
      const phi = (lon * 2 * Math.PI) / lonBands;
      const x = sinT * Math.sin(phi);
      const y = cosT;
      const z = sinT * Math.cos(phi);
      positions.push(x, y, z, x, y, z);
    }
  }
  for (let lat = 0; lat < latBands; lat++) {
    for (let lon = 0; lon < lonBands; lon++) {
      const a = lat * (lonBands + 1) + lon;
      const b = a + lonBands + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return {
    vertices: new Float32Array(positions),
    indices: new Uint16Array(indices),
  };
}

function createUnitDisc(segments) {
  const positions = [0, 0, 0, 0, 0, 1];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions.push(Math.cos(a), Math.sin(a), 0, 0, 0, 1);
  }
  for (let i = 0; i < segments; i++) indices.push(0, i + 1, i + 2);
  return {
    vertices: new Float32Array(positions),
    indices: new Uint16Array(indices),
  };
}

function createUnitBox() {
  const faces = [
    [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5], [0, 0, 1]],
    [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5], [0, 0, -1]],
    [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5], [1, 0, 0]],
    [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5], [-1, 0, 0]],
    [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5], [0, 1, 0]],
    [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [0, -1, 0]],
  ];
  const positions = [];
  const indices = [];
  for (const f of faces) {
    const base = positions.length / 6;
    for (let i = 0; i < 4; i++) positions.push(...f[i], ...f[4]);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return {
    vertices: new Float32Array(positions),
    indices: new Uint16Array(indices),
  };
}

function createUnitQuad() {
  return {
    vertices: new Float32Array([
      -0.5, -0.5, 0, 0, 0, 1,
      0.5, -0.5, 0, 0, 0, 1,
      0.5, 0.5, 0, 0, 0, 1,
      -0.5, 0.5, 0, 0, 0, 1,
    ]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}

function createUnitTadpole(segs) {
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = t * 2 - 1;
    const w = Math.sin(t * Math.PI);
    positions.push(x, -w, 0, 0, 0, 1);
    positions.push(x, w, 0, 0, 0, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return {
    vertices: new Float32Array(positions),
    indices: new Uint16Array(indices),
  };
}

function createRing(inner, outer, segments) {
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c * inner, 0, s * inner, 0, 1, 0);
    positions.push(c * outer, 0, s * outer, 0, 1, 0);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return {
    vertices: new Float32Array(positions),
    indices: new Uint16Array(indices),
  };
}

function createCircle(segments) {
  const verts = new Float32Array((segments + 1) * 3);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    verts[i * 3] = Math.cos(a);
    verts[i * 3 + 1] = 0;
    verts[i * 3 + 2] = Math.sin(a);
  }
  return verts;
}

function createStars(count) {
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    let x = Math.random() * 2 - 1;
    let y = Math.random() * 2 - 1;
    let z = Math.random() * 2 - 1;
    const len = Math.hypot(x, y, z) || 1;
    const r = 2800 + Math.random() * 400;
    data[i * 4] = (x / len) * r;
    data[i * 4 + 1] = (y / len) * r;
    data[i * 4 + 2] = (z / len) * r;
    data[i * 4 + 3] = 0.35 + Math.random() * 0.65;
  }
  return data;
}

const BODY_FLOATS = 24;
const MAX_BODIES = 16;
const MAIN_BELT_COUNT = 2200;
const KUIPER_COUNT = 1600;
const ROCK_COUNT = MAIN_BELT_COUNT + KUIPER_COUNT;
const L_SUN = 3.826e26;
const AU_KM = 149597870.7;
const PLUTO_AU = 39.48;
const YEAR = 8;

function fillBeltStats(b) {
  b.areaKm2 = 4 * Math.PI * (b.rAu * AU_KM) ** 2;
  b.skyCover = b.sigmaKm2 / b.areaKm2;
  b.bandFrac = Math.sin(b.iMax);
  b.inBandTau = b.skyCover / b.bandFrac;
  b.interceptedW = L_SUN * b.skyCover;
  b.absorbedW = b.interceptedW * (1 - b.albedo);
  return b;
}

// Main belt: ~1.3e6 with D ≥ 1 km (Bottke/Tedesco-style census); covering at 2.7 AU.
const BELT = fillBeltStats({
  nKm: 1.3e6,
  n100m: 2.0e7,
  sigmaKm2: 1.0e7,
  rAu: 2.7,
  rInnerAu: 2.2,
  rOuterAu: 3.2,
  albedo: 0.09,
  iMax: 15 * Math.PI / 180,
  visInner: 11.5,
  visOuter: 14.1,
});

// Classical Kuiper belt: 30–50 AU (NASA; Kuiper cliff at ~48–50 AU).
// D ≥ 100 km: ~1e5 (NASA hundreds of thousands; OSSOS ~6.6e4 classical at p=0.04 plus resonants).
// D ≥ 1 km: ~3e7 (broken power law q~2–3 below the ~100 km roll-over; NASA “millions”).
// Covering: large bodies dominate if q ≲ 3. Albedo ~0.10; thicker than the main belt (i to ~20°).
const KUIPER = fillBeltStats({
  nKm: 3.0e7,
  n100km: 1.0e5,
  sigmaKm2: 8.0e8,
  rAu: 42,
  rInnerAu: 30,
  rOuterAu: 50,
  albedo: 0.10,
  iMax: 20 * Math.PI / 180,
  visInner: 29.9,
  visOuter: 39.5,
});

const BODIES = [
  { name: "Sun", color: [1.0, 0.82, 0.35], radius: 2.4, dist: 0, period: 1, spin: 0.04, tilt: 0, emissive: 1, parent: -1, physDistAu: 0, physRadiusKm: 696000, albedo: 0 },
  { name: "Mercury", color: [0.62, 0.58, 0.54], radius: 0.14, dist: 4.2, period: 0.24, spin: 0.004, tilt: 0.03, emissive: 0, parent: 0, physDistAu: 0.387, physRadiusKm: 2439.7, albedo: 0.068 },
  { name: "Venus", color: [0.86, 0.72, 0.45], radius: 0.22, dist: 6.0, period: 0.62, spin: -0.002, tilt: 0.06, emissive: 0, parent: 0, physDistAu: 0.723, physRadiusKm: 6051.8, albedo: 0.77 },
  { name: "Earth", color: [0.28, 0.48, 0.86], radius: 0.24, dist: 8.0, period: 1.0, spin: 1.2, tilt: 0.41, emissive: 0, parent: 0, physDistAu: 1.0, physRadiusKm: 6371, albedo: 0.306 },
  { name: "Moon", color: [0.72, 0.72, 0.7], radius: 0.07, dist: 0.55, period: 0.075, spin: 0.1, tilt: 0.09, emissive: 0, parent: 3, physDistAu: 0.00257, physRadiusKm: 1737.4, albedo: 0.11 },
  { name: "Mars", color: [0.78, 0.38, 0.26], radius: 0.18, dist: 10.6, period: 1.88, spin: 1.1, tilt: 0.44, emissive: 0, parent: 0, physDistAu: 1.524, physRadiusKm: 3389.5, albedo: 0.25 },
  { name: "Jupiter", color: [0.82, 0.64, 0.42], radius: 0.78, dist: 15.4, period: 11.86, spin: 2.4, tilt: 0.05, emissive: 0, parent: 0, physDistAu: 5.203, physRadiusKm: 69911, albedo: 0.343 },
  { name: "Saturn", color: [0.9, 0.78, 0.52], radius: 0.64, dist: 20.2, period: 29.46, spin: 2.1, tilt: 0.47, emissive: 0, parent: 0, physDistAu: 9.537, physRadiusKm: 58232, albedo: 0.342 },
  { name: "Uranus", color: [0.55, 0.82, 0.86], radius: 0.4, dist: 25.0, period: 84.0, spin: 1.4, tilt: 1.71, emissive: 0, parent: 0, physDistAu: 19.191, physRadiusKm: 25362, albedo: 0.3 },
  { name: "Neptune", color: [0.28, 0.42, 0.86], radius: 0.38, dist: 29.4, period: 164.8, spin: 1.5, tilt: 0.49, emissive: 0, parent: 0, physDistAu: 30.07, physRadiusKm: 24622, albedo: 0.29 },
  { name: "Pluto", color: [0.78, 0.66, 0.52], radius: 0.09, dist: 34.2, period: 248.0, spin: 0.15, tilt: 0.26, emissive: 0, parent: 0, physDistAu: 39.48, physRadiusKm: 1188.3, albedo: 0.49 },
];

const EPOCH_ORBITS = computeOrbitElements();
for (const b of BODIES) {
  const el = EPOCH_ORBITS[b.name];
  if (!el) continue;
  b.lon0 = el.lon0;
  b.u0 = el.u0;
  b.inc = el.inc;
  b.node = el.node;
}

const VIS_PER_AU = BODIES.find((b) => b.name === "Earth").dist;
const SATURN_INDEX = 7;
const ENERGY_BODIES = BODIES.map((_, i) => i).filter((i) => i > 0);
const LAGRANGE_BODIES = BODIES.filter((b) => b.parent === 0 && b.dist > 0 && PLANET_MASS_KG[b.name]);
let lagrangePlanet = "Earth";
let lagrangeFocus = null;
const lagrangeHits = [];
const enabledArrays = new Set();
let realSize = false;

function visOrbitRadius(body) {
  if (realSize && body.physDistAu > 0) return body.physDistAu * VIS_PER_AU;
  return body.dist;
}

function visUnitsPerKm(body) {
  const r = visOrbitRadius(body);
  if (body?.physDistAu > 0 && r > 0) return r / (body.physDistAu * AU_KM);
  return VIS_PER_AU / AU_KM;
}

function beltVisRange(belt) {
  if (realSize) return { inner: belt.rInnerAu * VIS_PER_AU, outer: belt.rOuterAu * VIS_PER_AU };
  return { inner: belt.visInner, outer: belt.visOuter };
}

function rockVisDist(a) {
  const { inner, outer } = beltVisRange(a.icy ? KUIPER : BELT);
  return inner + a.u * (outer - inner);
}

function trueVisRadius(body) {
  return body.physRadiusKm * visUnitsPerKm(body);
}

function visBodyRadius(body) {
  return realSize ? trueVisRadius(body) : body.radius;
}

function arraySpecForKey(key) {
  const { planet, system, id } = parseArrayKey(key);
  if (system === "em") {
    const body = BODIES.find((b) => b.name === "Moon");
    return body ? { body, L: earthMoonLagrange(), id } : null;
  }
  const body = BODIES.find((b) => b.name === planet);
  if (!body || !PLANET_MASS_KG[planet]) return null;
  return { body, L: sunPlanetLagrange(PLANET_MASS_KG[planet], body.physDistAu), id };
}

function maxCircleDiameterYards(L, id) {
  const yd = (2 * collectorRadiusKm(L, id, true)) / YARD_KM;
  return Math.max(ARRAY_SIZE_STEP_YD, Math.floor(yd / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD);
}

function diameterYardsForElectricTWh(key, twh) {
  const spec = arraySpecForKey(key);
  if (!spec) return ARRAY_SIZE_STEP_YD;
  const rAu = spec.body.name === "Moon" ? 1 : collectorRSunAu(spec.L, spec.id);
  const targetIncidentW = (twh * 1e12 / ARRAY_TECH.hoursPerYear) / ARRAY_TECH.efficiency;
  const wPerKm2 = incidentPowerW(1, rAu, L_SUN);
  if (!(wPerKm2 > 0)) return ARRAY_SIZE_STEP_YD;
  const diamKm = 2 * Math.sqrt((targetIncidentW / wPerKm2) / Math.PI);
  const yd = diamKm / YARD_KM;
  return Math.max(ARRAY_SIZE_STEP_YD, Math.round(yd / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD);
}

function allArrayKeys(ids) {
  const keys = [];
  for (const b of LAGRANGE_BODIES) {
    for (const id of ids) keys.push(arrayKey(b.name, "helio", id));
  }
  for (const id of ids) keys.push(arrayKey("Earth", "em", id));
  return keys;
}

const L_IDS = ["L1", "L2", "L3", "L4", "L5"];

const scenarioSelect = document.getElementById("array-scenario");
const scenarioNote = document.getElementById("scenario-note");

const SCENARIOS = {
  custom: { label: "Custom", note: "" },
  "all-lagrange": {
    label: "All Lagrange points",
    keys: allArrayKeys(L_IDS),
    planet: "Earth",
    focusId: "L1",
    system: "helio",
    fillMax: true,
    note: "Collectors at every Sun–planet and Earth–Moon L1–L5, filling each zone.",
  },
  "all-l1": {
    label: "All L1",
    keys: allArrayKeys(["L1"]),
    planet: "Earth",
    focusId: "L1",
    system: "helio",
    fillMax: true,
    note: "Collectors at every L1 (Sun–planet and Earth–Moon), filling each zone.",
  },
  "all-l2": {
    label: "All L2",
    keys: allArrayKeys(["L2"]),
    planet: "Earth",
    focusId: "L2",
    system: "helio",
    fillMax: true,
    note: "Collectors at every L2 (Sun–planet and Earth–Moon), filling each zone.",
  },
  "all-l3": {
    label: "All L3",
    keys: allArrayKeys(["L3"]),
    planet: "Earth",
    focusId: "L3",
    system: "helio",
    fillMax: true,
    note: "Collectors at every L3 (Sun–planet and Earth–Moon), filling each zone.",
  },
  "all-l4": {
    label: "All L4",
    keys: allArrayKeys(["L4"]),
    planet: "Earth",
    focusId: "L4",
    system: "helio",
    fillMax: true,
    note: "Collectors at every L4 (Sun–planet and Earth–Moon), filling each zone.",
  },
  "all-l5": {
    label: "All L5",
    keys: allArrayKeys(["L5"]),
    planet: "Earth",
    focusId: "L5",
    system: "helio",
    fillMax: true,
    note: "Collectors at every L5 (Sun–planet and Earth–Moon), filling each zone.",
  },
  "2x-earth-mercury-l1": {
    label: "2× Earth electricity — Mercury L1",
    keys: [arrayKey("Mercury", "helio", "L1")],
    planet: "Mercury",
    focusId: "L1",
    system: "helio",
    circleMax: false,
    earthUseMult: 2,
    realSize: true,
    note: "Mercury L1 circle sized for 2× Earth’s 2024 electricity use. Real size is on so L1 sits outside Mercury. Heat not modeled.",
  },
};

if (scenarioSelect) {
  scenarioSelect.innerHTML = Object.entries(SCENARIOS)
    .map(([id, sc]) => `<option value="${id}">${sc.label}</option>`)
    .join("");
}

function markScenarioCustom() {
  if (!scenarioSelect || scenarioSelect.value === "custom") return;
  scenarioSelect.value = "custom";
  if (scenarioNote) {
    scenarioNote.hidden = true;
    scenarioNote.textContent = "";
  }
}

function enabledMaxCircleYards() {
  let maxYd = ARRAY_SIZE_STEP_YD;
  let any = false;
  for (const key of enabledArrays) {
    const spec = arraySpecForKey(key);
    if (!spec) continue;
    any = true;
    maxYd = Math.max(maxYd, maxCircleDiameterYards(spec.L, spec.id));
  }
  return any ? maxYd : ARRAY_SIZE_STEP_YD;
}

function yardsToSliderPos(yd, minYd, maxYd) {
  if (!(maxYd > minYd)) return ARRAY_SIZE_SLIDER_MAX;
  const t = Math.log(yd / minYd) / Math.log(maxYd / minYd);
  return Math.round(Math.min(1, Math.max(0, t)) * ARRAY_SIZE_SLIDER_MAX);
}

function sliderPosToYards(pos, minYd, maxYd) {
  if (!(maxYd > minYd)) return maxYd;
  const yd = minYd * (maxYd / minYd) ** (pos / ARRAY_SIZE_SLIDER_MAX);
  return Math.min(maxYd, Math.max(minYd, Math.round(yd / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD));
}

const L_COLORS = {
  L1: [0.4, 0.85, 1],
  L2: [1, 0.55, 0.25],
  L3: [0.82, 0.45, 1],
  L4: [0.4, 0.92, 0.52],
  L5: [0.95, 0.84, 0.3],
  hill: [0.72, 0.8, 0.92],
};

function cssRgb(c) {
  return `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`;
}

function pointRow(name, where, distKm, region, color, system = "helio") {
  const swatch = color
    ? ` class="swatch" style="--c:${cssRgb(color)}"`
    : "";
  const on = lagrangeFocus && lagrangeFocus.id === name && lagrangeFocus.system === system;
  const key = arrayKey(lagrangePlanet, system, name);
  const checked = enabledArrays.has(key) ? " checked" : "";
  return `<tr data-lpoint="${name}" data-lsys="${system}"${on ? ' class="active"' : ""}>
    <td class="array-toggle"><input type="checkbox" data-array="${key}" title="Solar array"${checked} /></td>
    <td${swatch}>${name}</td>
    <td>${where}</td>
    <td>${formatDist(distKm)}</td>
    <td>${region}</td>
  </tr>`;
}

function renderLagrange(name) {
  lagrangePlanet = name;
  const body = BODIES.find((b) => b.name === name);
  const mass = PLANET_MASS_KG[name];
  const detail = document.getElementById("lagrange-detail");
  document.querySelectorAll("#lagrange-planets button").forEach((b) => {
    b.classList.toggle("active", b.dataset.planet === name);
  });
  if (!body || !mass) {
    detail.innerHTML = "";
    return;
  }
  const L = sunPlanetLagrange(mass, body.physDistAu);
  const hill = formatDist(L.hillKm);
  let extra = "";
  if (name === "Earth") {
    const em = earthMoonLagrange();
    extra = `
      <h3>Earth–Moon</h3>
      <p class="note">μ = ${formatSci(em.mu)}. Hill sphere around the Moon ${formatDist(em.hillKm)}.</p>
      <table>
        <thead><tr><th></th><th>Point</th><th>Where</th><th>From Moon</th><th>Region</th></tr></thead>
        <tbody>
          ${pointRow("L1", "Earth–Moon line", em.l1, `Roche lobe, unstable`, L_COLORS.L1, "em")}
          ${pointRow("L2", "beyond Moon", em.l2, `Roche lobe, unstable · sunlight depends on Moon phase`, L_COLORS.L2, "em")}
          ${pointRow("L3", "far side of Earth", em.l3, "small, unstable", L_COLORS.L3, "em")}
          ${pointRow("L4", "60° ahead", em.l45, `tadpole Δa ${formatDist(em.tadpoleRadialKm)}`, L_COLORS.L4, "em")}
          ${pointRow("L5", "60° behind", em.l45, `tadpole Δa ${formatDist(em.tadpoleRadialKm)}`, L_COLORS.L5, "em")}
        </tbody>
      </table>`;
  }
  const l2 = l2PointSunlit(L, body.physRadiusKm);
  const l2Region = l2.inUmbra
    ? `Roche lobe, unstable · umbra at the point (0% sun)`
    : `Roche lobe, unstable · beyond umbra, ~${Math.round(l2.visible * 100)}% of solar disc`;
  const buried = visBodyRadius(body) >= visOrbitRadius(body) * Math.min(L.l1, L.l2) / L.aKm;
  const l12Note = buried
    ? `<p class="note">L1 and L2 sit inside the drawn planet at this exaggeration (Hill sphere ~${formatDist(L.l1)} from center). Turn on <b>Real size</b> to see them outside the globe.</p>`
    : "";
  detail.innerHTML = `
    <h3>${name}–Sun</h3>
    <div class="stat"><span>Mass ratio μ</span><b>${formatSci(L.mu)}</b></div>
    <div class="stat"><span>Hill radius</span><b>${hill}</b></div>
    <div class="stat"><span>L2 vs umbra</span><b>${l2.inUmbra ? "inside umbra" : "past umbra"}</b><em>umbra ${formatDist(l2.umbraKm)}</em></div>
    <p class="note">${L.stableTriangles ? "L4 and L5 are linearly stable (μ below the Routh value 0.0385)." : "μ is above the Routh limit; L4/L5 are linearly unstable."}</p>
    <p class="note">L1–L3 from the circular restricted three-body equilibria (mass ratio μ). L4/L5 are equilateral. Tadpole radial width √(8μ/3) a (Murray &amp; Dermott).</p>
    <p class="note">L2 is Sun–planet–L2. This sim parks on the collinear point, not a halo. ${l2.inUmbra ? "The exact point is in the planet’s full shadow. A collector wider than the umbra still sees sunlight off-axis; power uses that sunlit fraction." : "L2 sits just past the umbra, so a point station still sees a ring of the photosphere (JWST at Earth–Sun L2 is in sunlight for this reason). A halo orbit stays out of the deepest shadow."}</p>
    ${l12Note}
    <table>
      <thead><tr><th></th><th>Point</th><th>Where</th><th>From planet</th><th>Region size</th></tr></thead>
      <tbody>
          ${pointRow("L1", "toward Sun", L.l1, `Roche lobe, unstable`, L_COLORS.L1)}
          ${pointRow("L2", "away from Sun", L.l2, l2Region, L_COLORS.L2)}
          ${pointRow("L3", "opposite Sun", L.l3, `~${formatDist(L.hillKm)} class, unstable`, L_COLORS.L3)}
          ${pointRow("L4", "60° ahead", L.l45, `tadpole Δa ${formatDist(L.tadpoleRadialKm)}`, L_COLORS.L4)}
          ${pointRow("L5", "60° behind", L.l45, `tadpole Δa ${formatDist(L.tadpoleRadialKm)}`, L_COLORS.L5)}
      </tbody>
    </table>
    ${extra}`;
}

const lagrangePlanetsEl = document.getElementById("lagrange-planets");
lagrangePlanetsEl.innerHTML = LAGRANGE_BODIES.map((b) =>
  `<button type="button" data-planet="${b.name}">${b.name}</button>`,
).join("");
lagrangePlanetsEl.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-planet]");
  if (btn) renderLagrange(btn.dataset.planet);
});
renderLagrange("Earth");
document.getElementById("tab-lagrange").addEventListener("change", (e) => {
  const input = e.target.closest("input[data-array]");
  if (!input) return;
  if (input.checked) enabledArrays.add(input.dataset.array);
  else enabledArrays.delete(input.dataset.array);
  markScenarioCustom();
});
const ZONE_DISC_SEGS = 48;
const ZONE_TAD_SEGS = 36;
const MAX_ZONE_FILL = 4096;
const MAX_ZONE_LINE = 4096;

function visPoint(r, u, inc, node, origin) {
  const p = eclipticToSim(r, u, inc, node);
  return [p[0] + origin[0], p[1] + origin[1], p[2] + origin[2]];
}

function zoneVert(data, i, p, rgb, a) {
  const o = i * 8;
  data[o] = p[0];
  data[o + 1] = p[1];
  data[o + 2] = p[2];
  data[o + 4] = rgb[0];
  data[o + 5] = rgb[1];
  data[o + 6] = rgb[2];
  data[o + 7] = a;
  return i + 1;
}

function zoneLine(data, i, a, b, rgb, alpha) {
  i = zoneVert(data, i, a, rgb, alpha);
  return zoneVert(data, i, b, rgb, alpha);
}

function zoneDisc(fill, fi, line, li, c, e0, e90, radius, rgb, fillA, lineA) {
  const ring = [];
  for (let s = 0; s < ZONE_DISC_SEGS; s++) {
    const a = (s / ZONE_DISC_SEGS) * Math.PI * 2;
    ring.push([
      c[0] + (e0[0] * Math.cos(a) + e90[0] * Math.sin(a)) * radius,
      c[1] + (e0[1] * Math.cos(a) + e90[1] * Math.sin(a)) * radius,
      c[2] + (e0[2] * Math.cos(a) + e90[2] * Math.sin(a)) * radius,
    ]);
  }
  for (let s = 0; s < ZONE_DISC_SEGS; s++) {
    const p0 = ring[s];
    const p1 = ring[(s + 1) % ZONE_DISC_SEGS];
    fi = zoneVert(fill, fi, c, rgb, fillA);
    fi = zoneVert(fill, fi, p0, rgb, fillA);
    fi = zoneVert(fill, fi, p1, rgb, fillA);
    li = zoneLine(line, li, p0, p1, rgb, lineA);
  }
  return [fi, li];
}

function zoneCross(line, li, c, e0, e90, size, rgb) {
  const nrm = cross(e0, e90);
  const arms = [e0, e90, nrm];
  for (const ax of arms) {
    li = zoneLine(line, li,
      [c[0] - ax[0] * size, c[1] - ax[1] * size, c[2] - ax[2] * size],
      [c[0] + ax[0] * size, c[1] + ax[1] * size, c[2] + ax[2] * size],
      rgb, 0.95);
  }
  return li;
}

function zoneTadpole(fill, fi, line, li, visA, u0, inc, node, origin, hill, halfAng, rgb) {
  const inner = [];
  const outer = [];
  for (let s = 0; s <= ZONE_TAD_SEGS; s++) {
    const t = s / ZONE_TAD_SEGS;
    const ang = u0 + (t - 0.5) * 2 * halfAng;
    const w = hill * Math.sin(t * Math.PI);
    inner.push(visPoint(visA - w, ang, inc, node, origin));
    outer.push(visPoint(visA + w, ang, inc, node, origin));
  }
  for (let s = 0; s < ZONE_TAD_SEGS; s++) {
    const a = inner[s], b = outer[s], c = inner[s + 1], d = outer[s + 1];
    fi = zoneVert(fill, fi, a, rgb, 0.16);
    fi = zoneVert(fill, fi, b, rgb, 0.16);
    fi = zoneVert(fill, fi, c, rgb, 0.16);
    fi = zoneVert(fill, fi, b, rgb, 0.16);
    fi = zoneVert(fill, fi, d, rgb, 0.16);
    fi = zoneVert(fill, fi, c, rgb, 0.16);
    li = zoneLine(line, li, a, c, rgb, 0.7);
    li = zoneLine(line, li, b, d, rgb, 0.7);
  }
  li = zoneLine(line, li, inner[0], outer[0], rgb, 0.7);
  li = zoneLine(line, li, inner[ZONE_TAD_SEGS], outer[ZONE_TAD_SEGS], rgb, 0.7);
  return [fi, li];
}

function appendLagrangeZones(fill, fi, line, li, visA, u, inc, node, origin, L, secondaryR, system) {
  const e0 = eclipticToSim(1, 0, inc, node);
  const e90 = eclipticToSim(1, Math.PI / 2, inc, node);
  const s = visA / L.aKm;
  const hill = s * L.l1;
  const tadR = s * L.tadpoleRadialKm;
  const primary = origin;
  const planet = visPoint(visA, u, inc, node, origin);
  const pL1 = visPoint(visA * L.rSun1, u, inc, node, origin);
  const pL2 = visPoint(visA * L.rSun2, u, inc, node, origin);
  const pL3 = visPoint(visA * L.rSun3, u + Math.PI, inc, node, origin);
  const pL4 = visPoint(visA, u + Math.PI / 3, inc, node, origin);
  const pL5 = visPoint(visA, u - Math.PI / 3, inc, node, origin);
  const pts = [
    ["L1", pL1, L_COLORS.L1, Math.max(hill * 0.45, visA * 0.008)],
    ["L2", pL2, L_COLORS.L2, Math.max(s * L.l2 * 0.45, visA * 0.008)],
    ["L3", pL3, L_COLORS.L3, Math.max(s * L.hillKm * 0.35, visA * 0.008)],
    ["L4", pL4, L_COLORS.L4, Math.max(tadR, visA * 0.008)],
    ["L5", pL5, L_COLORS.L5, Math.max(tadR, visA * 0.008)],
  ];
  for (const [id, p, rgb, rad] of pts) {
    const on = lagrangeFocus && lagrangeFocus.id === id && lagrangeFocus.system === system;
    lagrangeHits.push({ id, system, pos: p, radius: rad });
    [fi, li] = zoneDisc(fill, fi, line, li, p, e0, e90, rad, rgb, on ? 0.4 : 0.2, on ? 1 : 0.85);
    li = zoneCross(line, li, p, e0, e90, rad * (on ? 0.8 : 0.55), rgb);
  }
  [fi, li] = zoneTadpole(fill, fi, line, li, visA, u + Math.PI / 3, inc, node, origin, tadR, L.tadpoleHalfAng, L_COLORS.L4);
  [fi, li] = zoneTadpole(fill, fi, line, li, visA, u - Math.PI / 3, inc, node, origin, tadR, L.tadpoleHalfAng, L_COLORS.L5);
  [fi, li] = zoneDisc(fill, fi, line, li, planet, e0, e90, hill, L_COLORS.hill, hill > secondaryR ? 0.07 : 0.12, 0.55);
  li = zoneLine(line, li, pL3, primary, L_COLORS.L3, 0.28);
  li = zoneLine(line, li, primary, pL2, L_COLORS.L1, 0.35);
  li = zoneLine(line, li, primary, pL4, L_COLORS.L4, 0.32);
  li = zoneLine(line, li, planet, pL4, L_COLORS.L4, 0.32);
  li = zoneLine(line, li, primary, pL5, L_COLORS.L5, 0.32);
  li = zoneLine(line, li, planet, pL5, L_COLORS.L5, 0.32);
  return [fi, li];
}

const PHYS_CONE_RAYS = 48;
const VIS_UNIFORM_RAYS = 900;
const VIS_CONE_RAYS = 18;
const VIS_BELT_RAYS = 90;
const VIS_ARRAY_RAYS = 18;
const MAX_ARRAYS = 64;
const MAX_HW = MAX_ARRAYS * 8 + 16;
const MAX_BEAM_SEGS = MAX_ARRAYS * 16;
const MAX_VIS_RAYS = VIS_UNIFORM_RAYS + ENERGY_BODIES.length * VIS_CONE_RAYS + VIS_BELT_RAYS + MAX_ARRAYS * VIS_ARRAY_RAYS;

function createBeltRocks(n, belt, icy) {
  const list = [];
  const iScale = icy ? 0.28 : 0.16;
  const spanAu = belt.rOuterAu - belt.rInnerAu;
  for (let i = 0; i < n; i++) {
    const u = Math.random();
    const au = belt.rInnerAu + u * spanAu;
    list.push({
      u,
      icy,
      angle: Math.random() * Math.PI * 2,
      inc: (Math.random() + Math.random() - 1) * iScale,
      radius: icy
        ? 0.008 + Math.random() ** 2.4 * 0.032
        : 0.01 + Math.random() ** 2.2 * 0.038,
      color: icy
        ? [
          0.58 + Math.random() * 0.22,
          0.5 + Math.random() * 0.16,
          0.46 + Math.random() * 0.14,
        ]
        : [
          0.42 + Math.random() * 0.22,
          0.38 + Math.random() * 0.14,
          0.32 + Math.random() * 0.1,
        ],
      period: au ** 1.5,
      spin: (Math.random() - 0.5) * 3,
    });
  }
  return list;
}

const SPHERE_SHADER = /* wgsl */ `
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

const RING_SHADER = /* wgsl */ `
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

const ARRAY_SHADER = /* wgsl */ `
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

const HW_SHADER = /* wgsl */ `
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

const LINE_SHADER = /* wgsl */ `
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

const STAR_SHADER = /* wgsl */ `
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

const RAY_SHADER = /* wgsl */ `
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

function solidAngle(radiusAu, distAu) {
  const x = radiusAu / distAu;
  if (x >= 1) return 2 * Math.PI;
  return 2 * Math.PI * (1 - Math.sqrt(Math.max(0, 1 - x * x)));
}

function firstHit(rd, centers, radii, count, maxT) {
  let bestT = maxT;
  let hit = -1;
  for (let i = 1; i < count; i++) {
    const t = raySphere(rd, centers[i * 3], centers[i * 3 + 1], centers[i * 3 + 2], radii[i]);
    if (t < bestT) {
      bestT = t;
      hit = i;
    }
  }
  return { hit, t: bestT };
}

async function main() {
  if (!navigator.gpu) {
    fail("WebGPU is not available in this browser. Try Chrome or Edge on localhost.");
    return;
  }

  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) {
    fail("No WebGPU adapter found.");
    return;
  }
  const device = await adapter.requestDevice();
  const context = canvas.getContext("webgpu");
  const format = navigator.gpu.getPreferredCanvasFormat();
  const sampleCount = 4;

  device.lost.then((info) => {
    fail(`WebGPU device lost: ${info.message}`);
  });

  let az = 0.55;
  let el = 0.42;
  let dist = 48;
  let focus = 0;
  let dragging = false;
  let dragTravel = 0;
  let lastX = 0;
  let lastY = 0;
  let paused = false;
  let speed = Number(speedInput.value);
  let simTime = 0;
  let lastT = performance.now();
  let frameId = 1;
  let showRays = showRaysEl.checked;
  let hideMissed = hideMissedEl.checked;
  let hideAsteroidRays = hideAsteroidRaysEl.checked;
  let showBelts = showBeltsEl.checked;
  let showStars = showStarsEl.checked;
  let showArrayRays = showArrayRaysEl.checked;
  let arrayCircleMax = document.getElementById("array-circle").checked;
  let arraySizeYards = ARRAY_SIZE_STEP_YD;
  let arraySizeUserSet = false;
  let arraySizeFollow = false;
  let arrayFollowR = 0;
  const arraySizeInput = document.getElementById("array-size");
  const arraySizeLabel = document.getElementById("array-size-label");
  let lagrangeZoomPending = false;
  let moonStoredWh = 0;
  const arrayBoomSign = new Map();
  const beamRouteCache = new Map();

  const accHit = new Float64Array(BODIES.length);
  const accN = new Float64Array(BODIES.length);

  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    dragTravel = 0;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.classList.add("dragging");
    canvas.setPointerCapture(e.pointerId);
  });
  function endDrag(e) {
    const wasClick = dragging && dragTravel < 6;
    dragging = false;
    canvas.classList.remove("dragging");
    if (wasClick && e) pickLagrangeClick(e.clientX, e.clientY);
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) {
      canvas.style.cursor = lagrangeHitAt(e.clientX, e.clientY) ? "pointer" : "";
      return;
    }
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    dragTravel += Math.hypot(dx, dy);
    az -= dx * 0.005;
    el += dy * 0.005;
    el = Math.min(1.45, Math.max(-1.45, el));
    lastX = e.clientX;
    lastY = e.clientY;
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    dist *= Math.exp(e.deltaY * (lagrangeFocus ? 0.004 : 0.001));
    dist = clampDist(dist);
  }, { passive: false });

  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.textContent = paused ? "Play" : "Pause";
  });
  speedInput.addEventListener("input", () => {
    speed = Number(speedInput.value);
    speedLabel.textContent = `${speed.toFixed(1)}×`;
  });
  showRaysEl.addEventListener("change", () => {
    showRays = showRaysEl.checked;
  });
  hideMissedEl.addEventListener("change", () => {
    hideMissed = hideMissedEl.checked;
  });
  hideAsteroidRaysEl.addEventListener("change", () => {
    hideAsteroidRays = hideAsteroidRaysEl.checked;
  });
  showBeltsEl.addEventListener("change", () => {
    showBelts = showBeltsEl.checked;
  });
  showStarsEl.addEventListener("change", () => {
    showStars = showStarsEl.checked;
  });
  function applyRealSize(on, follow = true) {
    realSize = on;
    realSizeEl.checked = on;
    if (hudHint) {
      hudHint.textContent = on
        ? "Real size · true radii and AU spacing. Zoom or follow a body."
        : "Drag to orbit · Scroll to zoom";
    }
    syncVisualLayout();
    renderLagrange(lagrangePlanet);
    if (!follow) return;
    if (lagrangeFocus) {
      lagrangeZoomPending = true;
      arraySizeFollow = enabledArrays.size > 0;
    } else {
      dist = clampDist(focusDistance(focus));
    }
  }
  realSizeEl.addEventListener("change", () => {
    applyRealSize(realSizeEl.checked);
  });
  showArrayRaysEl.addEventListener("change", () => {
    showArrayRays = showArrayRaysEl.checked;
  });
  document.getElementById("array-circle").addEventListener("change", (e) => {
    arrayCircleMax = e.target.checked;
    if (arrayCircleMax) arraySizeUserSet = false;
    arrayListSig = "";
    arraySizeFollow = true;
    markScenarioCustom();
  });
  arraySizeInput.addEventListener("input", () => {
    const maxYd = enabledMaxCircleYards();
    arraySizeUserSet = true;
    arraySizeYards = sliderPosToYards(Number(arraySizeInput.value), ARRAY_SIZE_STEP_YD, maxYd);
    arraySizeLabel.textContent = formatYards(arraySizeYards);
    arraySizeFollow = true;
    markScenarioCustom();
  });
  document.getElementById("array-eff").textContent = `${Math.round(ARRAY_TECH.efficiency * 100)}%`;
  document.getElementById("moon-reset").addEventListener("click", () => {
    moonStoredWh = 0;
    document.getElementById("moon-stored").textContent = formatSci(0, "Wh");
  });
  resetSampleBtn.addEventListener("click", () => {
    accHit.fill(0);
    accN.fill(0);
  });

  function showPanelTab(panel, tab) {
    panel.querySelectorAll(".tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    panel.querySelectorAll(".tab-pane").forEach((pane) => {
      pane.hidden = pane.id !== `tab-${tab}`;
    });
  }

  function applyScenario(id) {
    const sc = SCENARIOS[id];
    if (!sc || id === "custom") {
      markScenarioCustom();
      return;
    }
    enabledArrays.clear();
    for (const key of sc.keys) enabledArrays.add(key);
    arrayCircleMax = !!sc.circleMax;
    document.getElementById("array-circle").checked = arrayCircleMax;
    if (sc.realSize != null) applyRealSize(!!sc.realSize, false);
    if (sc.fillMax) {
      arraySizeUserSet = false;
    } else {
      arraySizeUserSet = true;
      const twh = EARTH_ENERGY.useTWh * (sc.earthUseMult ?? 1);
      arraySizeYards = diameterYardsForElectricTWh(sc.keys[0], twh);
    }
    arrayListSig = "";
    renderLagrange(sc.planet);
    const i = BODIES.findIndex((b) => b.name === sc.planet);
    if (i >= 0) {
      focus = i;
      for (const row of bodyRows.querySelectorAll("tr")) {
        row.classList.toggle("active", Number(row.dataset.body) === i);
      }
    }
    lagrangeFocus = { id: sc.focusId, system: sc.system };
    lagrangeZoomPending = true;
    arraySizeFollow = true;
    applyArraySizeBounds();
    arraySizeInput.value = String(yardsToSliderPos(arraySizeYards, ARRAY_SIZE_STEP_YD, enabledMaxCircleYards()));
    showPanelTab(panelEl, "lagrange");
    showPanelTab(arrayPanelEl, "arrays");
    if (panelEl.classList.contains("collapsed")) panelToggle.click();
    if (arrayPanelEl.classList.contains("collapsed")) arrayPanelToggle.click();
    scenarioSelect.value = id;
    scenarioNote.textContent = sc.note || "";
    scenarioNote.hidden = !sc.note;
  }

  scenarioSelect.addEventListener("change", () => {
    applyScenario(scenarioSelect.value);
  });

  const sphere = createSphere(32, 48);
  const rock = createSphere(6, 10);
  const ring = createRing(1.15, 2.15, 96);
  const arrayDisc = createUnitDisc(48);
  const arrayTadpole = createUnitTadpole(36);
  const hwBox = createUnitBox();
  const hwQuad = createUnitQuad();
  const hwDisc = createUnitDisc(32);
  const orbit = createCircle(128);
  const stars = createStars(1800);
  const asteroids = createBeltRocks(MAIN_BELT_COUNT, BELT, false)
    .concat(createBeltRocks(KUIPER_COUNT, KUIPER, true));
  const beltScales = [BELT.visInner, BELT.visOuter, KUIPER.visInner, KUIPER.visOuter];
  const ORBIT_SEGS = 160;
  const HELIO_ORBITS = BODIES.filter((b) => b.parent === 0 && b.dist > 0);
  const FLOATS_PER_ORBIT = ORBIT_SEGS * 2 * 8;

  function writeOrbitLoop(data, offset, r, inc, node, color, origin) {
    const ox = origin[0], oy = origin[1], oz = origin[2];
    let o = offset;
    for (let i = 0; i < ORBIT_SEGS; i++) {
      const p0 = eclipticToSim(r, (i / ORBIT_SEGS) * Math.PI * 2, inc, node);
      const p1 = eclipticToSim(r, ((i + 1) / ORBIT_SEGS) * Math.PI * 2, inc, node);
      data[o] = p0[0] + ox;
      data[o + 1] = p0[1] + oy;
      data[o + 2] = p0[2] + oz;
      data[o + 4] = color[0];
      data[o + 5] = color[1];
      data[o + 6] = color[2];
      data[o + 7] = color[3];
      data[o + 8] = p1[0] + ox;
      data[o + 9] = p1[1] + oy;
      data[o + 10] = p1[2] + oz;
      data[o + 12] = color[0];
      data[o + 13] = color[1];
      data[o + 14] = color[2];
      data[o + 15] = color[3];
      o += 16;
    }
  }

  const helioOrbitData = new Float32Array(HELIO_ORBITS.length * FLOATS_PER_ORBIT);
  HELIO_ORBITS.forEach((b, i) => {
    writeOrbitLoop(helioOrbitData, i * FLOATS_PER_ORBIT, b.dist, b.inc ?? 0, b.node ?? 0, [0.32, 0.38, 0.48, 0.42], [0, 0, 0]);
  });
  const moonOrbitData = new Float32Array(FLOATS_PER_ORBIT);

  const sphereVB = device.createBuffer({
    size: sphere.vertices.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(sphereVB, 0, sphere.vertices);
  const sphereIB = device.createBuffer({
    size: sphere.indices.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(sphereIB, 0, sphere.indices);

  const rockVB = device.createBuffer({
    size: rock.vertices.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(rockVB, 0, rock.vertices);
  const rockIB = device.createBuffer({
    size: rock.indices.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(rockIB, 0, rock.indices);

  const ringVB = device.createBuffer({
    size: ring.vertices.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(ringVB, 0, ring.vertices);
  const ringIB = device.createBuffer({
    size: ring.indices.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(ringIB, 0, ring.indices);

  const arrayDiscVB = device.createBuffer({
    size: arrayDisc.vertices.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(arrayDiscVB, 0, arrayDisc.vertices);
  const arrayDiscIB = device.createBuffer({
    size: arrayDisc.indices.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(arrayDiscIB, 0, arrayDisc.indices);
  const arrayTadpoleVB = device.createBuffer({
    size: arrayTadpole.vertices.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(arrayTadpoleVB, 0, arrayTadpole.vertices);
  const arrayTadpoleIB = device.createBuffer({
    size: arrayTadpole.indices.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(arrayTadpoleIB, 0, arrayTadpole.indices);

  function uploadMesh(mesh) {
    const vb = device.createBuffer({
      size: mesh.vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vb, 0, mesh.vertices);
    const ib = device.createBuffer({
      size: mesh.indices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(ib, 0, mesh.indices);
    return { vb, ib, indices: mesh.indices.length };
  }
  const hwBoxMesh = uploadMesh(hwBox);
  const hwQuadMesh = uploadMesh(hwQuad);
  const hwDiscMesh = uploadMesh(hwDisc);

  const orbitVB = device.createBuffer({
    size: orbit.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(orbitVB, 0, orbit);

  const orbitScaleData = new Float32Array(beltScales);
  const orbitScaleVB = device.createBuffer({
    size: orbitScaleData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(orbitScaleVB, 0, orbitScaleData);

  const helioOrbitVB = device.createBuffer({
    size: helioOrbitData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(helioOrbitVB, 0, helioOrbitData);

  function syncVisualLayout() {
    HELIO_ORBITS.forEach((b, i) => {
      writeOrbitLoop(helioOrbitData, i * FLOATS_PER_ORBIT, visOrbitRadius(b), b.inc ?? 0, b.node ?? 0, [0.32, 0.38, 0.48, 0.42], [0, 0, 0]);
    });
    device.queue.writeBuffer(helioOrbitVB, 0, helioOrbitData);
    const main = beltVisRange(BELT);
    const kuiper = beltVisRange(KUIPER);
    beltScales[0] = main.inner;
    beltScales[1] = main.outer;
    beltScales[2] = kuiper.inner;
    beltScales[3] = kuiper.outer;
    orbitScaleData.set(beltScales);
    device.queue.writeBuffer(orbitScaleVB, 0, orbitScaleData);
  }
  const moonOrbitVB = device.createBuffer({
    size: moonOrbitData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });

  const starBuffer = device.createBuffer({
    size: stars.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(starBuffer, 0, stars);

  const cameraBuffer = device.createBuffer({
    size: 96,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const bodyBuffer = device.createBuffer({
    size: MAX_BODIES * BODY_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const asteroidBuffer = device.createBuffer({
    size: ROCK_COUNT * BODY_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const arrayBuffer = device.createBuffer({
    size: MAX_ARRAYS * BODY_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const hwBuffer = device.createBuffer({
    size: MAX_HW * BODY_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const rayFloats = MAX_VIS_RAYS * 2 * 8;
  const rayData = new Float32Array(rayFloats);
  const rayVB = device.createBuffer({
    size: rayData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  const beamData = new Float32Array(MAX_BEAM_SEGS * 2 * 8);
  const beamVB = device.createBuffer({
    size: beamData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  const zoneFillData = new Float32Array(MAX_ZONE_FILL * 8);
  const zoneLineData = new Float32Array(MAX_ZONE_LINE * 8);
  const zoneFillVB = device.createBuffer({
    size: zoneFillData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  const zoneLineVB = device.createBuffer({
    size: zoneLineData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });

  const meshLayout = {
    arrayStride: 24,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 12, format: "float32x3" },
    ],
  };

  const bindGroupLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
    ],
  });
  const cameraOnlyLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
    ],
  });

  const bodyBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: bodyBuffer } },
    ],
  });
  const asteroidBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: asteroidBuffer } },
    ],
  });
  const arrayBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: arrayBuffer } },
    ],
  });
  const hwBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: hwBuffer } },
    ],
  });
  const starBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: starBuffer } },
    ],
  });
  const lineBindGroup = device.createBindGroup({
    layout: cameraOnlyLayout,
    entries: [{ binding: 0, resource: { buffer: cameraBuffer } }],
  });

  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
  const linePipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [cameraOnlyLayout] });

  const spherePipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: SPHERE_SHADER }),
      entryPoint: "vs",
      buffers: [meshLayout],
    },
    fragment: {
      module: device.createShaderModule({ code: SPHERE_SHADER }),
      entryPoint: "fs",
      targets: [{ format }],
    },
    primitive: { topology: "triangle-list", cullMode: "back" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const ringPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: RING_SHADER }),
      entryPoint: "vs",
      buffers: [meshLayout],
    },
    fragment: {
      module: device.createShaderModule({ code: RING_SHADER }),
      entryPoint: "fs",
      targets: [{
        format,
        blend: {
          color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
          alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
        },
      }],
    },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const arrayPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: ARRAY_SHADER }),
      entryPoint: "vs",
      buffers: [meshLayout],
    },
    fragment: {
      module: device.createShaderModule({ code: ARRAY_SHADER }),
      entryPoint: "fs",
      targets: [{
        format,
        blend: {
          color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
          alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
        },
      }],
    },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const hwPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: HW_SHADER }),
      entryPoint: "vs",
      buffers: [meshLayout],
    },
    fragment: {
      module: device.createShaderModule({ code: HW_SHADER }),
      entryPoint: "fs",
      targets: [{ format }],
    },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const linePipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: LINE_SHADER }),
      entryPoint: "vs",
      buffers: [
        { arrayStride: 12, stepMode: "vertex", attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] },
        { arrayStride: 4, stepMode: "instance", attributes: [{ shaderLocation: 1, offset: 0, format: "float32" }] },
      ],
    },
    fragment: {
      module: device.createShaderModule({ code: LINE_SHADER }),
      entryPoint: "fs",
      targets: [{
        format,
        blend: {
          color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
          alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
        },
      }],
    },
    primitive: { topology: "line-strip" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const starPipeline = device.createRenderPipeline({
    layout: pipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: STAR_SHADER }),
      entryPoint: "vs",
    },
    fragment: {
      module: device.createShaderModule({ code: STAR_SHADER }),
      entryPoint: "fs",
      targets: [{ format }],
    },
    primitive: { topology: "triangle-list" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const rayPipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: RAY_SHADER }),
      entryPoint: "vs",
      buffers: [{
        arrayStride: 32,
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x3" },
          { shaderLocation: 1, offset: 16, format: "float32x4" },
        ],
      }],
    },
    fragment: {
      module: device.createShaderModule({ code: RAY_SHADER }),
      entryPoint: "fs",
      targets: [{
        format,
        blend: {
          color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
          alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
        },
      }],
    },
    primitive: { topology: "line-list" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    multisample: { count: sampleCount },
  });

  const colorLineBuffers = [{
    arrayStride: 32,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 16, format: "float32x4" },
    ],
  }];
  const overlayBlend = {
    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
    alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  };
  const overlayDepth = { format: "depth24plus", depthWriteEnabled: false, depthCompare: "always" };

  const zonePipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: RAY_SHADER }),
      entryPoint: "vs",
      buffers: colorLineBuffers,
    },
    fragment: {
      module: device.createShaderModule({ code: RAY_SHADER }),
      entryPoint: "fs",
      targets: [{ format, blend: overlayBlend }],
    },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: overlayDepth,
    multisample: { count: sampleCount },
  });

  const overlayLinePipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: RAY_SHADER }),
      entryPoint: "vs",
      buffers: colorLineBuffers,
    },
    fragment: {
      module: device.createShaderModule({ code: RAY_SHADER }),
      entryPoint: "fs",
      targets: [{ format, blend: overlayBlend }],
    },
    primitive: { topology: "line-list" },
    depthStencil: overlayDepth,
    multisample: { count: sampleCount },
  });

  let colorTarget;
  let depthTarget;
  let pixelW = 0;
  let pixelH = 0;

  function resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (w === pixelW && h === pixelH) return;
    pixelW = w;
    pixelH = h;
    canvas.width = w;
    canvas.height = h;
    context.configure({ device, format, alphaMode: "opaque" });
    colorTarget?.destroy();
    depthTarget?.destroy();
    colorTarget = device.createTexture({
      size: [w, h],
      sampleCount,
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    depthTarget = device.createTexture({
      size: [w, h],
      sampleCount,
      format: "depth24plus",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }

  const bodyData = new Float32Array(MAX_BODIES * BODY_FLOATS);
  const asteroidData = new Float32Array(ROCK_COUNT * BODY_FLOATS);
  const arrayData = new Float32Array(MAX_ARRAYS * BODY_FLOATS);
  const hwData = new Float32Array(MAX_HW * BODY_FLOATS);
  const arrayVis = [];
  let arrayDiscCount = 0;
  let arrayTadCount = 0;
  let hwBoxCount = 0;
  let hwMirrorCount = 0;
  let hwPadCount = 0;
  let beamCount = 0;
  let arrayPowerTotal = 0;
  let moonReceivedW = 0;
  let arrayListSig = "";
  const positions = BODIES.map(() => [0, 0, 0]);
  const physPos = BODIES.map(() => [0, 0, 0]);
  const visCenters = new Float32Array(BODIES.length * 3);
  const visRadii = new Float32Array(BODIES.length);
  const astCenters = new Float32Array(ROCK_COUNT * 3);
  const astRadii = new Float32Array(ROCK_COUNT);
  const bodyRows = document.getElementById("e-body-rows");

  bodyRows.innerHTML = ENERGY_BODIES.map((i) => {
    const b = BODIES[i];
    const c = `rgb(${Math.round(b.color[0] * 255)} ${Math.round(b.color[1] * 255)} ${Math.round(b.color[2] * 255)})`;
    return `<tr data-body="${i}">
      <td class="swatch" style="--c:${c}">${b.name}</td>
      <td id="abs-${i}">—</td>
      <td id="pct-${i}">—</td>
    </tr>`;
  }).join("");

  function focusDistance(i) {
    if (i === 0) return 48;
    const b = BODIES[i];
    const r = visBodyRadius(b);
    if (PLANET_MASS_KG[b.name]) return Math.max(r * 10 + 1.8, visOrbitRadius(b) * 2.8);
    return r * 10 + 1.8;
  }

  function focusedArray() {
    if (!lagrangeFocus) return null;
    return arrayVis.find((a) => a.id === lagrangeFocus.id && a.system === lagrangeFocus.system) || null;
  }

  function arrayFrameRadius() {
    const arr = focusedArray();
    if (arr) return Math.max(arr.sx, arr.sy);
    let r = 0;
    for (const a of arrayVis) r = Math.max(r, a.sx, a.sy);
    return r;
  }

  function lookAtArray(a) {
    if (!a) return;
    if (lagrangeFocus && lagrangeFocus.id === a.id && lagrangeFocus.system === a.system) return;
    const planetName = a.system === "em" ? "Earth" : a.planet;
    if (!planetName) return;
    const i = BODIES.findIndex((b) => b.name === planetName);
    if (i >= 0) {
      focus = i;
      for (const row of bodyRows.querySelectorAll("tr")) {
        row.classList.toggle("active", Number(row.dataset.body) === i);
      }
    }
    lagrangeFocus = { id: a.id, system: a.system };
    renderLagrange(planetName);
  }

  function followArraySize() {
    if (!arrayVis.length) return;
    const a = focusedArray() || arrayVis[0];
    lookAtArray(a);
    const r = arrayFrameRadius();
    if (!(r > 0)) return;
    dist = arrayFollowR > 0 ? clampDist(dist * (r / arrayFollowR)) : clampDist(r * 12);
  }

  function visPerKm() {
    if (lagrangeFocus?.system === "em") {
      const moon = BODIES.find((b) => b.name === "Moon");
      return visUnitsPerKm(moon);
    }
    const body = BODIES[focus];
    return visUnitsPerKm(body);
  }

  function lagrangeMinDist() {
    const vis100m = 0.1 * visPerKm();
    const arr = focusedArray();
    if (arr) return Math.max(vis100m, Math.max(arr.sx, arr.sy) * 1e-6);
    return vis100m;
  }

  function cameraNearFar() {
    const near = Math.min(dist * 0.25, Math.max(dist * 0.02, 1e-12));
    const far = Math.max(4000, dist * 80, dist + 400);
    return { near, far };
  }

  function realSizeMaxDist() {
    const span = Math.max(visOrbitRadius(BODIES[BODIES.length - 1]), KUIPER.rOuterAu * VIS_PER_AU);
    return span / Math.tan(Math.PI / 8) * 2;
  }

  function cameraTarget() {
    if (lagrangeFocus) {
      const hit = lagrangeHits.find((h) => h.id === lagrangeFocus.id && h.system === lagrangeFocus.system);
      if (hit) return hit.pos;
    }
    return positions[focus];
  }

  function cameraEyeOffset() {
    const cosEl = Math.cos(el);
    return [
      dist * cosEl * Math.sin(az),
      dist * Math.sin(el),
      dist * cosEl * Math.cos(az),
    ];
  }

  function relativeViewProj(origin) {
    const off = cameraEyeOffset();
    const view = mat4LookAt(off, [0, 0, 0], [0, 1, 0]);
    const { near, far } = cameraNearFar();
    const aspect = pixelH > 0 ? pixelW / pixelH : 1;
    return {
      viewProj: mat4Multiply(mat4Perspective(Math.PI / 4, aspect, near, far), view),
      eye: [origin[0] + off[0], origin[1] + off[1], origin[2] + off[2]],
      origin,
    };
  }

  function clampDist(value) {
    let lo;
    let hi;
    if (lagrangeFocus) {
      const hit = lagrangeHits.find((h) => h.id === lagrangeFocus.id && h.system === lagrangeFocus.system);
      const r = hit?.radius ?? 0.5;
      const parent = BODIES[focus];
      lo = lagrangeMinDist();
      hi = Math.max(40, r * 80, parent ? visOrbitRadius(parent) * 3.4 : 0);
    } else if (focus === 0) {
      lo = 8;
      hi = 170;
    } else {
      const b = BODIES[focus];
      const r = visBodyRadius(b);
      lo = r * 2.2;
      hi = Math.max(40, r * 80, PLANET_MASS_KG[b.name] ? visOrbitRadius(b) * 3.4 : 0);
    }
    if (realSize) hi = Math.max(hi, realSizeMaxDist());
    return Math.min(hi, Math.max(lo, value));
  }

  function setFocus(i) {
    lagrangeFocus = null;
    lagrangeZoomPending = false;
    focus = i;
    dist = clampDist(focusDistance(i));
    for (const row of bodyRows.querySelectorAll("tr")) {
      row.classList.toggle("active", Number(row.dataset.body) === i);
    }
    const name = BODIES[i]?.name;
    if (name && PLANET_MASS_KG[name]) renderLagrange(name);
    else if (name === "Moon") renderLagrange("Earth");
    else renderLagrange(lagrangePlanet);
  }

  function setLagrangeFocus(id, system) {
    const planetName = system === "em" ? "Earth" : lagrangePlanet;
    const i = BODIES.findIndex((b) => b.name === planetName);
    if (i >= 0) {
      focus = i;
      for (const row of bodyRows.querySelectorAll("tr")) {
        row.classList.toggle("active", Number(row.dataset.body) === i);
      }
    }
    if (lagrangeFocus && lagrangeFocus.id === id && lagrangeFocus.system === system) {
      lagrangeFocus = null;
      lagrangeZoomPending = false;
      dist = clampDist(focusDistance(focus));
      renderLagrange(planetName);
      return;
    }
    lagrangeFocus = { id, system };
    renderLagrange(planetName);
    const hit = lagrangeHits.find((h) => h.id === id && h.system === system);
    if (hit) {
      const arr = focusedArray();
      const r = arr ? Math.max(arr.sx, arr.sy) : hit.radius;
      dist = clampDist(r * 12);
    } else lagrangeZoomPending = true;
  }

  function viewProjForPick() {
    const origin = cameraTarget();
    return relativeViewProj(origin).viewProj;
  }

  function lagrangeHitAt(clientX, clientY) {
    if (!lagrangeHits.length || !pixelW || !pixelH) return null;
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (pixelW / rect.width);
    const y = (clientY - rect.top) * (pixelH / rect.height);
    const origin = cameraTarget();
    const vp = viewProjForPick();
    const scale = pixelH / (2 * Math.tan(Math.PI / 8));
    let best = null;
    let bestD = Infinity;
    for (const hit of lagrangeHits) {
      const ndc = mat4TransformPoint(vp, [
        hit.pos[0] - origin[0],
        hit.pos[1] - origin[1],
        hit.pos[2] - origin[2],
      ]);
      if (!ndc || ndc[2] < -1 || ndc[2] > 1) continue;
      const sx = (ndc[0] * 0.5 + 0.5) * pixelW;
      const sy = (-ndc[1] * 0.5 + 0.5) * pixelH;
      const d = Math.hypot(sx - x, sy - y);
      const px = Math.max(14 * (pixelW / rect.width), (hit.radius / dist) * scale * 1.15);
      if (d < px && d < bestD) {
        best = hit;
        bestD = d;
      }
    }
    return best;
  }

  function pickLagrangeClick(clientX, clientY) {
    const hit = lagrangeHitAt(clientX, clientY);
    if (hit) setLagrangeFocus(hit.id, hit.system);
  }

  bodyRows.addEventListener("click", (e) => {
    const row = e.target.closest("tr[data-body]");
    if (!row) return;
    const i = Number(row.dataset.body);
    setFocus(i === focus ? 0 : i);
  });

  lagrangePlanetsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-planet]");
    if (!btn) return;
    const i = BODIES.findIndex((b) => b.name === btn.dataset.planet);
    if (i >= 0) setFocus(i);
  });

  document.getElementById("tab-lagrange").addEventListener("click", (e) => {
    if (e.target.closest("input[data-array], .array-toggle")) return;
    const row = e.target.closest("tr[data-lpoint]");
    if (!row) return;
    setLagrangeFocus(row.dataset.lpoint, row.dataset.lsys || "helio");
  });

  document.getElementById("e-lum").textContent = formatSci(L_SUN, "W");
  document.getElementById("e-belt-n").textContent =
    `~${formatSci(BELT.nKm)} objects with D ≥ 1 km, ~${formatSci(BELT.n100m)} with D ≥ 100 m.`;
  document.getElementById("e-belt-block").textContent =
    `Average light blocking from the Sun: ${formatSci(BELT.skyCover)} of all rays ` +
    `(in-band optical depth ~ ${formatSci(BELT.inBandTau)}).`;
  document.getElementById("e-belt-abs").textContent =
    `Absorbed ≈ ${formatSci(BELT.absorbedW, "W")} (${formatFracPct(BELT.absorbedW / L_SUN)} of the Sun).`;
  document.getElementById("e-belt-note").textContent =
    `Assumes ~${formatSci(BELT.sigmaKm2)} km² total cross-section at 2.7 AU, mean albedo 0.09. ` +
    `${MAIN_BELT_COUNT.toLocaleString()} rocks are drawn as a stand-in sample.`;
  document.getElementById("e-kuiper-n").textContent =
    `~${formatSci(KUIPER.nKm)} objects with D ≥ 1 km, ~${formatSci(KUIPER.n100km)} with D ≥ 100 km.`;
  document.getElementById("e-kuiper-block").textContent =
    `Average light blocking from the Sun: ${formatSci(KUIPER.skyCover)} of all rays ` +
    `(in-band optical depth ~ ${formatSci(KUIPER.inBandTau)}).`;
  document.getElementById("e-kuiper-abs").textContent =
    `Absorbed ≈ ${formatSci(KUIPER.absorbedW, "W")} (${formatFracPct(KUIPER.absorbedW / L_SUN)} of the Sun).`;
  document.getElementById("e-kuiper-note").textContent =
    `Classical belt 30–50 AU (inner edge at Neptune; outer “Kuiper cliff” near the 2:1 resonance). ` +
    `D ≥ 100 km from NASA / OSSOS-class debiased counts (~10⁵). D ≥ 1 km from the shallow slope below the ~100 km roll-over (uncertain by ~10×). ` +
    `Cross-section ~${formatSci(KUIPER.sigmaKm2)} km² at 42 AU, mean albedo 0.10. Scattered disk is not included. ` +
    `${KUIPER_COUNT.toLocaleString()} icy rocks are drawn as a stand-in sample.`;

  function writeInstance(data, i, model, color, emissive) {
    const o = i * BODY_FLOATS;
    data.set(model, o);
    data[o + 16] = color[0];
    data[o + 17] = color[1];
    data[o + 18] = color[2];
    data[o + 19] = 1;
    data[o + 20] = emissive;
  }

  function writeBeam(slot, x0, y0, z0, x1, y1, z1) {
    const o = slot * 16;
    beamData[o] = x0;
    beamData[o + 1] = y0;
    beamData[o + 2] = z0;
    beamData[o + 4] = 0.72;
    beamData[o + 5] = 0.04;
    beamData[o + 6] = 0.08;
    beamData[o + 7] = 0.8;
    beamData[o + 8] = x1;
    beamData[o + 9] = y1;
    beamData[o + 10] = z1;
    beamData[o + 12] = 0.72;
    beamData[o + 13] = 0.04;
    beamData[o + 14] = 0.08;
    beamData[o + 15] = 0.8;
  }

  function farSideOf(moonP, earthP, radius) {
    const n = normalize([moonP[0] - earthP[0], moonP[1] - earthP[1], moonP[2] - earthP[2]]);
    return {
      pos: [moonP[0] + n[0] * radius, moonP[1] + n[1] * radius, moonP[2] + n[2] * radius],
      n,
    };
  }

  function updateBodies(t) {
    for (let i = 0; i < BODIES.length; i++) {
      const b = BODIES[i];
      let x = 0, y = 0, z = 0;
      let px = 0, py = 0, pz = 0;
      if (b.dist > 0 || b.parent >= 0) {
        const u = (b.u0 ?? b.lon0 ?? 0) + (t / (b.period * YEAR)) * Math.PI * 2;
        const inc = b.inc ?? 0;
        const node = b.node ?? 0;
        if (b.dist > 0) {
          const vis = eclipticToSim(visOrbitRadius(b), u, inc, node);
          const phys = eclipticToSim(b.physDistAu, u, inc, node);
          x = vis[0];
          y = vis[1];
          z = vis[2];
          px = phys[0];
          py = phys[1];
          pz = phys[2];
        }
        if (b.parent >= 0) {
          x += positions[b.parent][0];
          y += positions[b.parent][1];
          z += positions[b.parent][2];
          px += physPos[b.parent][0];
          py += physPos[b.parent][1];
          pz += physPos[b.parent][2];
        }
      }
      positions[i] = [x, y, z];
      physPos[i] = [px, py, pz];
      visCenters[i * 3] = x;
      visCenters[i * 3 + 1] = y;
      visCenters[i * 3 + 2] = z;
      visRadii[i] = visBodyRadius(b);
    }

    for (let i = 0; i < BODIES.length; i++) {
      const b = BODIES[i];
      const [x, y, z] = positions[i];
      const r = visRadii[i];
      const model = mat4FromTRS(x, y, z, b.tilt, t * b.spin, 0, r, r, r);
      writeInstance(bodyData, i, model, b.color, b.emissive);
    }
    device.queue.writeBuffer(bodyBuffer, 0, bodyData);

    const moon = BODIES[4];
    writeOrbitLoop(
      moonOrbitData,
      0,
      visOrbitRadius(moon),
      moon.inc ?? 0,
      moon.node ?? 0,
      [0.55, 0.58, 0.62, 0.55],
      positions[moon.parent],
    );
    device.queue.writeBuffer(moonOrbitVB, 0, moonOrbitData);

    if (showBelts) {
      const mars = BODIES.find((b) => b.name === "Mars");
      const neptune = BODIES.find((b) => b.name === "Neptune");
      const rockScale = (ref) => visBodyRadius(ref) / ref.radius;
      for (let i = 0; i < asteroids.length; i++) {
        const a = asteroids[i];
        const dist = rockVisDist(a);
        const angle = a.angle + (t / (a.period * YEAR)) * Math.PI * 2;
        const x = Math.cos(angle) * dist;
        const z = Math.sin(angle) * dist;
        const y = Math.sin(angle + a.inc) * a.inc * dist;
        const r = a.radius * rockScale(a.icy ? neptune : mars);
        astCenters[i * 3] = x;
        astCenters[i * 3 + 1] = y;
        astCenters[i * 3 + 2] = z;
        astRadii[i] = r;
        const model = mat4FromTRS(x, y, z, a.inc, t * a.spin, 0, r, r, r);
        writeInstance(asteroidData, i, model, a.color, 0);
      }
      device.queue.writeBuffer(asteroidBuffer, 0, asteroidData);
    }
  }

  let zoneFillCount = 0;
  let zoneLineCount = 0;

  function bodyAngle(b, t) {
    return (b.u0 ?? b.lon0 ?? 0) + (t / (b.period * YEAR)) * Math.PI * 2;
  }

  function lagrangePointAt(body, L, id, t, origin, a) {
    const u = bodyAngle(body, t);
    const inc = body.inc ?? 0;
    const node = body.node ?? 0;
    if (id === "L1") return visPoint(a * L.rSun1, u, inc, node, origin);
    if (id === "L2") return visPoint(a * L.rSun2, u, inc, node, origin);
    if (id === "L3") return visPoint(a * L.rSun3, u + Math.PI, inc, node, origin);
    if (id === "L4") return visPoint(a, u + Math.PI / 3, inc, node, origin);
    return visPoint(a, u - Math.PI / 3, inc, node, origin);
  }

  function lagrangePointPos(body, L, id, t, origin) {
    return lagrangePointAt(body, L, id, t, origin, visOrbitRadius(body));
  }

  function applyArraySizeBounds() {
    const has = enabledArrays.size > 0;
    arraySizeInput.disabled = !has;
    if (!has) {
      arraySizeUserSet = false;
      arraySizeYards = ARRAY_SIZE_STEP_YD;
      arraySizeLabel.textContent = "—";
      return;
    }
    const maxYd = enabledMaxCircleYards();
    if (!arraySizeUserSet) arraySizeYards = maxYd;
    else arraySizeYards = Math.min(Math.max(ARRAY_SIZE_STEP_YD, arraySizeYards), maxYd);
    arraySizeYards = Math.round(arraySizeYards / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD;
    arraySizeLabel.textContent = formatYards(arraySizeYards);
  }

  function visualArrayScale(body, L, id, lin) {
    const s = visOrbitRadius(body) / L.aKm;
    const circle = arrayCircleMax || (id !== "L4" && id !== "L5");
    if (circle) {
      const r = Math.max(s * collectorRadiusKm(L, id, true) * lin, 1e-9);
      return { sx: r, sy: r, tadpole: false };
    }
    return {
      sx: Math.max(visOrbitRadius(body) * L.tadpoleHalfAng * lin, 1e-9),
      sy: Math.max(s * L.tadpoleRadialKm * lin, 1e-9),
      tadpole: true,
    };
  }

  function collectEnabledArrays(t) {
    applyArraySizeBounds();
    const camOrigin = cameraTarget();
    arrayVis.length = 0;
    arrayPowerTotal = 0;
    const disc = [];
    const tad = [];
    const earth = BODIES.find((b) => b.name === "Earth");
    const moon = BODIES.find((b) => b.name === "Moon");
    const earthPhys = Math.hypot(physPos[BODIES.indexOf(earth)][0], physPos[BODIES.indexOf(earth)][1], physPos[BODIES.indexOf(earth)][2]);
    const occluders = [];
    for (let i = 1; i < BODIES.length; i++) {
      occluders.push({ pos: physPos[i], rKm: BODIES[i].physRadiusKm });
    }
    for (const key of enabledArrays) {
      const { planet, system, id } = parseArrayKey(key);
      let body, L, origin, rAu, label, physOrigin;
      if (system === "em") {
        body = moon;
        L = earthMoonLagrange();
        origin = positions[moon.parent];
        physOrigin = physPos[moon.parent];
        rAu = earthPhys || 1;
        label = `Earth–Moon ${id}`;
      } else {
        body = BODIES.find((b) => b.name === planet);
        if (!body || !PLANET_MASS_KG[planet]) continue;
        L = sunPlanetLagrange(PLANET_MASS_KG[planet], body.physDistAu);
        origin = [0, 0, 0];
        physOrigin = [0, 0, 0];
        rAu = collectorRSunAu(L, id);
        label = `${planet} ${id}`;
      }
      const maxYd = maxCircleDiameterYards(L, id);
      const usedYd = Math.min(arraySizeYards, maxYd);
      const lin = usedYd / maxYd;
      const pos = lagrangePointPos(body, L, id, t, origin);
      const sc = visualArrayScale(body, L, id, lin);
      const areaKm2 = collectorAreaKm2(L, id, arrayCircleMax) * lin * lin;
      const physPosL = lagrangePointAt(body, L, id, t, physOrigin, body.physDistAu);
      const physAxes = sunFacingAxes(physPosL);
      const tadpole = sc.tadpole;
      let sxKm;
      let syKm;
      if (tadpole) {
        sxKm = L.tadpoleHalfAng * L.aKm * lin;
        syKm = L.tadpoleRadialKm * lin;
      } else {
        sxKm = (usedYd / 2) * YARD_KM;
        syKm = sxKm;
      }
      const axAu = [physAxes.x[0] * sxKm / AU_KM, physAxes.x[1] * sxKm / AU_KM, physAxes.x[2] * sxKm / AU_KM];
      const ayAu = [physAxes.y[0] * syKm / AU_KM, physAxes.y[1] * syKm / AU_KM, physAxes.y[2] * syKm / AU_KM];
      const sunlit = arraySunlitFraction(physPosL, axAu, ayAu, tadpole, occluders);
      const incident = incidentPowerW(areaKm2, rAu, L_SUN);
      const power = incident * sunlit;
      const eco = arrayEconomics(areaKm2, power);
      const s = visOrbitRadius(body) / L.aKm;
      const visR = Math.sqrt(areaKm2 * s * s / Math.PI);
      const axes = sunFacingAxes(pos);
      const model = mat4SunFacing(pos, sc.sx, sc.sy, camOrigin);
      const rec = {
        pos,
        radius: visR,
        sx: sc.sx,
        sy: sc.sy,
        ax: [axes.x[0] * sc.sx, axes.x[1] * sc.sx, axes.x[2] * sc.sx],
        ay: [axes.y[0] * sc.sy, axes.y[1] * sc.sy, axes.y[2] * sc.sy],
        planet,
        id,
        system,
        power,
        sunlit,
        incident,
        areaKm2,
        label,
        model,
        tadpole: sc.tadpole,
        physPos: physPosL,
        physAxes,
        sxKm,
        syKm,
        ...eco,
      };
      if (sc.tadpole) tad.push(rec);
      else disc.push(rec);
      arrayVis.push(rec);
      arrayPowerTotal += power;
    }
    arrayDiscCount = disc.length;
    arrayTadCount = tad.length;
    const all = disc.concat(tad);
    const empty = arrayVis.length === 0;
    for (let i = 0; i < all.length && i < MAX_ARRAYS; i++) {
      writeInstance(arrayData, i, all[i].model, [0.1, 0.2, 0.4], 0);
    }
    if (all.length) device.queue.writeBuffer(arrayBuffer, 0, arrayData);

    const earthIdx = BODIES.indexOf(earth);
    const moonIdx = BODIES.indexOf(moon);
    const emL = earthMoonLagrange();
    const visRelays = {
      L4: lagrangePointPos(moon, emL, "L4", t, positions[moon.parent]),
      L5: lagrangePointPos(moon, emL, "L5", t, positions[moon.parent]),
      L2: lagrangePointPos(moon, emL, "L2", t, positions[moon.parent]),
    };
    const physRelays = {
      L4: lagrangePointAt(moon, emL, "L4", t, physPos[moon.parent], moon.physDistAu),
      L5: lagrangePointAt(moon, emL, "L5", t, physPos[moon.parent], moon.physDistAu),
      L2: lagrangePointAt(moon, emL, "L2", t, physPos[moon.parent], moon.physDistAu),
    };
    const visFar = farSideOf(positions[moonIdx], positions[earthIdx], visBodyRadius(moon) * 1.06);
    const visOrbit = farSideOf(positions[moonIdx], positions[earthIdx], visBodyRadius(moon) * 1.42);
    const physFar = farSideOf(physPos[moonIdx], physPos[earthIdx], moon.physRadiusKm / AU_KM);
    const physOrbit = farSideOf(physPos[moonIdx], physPos[earthIdx], (moon.physRadiusKm + 100) / AU_KM);
    const mercury = BODIES.find((b) => b.name === "Mercury");
    const venus = BODIES.find((b) => b.name === "Venus");
    const mercL = sunPlanetLagrange(PLANET_MASS_KG.Mercury, mercury.physDistAu);
    const venL = sunPlanetLagrange(PLANET_MASS_KG.Venus, venus.physDistAu);
    visRelays.mL3 = lagrangePointPos(mercury, mercL, "L3", t, [0, 0, 0]);
    visRelays.mL4 = lagrangePointPos(mercury, mercL, "L4", t, [0, 0, 0]);
    visRelays.mL5 = lagrangePointPos(mercury, mercL, "L5", t, [0, 0, 0]);
    visRelays.vL3 = lagrangePointPos(venus, venL, "L3", t, [0, 0, 0]);
    visRelays.vL4 = lagrangePointPos(venus, venL, "L4", t, [0, 0, 0]);
    visRelays.vL5 = lagrangePointPos(venus, venL, "L5", t, [0, 0, 0]);
    physRelays.mL3 = lagrangePointAt(mercury, mercL, "L3", t, [0, 0, 0], mercury.physDistAu);
    physRelays.mL4 = lagrangePointAt(mercury, mercL, "L4", t, [0, 0, 0], mercury.physDistAu);
    physRelays.mL5 = lagrangePointAt(mercury, mercL, "L5", t, [0, 0, 0], mercury.physDistAu);
    physRelays.vL3 = lagrangePointAt(venus, venL, "L3", t, [0, 0, 0], venus.physDistAu);
    physRelays.vL4 = lagrangePointAt(venus, venL, "L4", t, [0, 0, 0], venus.physDistAu);
    physRelays.vL5 = lagrangePointAt(venus, venL, "L5", t, [0, 0, 0], venus.physDistAu);
    visRelays.orbit = visOrbit.pos;
    physRelays.orbit = physOrbit.pos;
    const beamOcc = [
      { id: "Sun", pos: [0, 0, 0], r: R_SUN_KM / AU_KM },
    ];
    for (let i = 1; i < BODIES.length; i++) {
      beamOcc.push({ id: BODIES[i].name, pos: physPos[i], r: BODIES[i].physRadiusKm / AU_KM });
    }
    const visOcc = BODIES.map((b, i) => ({
      id: b.name,
      pos: i === 0 ? [0, 0, 0] : positions[i],
      r: i === 0 ? trueVisRadius(b) * 1.12 : trueVisRadius(b),
    }));
    const visArrayOcc = [];
    for (let i = 0; i < all.length && i < MAX_ARRAYS; i++) {
      const a = all[i];
      const visAxes = sunFacingAxes(a.pos);
      const visRefl = Math.max(Math.min(a.sx, a.sy) * 0.07, 1e-5);
      const physRx = a.sxKm / AU_KM;
      const physRy = a.syKm / AU_KM;
      const physRefl = physRx * 0.07;
      beamOcc.push({
        type: "disc",
        id: `array-${i}`,
        pos: a.physPos,
        n: a.physAxes.z,
        ax: a.physAxes.x,
        ay: a.physAxes.y,
        rx: physRx,
        ry: physRy,
        ports: [
          boomTipFixed(a.physPos, a.physAxes, physRx, physRy, 1, physRefl),
          boomTipFixed(a.physPos, a.physAxes, physRx, physRy, -1, physRefl),
        ],
      });
      visArrayOcc.push({
        type: "disc",
        id: `array-${i}`,
        pos: a.pos,
        n: visAxes.z,
        ax: visAxes.x,
        ay: visAxes.y,
        rx: a.sx,
        ry: a.sy,
        ports: [
          boomTipFixed(a.pos, visAxes, a.sx, a.sy, 1, visRefl),
          boomTipFixed(a.pos, visAxes, a.sx, a.sy, -1, visRefl),
        ],
      });
    }
    const visPathOcc = visOcc.concat(visArrayOcc);

    for (const a of all) {
      const prefix = a.planet === "Mercury" ? "m" : a.planet === "Venus" ? "v" : null;
      if (!prefix || (a.id !== "L3" && a.id !== "L4" && a.id !== "L5")) continue;
      const axes = sunFacingAxes(a.pos);
      const reflR = Math.max(Math.min(a.sx, a.sy) * 0.07, 1e-5);
      const key = `${prefix}${a.id}`;
      const hintVis = visRelays.L4;
      const hintPhys = physRelays.L4;
      visRelays[key] = boomTip(a.pos, axes, a.sx, a.sy, hintVis, reflR);
      physRelays[key] = boomTip(a.physPos, a.physAxes, a.sxKm / AU_KM, a.syKm / AU_KM, hintPhys, a.sxKm / AU_KM * 0.07);
    }
    for (const a of all) {
      if (a.system !== "em" || (a.id !== "L4" && a.id !== "L5" && a.id !== "L2")) continue;
      const axes = sunFacingAxes(a.pos);
      const reflR = Math.max(Math.min(a.sx, a.sy) * 0.07, 1e-5);
      const hintVis = a.id === "L2" ? visOrbit.pos : visRelays.L2;
      const hintPhys = a.id === "L2" ? physOrbit.pos : physRelays.L2;
      visRelays[a.id] = boomTip(a.pos, axes, a.sx, a.sy, hintVis, reflR);
      physRelays[a.id] = boomTip(a.physPos, a.physAxes, a.sxKm / AU_KM, a.syKm / AU_KM, hintPhys, a.sxKm / AU_KM * 0.07);
    }

    hwBoxCount = 0;
    hwMirrorCount = 0;
    hwPadCount = 0;
    beamCount = 0;
    let laserW = 0;
    let afterMirrorsW = 0;
    let receivedW = 0;
    let lostW = 0;
    let electricBeam = 0;
    let hopNote = "no path";
    const hopSet = new Set();
    const usedMirrors = {};
    const RELAY_LABEL = {
      L4: "L4",
      L5: "L5",
      L2: "L2",
      orbit: "low orbit",
      mL3: "Mercury L3",
      mL4: "Mercury L4",
      mL5: "Mercury L5",
      vL3: "Venus L3",
      vL4: "Venus L4",
      vL5: "Venus L5",
    };
    const arrayMirrors = [];
    const grazeMirrors = [];
    const arrayAtEm = new Set(all.filter((x) => x.system === "em").map((x) => x.id));
    const arrayAtMerc = new Set(
      all.filter((x) => x.planet === "Mercury" && (x.id === "L3" || x.id === "L4" || x.id === "L5"))
        .map((x) => `m${x.id}`),
    );
    const arrayAtVenus = new Set(
      all.filter((x) => x.planet === "Venus" && (x.id === "L3" || x.id === "L4" || x.id === "L5"))
        .map((x) => `v${x.id}`),
    );
    const visOccNoSun = visOcc.filter((o) => o.id !== "Sun");
    const ptNear = (p, q, eps = 1e-4) =>
      Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < eps;
    const nearestVisBody = (p) => {
      let best = visOcc[0];
      let bestD = Infinity;
      for (const o of visOcc) {
        const d = Math.hypot(p[0] - o.pos[0], p[1] - o.pos[1], p[2] - o.pos[2]) - o.r;
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      return best;
    };

    for (let i = 0; i < all.length && i < MAX_ARRAYS; i++) {
      const a = all[i];
      const axes = sunFacingAxes(a.pos);
      const thick = Math.max(Math.min(a.sx, a.sy) * 0.05, 1e-6);
      const reflR = Math.max(Math.min(a.sx, a.sy) * 0.07, 1e-5);
      const back = [-axes.z[0], -axes.z[1], -axes.z[2]];
      const epos = [
        a.pos[0] + back[0] * (thick * 0.6),
        a.pos[1] + back[1] * (thick * 0.6),
        a.pos[2] + back[2] * (thick * 0.6),
      ];
      const emitModel = new Float32Array([
        axes.x[0] * a.sx * 0.42, axes.x[1] * a.sx * 0.42, axes.x[2] * a.sx * 0.42, 0,
        axes.y[0] * a.sy * 0.18, axes.y[1] * a.sy * 0.18, axes.y[2] * a.sy * 0.18, 0,
        back[0] * thick, back[1] * thick, back[2] * thick, 0,
        epos[0] - camOrigin[0], epos[1] - camOrigin[1], epos[2] - camOrigin[2], 1,
      ]);
      writeInstance(hwData, hwBoxCount++, emitModel, [0.55, 0.08, 0.1], 1);

      const skipId = `array-${i}`;
      const relaysPhys = {
        L4: physRelays.L4,
        L5: physRelays.L5,
        L2: physRelays.L2,
        orbit: physRelays.orbit,
        mL3: physRelays.mL3,
        mL4: physRelays.mL4,
        mL5: physRelays.mL5,
        vL3: physRelays.vL3,
        vL4: physRelays.vL4,
        vL5: physRelays.vL5,
      };
      const relaysVis = {
        L4: visRelays.L4,
        L5: visRelays.L5,
        L2: visRelays.L2,
        orbit: visRelays.orbit,
        mL3: visRelays.mL3,
        mL4: visRelays.mL4,
        mL5: visRelays.mL5,
        vL3: visRelays.vL3,
        vL4: visRelays.vL4,
        vL5: visRelays.vL5,
      };
      if (a.system === "em" && relaysPhys[a.id]) {
        relaysPhys[a.id] = null;
        relaysVis[a.id] = null;
      }
      if (a.planet === "Mercury" || a.planet === "Venus") {
        const mid = `${a.planet === "Mercury" ? "m" : "v"}${a.id}`;
        if (relaysPhys[mid]) {
          relaysPhys[mid] = null;
          relaysVis[mid] = null;
        }
      }
      relaysPhys.preferL5 = a.id === "L5";
      relaysVis.preferL5 = a.id === "L5";
      const hintPhys = a.id === "L5"
        ? (relaysPhys.L5 || relaysPhys.L4 || relaysPhys.L2 || relaysPhys.orbit)
        : (relaysPhys.L4 || relaysPhys.L5 || relaysPhys.L2 || relaysPhys.orbit);
      const hintVis = a.id === "L5"
        ? (relaysVis.L5 || relaysVis.L4 || relaysVis.L2 || relaysVis.orbit)
        : (relaysVis.L4 || relaysVis.L5 || relaysVis.L2 || relaysVis.orbit);
      const vBoomAt = (sign) => boomTipFixed(a.pos, axes, a.sx, a.sy, sign, reflR);
      const pBoomAt = (sign) => boomTipFixed(
        a.physPos, a.physAxes, a.sxKm / AU_KM, a.syKm / AU_KM, sign, a.sxKm / AU_KM * 0.07,
      );
      const boomRad = Math.max(Math.min(a.sx, a.sy) * 0.025, 1e-6);
      for (const arm of [1, -1]) {
        const tip = vBoomAt(arm);
        const boomDir = [tip[0] - epos[0], tip[1] - epos[1], tip[2] - epos[2]];
        const boomLen = Math.hypot(boomDir[0], boomDir[1], boomDir[2]) || 1e-6;
        const boomMid = [(epos[0] + tip[0]) * 0.5, (epos[1] + tip[1]) * 0.5, (epos[2] + tip[2]) * 0.5];
        writeInstance(
          hwData,
          hwBoxCount++,
          mat4Frame(boomMid, boomDir, boomRad, boomRad, boomLen, camOrigin),
          [0.42, 0.45, 0.5],
          0,
        );
      }
      const tryBoom = (arm) => {
        const pBoom = pBoomAt(arm);
        const vBoom = vBoomAt(arm);
        return { sign: arm, pBoom, vBoom, route: beamPath(pBoom, physFar.pos, relaysPhys, beamOcc, {
          from: vBoom,
          pad: visFar.pos,
          relays: relaysVis,
          occ: visPathOcc,
          skipId,
        }) };
      };
      const boomKey = arrayKey(a.planet, a.system, a.id);
      const plane = boomPlaneSign(axes, a.sx, a.sy, a.pos, hintVis);
      let sign = plane.sign;
      const prevSign = arrayBoomSign.get(boomKey);
      if (prevSign && Math.abs(plane.along) < 0.12) sign = prevSign;
      const cached = beamRouteCache.get(boomKey);
      let picked;
      if (cached && ((frameId + i) & 1) !== 0) {
        picked = {
          sign: cached.sign,
          vBoom: vBoomAt(cached.sign),
          route: { ok: cached.ok, relayIds: cached.relayIds },
        };
      } else {
        picked = tryBoom(sign);
        if (!picked.route.ok) {
          const alt = tryBoom(-sign);
          if (alt.route.ok) picked = alt;
        }
        const otherPhys = a.id === "L5" ? relaysPhys.L4 : relaysPhys.L5;
        const otherVis = a.id === "L5" ? relaysVis.L4 : relaysVis.L5;
        if (!picked.route.ok && otherPhys && hintPhys !== otherPhys) {
          const s1 = boomPlaneSign(axes, a.sx, a.sy, a.pos, otherVis).sign;
          for (const s of [s1, -s1]) {
            const alt = tryBoom(s);
            if (alt.route.ok) {
              picked = alt;
              break;
            }
          }
        }
        beamRouteCache.set(boomKey, {
          sign: picked.sign,
          ok: picked.route.ok,
          relayIds: picked.route.relayIds || [],
        });
      }
      arrayBoomSign.set(boomKey, picked.sign);
      const { vBoom, route } = picked;

      const firstHopId = route.ok ? route.relayIds[0] : null;
      const firstHop = (firstHopId && relaysVis[firstHopId]) || hintVis;
      const idleTip = vBoomAt(-picked.sign);
      arrayMirrors.push({
        prev: epos,
        pos: idleTip,
        next: [idleTip[0] * 2 - epos[0], idleTip[1] * 2 - epos[1], idleTip[2] * 2 - epos[2]],
        r: reflR,
      });
      arrayMirrors.push({ prev: epos, pos: vBoom, next: firstHop, r: reflR });

      electricBeam += a.electricW;
      if (route.ok) {
        const logicalHops = [epos, vBoom, ...route.relayIds.map((id) => relaysVis[id]), visFar.pos];
        const visHops = bendAroundSpheres(logicalHops, visOccNoSun, "Moon");
        const extraMirrors = Math.max(0, visHops.length - logicalHops.length);
        const del = beamDeliveredW(a.electricW, 1 + route.relayIds.length + extraMirrors);
        laserW += del.laserW;
        afterMirrorsW += del.afterMirrorsW;
        receivedW += del.receivedW;
        lostW += del.lostW;
        const hopLabels = [];
        for (let h = 2; h < visHops.length - 1; h++) {
          const p = visHops[h];
          const named = route.relayIds.find((id) => relaysVis[id] && ptNear(p, relaysVis[id]));
          hopLabels.push(named ? (RELAY_LABEL[named] || named) : nearestVisBody(p).id);
        }
        hopSet.add(hopLabels.length ? hopLabels.join(" → ") : "low orbit");
        for (let h = 0; h < visHops.length - 1 && beamCount < MAX_BEAM_SEGS; h++) {
          const p0 = visHops[h];
          const p1 = visHops[h + 1];
          writeBeam(beamCount++, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
        }
        for (let h = 1; h < visHops.length - 1; h++) {
          const p = visHops[h];
          if (logicalHops.some((q) => ptNear(p, q))) continue;
          if (nearestVisBody(p).id === "Sun") continue;
          grazeMirrors.push({ prev: visHops[h - 1], pos: p, next: visHops[h + 1] });
        }
        for (let h = 0; h < route.relayIds.length; h++) {
          const id = route.relayIds[h];
          if (arrayAtEm.has(id) || arrayAtMerc.has(id) || arrayAtVenus.has(id)) continue;
          usedMirrors[id] = { prev: logicalHops[h + 1], pos: logicalHops[h + 2], next: logicalHops[h + 3] };
        }
      } else {
        laserW += a.electricW * BEAM_TECH.laser;
        lostW += a.electricW;
      }
    }
    hopNote = hopSet.size ? [...hopSet].join("; ") : "no path";
    if (all.length && !usedMirrors.orbit) {
      usedMirrors.orbit = { prev: visRelays.L2, pos: visOrbit.pos, next: visFar.pos };
    }

    for (let i = 0; i < arrayMirrors.length; i++) {
      const m = arrayMirrors[i];
      writeInstance(
        hwData,
        hwBoxCount + hwMirrorCount,
        mat4Frame(m.pos, bisectorNormal(m.prev, m.pos, m.next), m.r, m.r, 1, camOrigin),
        [0.82, 0.86, 0.92],
        0,
      );
      hwMirrorCount++;
    }

    const grazeSeen = [];
    for (const m of grazeMirrors) {
      if (grazeSeen.some((p) => ptNear(p, m.pos, 0.12))) continue;
      grazeSeen.push(m.pos);
      const body = nearestVisBody(m.pos);
      if (body.id === "Sun") continue;
      const r = Math.max(realSize ? body.r * 0.2 : 0.08, body.r * 0.07);
      writeInstance(
        hwData,
        hwBoxCount + hwMirrorCount,
        mat4Frame(m.pos, bisectorNormal(m.prev, m.pos, m.next), r, r, 1, camOrigin),
        body.id === "Sun" ? [0.92, 0.78, 0.45] : [0.8, 0.84, 0.9],
        0,
      );
      hwMirrorCount++;
    }

    const moonR = visBodyRadius(moon);
    const mercVR = visBodyRadius(mercury);
    const venVR = visBodyRadius(venus);
    const mirrorR = realSize ? moonR * 0.45 : Math.max(moon.radius * 0.45, 0.028);
    const orbitR = realSize ? moonR * 0.38 : Math.max(moon.radius * 0.38, 0.024);
    const mercR = realSize ? mercVR * 0.9 : Math.max(0.12, mercury.radius * 0.9);
    const venR = realSize ? venVR * 0.7 : Math.max(0.12, venus.radius * 0.7);
    for (const id of ["L4", "L5", "L2", "orbit", "mL4", "mL5", "mL3", "vL4", "vL5", "vL3"]) {
      const m = usedMirrors[id];
      if (!m) continue;
      if (id !== "orbit" && (arrayAtEm.has(id) || arrayAtMerc.has(id) || arrayAtVenus.has(id))) continue;
      const r = id === "orbit" ? orbitR : id.startsWith("m") ? mercR : id.startsWith("v") ? venR : mirrorR;
      const col = id === "orbit"
        ? [0.7, 0.78, 0.88]
        : id.startsWith("m")
          ? [0.88, 0.8, 0.62]
          : id.startsWith("v")
            ? [0.9, 0.74, 0.5]
            : [0.78, 0.82, 0.88];
      writeInstance(
        hwData,
        hwBoxCount + hwMirrorCount,
        mat4Frame(m.pos, bisectorNormal(m.prev, m.pos, m.next), r, r, 1, camOrigin),
        col,
        0,
      );
      hwMirrorCount++;
    }

    if (all.length) {
      const padW = visBodyRadius(moon) * 0.85;
      const padH = visBodyRadius(moon) * 0.55;
      writeInstance(
        hwData,
        hwBoxCount + hwMirrorCount,
        mat4Frame(visFar.pos, visFar.n, padW, padH, 1, camOrigin),
        [0.28, 0.12, 0.12],
        0,
      );
      const side = normalize(cross(visFar.n, Math.abs(visFar.n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const battPos = [
        visFar.pos[0] + side[0] * padW * 0.72,
        visFar.pos[1] + side[1] * padW * 0.72,
        visFar.pos[2] + side[2] * padW * 0.72,
      ];
      writeInstance(
        hwData,
        hwBoxCount + hwMirrorCount + 1,
        mat4Frame(battPos, visFar.n, padW * 0.42, padH * 0.38, 1, camOrigin),
        [0.18, 0.38, 0.22],
        0,
      );
      hwPadCount = 2;
    }

    const hwUsed = hwBoxCount + hwMirrorCount + hwPadCount;
    if (hwUsed) device.queue.writeBuffer(hwBuffer, 0, hwData.subarray(0, hwUsed * BODY_FLOATS));
    if (beamCount) device.queue.writeBuffer(beamVB, 0, beamData.subarray(0, beamCount * 16));

    moonReceivedW = receivedW;
    document.getElementById("moon-empty").hidden = !empty;
    document.getElementById("moon-stats").hidden = empty;
    if (!empty) {
      document.getElementById("moon-laser").textContent = formatSci(laserW, "W");
      document.getElementById("moon-mirrors").textContent = formatSci(afterMirrorsW, "W");
      document.getElementById("moon-hops").textContent = hopNote;
      document.getElementById("moon-received").textContent = formatSci(receivedW, "W");
      document.getElementById("moon-lost").textContent = formatSci(lostW, "W");
      document.getElementById("moon-lost-pct").textContent = electricBeam > 0
        ? `${((lostW / electricBeam) * 100).toFixed(1)}% of array electric`
        : "0% of array electric";
      document.getElementById("moon-stored").textContent = formatSci(moonStoredWh, "Wh");
    }

    const sig = `${[...enabledArrays].join("|")}#${arrayCircleMax ? "c" : "t"}`;
    if (sig !== arrayListSig) {
      arrayListSig = sig;
      beamRouteCache.clear();
      arraySizeInput.value = String(yardsToSliderPos(arraySizeYards, ARRAY_SIZE_STEP_YD, enabledMaxCircleYards()));
      document.getElementById("array-empty").hidden = !empty;
      document.getElementById("array-table").hidden = empty;
      document.getElementById("array-totals").hidden = empty;
      document.getElementById("array-rows").innerHTML = arrayVis.map((a, i) =>
        `<tr>
          <td>${a.label}<br><em id="array-a-${i}"></em></td>
          <td><span id="array-w-${i}"></span><br><em id="array-e-${i}"></em></td>
          <td id="array-c-${i}"></td>
        </tr>`,
      ).join("");
    }
    let electricTotal = 0;
    let energyTotal = 0;
    let costTotal = 0;
    let incidentTotal = 0;
    arrayVis.forEach((a, i) => {
      electricTotal += a.electricW;
      energyTotal += a.energyWhYear;
      costTotal += a.totalUsd;
      incidentTotal += a.incident;
      const areaEl = document.getElementById(`array-a-${i}`);
      if (!areaEl) return;
      const lit = a.sunlit < 0.999
        ? (a.id === "L2" && a.sunlit < 0.01
          ? " · in umbra"
          : a.id === "L2"
            ? ` · ${formatFracPct(a.sunlit)} lit (planet shadow)`
            : ` · ${formatFracPct(a.sunlit)} lit`)
        : "";
      areaEl.textContent = formatSci(a.areaKm2, "km²") + lit;
      document.getElementById(`array-w-${i}`).textContent = formatSci(a.electricW, "W");
      document.getElementById(`array-e-${i}`).textContent = formatSci(a.energyWhYear, "Wh/yr");
      document.getElementById(`array-c-${i}`).textContent = formatUsd(a.totalUsd);
    });
    if (!empty) {
      document.getElementById("array-total").textContent = formatSci(arrayPowerTotal, "W");
      document.getElementById("array-total-pct").textContent = formatFracPct(arrayPowerTotal / L_SUN);
      document.getElementById("array-eff").textContent = `${Math.round(ARRAY_TECH.efficiency * 100)}%`;
      document.getElementById("array-electric").textContent = formatSci(electricTotal, "W");
      document.getElementById("array-electric-pct").textContent = formatFracPct(electricTotal / L_SUN);
      const sunlitAvg = incidentTotal > 0 ? arrayPowerTotal / incidentTotal : 1;
      document.getElementById("array-sunlit").textContent = sunlitAvg >= 0.999
        ? "100%"
        : formatFracPct(sunlitAvg);
      document.getElementById("array-energy").textContent = formatSci(energyTotal, "Wh/yr");
      document.getElementById("array-cost").textContent = formatUsd(costTotal);
      const earthUseWh = EARTH_ENERGY.useTWh * 1e12;
      document.getElementById("array-earth-use").textContent = formatTWhYear(EARTH_ENERGY.useTWh);
      document.getElementById("array-earth-gen").textContent = formatTWhYear(EARTH_ENERGY.genTWh);
      document.getElementById("array-vs-earth").textContent = formatVsEarth(energyTotal, earthUseWh);
      document.getElementById("array-vs-earth-detail").textContent =
        energyTotal >= earthUseWh ? "Earth electricity use" : "of Earth electricity use";
    }
  }

  function updateLagrangeZones(t) {
    lagrangeHits.length = 0;
    zoneFillCount = 0;
    zoneLineCount = 0;
    const body = BODIES[focus];
    if (!body) return;
    const sunPlanet = PLANET_MASS_KG[body.name] ? body : null;
    const showEM = body.name === "Earth" || body.name === "Moon";
    if (!sunPlanet && !showEM) return;
    let fi = 0;
    let li = 0;
    if (sunPlanet) {
      const L = sunPlanetLagrange(PLANET_MASS_KG[sunPlanet.name], sunPlanet.physDistAu);
      [fi, li] = appendLagrangeZones(
        zoneFillData, fi, zoneLineData, li,
        visOrbitRadius(sunPlanet), bodyAngle(sunPlanet, t), sunPlanet.inc ?? 0, sunPlanet.node ?? 0,
        [0, 0, 0], L, visBodyRadius(sunPlanet), "helio",
      );
    }
    if (showEM) {
      const moon = BODIES.find((b) => b.name === "Moon");
      const L = earthMoonLagrange();
      [fi, li] = appendLagrangeZones(
        zoneFillData, fi, zoneLineData, li,
        visOrbitRadius(moon), bodyAngle(moon, t), moon.inc ?? 0, moon.node ?? 0,
        positions[moon.parent], L, visBodyRadius(moon), "em",
      );
    }
    zoneFillCount = fi;
    zoneLineCount = li;
    if (lagrangeZoomPending && lagrangeFocus) {
      const hit = lagrangeHits.find((h) => h.id === lagrangeFocus.id && h.system === lagrangeFocus.system);
      if (hit) {
        const arr = focusedArray();
        const r = arr ? Math.max(arr.sx, arr.sy) : hit.radius;
        dist = clampDist(r * 12);
        lagrangeZoomPending = false;
      }
    }
    if (fi) device.queue.writeBuffer(zoneFillVB, 0, zoneFillData.subarray(0, fi * 8));
    if (li) device.queue.writeBuffer(zoneLineVB, 0, zoneLineData.subarray(0, li * 8));
  }

  function castEnergy() {
    const physCenters = new Float32Array(BODIES.length * 3);
    const physRadii = new Float32Array(BODIES.length);
    for (let i = 0; i < BODIES.length; i++) {
      physCenters[i * 3] = physPos[i][0];
      physCenters[i * 3 + 1] = physPos[i][1];
      physCenters[i * 3 + 2] = physPos[i][2];
      physRadii[i] = BODIES[i].physRadiusKm / AU_KM;
    }
    const rng = makeRng(frameId * 2654435761);
    const maxT = PLUTO_AU * 1.05;
    for (const i of ENERGY_BODIES) {
      const p = physPos[i];
      const d = Math.hypot(p[0], p[1], p[2]);
      const R = physRadii[i];
      if (d <= R) continue;
      const axis = [p[0] / d, p[1] / d, p[2] / d];
      const cosA = Math.sqrt(Math.max(0, 1 - (R / d) ** 2));
      let hits = 0;
      for (let n = 0; n < PHYS_CONE_RAYS; n++) {
        const rd = coneDir(axis, cosA, rng(), rng());
        const { hit } = firstHit(rd, physCenters, physRadii, BODIES.length, maxT);
        if (hit === i) hits++;
      }
      accHit[i] += hits;
      accN[i] += PHYS_CONE_RAYS;
    }
  }

  function writeRay(slot, x0, y0, z0, x1, y1, z1, r, g, b, a) {
    const o = slot * 16;
    rayData[o] = x0;
    rayData[o + 1] = y0;
    rayData[o + 2] = z0;
    rayData[o + 4] = r;
    rayData[o + 5] = g;
    rayData[o + 6] = b;
    rayData[o + 7] = a;
    rayData[o + 8] = x1;
    rayData[o + 9] = y1;
    rayData[o + 10] = z1;
    rayData[o + 12] = r;
    rayData[o + 13] = g;
    rayData[o + 14] = b;
    rayData[o + 15] = a;
  }

  function castVisualRays() {
    const rng = makeRng(frameId * 747796405 + 1);
    const sunR = visBodyRadius(BODIES[0]) * 1.02;
    const escapeT = visOrbitRadius(BODIES[BODIES.length - 1]) * 1.04;
    const bodyCount = BODIES.length;
    let slot = 0;

    const colorFor = (hit, t, rd, fallback) => {
      const x0 = rd[0] * sunR, y0 = rd[1] * sunR, z0 = rd[2] * sunR;
      const x1 = rd[0] * t, y1 = rd[1] * t, z1 = rd[2] * t;
      if (hit < 0) {
        if (!hideMissed) writeRay(slot++, x0, y0, z0, x1, y1, z1, 1.0, 0.82, 0.35, fallback);
        return;
      }
      if (hit >= 1000) {
        if (!hideAsteroidRays) writeRay(slot++, x0, y0, z0, x1, y1, z1, 0.7, 0.62, 0.5, 0.22);
        return;
      }
      const c = BODIES[hit].color;
      writeRay(slot++, x0, y0, z0, x1, y1, z1, c[0], c[1], c[2], 0.55);
    };

    for (let n = 0; n < VIS_UNIFORM_RAYS; n++) {
      const rd = randomDir(rng);
      const { hit, t } = firstHit(rd, visCenters, visRadii, bodyCount, escapeT);
      colorFor(hit, hit < 0 ? escapeT : t, rd, 0.055);
    }

    for (const i of ENERGY_BODIES) {
      const p = positions[i];
      const d = Math.hypot(p[0], p[1], p[2]) || 1;
      const R = visRadii[i];
      const axis = [p[0] / d, p[1] / d, p[2] / d];
      const cosA = Math.sqrt(Math.max(0, 1 - Math.min(0.999, (R / d) ** 2)));
      for (let n = 0; n < VIS_CONE_RAYS; n++) {
        const rd = coneDir(axis, cosA, rng(), rng());
        const { hit, t } = firstHit(rd, visCenters, visRadii, bodyCount, escapeT);
        colorFor(hit, hit < 0 ? escapeT : t, rd, 0.08);
      }
    }

    if (!hideAsteroidRays && showBelts) {
      for (let n = 0; n < VIS_BELT_RAYS; n++) {
      const ai = (rng() * ROCK_COUNT) | 0;
      const cx = astCenters[ai * 3], cy = astCenters[ai * 3 + 1], cz = astCenters[ai * 3 + 2];
      const d = Math.hypot(cx, cy, cz) || 1;
      const axis = [cx / d, cy / d, cz / d];
      const cosA = Math.sqrt(Math.max(0, 1 - Math.min(0.999, (astRadii[ai] / d) ** 2)));
      const rd = coneDir(axis, cosA, rng(), rng());
      const planet = firstHit(rd, visCenters, visRadii, bodyCount, escapeT);
      const astT = raySphere(rd, cx, cy, cz, astRadii[ai]);
      if (astT < planet.t) colorFor(1000, astT, rd, 0.2);
      else colorFor(planet.hit, planet.hit < 0 ? escapeT : planet.t, rd, 0.08);
      }
    }

    if (showArrayRays) {
      for (const a of arrayVis) {
        for (let n = 0; n < VIS_ARRAY_RAYS; n++) {
          const hitP = sampleArraySurface(a, rng(), rng());
          const d = Math.hypot(hitP[0], hitP[1], hitP[2]) || 1;
          const rd = [hitP[0] / d, hitP[1] / d, hitP[2] / d];
          const planet = firstHit(rd, visCenters, visRadii, bodyCount, escapeT);
          if (d < planet.t) {
            const x0 = rd[0] * sunR, y0 = rd[1] * sunR, z0 = rd[2] * sunR;
            writeRay(slot++, x0, y0, z0, hitP[0], hitP[1], hitP[2], 0.45, 0.88, 1.0, 0.58);
          } else {
            colorFor(planet.hit, planet.hit < 0 ? escapeT : planet.t, rd, 0.08);
          }
        }
      }
    }

    device.queue.writeBuffer(rayVB, 0, rayData);
    return slot;
  }

  function updateEnergyUI() {
    let intercepted = showBelts ? BELT.interceptedW + KUIPER.interceptedW : 0;
    let absorbedTotal = showBelts ? BELT.absorbedW + KUIPER.absorbedW : 0;
    for (const i of ENERGY_BODIES) {
      const p = physPos[i];
      const d = Math.hypot(p[0], p[1], p[2]);
      const R = BODIES[i].physRadiusKm / AU_KM;
      const vis = accN[i] > 0 ? accHit[i] / accN[i] : 1;
      const frac = solidAngle(R, d) / (4 * Math.PI) * vis;
      const interceptedW = L_SUN * frac;
      const absorbedW = interceptedW * (1 - BODIES[i].albedo);
      intercepted += interceptedW;
      absorbedTotal += absorbedW;
      document.getElementById(`abs-${i}`).textContent = formatSci(absorbedW, "W");
      document.getElementById(`pct-${i}`).textContent = formatFracPct(absorbedW / L_SUN);
    }
    intercepted += arrayPowerTotal;
    const escaped = Math.max(0, L_SUN - intercepted);
    document.getElementById("e-esc").textContent = formatSci(escaped, "W");
    document.getElementById("e-esc-pct").textContent = formatFracPct(escaped / L_SUN);
    document.getElementById("e-int").textContent = formatSci(intercepted, "W");
    document.getElementById("e-int-pct").textContent = formatFracPct(intercepted / L_SUN);
  }

  let rayCount = 0;

  function frame(now) {
    resize();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (!paused) simTime += dt * speed;
    frameId++;

    updateBodies(simTime);
    updateLagrangeZones(simTime);
    collectEnabledArrays(simTime);
    if (!paused) {
      moonStoredWh += moonReceivedW * (dt * speed / YEAR) * ARRAY_TECH.hoursPerYear;
      if (enabledArrays.size) {
        document.getElementById("moon-stored").textContent = formatSci(moonStoredWh, "Wh");
      }
    }
    if (arraySizeFollow) {
      followArraySize();
      arraySizeFollow = false;
    }
    const framed = arrayFrameRadius();
    arrayFollowR = framed > 0 ? framed : 0;
    dist = clampDist(dist);
    castEnergy();
    if (showRays) rayCount = castVisualRays();
    updateEnergyUI();

    const origin = cameraTarget();
    const { viewProj, eye } = relativeViewProj(origin);
    const cam = new Float32Array(24);
    cam.set(viewProj, 0);
    cam[16] = eye[0];
    cam[17] = eye[1];
    cam[18] = eye[2];
    cam[20] = origin[0];
    cam[21] = origin[1];
    cam[22] = origin[2];
    device.queue.writeBuffer(cameraBuffer, 0, cam);

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: colorTarget.createView(),
        resolveTarget: context.getCurrentTexture().createView(),
        clearValue: { r: 0.01, g: 0.012, b: 0.02, a: 1 },
        loadOp: "clear",
        storeOp: "discard",
      }],
      depthStencilAttachment: {
        view: depthTarget.createView(),
        depthClearValue: 1,
        depthLoadOp: "clear",
        depthStoreOp: "discard",
      },
    });

    if (showStars) {
      pass.setPipeline(starPipeline);
      pass.setBindGroup(0, starBindGroup);
      pass.draw(1800 * 6);
    }

    if (showRays && rayCount > 0) {
      pass.setPipeline(rayPipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, rayVB);
      pass.draw(rayCount * 2);
    }

    if (showBelts) {
      pass.setPipeline(linePipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, orbitVB);
      pass.setVertexBuffer(1, orbitScaleVB);
      pass.draw(orbit.length / 3, beltScales.length);
    }

    pass.setPipeline(rayPipeline);
    pass.setBindGroup(0, lineBindGroup);
    pass.setVertexBuffer(0, helioOrbitVB);
    pass.draw(HELIO_ORBITS.length * ORBIT_SEGS * 2);
    pass.setVertexBuffer(0, moonOrbitVB);
    pass.draw(ORBIT_SEGS * 2);

    pass.setPipeline(spherePipeline);
    pass.setBindGroup(0, bodyBindGroup);
    pass.setVertexBuffer(0, sphereVB);
    pass.setIndexBuffer(sphereIB, "uint16");
    pass.drawIndexed(sphere.indices.length, BODIES.length);

    if (showBelts) {
      pass.setPipeline(spherePipeline);
      pass.setBindGroup(0, asteroidBindGroup);
      pass.setVertexBuffer(0, rockVB);
      pass.setIndexBuffer(rockIB, "uint16");
      pass.drawIndexed(rock.indices.length, ROCK_COUNT);
    }

    pass.setPipeline(ringPipeline);
    pass.setBindGroup(0, bodyBindGroup);
    pass.setVertexBuffer(0, ringVB);
    pass.setIndexBuffer(ringIB, "uint16");
    pass.drawIndexed(ring.indices.length);

    if (zoneFillCount > 0) {
      pass.setPipeline(zonePipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, zoneFillVB);
      pass.draw(zoneFillCount);
    }
    if (zoneLineCount > 0) {
      pass.setPipeline(overlayLinePipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, zoneLineVB);
      pass.draw(zoneLineCount);
    }

    if (arrayDiscCount + arrayTadCount > 0) {
      pass.setPipeline(arrayPipeline);
      pass.setBindGroup(0, arrayBindGroup);
      if (arrayDiscCount > 0) {
        pass.setVertexBuffer(0, arrayDiscVB);
        pass.setIndexBuffer(arrayDiscIB, "uint16");
        pass.drawIndexed(arrayDisc.indices.length, arrayDiscCount, 0, 0, 0);
      }
      if (arrayTadCount > 0) {
        pass.setVertexBuffer(0, arrayTadpoleVB);
        pass.setIndexBuffer(arrayTadpoleIB, "uint16");
        pass.drawIndexed(arrayTadpole.indices.length, arrayTadCount, 0, 0, arrayDiscCount);
      }
    }

    if (hwBoxCount + hwMirrorCount + hwPadCount > 0) {
      pass.setPipeline(hwPipeline);
      pass.setBindGroup(0, hwBindGroup);
      if (hwBoxCount > 0) {
        pass.setVertexBuffer(0, hwBoxMesh.vb);
        pass.setIndexBuffer(hwBoxMesh.ib, "uint16");
        pass.drawIndexed(hwBoxMesh.indices, hwBoxCount, 0, 0, 0);
      }
      if (hwMirrorCount > 0) {
        pass.setVertexBuffer(0, hwDiscMesh.vb);
        pass.setIndexBuffer(hwDiscMesh.ib, "uint16");
        pass.drawIndexed(hwDiscMesh.indices, hwMirrorCount, 0, 0, hwBoxCount);
      }
      if (hwPadCount > 0) {
        pass.setVertexBuffer(0, hwQuadMesh.vb);
        pass.setIndexBuffer(hwQuadMesh.ib, "uint16");
        pass.drawIndexed(hwQuadMesh.indices, hwPadCount, 0, 0, hwBoxCount + hwMirrorCount);
      }
    }

    if (beamCount > 0) {
      pass.setPipeline(rayPipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, beamVB);
      pass.draw(beamCount * 2);
    }

    pass.end();
    device.queue.submit([encoder.finish()]);
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
}

main().catch((err) => fail(err.message || String(err)));
