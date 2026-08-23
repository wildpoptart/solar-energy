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
