import { eclipticToSim } from "./src/ephemeris.js";
import {
  mat4Multiply, mat4Perspective, mat4LookAt, mat4TransformPoint,
  sampleArraySurface, mat4FromTRS,
  makeRng, randomDir, coneDir, raySphere, cross, normalize,
} from "./src/math.js";
import {
  formatSci, formatFracPct, formatYards, formatUsd, formatVsEarth,
  ARRAY_SIZE_STEP_YD, YARD_KM,
} from "./src/format.js";
import {
  createSphere, createUnitDisc, createUnitBox, createUnitQuad, createUnitTadpole,
  createRing, createCircle, createStars,
} from "./src/geometry.js";
import {
  BODY_FLOATS, MAX_BODIES, MAIN_BELT_COUNT, KUIPER_COUNT, ROCK_COUNT,
  L_SUN, AU_KM, PLUTO_AU, YEAR, BELT, KUIPER, BODIES,
  VIS_PER_AU, ENERGY_BODIES, createBeltRocks, writeInstance,
} from "./src/scene.js";
import { PLANET_MASS_KG, sunPlanetLagrange, earthMoonLagrange, formatDist, arrayKey, ARRAY_TECH, EARTH_ENERGY, l2PointSunlit } from "./src/lagrange.js";
import {
  LAGRANGE_BODIES, SCENARIOS, diameterYardsForElectricTWh,
  yardsToSliderPos, sliderPosToYards, enabledMaxCircleYards,
} from "./src/scenarios.js";
import { L_COLORS, MAX_ZONE_FILL, MAX_ZONE_LINE, appendLagrangeZones } from "./src/zones.js";
import {
  SPHERE_SHADER, RING_SHADER, ARRAY_SHADER, DYSON_SHADER, HW_SHADER, LINE_SHADER, STAR_SHADER, RAY_SHADER,
} from "./src/shaders.js";
import { bindCollapse, bindTabs, showPanelTab, setCollapsed } from "./src/ui-panels.js";
import {
  MAX_ARRAYS, MAX_HW, MAX_BEAM_SEGS, bodyAngle, applyArraySizeBounds,
  collectEnabledArrays as updateEnabledArrays,
} from "./src/arrays.js";
import {
  MAX_DYSON_VERTS, MAX_DYSON_INDICES, DYSON_VERT_FLOATS, MAX_DYSON_BEAM_SEGS,
  dysonFreqFromDensity, dysonDensityFromFreq,
  packDiameterYards, dysonSizeMaxYards, sizeYardsFromCoverage,
  coverageFromSizeYards, dysonBudget, fillDysonMesh,
} from "./src/dyson.js";
import {
  MAX_HALO, HALO_SEGMENTS, MAX_HALO_BEAM_SEGS,
  haloBudget, buildHaloRings, fillHaloInstances,
} from "./src/halo.js";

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
const sunAheadEl = document.getElementById("sun-ahead");
const hudHint = document.querySelector("#hud .hint");
const showArrayRaysEl = document.getElementById("show-array-rays");
const resetSampleBtn = document.getElementById("reset-sample");
const welcomeEl = document.getElementById("welcome");
const welcomeOk = document.getElementById("welcome-ok");

function dismissWelcome() {
  if (!welcomeEl || welcomeEl.hidden) return;
  welcomeEl.hidden = true;
}
if (welcomeEl) {
  welcomeOk?.addEventListener("click", dismissWelcome);
  welcomeEl.addEventListener("click", (e) => {
    if (e.target === welcomeEl) dismissWelcome();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") dismissWelcome();
  });
  welcomeOk?.focus();
}

function fail(message) {
  errorEl.textContent = message;
  errorEl.classList.add("visible");
}

const panelEl = document.getElementById("energy");
const panelToggle = document.getElementById("panel-toggle");
const arrayPanelEl = document.getElementById("arrays");
const arrayPanelToggle = document.getElementById("array-panel-toggle");
const dysonPanelEl = document.getElementById("dyson");
const dysonToggle = document.getElementById("dyson-toggle");
const haloPanelEl = document.getElementById("halo");
const haloToggle = document.getElementById("halo-toggle");
const hudEl = document.getElementById("hud");
const hudToggle = document.getElementById("hud-toggle");
bindCollapse(panelEl, panelToggle);
bindCollapse(arrayPanelEl, arrayPanelToggle);
bindCollapse(dysonPanelEl, dysonToggle);
bindCollapse(haloPanelEl, haloToggle);
bindCollapse(hudEl, hudToggle);
if (window.matchMedia("(max-width: 800px), (hover: none) and (pointer: coarse)").matches) {
  setCollapsed(panelEl, panelToggle, true);
  setCollapsed(arrayPanelEl, arrayPanelToggle, true);
  setCollapsed(dysonPanelEl, dysonToggle, true);
  setCollapsed(haloPanelEl, haloToggle, true);
  setCollapsed(hudEl, hudToggle, true);
}
bindTabs(panelEl);
bindTabs(arrayPanelEl);

const dysonRadiusEl = document.getElementById("dyson-radius");
const dysonCoverEl = document.getElementById("dyson-cover");
const dysonDensityEl = document.getElementById("dyson-density");
const dysonSizeEl = document.getElementById("dyson-size");
const dysonLasersEl = document.getElementById("dyson-lasers");
const haloInnerEl = document.getElementById("halo-inner");
const haloOuterEl = document.getElementById("halo-outer");
const haloNEl = document.getElementById("halo-n");
const haloThickEl = document.getElementById("halo-thick");
const haloSpinEl = document.getElementById("halo-spin");
const haloLasersEl = document.getElementById("halo-lasers");
for (const b of LAGRANGE_BODIES) {
  const opt = document.createElement("option");
  opt.value = b.name;
  opt.textContent = `${b.name} · ${b.physDistAu} AU`;
  dysonRadiusEl.appendChild(opt);
  haloInnerEl.appendChild(opt.cloneNode(true));
  haloOuterEl.appendChild(opt.cloneNode(true));
}
dysonRadiusEl.value = "Earth";
haloInnerEl.value = "Mercury";
haloOuterEl.value = "Earth";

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

const scenarioSelect = document.getElementById("array-scenario");
const scenarioNote = document.getElementById("scenario-note");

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
const PHYS_CONE_RAYS = 48;
const VIS_UNIFORM_RAYS = 900;
const VIS_CONE_RAYS = 18;
const VIS_BELT_RAYS = 90;
const VIS_ARRAY_RAYS = 18;
const MAX_VIS_RAYS = VIS_UNIFORM_RAYS + ENERGY_BODIES.length * VIS_CONE_RAYS + VIS_BELT_RAYS + MAX_ARRAYS * VIS_ARRAY_RAYS;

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
  const pointers = new Map();
  let pinching = false;
  let pinchStartSep = 0;
  let pinchStartDist = 0;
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
  let sunAhead = sunAheadEl.checked;
  let showArrayRays = showArrayRaysEl.checked;
  let arrayCircleMax = document.getElementById("array-circle").checked;
  let arraySizeYards = ARRAY_SIZE_STEP_YD;
  let arraySizeUserSet = false;
  let arraySizeFollow = false;
  let arrayFollowR = 0;
  let dysonCoverage = Number(dysonCoverEl.value);
  let dysonDensity = Number(dysonDensityEl.value);
  let dysonFreq = dysonFreqFromDensity(dysonDensity);
  let dysonSizeYards = ARRAY_SIZE_STEP_YD;
  let dysonLock = false;
  let dysonLasers = dysonLasersEl.checked;
  let haloN = Number(haloNEl.value);
  let haloThickPct = Number(haloThickEl.value);
  let haloSpinPct = Number(haloSpinEl.value);
  let haloLasers = haloLasersEl.checked;
  const arraySizeInput = document.getElementById("array-size");
  const arraySizeLabel = document.getElementById("array-size-label");
  let lagrangeZoomPending = false;
  let moonStoredWh = 0;
  const arrayBoomSign = new Map();
  const beamRouteCache = new Map();
  let arrayS = null;

  const accHit = new Float64Array(BODIES.length);
  const accN = new Float64Array(BODIES.length);

  canvas.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size >= 2) {
      pinching = true;
      dragging = false;
      canvas.classList.remove("dragging");
      const pts = [...pointers.values()];
      pinchStartSep = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartDist = dist;
      return;
    }
    dragging = true;
    dragTravel = 0;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.classList.add("dragging");
  });
  function endDrag(e) {
    const wasClick = dragging && !pinching && dragTravel < 6 && pointers.size <= 1;
    const clickX = e.clientX;
    const clickY = e.clientY;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinching = false;
    if (pointers.size === 0) {
      dragging = false;
      canvas.classList.remove("dragging");
      if (wasClick) pickLagrangeClick(clickX, clickY);
      return;
    }
    const p = [...pointers.values()][0];
    dragging = true;
    dragTravel = 6;
    lastX = p.x;
    lastY = p.y;
    canvas.classList.add("dragging");
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinching && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const sep = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStartSep > 1 && sep > 1) dist = clampDist(pinchStartDist * (pinchStartSep / sep));
      return;
    }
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
  sunAheadEl.addEventListener("change", () => {
    sunAhead = sunAheadEl.checked;
  });
  function applyRealSize(on, follow = true) {
    realSize = on;
    realSizeEl.checked = on;
    if (hudHint) {
      hudHint.textContent = on
        ? "Real size · true radii and AU spacing. Zoom or follow a body."
        : "Drag to orbit · Scroll or pinch to zoom";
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
    const maxYd = enabledMaxCircleYards(enabledArrays);
    arraySizeUserSet = true;
    arraySizeYards = sliderPosToYards(Number(arraySizeInput.value), ARRAY_SIZE_STEP_YD, maxYd);
    arraySizeLabel.textContent = formatYards(arraySizeYards);
    arraySizeFollow = true;
    markScenarioCustom();
  });
  function dysonBody() {
    return BODIES.find((b) => b.name === dysonRadiusEl.value) || BODIES.find((b) => b.name === "Earth");
  }
  function formatDysonPct(x) {
    const n = Number(x);
    return `${Number.isInteger(n) ? n : n.toFixed(1)}%`;
  }
  function pushDysonSliders() {
    dysonLock = true;
    const rAu = dysonBody().physDistAu;
    const maxYd = dysonSizeMaxYards(rAu);
    dysonCoverEl.value = String(dysonCoverage);
    document.getElementById("dyson-cover-label").textContent = formatDysonPct(dysonCoverage);
    dysonDensity = dysonDensityFromFreq(dysonFreq);
    dysonDensityEl.value = String(dysonDensity);
    document.getElementById("dyson-density-label").textContent = formatDysonPct(dysonDensity);
    dysonSizeYards = Math.min(maxYd, Math.max(ARRAY_SIZE_STEP_YD, dysonSizeYards));
    dysonSizeEl.value = String(yardsToSliderPos(dysonSizeYards, ARRAY_SIZE_STEP_YD, maxYd));
    document.getElementById("dyson-size-label").textContent = formatYards(dysonSizeYards);
    dysonLock = false;
  }
  function onDysonCoverage() {
    dysonCoverage = Number(dysonCoverEl.value);
    if (dysonCoverage > 0 && dysonFreq <= 0) dysonFreq = 1;
    if (!(dysonCoverage > 0)) dysonSizeYards = ARRAY_SIZE_STEP_YD;
    else dysonSizeYards = sizeYardsFromCoverage(dysonCoverage / 100, dysonFreq, dysonBody().physDistAu);
    pushDysonSliders();
  }
  function onDysonDensity() {
    dysonFreq = dysonFreqFromDensity(Number(dysonDensityEl.value));
    if (dysonFreq <= 0) {
      dysonCoverage = 0;
      dysonSizeYards = ARRAY_SIZE_STEP_YD;
    } else {
      dysonSizeYards = sizeYardsFromCoverage(dysonCoverage / 100, dysonFreq, dysonBody().physDistAu);
    }
    pushDysonSliders();
  }
  function onDysonSize() {
    const rAu = dysonBody().physDistAu;
    const maxYd = dysonSizeMaxYards(rAu);
    dysonSizeYards = sliderPosToYards(Number(dysonSizeEl.value), ARRAY_SIZE_STEP_YD, maxYd);
    if (dysonFreq <= 0) dysonFreq = 1;
    const pack = packDiameterYards(dysonFreq, rAu);
    if (dysonSizeYards > pack && dysonFreq > 1) {
      while (dysonFreq > 1 && packDiameterYards(dysonFreq, rAu) < dysonSizeYards) dysonFreq--;
    }
    dysonCoverage = coverageFromSizeYards(dysonSizeYards, dysonFreq, rAu) * 100;
    pushDysonSliders();
  }
  dysonCoverEl.addEventListener("input", () => {
    if (!dysonLock) onDysonCoverage();
  });
  dysonDensityEl.addEventListener("input", () => {
    if (!dysonLock) onDysonDensity();
  });
  dysonSizeEl.addEventListener("input", () => {
    if (!dysonLock) onDysonSize();
  });
  dysonRadiusEl.addEventListener("change", () => {
    if (dysonCoverage > 0 && dysonFreq > 0) {
      dysonSizeYards = sizeYardsFromCoverage(dysonCoverage / 100, dysonFreq, dysonBody().physDistAu);
    }
    pushDysonSliders();
  });
  dysonLasersEl.addEventListener("change", () => {
    dysonLasers = dysonLasersEl.checked;
  });

  function haloInnerBody() {
    return BODIES.find((b) => b.name === haloInnerEl.value) || BODIES.find((b) => b.name === "Mercury");
  }
  function haloOuterBody() {
    return BODIES.find((b) => b.name === haloOuterEl.value) || BODIES.find((b) => b.name === "Earth");
  }
  function haloSpinAngle(t) {
    if (!(haloSpinPct > 0)) return 0;
    return (haloSpinPct / 100) * Math.PI * t / YEAR;
  }
  function formatHaloSpin(pct) {
    if (!(pct > 0)) return "0";
    const yr = 2 / (pct / 100);
    return yr >= 10 ? `${yr.toFixed(0)} yr/rev` : `${yr.toFixed(1)} yr/rev`;
  }
  function haloThicknessKm() {
    const n = Math.max(1, haloN);
    return haloBudget(n, haloInnerBody().physDistAu, haloOuterBody().physDistAu, haloThickPct).thicknessKm;
  }
  function syncHaloLabels() {
    document.getElementById("halo-n-label").textContent = String(haloN);
    document.getElementById("halo-thick-label").textContent = formatSci(haloThicknessKm(), "km");
    document.getElementById("halo-spin-label").textContent = formatHaloSpin(haloSpinPct);
  }
  haloNEl.addEventListener("input", () => {
    haloN = Number(haloNEl.value);
    syncHaloLabels();
  });
  haloThickEl.addEventListener("input", () => {
    haloThickPct = Number(haloThickEl.value);
    syncHaloLabels();
  });
  haloSpinEl.addEventListener("input", () => {
    haloSpinPct = Number(haloSpinEl.value);
    syncHaloLabels();
  });
  haloInnerEl.addEventListener("change", syncHaloLabels);
  haloOuterEl.addEventListener("change", syncHaloLabels);
  haloLasersEl.addEventListener("change", () => {
    haloLasers = haloLasersEl.checked;
  });
  syncHaloLabels();
  onDysonDensity();
  document.getElementById("array-eff").textContent = `${Math.round(ARRAY_TECH.efficiency * 100)}%`;
  document.getElementById("moon-reset").addEventListener("click", () => {
    moonStoredWh = 0;
    document.getElementById("moon-stored").textContent = formatSci(0, "Wh");
  });
  resetSampleBtn.addEventListener("click", () => {
    accHit.fill(0);
    accN.fill(0);
  });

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
    if (arrayS) applyArraySizeBounds(arrayS);
    arraySizeInput.value = String(yardsToSliderPos(arraySizeYards, ARRAY_SIZE_STEP_YD, enabledMaxCircleYards(enabledArrays)));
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

  const dysonVert = new Float32Array(MAX_DYSON_VERTS * DYSON_VERT_FLOATS);
  const dysonIdx = new Uint16Array(MAX_DYSON_INDICES);
  const dysonMeshVB = device.createBuffer({
    size: dysonVert.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  const dysonMeshIB = device.createBuffer({
    size: dysonIdx.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });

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
  const haloBuffer = device.createBuffer({
    size: MAX_HALO * BODY_FLOATS * 4,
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
  const beamData = new Float32Array((MAX_BEAM_SEGS + MAX_DYSON_BEAM_SEGS + MAX_HALO_BEAM_SEGS) * 2 * 8);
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
  const dysonMeshLayout = {
    arrayStride: 36,
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 12, format: "float32x3" },
      { shaderLocation: 2, offset: 24, format: "float32x2" },
      { shaderLocation: 3, offset: 32, format: "float32" },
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
  const haloBindGroup = device.createBindGroup({
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: haloBuffer } },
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

  const dysonPipeline = device.createRenderPipeline({
    layout: linePipelineLayout,
    vertex: {
      module: device.createShaderModule({ code: DYSON_SHADER }),
      entryPoint: "vs",
      buffers: [dysonMeshLayout],
    },
    fragment: {
      module: device.createShaderModule({ code: DYSON_SHADER }),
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
  const haloData = new Float32Array(MAX_HALO * BODY_FLOATS);
  const hwData = new Float32Array(MAX_HW * BODY_FLOATS);
  const arrayVis = [];
  let arrayDiscCount = 0;
  let arrayTadCount = 0;
  let dysonCount = 0;
  let dysonIndexCount = 0;
  let dysonIncidentW = 0;
  let haloCount = 0;
  let haloIncidentW = 0;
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

  function cameraEyeOffset(origin) {
    const cosEl = Math.cos(el);
    const local = [
      dist * cosEl * Math.sin(az),
      dist * Math.sin(el),
      dist * cosEl * Math.cos(az),
    ];
    const tracking = lagrangeFocus || focus !== 0;
    const r = Math.hypot(origin[0], origin[1], origin[2]);
    if (!sunAhead || !tracking || !(r > 1e-8)) return local;
    const z = [origin[0] / r, origin[1] / r, origin[2] / r];
    const up = Math.abs(z[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    const x = normalize(cross(up, z));
    const y = cross(z, x);
    return [
      x[0] * local[0] + y[0] * local[1] + z[0] * local[2],
      x[1] * local[0] + y[1] * local[1] + z[1] * local[2],
      x[2] * local[0] + y[2] * local[1] + z[2] * local[2],
    ];
  }

  function relativeViewProj(origin) {
    const off = cameraEyeOffset(origin);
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

  arrayS = {
    arrayVis,
    enabledArrays,
    positions,
    physPos,
    arraySizeInput,
    arraySizeLabel,
    device,
    arrayData,
    hwData,
    beamData,
    arrayBuffer,
    hwBuffer,
    beamVB,
    arrayBoomSign,
    beamRouteCache,
    visOrbitRadius,
    visBodyRadius,
    trueVisRadius,
    cameraTarget,
    get arrayCircleMax() { return arrayCircleMax; },
    get arraySizeYards() { return arraySizeYards; },
    set arraySizeYards(v) { arraySizeYards = v; },
    get arraySizeUserSet() { return arraySizeUserSet; },
    set arraySizeUserSet(v) { arraySizeUserSet = v; },
    get arrayListSig() { return arrayListSig; },
    set arrayListSig(v) { arrayListSig = v; },
    get arrayDiscCount() { return arrayDiscCount; },
    set arrayDiscCount(v) { arrayDiscCount = v; },
    get arrayTadCount() { return arrayTadCount; },
    set arrayTadCount(v) { arrayTadCount = v; },
    get hwBoxCount() { return hwBoxCount; },
    set hwBoxCount(v) { hwBoxCount = v; },
    get hwMirrorCount() { return hwMirrorCount; },
    set hwMirrorCount(v) { hwMirrorCount = v; },
    get hwPadCount() { return hwPadCount; },
    set hwPadCount(v) { hwPadCount = v; },
    get beamCount() { return beamCount; },
    set beamCount(v) { beamCount = v; },
    get arrayPowerTotal() { return arrayPowerTotal; },
    set arrayPowerTotal(v) { arrayPowerTotal = v; },
    get moonReceivedW() { return moonReceivedW; },
    set moonReceivedW(v) { moonReceivedW = v; },
    get frameId() { return frameId; },
    get realSize() { return realSize; },
    get moonStoredWh() { return moonStoredWh; },
    get dysonLasers() { return dysonLasers && dysonCoverage > 0 && dysonFreq > 0; },
    get dysonFreq() { return dysonFreq; },
    get dysonCoverage() { return dysonCoverage; },
    get dysonRAu() { return dysonBody().physDistAu; },
    get dysonVisR() { return visOrbitRadius(dysonBody()); },
    dysonBeamCache: { freq: -1, routes: new Map() },
    get haloLasers() { return haloLasers && haloN > 0; },
    get haloRings() {
      if (!(haloN > 0)) return [];
      return buildHaloRings(haloN, haloInnerBody(), haloOuterBody(), haloThickPct, visOrbitRadius).rings;
    },
    get haloElectricW() {
      if (!(haloN > 0)) return 0;
      return haloBudget(haloN, haloInnerBody().physDistAu, haloOuterBody().physDistAu, haloThickPct).electricW;
    },
    get haloSpin() { return haloSpinAngle(simTime); },
    haloBeamCache: { sig: "", routes: new Map() },
  };

  function collectEnabledArrays(t) {
    updateEnabledArrays(t, arrayS);
  }

  function updateDyson(origin) {
    const body = dysonBody();
    const empty = !(dysonCoverage > 0);
    document.getElementById("dyson-empty").hidden = !empty;
    document.getElementById("dyson-stats").hidden = empty;
    if (empty) {
      dysonCount = 0;
      dysonIndexCount = 0;
      dysonIncidentW = 0;
      document.getElementById("dyson-laser-stats").hidden = true;
      return;
    }
    const budget = dysonBudget(dysonCoverage / 100, body.physDistAu);
    dysonIncidentW = budget.incidentW;
    const visR = visOrbitRadius(body);
    const scale = Math.sqrt(Math.min(1, Math.max(0, dysonCoverage / 100)));
    const mesh = fillDysonMesh(dysonVert, dysonIdx, dysonFreq, visR, scale, origin);
    dysonCount = mesh.panelCount;
    dysonIndexCount = mesh.indexCount;
    const nLabel = mesh.hexCount
      ? `${mesh.panelCount} (${mesh.pentCount} pent + ${mesh.hexCount} hex)`
      : `${mesh.pentCount} pentagons`;
    document.getElementById("dyson-n").textContent = nLabel;
    document.getElementById("dyson-incident").textContent = formatSci(budget.incidentW, "W");
    document.getElementById("dyson-incident-pct").textContent = formatFracPct(budget.incidentW / L_SUN);
    document.getElementById("dyson-electric").textContent = formatSci(budget.electricW, "W");
    document.getElementById("dyson-electric-pct").textContent = formatFracPct(budget.electricW / L_SUN);
    document.getElementById("dyson-energy").textContent = formatSci(budget.energyWhYear, "Wh/yr");
    document.getElementById("dyson-cost").textContent = formatUsd(budget.totalUsd);
    const earthUseWh = EARTH_ENERGY.useTWh * 1e12;
    document.getElementById("dyson-vs-earth").textContent = formatVsEarth(budget.energyWhYear, earthUseWh);
    if (mesh.indexCount) {
      device.queue.writeBuffer(dysonMeshVB, 0, dysonVert.subarray(0, mesh.vertexCount * DYSON_VERT_FLOATS));
      device.queue.writeBuffer(dysonMeshIB, 0, dysonIdx.subarray(0, mesh.indexCount));
    }
    const laserStats = document.getElementById("dyson-laser-stats");
    laserStats.hidden = !dysonLasers;
    if (!dysonLasers || !arrayS.dysonXfer) return;
    const xfer = arrayS.dysonXfer;
    document.getElementById("dyson-laser").textContent = formatSci(xfer.laserW, "W");
    document.getElementById("dyson-moon").textContent = formatSci(xfer.receivedW, "W");
    document.getElementById("dyson-laser-note").textContent = `${xfer.okN} / ${xfer.n} routed`;
  }

  function updateHalo(origin) {
    const empty = !(haloN > 0);
    document.getElementById("halo-empty").hidden = !empty;
    document.getElementById("halo-stats").hidden = empty;
    if (empty) {
      haloCount = 0;
      haloIncidentW = 0;
      document.getElementById("halo-laser-stats").hidden = true;
      return;
    }
    const built = buildHaloRings(haloN, haloInnerBody(), haloOuterBody(), haloThickPct, visOrbitRadius);
    const budget = built.budget;
    haloIncidentW = budget.incidentW;
    haloCount = fillHaloInstances(haloData, built.rings, HALO_SEGMENTS, haloSpinAngle(simTime), origin);
    if (haloCount) device.queue.writeBuffer(haloBuffer, 0, haloData.subarray(0, haloCount * BODY_FLOATS));
    document.getElementById("halo-panels").textContent = `${haloCount} (${haloN} × ${HALO_SEGMENTS})`;
    document.getElementById("halo-incident").textContent = formatSci(budget.incidentW, "W");
    document.getElementById("halo-incident-pct").textContent = formatFracPct(budget.incidentW / L_SUN);
    document.getElementById("halo-electric").textContent = formatSci(budget.electricW, "W");
    document.getElementById("halo-electric-pct").textContent = formatFracPct(budget.electricW / L_SUN);
    document.getElementById("halo-energy").textContent = formatSci(budget.energyWhYear, "Wh/yr");
    document.getElementById("halo-cost").textContent = formatUsd(budget.totalUsd);
    const earthUseWh = EARTH_ENERGY.useTWh * 1e12;
    document.getElementById("halo-vs-earth").textContent = formatVsEarth(budget.energyWhYear, earthUseWh);
    const laserStats = document.getElementById("halo-laser-stats");
    laserStats.hidden = !haloLasers;
    if (!haloLasers || !arrayS.haloXfer) return;
    const xfer = arrayS.haloXfer;
    document.getElementById("halo-laser").textContent = formatSci(xfer.laserW, "W");
    document.getElementById("halo-moon").textContent = formatSci(xfer.receivedW, "W");
    document.getElementById("halo-laser-note").textContent = `${xfer.okN} / ${xfer.n} routed`;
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
        lagrangeHits, lagrangeFocus,
      );
    }
    if (showEM) {
      const moon = BODIES.find((b) => b.name === "Moon");
      const L = earthMoonLagrange();
      [fi, li] = appendLagrangeZones(
        zoneFillData, fi, zoneLineData, li,
        visOrbitRadius(moon), bodyAngle(moon, t), moon.inc ?? 0, moon.node ?? 0,
        positions[moon.parent], L, visBodyRadius(moon), "em",
        lagrangeHits, lagrangeFocus,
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
    intercepted += arrayPowerTotal + dysonIncidentW + haloIncidentW;
    const escaped = Math.max(0, L_SUN - intercepted);
    document.getElementById("e-esc").textContent = formatSci(escaped, "W");
    document.getElementById("e-esc-pct").textContent = formatFracPct(escaped / L_SUN);
    document.getElementById("e-int").textContent = formatSci(intercepted, "W");
    document.getElementById("e-int-pct").textContent = formatFracPct(intercepted / L_SUN);
    document.getElementById("e-dyson").textContent = formatSci(dysonIncidentW, "W");
    document.getElementById("e-dyson-pct").textContent = formatFracPct(dysonIncidentW / L_SUN);
    document.getElementById("e-halo").textContent = formatSci(haloIncidentW, "W");
    document.getElementById("e-halo-pct").textContent = formatFracPct(haloIncidentW / L_SUN);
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
    const origin = cameraTarget();
    updateDyson(origin);
    updateHalo(origin);
    if (!paused) {
      moonStoredWh += moonReceivedW * (dt * speed / YEAR) * ARRAY_TECH.hoursPerYear;
      if (enabledArrays.size || (dysonLasers && dysonCoverage > 0) || (haloLasers && haloN > 0)) {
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

    if (dysonIndexCount > 0) {
      pass.setPipeline(dysonPipeline);
      pass.setBindGroup(0, lineBindGroup);
      pass.setVertexBuffer(0, dysonMeshVB);
      pass.setIndexBuffer(dysonMeshIB, "uint16");
      pass.drawIndexed(dysonIndexCount);
    }

    if (haloCount > 0) {
      pass.setPipeline(arrayPipeline);
      pass.setBindGroup(0, haloBindGroup);
      pass.setVertexBuffer(0, hwQuadMesh.vb);
      pass.setIndexBuffer(hwQuadMesh.ib, "uint16");
      pass.drawIndexed(hwQuadMesh.indices, haloCount, 0, 0, 0);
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
