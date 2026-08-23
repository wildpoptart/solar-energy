import { formatSci } from "./format.js";

export const M_SUN = 1.98847e30;
export const AU_KM = 149597870.7;

export const PLANET_MASS_KG = {
  Mercury: 3.3011e23,
  Venus: 4.8675e24,
  Earth: 5.9722e24,
  Mars: 6.4171e23,
  Jupiter: 1.8982e27,
  Saturn: 5.6834e26,
  Uranus: 8.6810e25,
  Neptune: 1.02413e26,
  Pluto: 1.303e22,
};

const M_MOON = 7.346e22;
const EARTH_MOON_KM = 384400;

/** Routh: L4/L5 linearly stable for μ below 1/2 − √(23/108). */
export const MU_ROUTH = 0.5 - Math.sqrt(23 / 108);

export function formatDist(km) {
  const au = km / AU_KM;
  if (au >= 0.01) return `${au.toFixed(3)} AU (${formatSci(km, "km")})`;
  if (km >= 1e6) return `${formatSci(km, "km")} (${formatSci(au, "AU")})`;
  return `${km.toLocaleString(undefined, { maximumFractionDigits: 0 })} km`;
}

/**
 * Collinear CR3BP equilibria (Szebehely 1967; Murray & Dermott 1999).
 * Units: separation = 1, G(m1+m2) = 1, barycenter at 0.
 * m1 (primary) at x = −μ, m2 (secondary) at x = 1−μ.
 * Stations of the effective potential: x − (1−μ)(x+μ)/r1³ − μ(x−1+μ)/r2³ = 0.
 */
function collinearX(mu, x0) {
  let x = x0;
  for (let i = 0; i < 25; i++) {
    const d1 = x + mu;
    const d2 = x - 1 + mu;
    const r1 = Math.abs(d1);
    const r2 = Math.abs(d2);
    if (r1 < 1e-18 || r2 < 1e-18) break;
    const f = x - (1 - mu) * d1 / (r1 * r1 * r1) - mu * d2 / (r2 * r2 * r2);
    const df = 1 + 2 * (1 - mu) / (r1 * r1 * r1) + 2 * mu / (r2 * r2 * r2);
    const dx = f / df;
    x -= dx;
    if (Math.abs(dx) < 1e-15) break;
  }
  return x;
}

function restrictedLagrange(m1, m2, aKm) {
  const mu = m2 / (m1 + m2);
  const alpha = Math.cbrt(mu / 3);
  const x1 = collinearX(mu, 1 - mu - alpha);
  const x2 = collinearX(mu, 1 - mu + alpha);
  const x3 = collinearX(mu, -1 - (5 * mu) / 12);
  const xSun = -mu;
  const xPlanet = 1 - mu;
  const hillKm = aKm * alpha;
  // Tadpole Δa ≤ √(8μ/3) a  (Murray & Dermott 1999; Zhou 2019 A&A 624 A16).
  const tadpoleRadialKm = aKm * Math.sqrt((8 * mu) / 3);
  // Linearized L4 motion is elongated along-track (~3:1); clamp the banana length.
  const tadpoleHalfAng = Math.min(0.65, 3 * (tadpoleRadialKm / aKm));
  return {
    mu,
    aKm,
    hillKm,
    l1: Math.abs(x1 - xPlanet) * aKm,
    l2: Math.abs(x2 - xPlanet) * aKm,
    l3: Math.abs(x3 - xPlanet) * aKm,
    rSun1: Math.abs(x1 - xSun),
    rSun2: Math.abs(x2 - xSun),
    rSun3: Math.abs(x3 - xSun),
    l45: aKm,
    tadpoleRadialKm,
    tadpoleHalfAng,
    stableTriangles: mu < MU_ROUTH,
  };
}

/** Sun–planet circular restricted three-body Lagrange points. */
export function sunPlanetLagrange(massKg, aAu) {
  const aKm = aAu * AU_KM;
  return { ...restrictedLagrange(M_SUN, massKg, aKm), aAu };
}

export function earthMoonLagrange() {
  return restrictedLagrange(PLANET_MASS_KG.Earth, M_MOON, EARTH_MOON_KM);
}

export function collectorRadiusKm(L, id, maxCircle = false) {
  if (id === "L1") return L.l1;
  if (id === "L2") return L.l2;
  if (id === "L3") return L.hillKm;
  if (maxCircle) return Math.max(L.aKm * L.tadpoleHalfAng, L.tadpoleRadialKm);
  return L.tadpoleRadialKm;
}

/** Face-on collecting area filling the Lagrange region (km²). */
export function collectorAreaKm2(L, id, maxCircle = false) {
  if (maxCircle || id === "L1" || id === "L2" || id === "L3") {
    const r = collectorRadiusKm(L, id, maxCircle);
    return Math.PI * r * r;
  }
  return 4 * L.tadpoleHalfAng * L.aKm * L.tadpoleRadialKm;
}

/** Heliocentric distance of the point in AU (Sun–planet frame). */
export function collectorRSunAu(L, id) {
  const aAu = L.aAu != null ? L.aAu : L.aKm / AU_KM;
  if (id === "L1") return L.rSun1 * aAu;
  if (id === "L2") return L.rSun2 * aAu;
  if (id === "L3") return L.rSun3 * aAu;
  return aAu;
}

export function incidentPowerW(areaKm2, rAu, luminosity) {
  if (!(areaKm2 > 0) || !(rAu > 0)) return 0;
  const areaAu2 = areaKm2 / (AU_KM * AU_KM);
  return luminosity * areaAu2 / (4 * Math.PI * rAu * rAu);
}

/** Geometric umbra length behind a sphere of radius planetRKm at sun-distance aKm. */
export function umbraLengthKm(aKm, planetRKm, sunRKm = R_SUN_KM) {
  if (!(aKm > 0) || !(planetRKm > 0) || !(sunRKm > planetRKm)) return Infinity;
  return planetRKm * aKm / (sunRKm - planetRKm);
}

/**
 * Sunlight at the collinear Sun–planet L2 equilibrium (not a halo).
 * Inner planets: L2 sits past the umbra, so a ring of photosphere remains.
 * Mars and outward: the point is inside the umbra (0%).
 */
export function l2PointSunlit(L, planetRKm) {
  const aAu = L.aAu != null ? L.aAu : L.aKm / AU_KM;
  const l2Au = collectorRSunAu(L, "L2");
  const visible = solarVisibleAt([l2Au, 0, 0], [{ pos: [aAu, 0, 0], rKm: planetRKm }]);
  const umbraKm = umbraLengthKm(L.aKm, planetRKm);
  return {
    visible,
    umbraKm,
    l2Km: L.l2,
    inUmbra: visible <= 1e-6,
  };
}

export const R_SUN_KM = 696000;
const ARRAY_ECLIPSE_SAMPLES = 21;

function clampUnit(x) {
  return Math.min(1, Math.max(-1, x));
}

/** Intersection area of two circles of radii r1, r2 separated by d. */
export function circleOverlapArea(r1, r2, d) {
  if (!(r1 > 0) || !(r2 > 0) || d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2;
  const r1s = r1 * r1;
  const r2s = r2 * r2;
  const a = Math.acos(clampUnit((d * d + r1s - r2s) / (2 * d * r1)));
  const b = Math.acos(clampUnit((d * d + r2s - r1s) / (2 * d * r2)));
  const k = Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
  return r1s * a + r2s * b - 0.5 * k;
}

function collectorLocal(i, n, tadpole) {
  const u1 = (i + 0.5) / n;
  const u2 = (i * 0.7548776662466927) % 1;
  if (tadpole) {
    const lx = u1 * 2 - 1;
    const w = Math.sin(((lx + 1) / 2) * Math.PI);
    return { lx, ly: (u2 * 2 - 1) * w };
  }
  const r = Math.sqrt(u1);
  const phi = u2 * Math.PI * 2;
  return { lx: r * Math.cos(phi), ly: r * Math.sin(phi) };
}

/** Fraction of the solar disc visible at heliocentric point pAu. Occluders: { pos:[x,y,z] AU, rKm }. */
export function solarVisibleAt(pAu, occluders, sunRKm = R_SUN_KM) {
  const dSun = Math.hypot(pAu[0], pAu[1], pAu[2]);
  const sunRAu = sunRKm / AU_KM;
  if (!(dSun > sunRAu)) return 0;
  const thetaSun = Math.asin(Math.min(1, sunRAu / dSun));
  let visible = 1;
  for (const o of occluders) {
    const dx = o.pos[0] - pAu[0];
    const dy = o.pos[1] - pAu[1];
    const dz = o.pos[2] - pAu[2];
    const dBody = Math.hypot(dx, dy, dz);
    const rAu = o.rKm / AU_KM;
    if (!(dBody > 0)) continue;
    if (dBody <= rAu) return 0;
    const cosG = -(pAu[0] * dx + pAu[1] * dy + pAu[2] * dz) / (dSun * dBody);
    if (cosG <= 0) continue;
    const thetaBody = Math.asin(Math.min(1, rAu / dBody));
    const gamma = Math.acos(clampUnit(cosG));
    if (gamma >= thetaSun + thetaBody) continue;
    const blocked = circleOverlapArea(thetaSun, thetaBody, gamma) / (Math.PI * thetaSun * thetaSun);
    visible = Math.min(visible, Math.max(0, 1 - blocked));
    if (visible <= 0) return 0;
  }
  return visible;
}

/** Area-averaged sunlight on a Sun-facing collector. axAu/ayAu are in-plane half-extents. */
export function arraySunlitFraction(centerAu, axAu, ayAu, tadpole, occluders, sunRKm = R_SUN_KM) {
  let sum = 0;
  for (let i = 0; i < ARRAY_ECLIPSE_SAMPLES; i++) {
    const { lx, ly } = collectorLocal(i, ARRAY_ECLIPSE_SAMPLES, tadpole);
    sum += solarVisibleAt([
      centerAu[0] + axAu[0] * lx + ayAu[0] * ly,
      centerAu[1] + axAu[1] * lx + ayAu[1] * ly,
      centerAu[2] + axAu[2] * lx + ayAu[2] * ly,
    ], occluders, sunRKm);
  }
  return sum / ARRAY_ECLIPSE_SAMPLES;
}

export function arrayKey(planet, system, id) {
  return `${planet}|${system}|${id}`;
}

export function parseArrayKey(key) {
  const [planet, system, id] = key.split("|");
  return { planet, system, id };
}

/** 2020s space PV: ~32% cells, ~$250/m² blankets, ~1.5 kg/m², ~$1,500/kg launch. */
export const ARRAY_TECH = {
  efficiency: 0.32,
  hardwareUsdPerM2: 250,
  massKgPerM2: 1.5,
  launchUsdPerKg: 1500,
  hoursPerYear: 365.25 * 24,
};

/** Global electricity, 2024. Ember GER 2025 demand; Worldometer generation vs end-use. */
export const EARTH_ENERGY = {
  year: 2024,
  useTWh: 28534,
  genTWh: 30664,
};

export function arrayEconomics(areaKm2, incidentW) {
  const areaM2 = areaKm2 * 1e6;
  const electricW = incidentW * ARRAY_TECH.efficiency;
  return {
    electricW,
    energyWhYear: electricW * ARRAY_TECH.hoursPerYear,
    hardwareUsd: areaM2 * ARRAY_TECH.hardwareUsdPerM2,
    launchUsd: areaM2 * ARRAY_TECH.massKgPerM2 * ARRAY_TECH.launchUsdPerKg,
    totalUsd: areaM2 * (ARRAY_TECH.hardwareUsdPerM2 + ARRAY_TECH.massKgPerM2 * ARRAY_TECH.launchUsdPerKg),
  };
}

/** DC→laser, mirror reflectivity, far-side receiver. No thermal model. */
export const BEAM_TECH = {
  laser: 0.55,
  mirror: 0.98,
  receiver: 0.50,
};

function raySphereT(origin, dir, center, r) {
  const ox = origin[0] - center[0];
  const oy = origin[1] - center[1];
  const oz = origin[2] - center[2];
  const b = ox * dir[0] + oy * dir[1] + oz * dir[2];
  const c = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  const t0 = -b - s;
  const t1 = -b + s;
  if (t0 > 1e-8) return t0;
  if (t1 > 1e-8) return t1;
  return Infinity;
}

function rayDiscT(origin, dir, disc) {
  const { pos, n, ax, ay, rx, ry } = disc;
  if (!(rx > 0) || !(ry > 0)) return Infinity;
  const denom = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2];
  if (Math.abs(denom) < 1e-14) return Infinity;
  const t = (
    (pos[0] - origin[0]) * n[0] +
    (pos[1] - origin[1]) * n[1] +
    (pos[2] - origin[2]) * n[2]
  ) / denom;
  if (t < 1e-8) return Infinity;
  const hx = origin[0] + dir[0] * t - pos[0];
  const hy = origin[1] + dir[1] * t - pos[1];
  const hz = origin[2] + dir[2] * t - pos[2];
  const u = hx * ax[0] + hy * ax[1] + hz * ax[2];
  const v = hx * ay[0] + hy * ay[1] + hz * ay[2];
  if ((u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1) return t;
  return Infinity;
}

/**
 * Straight segment a→b is clear of occluder spheres and discs. Same units
 * for pos and r. Disc `ports` are boom tips: a hop that starts or ends on a
 * port may dock there without counting as punching through the collector.
 * If `surfaceId` is set, a hit on that body near the destination (landing on
 * the far-side pad) is allowed; a hit earlier still blocks (no tunneling).
 */
export function segmentClear(a, b, occluders, surfaceId = null, skipId = null) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 0)) return false;
  const dir = [dx / len, dy / len, dz / len];
  const maxT = len * 0.999;
  const portEps2 = 1e-8;
  for (const o of occluders) {
    if (o.skip || (skipId && o.id === skipId)) continue;
    if (o.ports) {
      let dock = false;
      for (const p of o.ports) {
        const ax = a[0] - p[0], ay = a[1] - p[1], az = a[2] - p[2];
        if (ax * ax + ay * ay + az * az < portEps2) {
          dock = true;
          break;
        }
        const bx = b[0] - p[0], by = b[1] - p[1], bz = b[2] - p[2];
        if (bx * bx + by * by + bz * bz < portEps2) {
          dock = true;
          break;
        }
      }
      if (dock) continue;
    }
    if (o.type === "disc") {
      const px = a[0] - o.pos[0], py = a[1] - o.pos[1], pz = a[2] - o.pos[2];
      const tCl = Math.min(len, Math.max(0, -(px * dir[0] + py * dir[1] + pz * dir[2])));
      const qx = px + dir[0] * tCl, qy = py + dir[1] * tCl, qz = pz + dir[2] * tCl;
      const rr = o.rx * o.rx + o.ry * o.ry;
      if (qx * qx + qy * qy + qz * qz > rr) continue;
    }
    const t = o.type === "disc"
      ? rayDiscT(a, dir, o)
      : raySphereT(a, dir, o.pos, o.r);
    if (!(t < maxT)) continue;
    if (surfaceId && o.id === surfaceId && t >= len * 0.95) continue;
    return false;
  }
  return true;
}

function pathClear(points, occluders, surfaceId, skipId = null) {
  for (let i = 0; i < points.length - 1; i++) {
    const last = i === points.length - 2;
    if (!segmentClear(points[i], points[i + 1], occluders, last ? surfaceId : null, skipId)) return false;
  }
  return true;
}

function firstSphereHit(a, b, occluders, surfaceId) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 0)) return null;
  const dir = [dx / len, dy / len, dz / len];
  const maxT = len * 0.999;
  let best = null;
  for (const o of occluders) {
    if (o.skip || o.type === "disc") continue;
    const t = raySphereT(a, dir, o.pos, o.r);
    if (!(t < maxT)) continue;
    if (surfaceId && o.id === surfaceId && t >= len * 0.95) continue;
    if (!best || t < best.t) best = { o, t, dir, len };
  }
  return best;
}

function grazeWaypoint(a, b, hit) {
  const { o, dir } = hit;
  const cx = o.pos[0], cy = o.pos[1], cz = o.pos[2];
  const acx = cx - a[0], acy = cy - a[1], acz = cz - a[2];
  const tClose = Math.min(hit.len, Math.max(0, acx * dir[0] + acy * dir[1] + acz * dir[2]));
  let ox = a[0] + dir[0] * tClose - cx;
  let oy = a[1] + dir[1] * tClose - cy;
  let oz = a[2] + dir[2] * tClose - cz;
  if (Math.hypot(ox, oy, oz) < o.r * 0.05) {
    ox = dir[1] * 0 - dir[2] * 1;
    oy = dir[2] * 0 - dir[0] * 0;
    oz = dir[0] * 1 - dir[1] * 0;
    if (Math.hypot(ox, oy, oz) < 1e-12) {
      ox = 1;
      oy = 0;
      oz = 0;
    }
  }
  const n = Math.hypot(ox, oy, oz) || 1;
  const R = o.r * 1.18;
  return [cx + ox / n * R, cy + oy / n * R, cz + oz / n * R];
}

/** Insert graze waypoints so a polyline misses occluder spheres (Sun, planets). */
export function bendAroundSpheres(points, occluders, surfaceId = null, depth = 0) {
  if (points.length < 2) return points;
  const out = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = out[out.length - 1];
    const b = points[i + 1];
    const last = i === points.length - 2;
    const sid = last ? surfaceId : null;
    if (segmentClear(a, b, occluders, sid) || depth > 5) {
      out.push(b);
      continue;
    }
    const hit = firstSphereHit(a, b, occluders, sid);
    if (!hit) {
      out.push(b);
      continue;
    }
    const wp = grazeWaypoint(a, b, hit);
    const bent = bendAroundSpheres([a, wp, b], occluders, sid, depth + 1);
    for (let k = 1; k < bent.length; k++) out.push(bent[k]);
  }
  return out;
}

function searchBeamPath(from, pad, relays, occluders, vis, budget) {
  const skipId = vis && vis.skipId ? vis.skipId : null;
  const hardOcc = [];
  for (const o of occluders) {
    if (o.id === "Sun" || o.type === "disc") hardOcc.push(o);
  }
  const visHard = [];
  if (vis && vis.occ) {
    for (const o of vis.occ) {
      if (o.id === "Sun" || o.type === "disc") visHard.push(o);
    }
  }
  const near = (p, eps = 1e-7) => {
    if (!p) return false;
    return Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]) < eps;
  };
  const nearPts = (a, b, eps = 1e-7) => {
    if (!a || !b) return false;
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < eps;
  };
  const L4 = near(relays.L4) ? null : relays.L4;
  const L5 = near(relays.L5) ? null : relays.L5;
  const L2 = near(relays.L2) ? null : relays.L2;
  const orbit = near(relays.orbit) ? null : relays.orbit;
  const toPad = orbit
    ? (hops, ids) => ({ hops: hops.concat([orbit, pad]), relayIds: ids.concat(["orbit"]) })
    : (hops, ids) => ({ hops: hops.concat([pad]), relayIds: ids });
  const localOrbit = orbit && Math.hypot(
    from[0] - orbit[0],
    from[1] - orbit[1],
    from[2] - orbit[2],
  ) < 0.05;
  const viaL4 = L4 && L2 ? toPad([from, L4, L2], ["L4", "L2"]) : null;
  const viaL5 = L5 && L2 ? toPad([from, L5, L2], ["L5", "L2"]) : null;
  const viaL2 = L2 ? toPad([from, L2], ["L2"]) : null;
  const viaOrbit = localOrbit ? toPad([from], []) : null;
  const preferL5 = !!relays.preferL5;
  const detourIds = preferL5
    ? ["vL5", "vL4", "mL5", "mL4", "vL3", "mL3"]
    : ["vL4", "vL5", "mL4", "mL5", "vL3", "mL3"];
  const visHop = (c, i) => {
    if (!vis) return null;
    if (i === 0) return vis.from;
    if (i === c.hops.length - 1) return vis.pad;
    return vis.relays[c.relayIds[i - 1]] || null;
  };
  const firstBlockedSeg = (c) => {
    const last = c.hops.length - 2;
    for (let i = 0; i < last; i++) {
      if (hardOcc.length && !segmentClear(c.hops[i], c.hops[i + 1], hardOcc, null, skipId)) return i;
      if (visHard.length) {
        const a = visHop(c, i);
        const b = visHop(c, i + 1);
        if (a && b && !segmentClear(a, b, visHard, null, skipId)) return i;
      }
    }
    return -1;
  };
  const visPts = (c) => {
    if (!vis) return null;
    const pts = [vis.from];
    for (const id of c.relayIds) {
      const p = vis.relays[id];
      if (!p) return null;
      pts.push(p);
    }
    pts.push(vis.pad);
    return pts;
  };
  const visClear = (c) => {
    if (!vis) return true;
    const vp = visPts(c);
    return !!(vp && pathClear(vp, vis.occ, "Moon", skipId));
  };
  const visHardClear = (c) => {
    if (!visHard.length) return true;
    const vp = visPts(c);
    return !!(vp && pathClear(vp, visHard, "Moon", skipId));
  };
  const enqueueDetours = (cur, depth, queue, seen) => {
    if (depth >= 2) return;
    const seg = firstBlockedSeg(cur);
    if (seg < 0) return;
    for (const id of detourIds) {
      if (cur.relayIds.includes(id)) continue;
      const p = relays[id];
      if (!p || near(p)) continue;
      if (nearPts(p, cur.hops[seg]) || nearPts(p, cur.hops[seg + 1])) continue;
      if (vis && !vis.relays[id]) continue;
      const key = `${cur.relayIds.slice(0, seg).join(",")},${id},${cur.relayIds.slice(seg).join(",")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const hops = cur.hops.slice();
      hops.splice(seg + 1, 0, p);
      const relayIds = cur.relayIds.slice();
      relayIds.splice(seg, 0, id);
      queue.push({ hops, relayIds, depth: depth + 1 });
    }
  };
  const base = preferL5 ? [viaL5, viaL4, viaL2, viaOrbit] : [viaL4, viaL5, viaL2, viaOrbit];
  const queue = [];
  const seen = new Set();
  for (const c of base) {
    if (!c) continue;
    seen.add(c.relayIds.join(","));
    queue.push({ hops: c.hops, relayIds: c.relayIds, depth: 0 });
  }
  let fallback = null;
  let checked = 0;
  while (queue.length && checked < budget) {
    const cur = queue.shift();
    checked++;
    if (pathClear(cur.hops, occluders, "Moon", skipId)) {
      if (visClear(cur)) return { hops: cur.hops, relayIds: cur.relayIds, ok: true };
      if (!fallback && visHardClear(cur)) fallback = cur;
    }
    enqueueDetours(cur, cur.depth, queue, seen);
  }
  if (fallback) return { hops: fallback.hops, relayIds: fallback.relayIds, ok: true };
  return { hops: [from, pad], relayIds: [], ok: false };
}

/**
 * First clear route from `from` to lunar far-side `pad`.
 * relays: { L4, L5, L2, orbit, mL3, mL4, mL5, vL3, vL4, vL5 }.
 * Mercury/Venus L4/L5 are Routh-stable sun-orbit stations; L3 is a parked
 * far-side stand-in. Extra hops are inserted on segments that hit the Sun
 * or another collector disc.
 *
 * Prefer a path that does not punch through other collectors. If every
 * zone is filled (All Lagrange), that wall has no gap — retry with only
 * the Sun and planets so beams still draw, even if they cross other arrays.
 */
export function beamPath(from, pad, relays, occluders, vis = null) {
  let discN = 0;
  for (const o of occluders) if (o.type === "disc") discN++;
  const hardBudget = discN > 16 ? 4 : 28;
  const hard = searchBeamPath(from, pad, relays, occluders, vis, hardBudget);
  if (hard.ok || discN === 0) return hard;
  const softOcc = occluders.filter((o) => o.type !== "disc");
  const visSoft = vis
    ? { ...vis, occ: (vis.occ || []).filter((o) => o.type !== "disc") }
    : null;
  return searchBeamPath(from, pad, relays, softOcc, visSoft, 28);
}

export function beamDeliveredW(electricW, mirrorHops) {
  const laserW = electricW * BEAM_TECH.laser;
  const afterMirrorsW = laserW * BEAM_TECH.mirror ** mirrorHops;
  const receivedW = afterMirrorsW * BEAM_TECH.receiver;
  return {
    laserW,
    afterMirrorsW,
    receivedW,
    lostW: Math.max(0, electricW - receivedW),
  };
}
