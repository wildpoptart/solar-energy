const DEG = Math.PI / 180;

function wrap360(x) {
  x %= 360;
  return x < 0 ? x + 360 : x;
}

function wrapPi(rad) {
  const t = (rad + Math.PI) % (Math.PI * 2);
  return t < 0 ? t + Math.PI : t - Math.PI;
}

function eccentricAnomaly(M, e) {
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 12; i++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-12) break;
  }
  return E;
}

// JPL Keplerian elements, mean ecliptic and equinox of J2000.
// a (AU), e, I/L/peri/node (deg), rates per Julian century. Valid ~1800–2050.
const PLANETS = {
  Mercury: { a: 0.38709927, da: 0.00000037, e: 0.20563593, de: 0.00001906, I: 7.00497902, dI: -0.00594749, L: 252.25032350, dL: 149472.67411175, peri: 77.45779628, dperi: 0.16047689, node: 48.33076593, dnode: -0.12534081 },
  Venus: { a: 0.72333566, da: 0.00000390, e: 0.00677672, de: -0.00004107, I: 3.39467605, dI: -0.00078890, L: 181.97909950, dL: 58517.81538729, peri: 131.60246718, dperi: 0.00268329, node: 76.67984255, dnode: -0.27769418 },
  Earth: { a: 1.00000261, da: 0.00000562, e: 0.01671123, de: -0.00004392, I: -0.00001531, dI: -0.01294668, L: 100.46457166, dL: 35999.37244981, peri: 102.93768193, dperi: 0.32327364, node: 0, dnode: 0 },
  Mars: { a: 1.52371034, da: 0.00001847, e: 0.09339410, de: 0.00007882, I: 1.84969142, dI: -0.00813131, L: -4.55343205, dL: 19140.30268499, peri: -23.94362959, dperi: 0.44441088, node: 49.55953891, dnode: -0.29257343 },
  Jupiter: { a: 5.20288700, da: -0.00011607, e: 0.04838624, de: -0.00013253, I: 1.30439695, dI: -0.00183714, L: 34.39644051, dL: 3034.74612775, peri: 14.72847983, dperi: 0.21252668, node: 100.47390909, dnode: 0.20469106 },
  Saturn: { a: 9.53667594, da: -0.00125060, e: 0.05386179, de: -0.00050991, I: 2.48599187, dI: 0.00193609, L: 49.95424423, dL: 1222.49362201, peri: 92.59887831, dperi: -0.41897216, node: 113.66242448, dnode: -0.28867794 },
  Uranus: { a: 19.18916464, da: -0.00196176, e: 0.04725744, de: -0.00004397, I: 0.77263783, dI: -0.00242939, L: 313.23810451, dL: 428.48202785, peri: 170.95427630, dperi: 0.40805281, node: 74.01692503, dnode: 0.04240589 },
  Neptune: { a: 30.06992276, da: 0.00026291, e: 0.00859048, de: 0.00005105, I: 1.77004347, dI: 0.00035372, L: -55.12002969, dL: 218.45945325, peri: 44.96476227, dperi: -0.32241464, node: 131.78422574, dnode: -0.00508664 },
  Pluto: { a: 39.48211675, da: -0.00031596, e: 0.24882730, de: 0.00005170, I: 17.14001206, dI: 0.00004818, L: 238.92903833, dL: 145.20780515, peri: 224.06891629, dperi: -0.04062942, node: 110.30393684, dnode: -0.01183482 },
};

function planetLongitude(el, T) {
  const e = el.e + el.de * T;
  const L = wrap360(el.L + el.dL * T) * DEG;
  const peri = wrap360(el.peri + el.dperi * T) * DEG;
  const M = wrapPi(L - peri);
  const E = eccentricAnomaly(M, e);
  const nu = 2 * Math.atan2(
    Math.sqrt(1 + e) * Math.sin(E / 2),
    Math.sqrt(1 - e) * Math.cos(E / 2),
  );
  return wrapPi(peri + nu);
}

function moonLongitude(T) {
  const Lp = (218.3164477 + 481267.88123421 * T) * DEG;
  const D = (297.8501921 + 445267.1114034 * T) * DEG;
  const M = (357.5291092 + 35999.0502909 * T) * DEG;
  const Mp = (134.9633964 + 477198.867398 * T) * DEG;
  const lon =
    Lp +
    6.289 * DEG * Math.sin(Mp) +
    1.274 * DEG * Math.sin(2 * D - Mp) +
    0.658 * DEG * Math.sin(2 * D) +
    0.214 * DEG * Math.sin(2 * Mp) -
    0.186 * DEG * Math.sin(M) -
    0.114 * DEG * Math.sin(2 * (93.2720950 + 483202.0175233 * T) * DEG);
  return wrapPi(lon);
}

export function daysSinceJ2000(date = new Date()) {
  return (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000;
}

/** r along argument of latitude u, inclination i, node Ω → sim coords (Y = ecliptic north). */
export function eclipticToSim(r, u, inc, node) {
  const cu = Math.cos(u);
  const su = Math.sin(u);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);
  const cO = Math.cos(node);
  const sO = Math.sin(node);
  const x = r * (cO * cu - sO * su * ci);
  const yEcl = r * (sO * cu + cO * su * ci);
  const zEcl = r * (su * si);
  return [x, zEcl, yEcl];
}

export function computeOrbitElements(date = new Date()) {
  const T = daysSinceJ2000(date) / 36525;
  const out = { Sun: { u0: 0, inc: 0, node: 0, lon0: 0 } };
  for (const [name, el] of Object.entries(PLANETS)) {
    const e = el.e + el.de * T;
    const inc = (el.I + el.dI * T) * DEG;
    const L = wrap360(el.L + el.dL * T) * DEG;
    const peri = wrap360(el.peri + el.dperi * T) * DEG;
    const node = wrap360(el.node + el.dnode * T) * DEG;
    const w = peri - node;
    const M = wrapPi(L - peri);
    const E = eccentricAnomaly(M, e);
    const nu = 2 * Math.atan2(
      Math.sqrt(1 + e) * Math.sin(E / 2),
      Math.sqrt(1 - e) * Math.cos(E / 2),
    );
    out[name] = { u0: wrapPi(w + nu), inc, node, lon0: wrapPi(peri + nu) };
  }
  const nodeM = wrap360(125.0445479 - 1934.1362608 * T) * DEG;
  const uM = wrap360(93.2720950 + 483202.0175233 * T) * DEG;
  out.Moon = {
    u0: wrapPi(uM),
    inc: 5.1453964 * DEG,
    node: nodeM,
    lon0: moonLongitude(T),
  };
  return out;
}

export function computeLongitudes(date = new Date()) {
  const el = computeOrbitElements(date);
  const lons = {};
  for (const [name, o] of Object.entries(el)) lons[name] = o.lon0;
  return lons;
}
