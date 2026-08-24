import { BODIES, L_SUN } from "./scene.js";
import {
  PLANET_MASS_KG, sunPlanetLagrange, earthMoonLagrange,
  arrayKey, parseArrayKey, collectorRadiusKm, collectorRSunAu,
  incidentPowerW, ARRAY_TECH,
} from "./lagrange.js";
import { YARD_KM, ARRAY_SIZE_STEP_YD, ARRAY_SIZE_SLIDER_MAX } from "./format.js";

export const LAGRANGE_BODIES = BODIES.filter((b) => b.parent === 0 && b.dist > 0 && PLANET_MASS_KG[b.name]);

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

export function maxCircleDiameterYards(L, id) {
  const yd = (2 * collectorRadiusKm(L, id, true)) / YARD_KM;
  return Math.max(ARRAY_SIZE_STEP_YD, Math.floor(yd / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD);
}

export function diameterYardsForElectricTWh(key, twh) {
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

function bodyArrayKeys(bodies, ids) {
  const keys = [];
  for (const b of bodies) {
    for (const id of ids) keys.push(arrayKey(b.name, "helio", id));
  }
  return keys;
}

function allArrayKeys(ids) {
  const keys = bodyArrayKeys(LAGRANGE_BODIES, ids);
  for (const id of ids) keys.push(arrayKey("Earth", "em", id));
  return keys;
}

const L_IDS = ["L1", "L2", "L3", "L4", "L5"];
const INNER_BODIES = LAGRANGE_BODIES.filter((b) => b.physDistAu < 2);
const OUTER_BODIES = LAGRANGE_BODIES.filter((b) => b.physDistAu > 2);

export const SCENARIOS = {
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
  "inner-lagrange": {
    label: "All inner planets",
    keys: [...bodyArrayKeys(INNER_BODIES, L_IDS), ...L_IDS.map((id) => arrayKey("Earth", "em", id))],
    planet: "Earth",
    focusId: "L1",
    system: "helio",
    fillMax: true,
    note: "Collectors at every Sun–planet L1–L5 for Mercury through Mars, plus Earth–Moon L1–L5, filling each zone.",
  },
  "outer-lagrange": {
    label: "All outer planets",
    keys: bodyArrayKeys(OUTER_BODIES, L_IDS),
    planet: "Jupiter",
    focusId: "L1",
    system: "helio",
    fillMax: true,
    note: "Collectors at every Sun–planet L1–L5 for Jupiter through Pluto, filling each zone.",
  },
  "2x-earth-mercury-l1": {
    label: "2× Earth electricity — Mercury L1",
    keys: [arrayKey("Mercury", "helio", "L1")],
    planet: "Mercury",
    focusId: "L1",
    system: "helio",
    circleMax: true,
    earthUseMult: 2,
    realSize: true,
    note: "Mercury L1 largest circle sized for 2× Earth’s 2024 electricity use. Real size is on so L1 sits outside Mercury. Heat not modeled.",
  },
};

export function enabledMaxCircleYards(arrays) {
  let maxYd = ARRAY_SIZE_STEP_YD;
  let any = false;
  for (const key of arrays) {
    const spec = arraySpecForKey(key);
    if (!spec) continue;
    any = true;
    maxYd = Math.max(maxYd, maxCircleDiameterYards(spec.L, spec.id));
  }
  return any ? maxYd : ARRAY_SIZE_STEP_YD;
}

export function yardsToSliderPos(yd, minYd, maxYd) {
  if (!(maxYd > minYd)) return ARRAY_SIZE_SLIDER_MAX;
  const t = Math.log(yd / minYd) / Math.log(maxYd / minYd);
  return Math.round(Math.min(1, Math.max(0, t)) * ARRAY_SIZE_SLIDER_MAX);
}

export function sliderPosToYards(pos, minYd, maxYd) {
  if (!(maxYd > minYd)) return maxYd;
  const yd = minYd * (maxYd / minYd) ** (pos / ARRAY_SIZE_SLIDER_MAX);
  return Math.min(maxYd, Math.max(minYd, Math.round(yd / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD));
}
