import { sunFacingAxes } from "./math.js";
import { YARD_KM, ARRAY_SIZE_STEP_YD } from "./format.js";
import { L_SUN, AU_KM } from "./scene.js";
import { arrayEconomics, BEAM_TECH, beamDeliveredW, beamPath, bendAroundSpheres } from "./lagrange.js";

export const MAX_DYSON_FREQ = 7;
export const MAX_DYSON = 10 * MAX_DYSON_FREQ * MAX_DYSON_FREQ + 2;
export const DYSON_VERT_FLOATS = 9;
export const MAX_DYSON_VERTS = MAX_DYSON * 7;
export const MAX_DYSON_INDICES = MAX_DYSON * 18;

function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function avg3(a, b, c) {
  return normalize3([
    (a[0] + b[0] + c[0]) / 3,
    (a[1] + b[1] + c[1]) / 3,
    (a[2] + b[2] + c[2]) / 3,
  ]);
}

const ICO_T = (1 + Math.sqrt(5)) / 2;
const ICO_VERTS = [
  [-1, ICO_T, 0], [1, ICO_T, 0], [-1, -ICO_T, 0], [1, -ICO_T, 0],
  [0, -1, ICO_T], [0, 1, ICO_T], [0, -1, -ICO_T], [0, 1, -ICO_T],
  [ICO_T, 0, -1], [ICO_T, 0, 1], [-ICO_T, 0, -1], [-ICO_T, 0, 1],
].map(normalize3);

const ICO_FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

function geodesicMesh(freq) {
  if (freq <= 0) return { verts: [], faces: [] };
  if (freq === 1) {
    return {
      verts: ICO_VERTS.map((v) => v.slice()),
      faces: ICO_FACES.map((f) => f.slice()),
    };
  }
  const keyOf = (p) => {
    const s = 1e6;
    return `${Math.round(p[0] * s)},${Math.round(p[1] * s)},${Math.round(p[2] * s)}`;
  };
  const verts = [];
  const map = new Map();
  const add = (p) => {
    const n = normalize3(p);
    const k = keyOf(n);
    if (map.has(k)) return map.get(k);
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i];
      if (v[0] * n[0] + v[1] * n[1] + v[2] * n[2] > 1 - 1e-8) {
        map.set(k, i);
        return i;
      }
    }
    const i = verts.length;
    verts.push(n);
    map.set(k, i);
    return i;
  };
  const faces = [];
  for (const f of ICO_FACES) {
    const a = ICO_VERTS[f[0]];
    const b = ICO_VERTS[f[1]];
    const c = ICO_VERTS[f[2]];
    const grid = [];
    for (let i = 0; i <= freq; i++) {
      const row = [];
      for (let j = 0; j <= freq - i; j++) {
        const u = i / freq;
        const v = j / freq;
        const w = 1 - u - v;
        row.push(add([
          a[0] * w + b[0] * u + c[0] * v,
          a[1] * w + b[1] * u + c[1] * v,
          a[2] * w + b[2] * u + c[2] * v,
        ]));
      }
      grid.push(row);
    }
    for (let i = 0; i < freq; i++) {
      for (let j = 0; j < freq - i; j++) {
        const a0 = grid[i][j];
        const b0 = grid[i + 1][j];
        const c0 = grid[i][j + 1];
        if (a0 !== b0 && b0 !== c0 && c0 !== a0) faces.push([a0, b0, c0]);
        if (j + 1 < freq - i) {
          const d0 = grid[i + 1][j + 1];
          if (b0 !== d0 && d0 !== c0 && c0 !== b0) faces.push([b0, d0, c0]);
        }
      }
    }
  }
  return { verts, faces };
}

function buildGoldberg(freq) {
  const { verts, faces } = geodesicMesh(freq);
  const centroids = faces.map((tri) => avg3(verts[tri[0]], verts[tri[1]], verts[tri[2]]));
  const incident = Array.from({ length: verts.length }, () => []);
  for (let fi = 0; fi < faces.length; fi++) {
    for (const vi of faces[fi]) incident[vi].push(centroids[fi]);
  }
  const panels = [];
  for (let i = 0; i < verts.length; i++) {
    const dir = verts[i];
    const axes = sunFacingAxes(dir);
    const x = axes.x;
    const y = axes.y;
    const ring = incident[i].slice();
    ring.sort((a, b) => {
      const aa = Math.atan2(
        a[0] * y[0] + a[1] * y[1] + a[2] * y[2],
        a[0] * x[0] + a[1] * x[1] + a[2] * x[2],
      );
      const bb = Math.atan2(
        b[0] * y[0] + b[1] * y[1] + b[2] * y[2],
        b[0] * x[0] + b[1] * x[1] + b[2] * x[2],
      );
      return aa - bb;
    });
    let circum = 0;
    for (const c of ring) {
      circum += Math.hypot(c[0] - dir[0], c[1] - dir[1], c[2] - dir[2]);
    }
    circum /= ring.length || 1;
    panels.push({ dir, ring, circum, pent: ring.length === 5 });
  }
  return panels;
}

const panelCache = new Map();

export function goldbergPanels(freq) {
  if (freq <= 0) return [];
  if (!panelCache.has(freq)) panelCache.set(freq, buildGoldberg(freq));
  return panelCache.get(freq);
}

export function dysonFreqFromDensity(pct) {
  return Math.round(Math.min(1, Math.max(0, pct / 100)) * MAX_DYSON_FREQ);
}

export function dysonDensityFromFreq(freq) {
  return freq / MAX_DYSON_FREQ * 100;
}

export function dysonCountFromFreq(freq) {
  return freq <= 0 ? 0 : 10 * freq * freq + 2;
}

const packCache = new Map();

function meanFaceCircum(freq) {
  const f = Math.max(1, freq);
  if (packCache.has(f)) return packCache.get(f);
  const panels = goldbergPanels(f);
  let sum = 0;
  let n = 0;
  for (const p of panels) {
    if (p.circum > 0) {
      sum += p.circum;
      n++;
    }
  }
  const mean = n ? sum / n : 0;
  packCache.set(f, mean);
  return mean;
}

export function packCircumKm(freq, rAu) {
  return meanFaceCircum(freq) * rAu * AU_KM;
}

export function packDiameterYards(freq, rAu) {
  const yd = 2 * packCircumKm(freq, rAu) / YARD_KM;
  return Math.max(ARRAY_SIZE_STEP_YD, Math.ceil(yd / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD);
}

export function dysonSizeMaxYards(rAu) {
  return packDiameterYards(1, rAu);
}

export function sizeYardsFromCoverage(coverage, freq, rAu) {
  const c = Math.min(1, Math.max(0, coverage));
  if (!(c > 0) || freq <= 0) return ARRAY_SIZE_STEP_YD;
  const pack = packDiameterYards(freq, rAu);
  return Math.max(ARRAY_SIZE_STEP_YD, Math.round(pack * Math.sqrt(c) / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD);
}

export function coverageFromSizeYards(sizeYd, freq, rAu) {
  const pack = packDiameterYards(Math.max(1, freq), rAu);
  if (!(pack > 0)) return 0;
  return Math.min(1, Math.max(0, (sizeYd / pack) ** 2));
}

export function freqFromSizeYards(sizeYd, rAu) {
  let f = MAX_DYSON_FREQ;
  while (f > 1 && packDiameterYards(f, rAu) < sizeYd) f--;
  return f;
}

export function dysonBudget(coverage, rAu) {
  const c = Math.min(1, Math.max(0, coverage));
  const Rkm = rAu * AU_KM;
  const areaKm2 = c * 4 * Math.PI * Rkm * Rkm;
  const incidentW = c * L_SUN;
  return { coverage: c, areaKm2, incidentW, ...arrayEconomics(areaKm2, incidentW) };
}

export function fillDysonMesh(vert, idx, freq, visR, scale, origin) {
  const panels = goldbergPanels(freq);
  const s = Math.min(1, Math.max(0, scale));
  let vi = 0;
  let ii = 0;
  let pentCount = 0;
  let hexCount = 0;
  if (!(s > 0) || !(visR > 0)) {
    return { panelCount: 0, pentCount: 0, hexCount: 0, vertexCount: 0, indexCount: 0 };
  }
  for (const p of panels) {
    const n = p.ring.length;
    if (n < 5) continue;
    if (p.pent) pentCount++;
    else hexCount++;
    const d = p.dir;
    const cx = d[0] * visR;
    const cy = d[1] * visR;
    const cz = d[2] * visR;
    const axes = sunFacingAxes([cx, cy, cz]);
    const z = axes.z;
    const x = axes.x;
    const y = axes.y;
    const kind = p.pent ? 1 : 0;
    const base = vi / DYSON_VERT_FLOATS;
    const emit = (px, py, pz, u, v) => {
      vert[vi] = px - origin[0];
      vert[vi + 1] = py - origin[1];
      vert[vi + 2] = pz - origin[2];
      vert[vi + 3] = z[0];
      vert[vi + 4] = z[1];
      vert[vi + 5] = z[2];
      vert[vi + 6] = u;
      vert[vi + 7] = v;
      vert[vi + 8] = kind;
      vi += DYSON_VERT_FLOATS;
    };
    emit(cx, cy, cz, 0, 0);
    const rim = [];
    let maxR = 0;
    const t = s >= 1 ? 1 : s;
    for (const c of p.ring) {
      const tx = c[0] * visR;
      const ty = c[1] * visR;
      const tz = c[2] * visR;
      const wx = t === 1 ? tx : cx + t * (tx - cx);
      const wy = t === 1 ? ty : cy + t * (ty - cy);
      const wz = t === 1 ? tz : cz + t * (tz - cz);
      const dx = wx - cx;
      const dy = wy - cy;
      const dz = wz - cz;
      const u = dx * x[0] + dy * x[1] + dz * x[2];
      const v = dx * y[0] + dy * y[1] + dz * y[2];
      const r = Math.hypot(u, v);
      if (r > maxR) maxR = r;
      rim.push({ wx, wy, wz, u, v });
    }
    const inv = maxR > 1e-12 ? 1 / maxR : 1;
    for (const r of rim) emit(r.wx, r.wy, r.wz, r.u * inv, r.v * inv);
    for (let k = 0; k < n; k++) {
      idx[ii++] = base;
      idx[ii++] = base + 1 + k;
      idx[ii++] = base + 1 + ((k + 1) % n);
    }
  }
  return {
    panelCount: pentCount + hexCount,
    pentCount,
    hexCount,
    vertexCount: vi / DYSON_VERT_FLOATS,
    indexCount: ii,
  };
}

function copyRelays(src, preferL5) {
  return {
    L4: src.L4,
    L5: src.L5,
    L2: src.L2,
    orbit: src.orbit,
    mL3: src.mL3,
    mL4: src.mL4,
    mL5: src.mL5,
    vL3: src.vL3,
    vL4: src.vL4,
    vL5: src.vL5,
    preferL5,
  };
}

function closerToL5(from, vis) {
  if (!vis.L4 || !vis.L5) return false;
  const d4 = Math.hypot(from[0] - vis.L4[0], from[1] - vis.L4[1], from[2] - vis.L4[2]);
  const d5 = Math.hypot(from[0] - vis.L5[0], from[1] - vis.L5[1], from[2] - vis.L5[2]);
  return d5 < d4;
}

export const MAX_DYSON_BEAM_SEGS = MAX_DYSON * 8;
const DYSON_ROUTE_COMPUTE = 80;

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

export function routeDysonBeams(opts) {
  const {
    freq, visR, rAu, electricW,
    visPad, physPad, visRelays, physRelays,
    visPathOcc, visOccNoSun, beamOcc,
    frameId, cache,
  } = opts;
  const panels = goldbergPanels(freq);
  if (cache.freq !== freq) {
    cache.routes.clear();
    cache.freq = freq;
  }
  const n = panels.length;
  const per = n ? electricW / n : 0;
  let laserW = 0;
  let afterMirrorsW = 0;
  let receivedW = 0;
  let lostW = 0;
  let okN = 0;
  let computeLeft = DYSON_ROUTE_COMPUTE;
  const paths = [];
  const hopNotes = new Set();
  for (let i = 0; i < n; i++) {
    const dir = panels[i].dir;
    const visFrom = [dir[0] * visR, dir[1] * visR, dir[2] * visR];
    const physFrom = [dir[0] * rAu, dir[1] * rAu, dir[2] * rAu];
    const cached = cache.routes.get(i);
    const stale = !cached || ((frameId + i) & 7) === 0;
    let route = cached;
    if (stale && computeLeft > 0) {
      computeLeft--;
      const preferL5 = closerToL5(visFrom, visRelays);
      route = beamPath(
        physFrom,
        physPad,
        copyRelays(physRelays, preferL5),
        beamOcc,
        {
          from: visFrom,
          pad: visPad,
          relays: copyRelays(visRelays, preferL5),
          occ: visPathOcc,
        },
      );
      cache.routes.set(i, { ok: route.ok, relayIds: route.relayIds || [] });
    }
    if (!route) continue;
    if (route.ok) {
      okN++;
      const logicalHops = [visFrom];
      for (const id of route.relayIds) logicalHops.push(visRelays[id]);
      logicalHops.push(visPad);
      if (logicalHops.some((p) => !p)) {
        laserW += per * BEAM_TECH.laser;
        lostW += per;
        continue;
      }
      const visHops = bendAroundSpheres(logicalHops, visOccNoSun, "Moon");
      const extraMirrors = Math.max(0, visHops.length - logicalHops.length);
      const del = beamDeliveredW(per, route.relayIds.length + extraMirrors);
      laserW += del.laserW;
      afterMirrorsW += del.afterMirrorsW;
      receivedW += del.receivedW;
      lostW += del.lostW;
      paths.push({ visHops, logicalHops, relayIds: route.relayIds });
      hopNotes.add(route.relayIds.length
        ? route.relayIds.map((id) => RELAY_LABEL[id] || id).join(" → ")
        : "low orbit");
    } else {
      laserW += per * BEAM_TECH.laser;
      lostW += per;
    }
  }
  return {
    paths,
    laserW,
    afterMirrorsW,
    receivedW,
    lostW,
    okN,
    n,
    hopNotes,
  };
}
