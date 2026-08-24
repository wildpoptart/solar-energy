# Solar System Energy

A browser WebGPU simulation of the solar system: orbits, sunlight interception, Lagrange-point collectors, and laser transfer to the lunar far side.

![Solar System Energy](webview.png)

The view is compressed by default so the whole system fits on screen. **Real size** (HUD) switches to true radii and true AU spacing. Watts, AU, and Lagrange distances always use real radii and masses.

## Requirements

- A WebGPU browser (Chrome or Edge). Firefox needs WebGPU enabled.
- Serve over `http://localhost` (or HTTPS). Opening `index.html` as a file usually fails because `navigator.gpu` is blocked.

## Run

From this folder:

```bash
python -m http.server 5173
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/).

No build step and no npm install. `index.html` loads `main.js` as an ES module.

## Controls

| Action | What it does |
| --- | --- |
| Drag | Orbit the camera |
| Scroll | Zoom. With **Real size** on, you can pull back far enough to fit Pluto and the Kuiper belt in one view. |
| Click a body (or its row in Energy) | Follow that body; click again to return to the Sun |
| Pause / speed | Freeze or speed up orbits |
| Show asteroid belts | Main belt and Kuiper belt rocks, rings, and their energy share |
| Show rays | Sample rays from the Sun |
| Hide missed rays | Keep only rays that hit something |
| Hide asteroid rays | Drop belt sample rays |
| Show array rays | Rays aimed at enabled collectors |
| Stars | Background star field |
| Sun ahead | While following a body or array, keep it centered with the Sun in front of it. Off keeps the current world-fixed orbit. |
| Real size | True radii and true AU spacing (Earth = 1 AU). L1/L2 sit outside the globe. Off keeps the compressed layout. |
| Scenario (Arrays panel) | Apply a prebuilt collector setup; **Custom** keeps your edits |

## What it models

**Energy.** Rays leave the Sun. The panel reports solar luminosity, power that still escapes past Pluto, and power intercepted by planets, the Moon, and both asteroid belts. Planet absorption uses real physical radii and Bond albedos; the 3D spheres are only visual.

**Belts.** The main belt (Mars–Jupiter) and the classical Kuiper belt (Neptune out to the Kuiper cliff) are covering estimates, not a rock-by-rock census. A few thousand drawn rocks stand in for the populations below.

| | Main belt | Kuiper belt (classical) |
| --- | --- | --- |
| Extent (physics) | ~2.2–3.2 AU (covering at 2.7 AU) | 30–50 AU (covering at 42 AU) |
| Objects | ~1.3×10⁶ with D ≥ 1 km; ~2×10⁷ at D ≥ 100 m | ~10⁵ with D ≥ 100 km; ~3×10⁷ with D ≥ 1 km |
| Covering | ~10⁷ km², albedo ~0.09, i ≲ 15° | ~8×10⁸ km², albedo ~0.10, i ≲ 20° |

Kuiper D ≥ 1 km is uncertain by about 10× (size distribution flattens below ~100 km). The scattered disk and Oort cloud are not included.

**Lagrange arrays.** On the Lagrange tab, follow a planet, then enable collectors at L1–L5 (Sun–planet) or Earth–Moon L points. The Arrays **Scenario** menu can turn on every point, or every L1 / L2 / L3 / L4 / L5 at once. Collectors face the Sun. Size is array diameter in 100-yard steps. Power includes planet/Moon eclipses (umbra and penumbra). L2 is behind the planet: Mercury–Earth still see a ring of sun at the collinear point; Mars and outward that point is in umbra unless the array is wide enough to see around the shadow. The Lagrange tab shows **L2 vs umbra** for the followed planet.

Default drawing enlarges planets and compresses orbits so the whole system fits on screen. Mercury is farther from the Sun than a linear AU scale (0.53 of Earth’s orbit instead of 0.39). **Real size** uses true radii **and** true AU spacing (Earth stays at 8 vis units = 1 AU, so Mercury is at 0.387 AU and Pluto at ~39.5 AU). Planets look tiny; zoom out from the Sun or follow a body. Watts still use real km.

Cost is hardware + launch only (~32% space PV, ~$250/m², ~1.5 kg/m², ~$1,500/kg). Assembly and beaming are not in the dollar figure. Totals compare yearly electric output to Earth’s 2024 electricity use (~28,500 TWh) and generation (~30,700 TWh).

### 2× Earth’s electricity, fewest stations, smallest arrays

Earth’s 2024 electricity use in this app is **28,534 TWh/yr**. Twice that is **57,068 TWh/yr**, or **6.51 TW** of continuous electric power. At 32% cells that is **20.3 TW** of sunlight on the collectors.

One station is enough. The smallest collector is **Mercury L1** (0.386 AU, ~9,150 W/m², planet behind the array so it does not eclipse the cells). Turn on **Real size** to see that point outside Mercury.

| | Mercury L1 | Earth L1 (for scale) |
| --- | --- | --- |
| Array | **2,220 km²**, **53 km** across (58,200 yd) | 14,700 km², 137 km across |
| vs zone | Mercury’s L1 circle is ~441,000 km across; this array is a speck | Earth L1 is ~3 million km across |
| Mass / cost | ~3.3 million tonnes; ~$5.6 trillion | ~22 million tonnes; ~$37 trillion |

Venus L1 is the next-smallest (~99 km across, ~7,670 km²). Heat, station-keeping, and packing factor are not modeled; Mercury L1 is a brutal thermal environment.

**In the app:** Solar arrays panel → **Scenario** → **2× Earth electricity — Mercury L1**. That enables only Mercury L1, turns on **Real size**, sets size to ~58,200 yd (53 km), and follows the station. **Arrays vs Earth** should read about **2×**. Largest circle does not matter for L1. Choosing **Custom** leaves the current arrays in place so you can edit them.

**Moon tab.** Enabled arrays can beam to a far-side pad (anti-Earth). Each collector has two opposite reflector arms on the back; the beam uses the arm on the target’s side. Routing is array → (optional Mercury/Venus L3/L4/L5 hop if the Sun or another collector is in the way) → Earth–Moon L4 or L5 → L2 → a low-orbit drop mirror → pad. Beams may dock at a boom port and prefer not to punch through other collectors. **All Lagrange points** fills every zone, so that wall has no gap; those lasers still draw, routing around the Sun and planets even if they cross other arrays. Heat is not modeled.

Conversion: DC→laser 55%, each mirror 98%, receiver 50%.

## Layout

```
index.html          UI, HUD, panels
main.js             WebGPU session, energy sample, HUD
src/math.js         mat4, RNG, rays, boom frames
src/format.js       Scientific notation, yards, TWh, USD
src/geometry.js     Mesh builders
src/scene.js        Bodies, belts, vis scale constants
src/scenarios.js    Array scenarios and size sliders
src/arrays.js       Enabled collectors, beams, moon pad hardware
src/zones.js        Lagrange zone discs and tadpoles
src/shaders.js      WGSL programs
src/ui-panels.js    Panel collapse and tabs
src/lagrange.js     CR3BP L-points, array economics, opaque LOS / beam path
src/ephemeris.js    JPL Keplerian elements (J2000)
```

The live app is `index.html` + `main.js` + the `src/` modules.
