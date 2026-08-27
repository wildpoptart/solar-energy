import { sunFacingAxes, cross, normalize } from "./math.js";
import { L_SUN, AU_KM, writeInstance } from "./scene.js";
import { arrayEconomics, BEAM_TECH, beamDeliveredW, beamPath, bendAroundSpheres } from "./lagrange.js";

export const MAX_HALO_RINGS = 8;
export const HALO_SEGMENTS = 64;
export const HALO_EMITTERS = 8;
export const MAX_HALO = MAX_HALO_RINGS * HALO_SEGMENTS;
export const MAX_HALO_BEAM_SEGS = MAX_HALO_RINGS * HALO_EMITTERS * 8;
const HALO_ROUTE_COMPUTE = 64;

export function haloRadiiAu(n, innerAu, outerAu) {
  const a = Math.min(innerAu, outerAu);
  const b = Math.max(innerAu, outerAu);
  const count = Math.max(0, Math.min(MAX_HALO_RINGS, n | 0));
  if (count <= 0) return [];
  if (count === 1) return [(a + b) / 2];
  const out = [];
  for (let i = 0; i < count; i++) out.push(a + (b - a) * i / (count - 1));
  return out;
}

export function visRadiusForAu(rAu, innerBody, outerBody, visOrbitRadius) {
  const a0 = innerBody.physDistAu;
  const a1 = outerBody.physDistAu;
  const v0 = visOrbitRadius(innerBody);
  const v1 = visOrbitRadius(outerBody);
  if (Math.abs(a1 - a0) < 1e-9) return (v0 + v1) / 2;
  return v0 + (v1 - v0) * (rAu - a0) / (a1 - a0);
}

export function haloThicknessMaxKm(radiiAu) {
  if (!radiiAu.length) return 1;
  const r0 = radiiAu[0] * AU_KM;
  let maxKm = 0.5 * r0;
  if (radiiAu.length > 1) {
    const sp = Math.abs(radiiAu[1] - radiiAu[0]) * AU_KM;
    if (sp > 0) maxKm = Math.min(maxKm, 0.9 * sp);
  }
  return maxKm;
}

export function haloBudget(n, innerAu, outerAu, thickPct) {
  const radiiAu = haloRadiiAu(n, innerAu, outerAu);
  if (!radiiAu.length) {
    return {
      n: 0,
      radiiAu,
      thicknessKm: 0,
      frac: 0,
      areaKm2: 0,
      incidentW: 0,
      electricW: 0,
      energyWhYear: 0,
      totalUsd: 0,
    };
  }
  const maxKm = haloThicknessMaxKm(radiiAu);
  const T = Math.max(maxKm * 0.004, (Math.min(100, Math.max(0, thickPct)) / 100) * maxKm);
  const R0 = radiiAu[0] * AU_KM;
  const delta = Math.min(0.49, (T / 2) / R0);
  const frac = Math.min(1, Math.sin(delta));
  let areaKm2 = 0;
  for (const r of radiiAu) areaKm2 += 2 * Math.PI * r * AU_KM * T;
  const incidentW = frac * L_SUN;
  return {
    n: radiiAu.length,
    radiiAu,
    thicknessKm: T,
    frac,
    areaKm2,
    incidentW,
    ...arrayEconomics(areaKm2, incidentW),
  };
}

export function buildHaloRings(n, innerBody, outerBody, thickPct, visOrbitRadius) {
  const budget = haloBudget(n, innerBody.physDistAu, outerBody.physDistAu, thickPct);
  const rings = budget.radiiAu.map((rAu) => ({
    rAu,
    visR: visRadiusForAu(rAu, innerBody, outerBody, visOrbitRadius),
    visHalf: 0,
  }));
  let visPerKm = 0;
  for (const ring of rings) {
    if (!(ring.rAu > 0)) continue;
    const s = ring.visR / (ring.rAu * AU_KM);
    if (!visPerKm || s < visPerKm) visPerKm = s;
  }
  let visHalf = (budget.thicknessKm / 2) * visPerKm;
  if (rings.length > 1) {
    const gap = Math.abs(rings[1].visR - rings[0].visR);
    if (gap > 0) visHalf = Math.min(visHalf, 0.45 * gap);
  }
  for (const ring of rings) ring.visHalf = visHalf;
  return { budget, rings };
}

function rotateAround(v, axis, ang) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const ax = axis[0], ay = axis[1], az = axis[2];
  const d = ax * v[0] + ay * v[1] + az * v[2];
  return [
    v[0] * c + (ay * v[2] - az * v[1]) * s + ax * d * (1 - c),
    v[1] * c + (az * v[0] - ax * v[2]) * s + ay * d * (1 - c),
    v[2] * c + (ax * v[1] - ay * v[0]) * s + az * d * (1 - c),
  ];
}

/** Nested gimbal frame. Outer rings drive inner ones; each hoop tilts about a diameter. */
export function haloGimbalAxes(ri, spin, nRings = ri + 1) {
  let x = [1, 0, 0];
  let y = [0, 1, 0];
  let z = [0, 0, 1];
  const rot = (axis, ang) => {
    const a = [axis[0], axis[1], axis[2]];
    x = rotateAround(x, a, ang);
    y = rotateAround(y, a, ang);
    z = rotateAround(z, a, ang);
  };
  const n = Math.max(ri + 1, nRings | 0);
  for (let i = n - 1; i >= ri; i--) {
    const ang = (i % 2 === 0 ? 1 : -1) * spin;
    const mode = i % 3;
    if (mode === 0) rot(x, ang);
    else if (mode === 1) rot(y, ang);
    else rot(x, ang);
  }
  const mode = ri % 3;
  if (mode === 0) return { u: x, v: z, n: y };
  if (mode === 1) return { u: y, v: z, n: x };
  return { u: x, v: y, n: z };
}

export function haloRingPoint(ri, angle, spin, radius, nRings) {
  const { u, v } = haloGimbalAxes(ri, spin, nRings);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [
    (c * u[0] + s * v[0]) * radius,
    (c * u[1] + s * v[1]) * radius,
    (c * u[2] + s * v[2]) * radius,
  ];
}

export function fillHaloInstances(data, rings, nSeg, spin, origin) {
  const segs = Math.max(8, nSeg | 0);
  const nRings = rings.length;
  let i = 0;
  for (let ri = 0; ri < nRings; ri++) {
    const ring = rings[ri];
    const { u, v } = haloGimbalAxes(ri, spin, nRings);
    const sx = 2 * ring.visR * Math.tan(Math.PI / segs);
    const sy = 2 * Math.max(ring.visHalf, 1e-6);
    for (let k = 0; k < segs; k++) {
      const th = k / segs * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const pos = [
        (c * u[0] + s * v[0]) * ring.visR,
        (c * u[1] + s * v[1]) * ring.visR,
        (c * u[2] + s * v[2]) * ring.visR,
      ];
      const tangent = normalize([
        -s * u[0] + c * v[0],
        -s * u[1] + c * v[1],
        -s * u[2] + c * v[2],
      ]);
      const z = sunFacingAxes(pos).z;
      const zdot = tangent[0] * z[0] + tangent[1] * z[1] + tangent[2] * z[2];
      const x = normalize([
        tangent[0] - z[0] * zdot,
        tangent[1] - z[1] * zdot,
        tangent[2] - z[2] * zdot,
      ]);
      const y = cross(z, x);
      const model = new Float32Array([
        x[0] * sx, x[1] * sx, x[2] * sx, 0,
        y[0] * sy, y[1] * sy, y[2] * sy, 0,
        z[0], z[1], z[2], 0,
        pos[0] - origin[0], pos[1] - origin[1], pos[2] - origin[2], 1,
      ]);
      writeInstance(data, i++, model, [0.18, 0.16, 0.32], 0);
    }
  }
  return i;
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

export function routeHaloBeams(opts) {
  const {
    rings, electricW, spin,
    visPad, physPad, visRelays, physRelays,
    visPathOcc, visOccNoSun, beamOcc,
    frameId, cache,
  } = opts;
  const nRings = rings.length;
  const sig = `${nRings}:${rings.map((r) => r.rAu.toFixed(4)).join(",")}:${Math.round(spin * 32)}`;
  if (cache.sig !== sig) {
    cache.routes.clear();
    cache.sig = sig;
  }
  const nEmit = nRings * HALO_EMITTERS;
  const per = nEmit ? electricW / nEmit : 0;
  let laserW = 0;
  let afterMirrorsW = 0;
  let receivedW = 0;
  let lostW = 0;
  let okN = 0;
  let computeLeft = HALO_ROUTE_COMPUTE;
  const paths = [];
  const hopNotes = new Set();
  for (let ri = 0; ri < nRings; ri++) {
    const ring = rings[ri];
    const { u, v } = haloGimbalAxes(ri, spin, nRings);
    for (let e = 0; e < HALO_EMITTERS; e++) {
      const id = ri * HALO_EMITTERS + e;
      const a = e / HALO_EMITTERS * Math.PI * 2;
      const visFrom = [
        (Math.cos(a) * u[0] + Math.sin(a) * v[0]) * ring.visR,
        (Math.cos(a) * u[1] + Math.sin(a) * v[1]) * ring.visR,
        (Math.cos(a) * u[2] + Math.sin(a) * v[2]) * ring.visR,
      ];
      const physFrom = [
        (Math.cos(a) * u[0] + Math.sin(a) * v[0]) * ring.rAu,
        (Math.cos(a) * u[1] + Math.sin(a) * v[1]) * ring.rAu,
        (Math.cos(a) * u[2] + Math.sin(a) * v[2]) * ring.rAu,
      ];
      const cached = cache.routes.get(id);
      const stale = !cached || ((frameId + id) & 7) === 0;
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
        cache.routes.set(id, { ok: route.ok, relayIds: route.relayIds || [] });
      }
      if (!route) continue;
      if (route.ok) {
        okN++;
        const logicalHops = [visFrom];
        for (const hid of route.relayIds) logicalHops.push(visRelays[hid]);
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
          ? route.relayIds.map((hid) => RELAY_LABEL[hid] || hid).join(" → ")
          : "low orbit");
      } else {
        laserW += per * BEAM_TECH.laser;
        lostW += per;
      }
    }
  }
  return {
    paths,
    laserW,
    afterMirrorsW,
    receivedW,
    lostW,
    okN,
    n: nEmit,
    hopNotes,
  };
}
