import { computeOrbitElements } from "./ephemeris.js";

export const BODY_FLOATS = 24;
export const MAX_BODIES = 16;
export const MAIN_BELT_COUNT = 2200;
export const KUIPER_COUNT = 1600;
export const ROCK_COUNT = MAIN_BELT_COUNT + KUIPER_COUNT;
export const L_SUN = 3.826e26;
export const AU_KM = 149597870.7;
export const PLUTO_AU = 39.48;
export const YEAR = 8;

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
export const BELT = fillBeltStats({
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
export const KUIPER = fillBeltStats({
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

export const BODIES = [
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

export const VIS_PER_AU = BODIES.find((b) => b.name === "Earth").dist;
export const SATURN_INDEX = 7;
export const ENERGY_BODIES = BODIES.map((_, i) => i).filter((i) => i > 0);

export function createBeltRocks(n, belt, icy) {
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

export function writeInstance(data, i, model, color, emissive) {
  const o = i * BODY_FLOATS;
  data.set(model, o);
  data[o + 16] = color[0];
  data[o + 17] = color[1];
  data[o + 18] = color[2];
  data[o + 19] = 1;
  data[o + 20] = emissive;
}
