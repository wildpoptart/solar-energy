import { computeOrbitElements } from "./ephemeris.js";

export const BODY_FLOATS = 24;
export const MAX_BODIES = 16;
export const ASTEROID_COUNT = 2600;
export const L_SUN = 3.826e26;
export const AU_KM = 149597870.7;
export const PLUTO_AU = 39.48;
export const YEAR = 8;
export const PHYS_CONE_RAYS = 48;
export const VIS_UNIFORM_RAYS = 900;
export const VIS_CONE_RAYS = 18;
export const VIS_BELT_RAYS = 70;
export const STAR_COUNT = 1800;

export const BELT = {
  nKm: 1.3e6,
  n100m: 2.0e7,
  sigmaKm2: 1.0e7,
  rAu: 2.7,
  albedo: 0.09,
  iMax: 15 * Math.PI / 180,
  visInner: 11.5,
  visOuter: 14.1,
};

BELT.areaKm2 = 4 * Math.PI * (BELT.rAu * AU_KM) ** 2;
BELT.skyCover = BELT.sigmaKm2 / BELT.areaKm2;
BELT.bandFrac = Math.sin(BELT.iMax);
BELT.inBandTau = BELT.skyCover / BELT.bandFrac;
BELT.interceptedW = L_SUN * BELT.skyCover;
BELT.absorbedW = BELT.interceptedW * (1 - BELT.albedo);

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

export const SATURN_INDEX = 7;
export const ENERGY_BODIES = BODIES.map((_, i) => i).filter((i) => i > 0);
export const MAX_VIS_RAYS = VIS_UNIFORM_RAYS + ENERGY_BODIES.length * VIS_CONE_RAYS + VIS_BELT_RAYS;

export function createAsteroids(n) {
  const list = [];
  for (let i = 0; i < n; i++) {
    const dist = BELT.visInner + Math.random() * (BELT.visOuter - BELT.visInner);
    list.push({
      dist,
      angle: Math.random() * Math.PI * 2,
      inc: (Math.random() + Math.random() - 1) * 0.16,
      radius: 0.01 + Math.random() ** 2.2 * 0.038,
      color: [
        0.42 + Math.random() * 0.22,
        0.38 + Math.random() * 0.14,
        0.32 + Math.random() * 0.1,
      ],
      period: 4.6 * (dist / 12.8) ** 1.5,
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

export function planetOrbitScales() {
  const planetOrbits = BODIES.filter((b) => b.parent === 0 && b.dist > 0).map((b) => b.dist);
  return [...planetOrbits, BELT.visInner, BELT.visOuter];
}
