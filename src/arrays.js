import {
  sunFacingAxes, mat4SunFacing, mat4Frame, bisectorNormal,
  boomPlaneSign, boomTipFixed, boomTip, cross, normalize,
} from "./math.js";
import {
  formatSci, formatFracPct, formatUsd, formatYards, formatTWhYear, formatVsEarth,
  YARD_KM, ARRAY_SIZE_STEP_YD,
} from "./format.js";
import { BODY_FLOATS, L_SUN, AU_KM, YEAR, BODIES, writeInstance } from "./scene.js";
import {
  PLANET_MASS_KG, sunPlanetLagrange, earthMoonLagrange, collectorAreaKm2,
  collectorRadiusKm, collectorRSunAu, incidentPowerW, arrayKey, parseArrayKey,
  ARRAY_TECH, EARTH_ENERGY, arrayEconomics, arraySunlitFraction, R_SUN_KM,
  BEAM_TECH, beamPath, beamDeliveredW, bendAroundSpheres,
} from "./lagrange.js";
import { maxCircleDiameterYards, yardsToSliderPos, enabledMaxCircleYards } from "./scenarios.js";
import { visPoint } from "./zones.js";
import { routeDysonBeams, MAX_DYSON_BEAM_SEGS, dysonBudget } from "./dyson.js";
import { routeHaloBeams, MAX_HALO_BEAM_SEGS } from "./halo.js";

export const MAX_ARRAYS = 64;
export const MAX_HW = MAX_ARRAYS * 8 + 16;
export const MAX_BEAM_SEGS = MAX_ARRAYS * 16;

export function bodyAngle(b, t) {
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

function lagrangePointPos(body, L, id, t, origin, visOrbitRadius) {
  return lagrangePointAt(body, L, id, t, origin, visOrbitRadius(body));
}

function visualArrayScale(body, L, id, lin, visOrbitRadius, arrayCircleMax) {
  const scale = visOrbitRadius(body) / L.aKm;
  const circle = arrayCircleMax || (id !== "L4" && id !== "L5");
  if (circle) {
    const r = Math.max(scale * collectorRadiusKm(L, id, true) * lin, 1e-9);
    return { sx: r, sy: r, tadpole: false };
  }
  return {
    sx: Math.max(visOrbitRadius(body) * L.tadpoleHalfAng * lin, 1e-9),
    sy: Math.max(scale * L.tadpoleRadialKm * lin, 1e-9),
    tadpole: true,
  };
}

function farSideOf(moonP, earthP, radius) {
  const n = normalize([moonP[0] - earthP[0], moonP[1] - earthP[1], moonP[2] - earthP[2]]);
  return {
    pos: [moonP[0] + n[0] * radius, moonP[1] + n[1] * radius, moonP[2] + n[2] * radius],
    n,
  };
}

function writeBeam(beamData, slot, x0, y0, z0, x1, y1, z1) {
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

export function applyArraySizeBounds(s) {
  const has = s.enabledArrays.size > 0;
  s.arraySizeInput.disabled = !has;
  if (!has) {
    s.arraySizeUserSet = false;
    s.arraySizeYards = ARRAY_SIZE_STEP_YD;
    s.arraySizeLabel.textContent = "—";
    return;
  }
  const maxYd = enabledMaxCircleYards(s.enabledArrays);
  if (!s.arraySizeUserSet) s.arraySizeYards = maxYd;
  else s.arraySizeYards = Math.min(Math.max(ARRAY_SIZE_STEP_YD, s.arraySizeYards), maxYd);
  s.arraySizeYards = Math.round(s.arraySizeYards / ARRAY_SIZE_STEP_YD) * ARRAY_SIZE_STEP_YD;
  s.arraySizeLabel.textContent = formatYards(s.arraySizeYards);
}

export function collectEnabledArrays(t, s) {
  applyArraySizeBounds(s);
  const camOrigin = s.cameraTarget();
  s.arrayVis.length = 0;
  s.arrayPowerTotal = 0;
  const disc = [];
  const tad = [];
  const earth = BODIES.find((b) => b.name === "Earth");
  const moon = BODIES.find((b) => b.name === "Moon");
  const earthPhys = Math.hypot(s.physPos[BODIES.indexOf(earth)][0], s.physPos[BODIES.indexOf(earth)][1], s.physPos[BODIES.indexOf(earth)][2]);
  const occluders = [];
  for (let i = 1; i < BODIES.length; i++) {
    occluders.push({ pos: s.physPos[i], rKm: BODIES[i].physRadiusKm });
  }
  for (const key of s.enabledArrays) {
    const { planet, system, id } = parseArrayKey(key);
    let body, L, origin, rAu, label, physOrigin;
    if (system === "em") {
      body = moon;
      L = earthMoonLagrange();
      origin = s.positions[moon.parent];
      physOrigin = s.physPos[moon.parent];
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
    const usedYd = Math.min(s.arraySizeYards, maxYd);
    const lin = usedYd / maxYd;
    const pos = lagrangePointPos(body, L, id, t, origin, s.visOrbitRadius);
    const sc = visualArrayScale(body, L, id, lin, s.visOrbitRadius, s.arrayCircleMax);
    const areaKm2 = collectorAreaKm2(L, id, s.arrayCircleMax) * lin * lin;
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
    const visS = s.visOrbitRadius(body) / L.aKm;
    const visR = Math.sqrt(areaKm2 * visS * visS / Math.PI);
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
    s.arrayVis.push(rec);
    s.arrayPowerTotal += power;
  }
  s.arrayDiscCount = disc.length;
  s.arrayTadCount = tad.length;
  const all = disc.concat(tad);
  const empty = s.arrayVis.length === 0;
  const moonActive = !empty || s.dysonLasers || s.haloLasers;
  for (let i = 0; i < all.length && i < MAX_ARRAYS; i++) {
    writeInstance(s.arrayData, i, all[i].model, [0.1, 0.2, 0.4], 0);
  }
  if (all.length) s.device.queue.writeBuffer(s.arrayBuffer, 0, s.arrayData);

  const earthIdx = BODIES.indexOf(earth);
  const moonIdx = BODIES.indexOf(moon);
  const emL = earthMoonLagrange();
  const visRelays = {
    L4: lagrangePointPos(moon, emL, "L4", t, s.positions[moon.parent], s.visOrbitRadius),
    L5: lagrangePointPos(moon, emL, "L5", t, s.positions[moon.parent], s.visOrbitRadius),
    L2: lagrangePointPos(moon, emL, "L2", t, s.positions[moon.parent], s.visOrbitRadius),
  };
  const physRelays = {
    L4: lagrangePointAt(moon, emL, "L4", t, s.physPos[moon.parent], moon.physDistAu),
    L5: lagrangePointAt(moon, emL, "L5", t, s.physPos[moon.parent], moon.physDistAu),
    L2: lagrangePointAt(moon, emL, "L2", t, s.physPos[moon.parent], moon.physDistAu),
  };
  const visFar = farSideOf(s.positions[moonIdx], s.positions[earthIdx], s.visBodyRadius(moon) * 1.06);
  const visOrbit = farSideOf(s.positions[moonIdx], s.positions[earthIdx], s.visBodyRadius(moon) * 1.42);
  const physFar = farSideOf(s.physPos[moonIdx], s.physPos[earthIdx], moon.physRadiusKm / AU_KM);
  const physOrbit = farSideOf(s.physPos[moonIdx], s.physPos[earthIdx], (moon.physRadiusKm + 100) / AU_KM);
  const mercury = BODIES.find((b) => b.name === "Mercury");
  const venus = BODIES.find((b) => b.name === "Venus");
  const mercL = sunPlanetLagrange(PLANET_MASS_KG.Mercury, mercury.physDistAu);
  const venL = sunPlanetLagrange(PLANET_MASS_KG.Venus, venus.physDistAu);
  visRelays.mL3 = lagrangePointPos(mercury, mercL, "L3", t, [0, 0, 0], s.visOrbitRadius);
  visRelays.mL4 = lagrangePointPos(mercury, mercL, "L4", t, [0, 0, 0], s.visOrbitRadius);
  visRelays.mL5 = lagrangePointPos(mercury, mercL, "L5", t, [0, 0, 0], s.visOrbitRadius);
  visRelays.vL3 = lagrangePointPos(venus, venL, "L3", t, [0, 0, 0], s.visOrbitRadius);
  visRelays.vL4 = lagrangePointPos(venus, venL, "L4", t, [0, 0, 0], s.visOrbitRadius);
  visRelays.vL5 = lagrangePointPos(venus, venL, "L5", t, [0, 0, 0], s.visOrbitRadius);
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
    beamOcc.push({ id: BODIES[i].name, pos: s.physPos[i], r: BODIES[i].physRadiusKm / AU_KM });
  }
  const visOcc = BODIES.map((b, i) => ({
    id: b.name,
    pos: i === 0 ? [0, 0, 0] : s.positions[i],
    r: i === 0 ? s.trueVisRadius(b) * 1.12 : s.trueVisRadius(b),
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

  s.hwBoxCount = 0;
  s.hwMirrorCount = 0;
  s.hwPadCount = 0;
  s.beamCount = 0;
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
    writeInstance(s.hwData, s.hwBoxCount++, emitModel, [0.55, 0.08, 0.1], 1);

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
        s.hwData,
        s.hwBoxCount++,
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
    const prevSign = s.arrayBoomSign.get(boomKey);
    if (prevSign && Math.abs(plane.along) < 0.12) sign = prevSign;
    const cached = s.beamRouteCache.get(boomKey);
    let picked;
    if (cached && ((s.frameId + i) & 1) !== 0) {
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
      s.beamRouteCache.set(boomKey, {
        sign: picked.sign,
        ok: picked.route.ok,
        relayIds: picked.route.relayIds || [],
      });
    }
    s.arrayBoomSign.set(boomKey, picked.sign);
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
      for (let h = 0; h < visHops.length - 1 && s.beamCount < MAX_BEAM_SEGS; h++) {
        const p0 = visHops[h];
        const p1 = visHops[h + 1];
        writeBeam(s.beamData, s.beamCount++, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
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

  s.dysonXfer = null;
  if (s.dysonLasers && s.dysonFreq > 0) {
    const beamCap = MAX_BEAM_SEGS + MAX_DYSON_BEAM_SEGS;
    const budget = dysonBudget(s.dysonCoverage / 100, s.dysonRAu);
    const routed = routeDysonBeams({
      freq: s.dysonFreq,
      visR: s.dysonVisR,
      rAu: s.dysonRAu,
      electricW: budget.electricW,
      visPad: visFar.pos,
      physPad: physFar.pos,
      visRelays,
      physRelays,
      visPathOcc,
      visOccNoSun,
      beamOcc,
      frameId: s.frameId,
      cache: s.dysonBeamCache,
    });
    s.dysonXfer = routed;
    electricBeam += budget.electricW;
    laserW += routed.laserW;
    afterMirrorsW += routed.afterMirrorsW;
    receivedW += routed.receivedW;
    lostW += routed.lostW;
    for (const note of routed.hopNotes) hopSet.add(note);
    for (const path of routed.paths) {
      for (let h = 0; h < path.visHops.length - 1 && s.beamCount < beamCap; h++) {
        const p0 = path.visHops[h];
        const p1 = path.visHops[h + 1];
        writeBeam(s.beamData, s.beamCount++, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
      }
      for (let h = 1; h < path.visHops.length - 1; h++) {
        const p = path.visHops[h];
        if (path.logicalHops.some((q) => ptNear(p, q))) continue;
        if (nearestVisBody(p).id === "Sun") continue;
        grazeMirrors.push({ prev: path.visHops[h - 1], pos: p, next: path.visHops[h + 1] });
      }
      for (let h = 0; h < path.relayIds.length; h++) {
        const id = path.relayIds[h];
        if (arrayAtEm.has(id) || arrayAtMerc.has(id) || arrayAtVenus.has(id)) continue;
        if (usedMirrors[id]) continue;
        usedMirrors[id] = {
          prev: path.logicalHops[h],
          pos: path.logicalHops[h + 1],
          next: path.logicalHops[h + 2],
        };
      }
    }
  }

  s.haloXfer = null;
  if (s.haloLasers && s.haloRings.length) {
    const beamCap = MAX_BEAM_SEGS + MAX_DYSON_BEAM_SEGS + MAX_HALO_BEAM_SEGS;
    const routed = routeHaloBeams({
      rings: s.haloRings,
      electricW: s.haloElectricW,
      spin: s.haloSpin,
      visPad: visFar.pos,
      physPad: physFar.pos,
      visRelays,
      physRelays,
      visPathOcc,
      visOccNoSun,
      beamOcc,
      frameId: s.frameId,
      cache: s.haloBeamCache,
    });
    s.haloXfer = routed;
    electricBeam += s.haloElectricW;
    laserW += routed.laserW;
    afterMirrorsW += routed.afterMirrorsW;
    receivedW += routed.receivedW;
    lostW += routed.lostW;
    for (const note of routed.hopNotes) hopSet.add(note);
    for (const path of routed.paths) {
      for (let h = 0; h < path.visHops.length - 1 && s.beamCount < beamCap; h++) {
        const p0 = path.visHops[h];
        const p1 = path.visHops[h + 1];
        writeBeam(s.beamData, s.beamCount++, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
      }
      for (let h = 1; h < path.visHops.length - 1; h++) {
        const p = path.visHops[h];
        if (path.logicalHops.some((q) => ptNear(p, q))) continue;
        if (nearestVisBody(p).id === "Sun") continue;
        grazeMirrors.push({ prev: path.visHops[h - 1], pos: p, next: path.visHops[h + 1] });
      }
      for (let h = 0; h < path.relayIds.length; h++) {
        const id = path.relayIds[h];
        if (arrayAtEm.has(id) || arrayAtMerc.has(id) || arrayAtVenus.has(id)) continue;
        if (usedMirrors[id]) continue;
        usedMirrors[id] = {
          prev: path.logicalHops[h],
          pos: path.logicalHops[h + 1],
          next: path.logicalHops[h + 2],
        };
      }
    }
  }

  hopNote = hopSet.size ? [...hopSet].join("; ") : "no path";
  if (moonActive && !usedMirrors.orbit) {
    usedMirrors.orbit = { prev: visRelays.L2, pos: visOrbit.pos, next: visFar.pos };
  }

  for (let i = 0; i < arrayMirrors.length; i++) {
    const m = arrayMirrors[i];
    writeInstance(
      s.hwData,
      s.hwBoxCount + s.hwMirrorCount,
      mat4Frame(m.pos, bisectorNormal(m.prev, m.pos, m.next), m.r, m.r, 1, camOrigin),
      [0.82, 0.86, 0.92],
      0,
    );
    s.hwMirrorCount++;
  }

  const grazeSeen = [];
  for (const m of grazeMirrors) {
    if (grazeSeen.some((p) => ptNear(p, m.pos, 0.12))) continue;
    grazeSeen.push(m.pos);
    const body = nearestVisBody(m.pos);
    if (body.id === "Sun") continue;
    const r = Math.max(s.realSize ? body.r * 0.2 : 0.08, body.r * 0.07);
    writeInstance(
      s.hwData,
      s.hwBoxCount + s.hwMirrorCount,
      mat4Frame(m.pos, bisectorNormal(m.prev, m.pos, m.next), r, r, 1, camOrigin),
      body.id === "Sun" ? [0.92, 0.78, 0.45] : [0.8, 0.84, 0.9],
      0,
    );
    s.hwMirrorCount++;
  }

  const moonR = s.visBodyRadius(moon);
  const mercVR = s.visBodyRadius(mercury);
  const venVR = s.visBodyRadius(venus);
  const mirrorR = s.realSize ? moonR * 0.45 : Math.max(moon.radius * 0.45, 0.028);
  const orbitR = s.realSize ? moonR * 0.38 : Math.max(moon.radius * 0.38, 0.024);
  const mercR = s.realSize ? mercVR * 0.9 : Math.max(0.12, mercury.radius * 0.9);
  const venR = s.realSize ? venVR * 0.7 : Math.max(0.12, venus.radius * 0.7);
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
      s.hwData,
      s.hwBoxCount + s.hwMirrorCount,
      mat4Frame(m.pos, bisectorNormal(m.prev, m.pos, m.next), r, r, 1, camOrigin),
      col,
      0,
    );
    s.hwMirrorCount++;
  }

  if (moonActive) {
    const padW = s.visBodyRadius(moon) * 0.85;
    const padH = s.visBodyRadius(moon) * 0.55;
    writeInstance(
      s.hwData,
      s.hwBoxCount + s.hwMirrorCount,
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
      s.hwData,
      s.hwBoxCount + s.hwMirrorCount + 1,
      mat4Frame(battPos, visFar.n, padW * 0.42, padH * 0.38, 1, camOrigin),
      [0.18, 0.38, 0.22],
      0,
    );
    s.hwPadCount = 2;
  }

  const hwUsed = s.hwBoxCount + s.hwMirrorCount + s.hwPadCount;
  if (hwUsed) s.device.queue.writeBuffer(s.hwBuffer, 0, s.hwData.subarray(0, hwUsed * BODY_FLOATS));
  if (s.beamCount) s.device.queue.writeBuffer(s.beamVB, 0, s.beamData.subarray(0, s.beamCount * 16));

  s.moonReceivedW = receivedW;
  s.arrayMoonLaserW = laserW;
  s.arrayMoonMirrorsW = afterMirrorsW;
  s.arrayMoonLostW = lostW;
  s.arrayMoonElectricW = electricBeam;
  s.arrayMoonHopNote = hopNote;
  document.getElementById("moon-empty").hidden = moonActive;
  document.getElementById("moon-stats").hidden = !moonActive;
  if (moonActive) {
    document.getElementById("moon-laser").textContent = formatSci(laserW, "W");
    document.getElementById("moon-mirrors").textContent = formatSci(afterMirrorsW, "W");
    document.getElementById("moon-hops").textContent = hopNote;
    document.getElementById("moon-received").textContent = formatSci(receivedW, "W");
    document.getElementById("moon-lost").textContent = formatSci(lostW, "W");
    document.getElementById("moon-lost-pct").textContent = electricBeam > 0
      ? `${((lostW / electricBeam) * 100).toFixed(1)}% of ${s.dysonLasers || s.haloLasers ? "beamed" : "array"} electric`
      : "0% of array electric";
    document.getElementById("moon-stored").textContent = formatSci(s.moonStoredWh, "Wh");
  }

  const sig = `${[...s.enabledArrays].join("|")}#${s.arrayCircleMax ? "c" : "t"}`;
  if (sig !== s.arrayListSig) {
    s.arrayListSig = sig;
    s.beamRouteCache.clear();
    s.arraySizeInput.value = String(yardsToSliderPos(s.arraySizeYards, ARRAY_SIZE_STEP_YD, enabledMaxCircleYards(s.enabledArrays)));
    document.getElementById("array-empty").hidden = !empty;
    document.getElementById("array-table").hidden = empty;
    document.getElementById("array-totals").hidden = empty;
    document.getElementById("array-rows").innerHTML = s.arrayVis.map((a, i) =>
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
  s.arrayVis.forEach((a, i) => {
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
    document.getElementById("array-total").textContent = formatSci(s.arrayPowerTotal, "W");
    document.getElementById("array-total-pct").textContent = formatFracPct(s.arrayPowerTotal / L_SUN);
    document.getElementById("array-eff").textContent = `${Math.round(ARRAY_TECH.efficiency * 100)}%`;
    document.getElementById("array-electric").textContent = formatSci(electricTotal, "W");
    document.getElementById("array-electric-pct").textContent = formatFracPct(electricTotal / L_SUN);
    const sunlitAvg = incidentTotal > 0 ? s.arrayPowerTotal / incidentTotal : 1;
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
