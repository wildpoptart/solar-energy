const SUP = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"];
function toSup(n) {
  return String(n).replace(/-/g, "⁻").replace(/\d/g, (d) => SUP[d]);
}
export function formatSci(x, unit = "") {
  if (!(x > 0)) return `0${unit ? " " + unit : ""}`;
  const e = Math.floor(Math.log10(x));
  const m = x / 10 ** e;
  return `${m.toFixed(2)}×10${toSup(e)}${unit ? " " + unit : ""}`;
}
export function formatFracPct(frac) {
  if (!(frac > 0)) return "0%";
  if (frac > 0.5) {
    const leftover = (1 - frac) * 100;
    if (leftover < 0.01) return `~100% − ${formatSci(leftover)}%`;
    return `${(frac * 100).toFixed(4)}%`;
  }
  const pct = frac * 100;
  if (pct >= 0.001) return `${pct.toFixed(4)}%`;
  return `${formatSci(pct)}%`;
}

const SCALE_NAMES = [
  "thousand", "million", "billion", "trillion", "quadrillion",
  "quintillion", "sextillion", "septillion", "octillion", "nonillion",
  "decillion", "undecillion", "duodecillion", "tredecillion",
  "quattuordecillion", "quindecillion", "sexdecillion", "septendecillion",
  "octodecillion", "novemdecillion", "vigintillion",
];
export const YARD_KM = 0.9144 / 1000;
export const ARRAY_SIZE_STEP_YD = 100;
export const ARRAY_SIZE_SLIDER_MAX = 1000;

function formatNamedNumber(x) {
  if (!(x > 0)) return "0";
  if (x < 1e3) return Math.round(x).toLocaleString();
  let group = Math.floor(Math.log10(x) / 3);
  if (group > SCALE_NAMES.length) group = SCALE_NAMES.length;
  const scaled = x / 10 ** (group * 3);
  const n = scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
  return `${n} ${SCALE_NAMES[group - 1]}`;
}

export function formatUsd(x) {
  if (!(x > 0)) return "$0";
  return `$${formatNamedNumber(x)}`;
}

export function formatYards(yd) {
  const km = yd * YARD_KM;
  const ydText = yd < 1e6
    ? `${Math.round(yd).toLocaleString()} yd`
    : `${formatNamedNumber(yd)} yd`;
  let kmText;
  if (km < 1) kmText = `${Math.round(km * 1000)} m`;
  else if (km < 1000) kmText = `${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString()} km`;
  else kmText = `${formatNamedNumber(km)} km`;
  return `${ydText} · ${kmText}`;
}

export function formatTWhYear(twh) {
  if (!(twh > 0)) return "0 TWh/yr";
  if (twh >= 1e6) return `${formatNamedNumber(twh)} TWh/yr`;
  if (twh >= 100) return `${Math.round(twh).toLocaleString()} TWh/yr`;
  if (twh >= 1) return `${twh.toFixed(1)} TWh/yr`;
  if (twh >= 0.01) return `${twh.toFixed(2)} TWh/yr`;
  return `${twh.toPrecision(2)} TWh/yr`;
}

export function formatVsEarth(collectedWh, earthWh) {
  if (!(earthWh > 0) || !(collectedWh > 0)) return "0%";
  const ratio = collectedWh / earthWh;
  if (ratio >= 10) return `${formatNamedNumber(ratio)}×`;
  if (ratio >= 1) return `${ratio.toFixed(2)}×`;
  return formatFracPct(ratio);
}
