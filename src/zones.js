import { eclipticToSim } from "./ephemeris.js";
import { cross } from "./math.js";

export const L_COLORS = {
  L1: [0.4, 0.85, 1],
  L2: [1, 0.55, 0.25],
  L3: [0.82, 0.45, 1],
  L4: [0.4, 0.92, 0.52],
  L5: [0.95, 0.84, 0.3],
  hill: [0.72, 0.8, 0.92],
};

const ZONE_DISC_SEGS = 48;
const ZONE_TAD_SEGS = 36;
export const MAX_ZONE_FILL = 4096;
export const MAX_ZONE_LINE = 4096;

export function visPoint(r, u, inc, node, origin) {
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

export function appendLagrangeZones(fill, fi, line, li, visA, u, inc, node, origin, L, secondaryR, system, hits, focus) {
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
    const on = focus && focus.id === id && focus.system === system;
    hits.push({ id, system, pos: p, radius: rad });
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
