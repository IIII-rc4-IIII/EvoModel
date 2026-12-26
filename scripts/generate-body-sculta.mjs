/**
 * Parametric Class-A Spline Generator for 2013 Mitsubishi Lancer CJ Activ/VR Exterior (v2)
 * Outputs cad/01_exterior_body.sculta with:
 *  - Seamless 1-piece spline greenhouse dome (smooth roof-to-pillar transition, zero roof-rack ridges!)
 *  - Flush-carved window moldings (B-pillars + CJ rear quarter-window dividers carved from canopy!)
 *  - Aligned lower sill/skirt ground line (zero protruding lower blocks in front/rear views!)
 *  - Authentic CJ Lancer headlight-to-grille alignment (headlight straddles upper grille bar, bright chrome parabolic reflectors + projector + z-fight-free amber side marker)
 *  - Authentic flush dual-ring raptor-eye taillights & z-fight-free recessed bumper reflectors
 */
import fs from 'node:fs';
import path from 'node:path';

const outPath = path.resolve(import.meta.dirname, '..', 'cad', '01_exterior_body.sculta');

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function evalCurve(knots, x) {
  if (x <= knots[0][0]) return knots[0][1];
  if (x >= knots[knots.length - 1][0]) return knots[knots.length - 1][1];
  let i = 0;
  while (i < knots.length - 2 && x > knots[i + 1][0]) i++;
  const p0 = knots[Math.max(0, i - 1)];
  const p1 = knots[i];
  const p2 = knots[i + 1];
  const p3 = knots[Math.min(knots.length - 1, i + 2)];

  const h = p2[0] - p1[0];
  const t = (x - p1[0]) / Math.max(1e-6, h);

  const m1 = ((p2[1] - p0[1]) / Math.max(1e-6, p2[0] - p0[0])) * h;
  const m2 = ((p3[1] - p1[1]) / Math.max(1e-6, p3[0] - p1[0])) * h;

  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * p1[1] +
    (t3 - 2 * t2 + t) * m1 +
    (-2 * t3 + 3 * t2) * p2[1] +
    (t3 - t2) * m2
  );
}

// --- 1. Longitudinal Master Profile Curves of the 2013 CJ Lancer Sedan (Official 4570x1760x1480 mm) ---
const zTopKnots = [
  [-2.285, 0.740],
  [-2.235, 0.910],
  [-2.140, 0.995],
  [-1.920, 1.022],
  [-1.620, 1.036], // High CJ rear deck / rear glass base
  [-1.150, 1.018],
  [-0.500, 0.992],
  [ 0.250, 0.970],
  [ 0.960, 0.960], // Raised windshield cowl base (true 66% beltline-to-height ratio!)
  [ 1.335, 0.910],
  [ 1.680, 0.842],
  [ 1.980, 0.762],
  [ 2.180, 0.702], // Aggressive diving shark-nose hood brow
  [ 2.260, 0.662],
  [ 2.285, 0.595],
];

// Consistent flat lower ground line (Z = 0.152) across bumpers and rocker sills
const zBotKnots = [
  [-2.285, 0.260],
  [-2.220, 0.195],
  [-2.020, 0.165],
  [-1.650, 0.156],
  [-0.950, 0.152],
  [ 0.000, 0.152],
  [ 0.980, 0.152],
  [ 1.680, 0.152],
  [ 2.060, 0.152],
  [ 2.220, 0.158],
  [ 2.268, 0.195],
  [ 2.285, 0.340],
];

function evalHalfWidth(x) {
  const blisterF = 0.022 * Math.exp(-Math.pow((x - 1.335) / 0.44, 2));
  const blisterR = 0.024 * Math.exp(-Math.pow((x + 1.300) / 0.46, 2));
  let baseW = 0.866 + blisterF + blisterR;

  if (x > 1.72) {
    const u = clamp((x - 1.72) / (2.290 - 1.72), 0, 0.998);
    baseW *= Math.pow(1 - Math.pow(u, 2.35), 0.44);
  }
  if (x < -1.74) {
    const u = clamp((-1.74 - x) / (2.290 - 1.74), 0, 0.998);
    baseW *= Math.pow(1 - Math.pow(u, 2.50), 0.40);
  }
  return Math.max(0.16, baseW);
}

function evalBeltZ(x) {
  const t = clamp((2.14 - x) / 4.28, 0, 1);
  return 0.695 + 0.295 * Math.pow(t, 0.86);
}

function buildLowerSection(x) {
  const zb = evalCurve(zBotKnots, x);
  const zt = evalCurve(zTopKnots, x);
  const wm = evalHalfWidth(x);
  const zBelt = Math.min(zt - 0.024, Math.max(zb + 0.14, evalBeltZ(x)));

  const wBot = wm * 0.86;
  const wSill = wm * 0.975;
  const wBelt = wm * 0.962;
  const wDeckEdge = wm * (x > 1.04 ? 0.82 : 0.885);

  // Subtle smooth hood V-character crown sweeping toward upper Jet Fighter grille corners (zero step ridges!)
  const hoodFactor = smoothstep(0.96, 1.24, x) * (1 - smoothstep(2.06, 2.26, x));
  const hoodRidgeW = lerp(0.58, 0.31, clamp((x - 0.96) / 1.30, 0, 1)) * (wm / 0.866);

  const half = [];
  const zSill = zb + (zt - zb) * 0.13;
  const zDoorMid = zb + (zBelt - zb) * 0.55;
  const zKatana = zBelt - 0.032;

  half.push([0.0, zb]);
  half.push([wBot * 0.55, zb + 0.003]);
  half.push([wBot, zb + 0.012]);
  half.push([wSill, zSill]);
  half.push([wm * 0.994, lerp(zSill, zDoorMid, 0.5)]);
  half.push([wm, zDoorMid]);
  half.push([lerp(wm, wBelt, 0.45), lerp(zDoorMid, zKatana, 0.62)]);
  half.push([wBelt + 0.003, zKatana]);
  half.push([wBelt, zBelt]);
  half.push([lerp(wBelt, wDeckEdge, 0.52), lerp(zBelt, zt, 0.48)]);
  half.push([wDeckEdge, lerp(zBelt, zt, 0.82)]);

  if (hoodFactor > 0.05 && hoodRidgeW < wDeckEdge - 0.05) {
    half.push([hoodRidgeW + 0.035, zt - 0.003 + hoodFactor * 0.003]);
    half.push([hoodRidgeW, zt - 0.001 + hoodFactor * 0.005]);
    half.push([hoodRidgeW * 0.5, zt - 0.001]);
  } else {
    half.push([wDeckEdge * 0.52, zt - 0.002]);
  }
  half.push([0.0, zt]);

  const ring = [];
  for (let i = 0; i < half.length; i++) {
    ring.push([(-half[i][1]).toFixed(4), half[i][0].toFixed(4)]);
  }
  for (let i = half.length - 2; i >= 1; i--) {
    ring.push([(-half[i][1]).toFixed(4), (-half[i][0]).toFixed(4)]);
  }
  return ring;
}

const xStations = [
  -2.285, -2.255, -2.220, -2.170, -2.100, -2.010, -1.900, -1.770,
  -1.620, -1.460, -1.300, -1.160, -1.030, -0.900, -0.770, -0.640,
  -0.510, -0.380, -0.250, -0.120,  0.000,  0.130,  0.260,  0.390,
   0.520,  0.650,  0.780,  0.900,  1.020,  1.150,  1.250,  1.335,
   1.480,  1.620,  1.750,  1.860,  1.960,  2.045,  2.115,  2.175,
   2.222,  2.258,  2.276,  2.285,
];

// --- 2. Authentic 2013 CJ Lancer Low-Profile Sleek Greenhouse Dome (30-deg Raked Windshield, 1480 mm Roof) ---
const canopyKnotsZ = [
  [-1.68, 1.020],
  [-1.44, 1.155],
  [-1.18, 1.295],
  [-0.92, 1.405],
  [-0.64, 1.464],
  [-0.28, 1.480], // Official factory overall height = 1,480 mm!
  [ 0.04, 1.468],
  [ 0.24, 1.428], // Sleek windshield header
  [ 0.46, 1.305],
  [ 0.68, 1.180],
  [ 0.88, 1.062],
  [ 1.05, 0.955], // Forward-positioned windshield cowl (~30-deg sleek rake!)
];

function buildCanopySection(x, inset = 0) {
  const zPeak = evalCurve(canopyKnotsZ, x) - inset;
  const zBase = Math.min(zPeak - 0.036, evalBeltZ(x) - 0.030);
  // Wide athletic CJ Lancer greenhouse sitting flush with the door shoulders (zero pinched turret!)
  const fTaper = x > 0.24 ? 1 - 0.055 * Math.pow((x - 0.24) / 0.83, 1.45) : 1;
  const rTaper = x < -0.78 ? 1 - 0.088 * Math.pow((-0.78 - x) / 0.92, 1.45) : 1;
  const wBase = 0.818 * fTaper * rTaper - inset;
  const wRoof = 0.638 * fTaper * rTaper - inset;

  const h = Math.max(0.032, zPeak - zBase);
  const half = [
    [0.0, zBase],
    [wBase, zBase],
    [lerp(wBase, wRoof, 0.14), zBase + h * 0.20],
    [lerp(wBase, wRoof, 0.34), zBase + h * 0.44],
    [lerp(wBase, wRoof, 0.58), zBase + h * 0.68],
    [lerp(wBase, wRoof, 0.82), zBase + h * 0.85],
    [wRoof,                    zBase + h * 0.935],
    [wRoof * 0.76,             zBase + h * 0.975],
    [wRoof * 0.42,             zBase + h * 0.993],
    [0.0, zPeak],
  ];
  const ring = [];
  for (let i = 0; i < half.length; i++) {
    ring.push([(-half[i][1]).toFixed(4), Math.max(0, half[i][0]).toFixed(4)]);
  }
  for (let i = half.length - 2; i >= 1; i--) {
    ring.push([(-half[i][1]).toFixed(4), (-Math.max(0, half[i][0])).toFixed(4)]);
  }
  return ring;
}

const canopyStations = [
  -1.66, -1.52, -1.36, -1.20, -1.04, -0.88, -0.70, -0.50, -0.28,
  -0.04,  0.16,  0.32,  0.48,  0.64,  0.78,  0.92,  1.04,
];

// Sleek Low-Profile 2013 CJ Lancer Side-Window Daylight Opening (height ~380 mm = 25.6% of total car height!)
const sideWinPoly = [
  [ 0.76, 0.968],
  [ 0.78, 0.992],
  [ 0.58, 1.132],
  [ 0.38, 1.265],
  [ 0.20, 1.352],
  [ 0.00, 1.380],
  [-0.28, 1.386],
  [-0.62, 1.374],
  [-0.84, 1.334],
  [-1.04, 1.230],
  [-1.18, 1.115],
  [-1.24, 1.048],
  [-1.20, 1.030],
  [-0.86, 1.018],
  [-0.08, 0.992],
];

const sideWinFrameOuter = [
  [ 0.80, 0.946],
  [ 0.82, 0.992],
  [ 0.61, 1.148],
  [ 0.40, 1.284],
  [ 0.21, 1.374],
  [ 0.00, 1.404],
  [-0.28, 1.410],
  [-0.63, 1.398],
  [-0.86, 1.356],
  [-1.07, 1.248],
  [-1.22, 1.130],
  [-1.28, 1.046],
  [-1.23, 1.008],
  [-0.86, 0.996],
  [-0.08, 0.968],
];

function buildRoundedTrapezoid(wBot, wTop, zBot, zTop, r, segsCorner = 6) {
  const corners = [
    { cx: -wBot + r, cz: zBot + r, a0: 180, a1: 270 },
    { cx:  wBot - r, cz: zBot + r, a0: 270, a1: 360 },
    { cx:  wTop - r, cz: zTop - r, a0: 0,   a1: 90  },
    { cx: -wTop + r, cz: zTop - r, a0: 90,  a1: 180 },
  ];
  const pts = [];
  for (const c of corners) {
    for (let i = 0; i <= segsCorner; i++) {
      const rad = ((c.a0 + ((c.a1 - c.a0) * i) / segsCorner) * Math.PI) / 180;
      pts.push([(c.cx + r * Math.cos(rad)).toFixed(4), (c.cz + r * Math.sin(rad)).toFixed(4)]);
    }
  }
  return pts;
}

function fmtSectionList(stations, builderFn) {
  return stations
    .map((st) => {
      const xVal = typeof st === 'number' ? st : st.x;
      const pts = builderFn(st)
        .map(([a, b]) => `(${a}, ${b})`)
        .join(', ');
      return `  (${xVal.toFixed(4)}, [${pts}])`;
    })
    .join(',\n');
}

function fmtPoly(pts) {
  return '[' + pts.map(([a, b]) => `(${Number(a).toFixed(4)}, ${Number(b).toFixed(4)})`).join(', ') + ']';
}

// Jet Fighter Chrome Grille: Z = 0.200 to 0.605 (top bar aligns right with upper-inner corner of Shark-Eye headlights!)
const grilleOuterPts = buildRoundedTrapezoid(0.418, 0.314, 0.200, 0.605, 0.038, 5);
const grilleInnerPts = buildRoundedTrapezoid(0.386, 0.285, 0.228, 0.578, 0.026, 5);

const scultaCode = `# AUTO-GENERATED BY scripts/generate-body-sculta.mjs (v2)
# 2013 Mitsubishi Lancer CJ Activ/VR Sedan — Seamless Class-A Exterior & Authentic Multi-Chamber Lights

smooth(28)

ax_f = 1.335
ax_r = -1.300
tire_r = 0.326
arch_r = 0.368

# --- 1. Master Spline-Curved Lower Fuselage ---
_master_lower = loft([
${fmtSectionList(xStations, buildLowerSection)}
], segs=32) | rot(0, 90, 0)

_master_lower_inset = _master_lower | move(0, 0, -0.55) | scale(0.986, 0.968, 0.960) | move(0, 0, 0.55)
_flush_outer_skin = _master_lower | cut(_master_lower_inset)

# --- 2. Seamless 1-Piece Greenhouse Dome + Flush Curved Glass + Flush Carved Window Moldings ---
_dome_outer = loft([
${fmtSectionList(canopyStations, (x) => buildCanopySection(x, 0.000))}
], segs=28) | rot(0, 90, 0)

_dome_glass_outer = loft([
${fmtSectionList(canopyStations, (x) => buildCanopySection(x, 0.014))}
], segs=28) | rot(0, 90, 0)

_dome_inner = loft([
${fmtSectionList(canopyStations, (x) => buildCanopySection(x, 0.038))}
], segs=28) | rot(0, 90, 0)

# Wide Sleek Windshield & Fastback Rear-Window Aperture Cutters (crisp ~65 mm A-pillars & ~105 mm C-pillars!)
_ws_aperture = loft([
  (0.952, [(0.74, -0.695), (1.16, -0.695), (1.16, 0.695), (0.74, 0.695)]),
  (1.190, [(0.42, -0.645), (0.86, -0.645), (0.86, 0.645), (0.42, 0.645)]),
  (1.412, [(0.14, -0.562), (0.48, -0.562), (0.48, 0.562), (0.14, 0.562)])
])

_rg_aperture = loft([
  (1.020, [(-1.78, -0.655), (-1.30, -0.655), (-1.30, 0.655), (-1.78, 0.655)]),
  (1.220, [(-1.52, -0.608), (-1.02, -0.608), (-1.02, 0.608), (-1.52, 0.608)]),
  (1.412, [(-1.16, -0.542), (-0.76, -0.542), (-0.76, 0.542), (-1.16, 0.542)])
])

# Smooth 15-point Rounded Side-Window Arch Aperture (low-profile 380 mm glass opening!)
_sw_aperture = extrude2d(${fmtPoly(sideWinPoly)}, -1.10, 1.10) | rot(90, 0, 0)

body_greenhouse = _dome_outer
  | cut([_dome_inner, _ws_aperture, _rg_aperture, _sw_aperture])
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/shell")
  | pivot((-0.25, 0, 1.24))

# Flush Curved Tinted Glass Panels
_glass_shell = _dome_glass_outer | cut(_dome_inner)

windshield = _glass_shell
  | intersect(_ws_aperture)
  | mat("glass_tint", color=(0.07, 0.12, 0.18), roughness=0.03, metallic=0.08, transmission=0.74, ior=1.52, alpha=0.44)
  | group("glass/windshield")
  | pivot((0.62, 0, 1.20))

rear_glass = _glass_shell
  | intersect(_rg_aperture)
  | mat("glass_tint", color=(0.06, 0.10, 0.16), roughness=0.03, metallic=0.08, transmission=0.70, ior=1.52, alpha=0.48)
  | group("glass/rear_glass")
  | pivot((-1.28, 0, 1.22))

side_windows = _glass_shell
  | intersect(_sw_aperture)
  | cut(box(2.15, 0.98, 0.70, at=(-0.22, 0, 1.18)))
  | mat("glass_tint", color=(0.07, 0.12, 0.18), roughness=0.03, metallic=0.08, transmission=0.72, ior=1.52, alpha=0.46)
  | group("glass/side_windows")
  | pivot((-0.22, 0, 1.18))

# 100% Flush Matte-Black Full Side-Window Perimeter Surround + Swept B-Pillars + CJ Rear Quarter-Window Dividers!
_molding_shell = (_dome_outer | scale(1.002, 1.003, 1.002)) | cut(_dome_inner)
_sw_frame_outer = extrude2d(${fmtPoly(sideWinFrameOuter)}, -1.10, 1.10) | rot(90, 0, 0)
_sw_perimeter_ring = (_sw_frame_outer | cut(_sw_aperture)) | cut(box(2.25, 1.02, 0.75, at=(-0.22, 0, 1.18)))
_bpillar_slice = ((box(0.084, 1.76, 0.56) | rot(0, -5, 0) | move(-0.06, 0, 1.18)) | cut(box(0.24, 1.02, 0.72, at=(-0.06, 0, 1.18)))) | intersect(_sw_frame_outer)
_qbar_slice    = ((box(0.034, 1.76, 0.50) | rot(0, -10, 0) | move(-0.82, 0, 1.18)) | cut(box(0.24, 1.02, 0.72, at=(-0.82, 0, 1.18)))) | intersect(_sw_frame_outer)

window_moldings = _molding_shell
  | intersect(union([_sw_perimeter_ring, _bpillar_slice, _qbar_slice]))
  | mat("trim_black", color=(0.050, 0.055, 0.065), roughness=0.38)
  | group("trim/window_molding")
  | pivot((-0.20, 0, 1.16))

# --- 3. Exact Cutouts for Wheel Arches, Continuous Interior Void, Jet Fighter Grille & Unique Lights ---
_arch_cut_fl = cyl(arch_r, 0.92, segs=48, axis=y, at=(ax_f,  0.62, tire_r))
_arch_cut_fr = cyl(arch_r, 0.92, segs=48, axis=y, at=(ax_f, -0.62, tire_r))
_arch_cut_rl = cyl(arch_r, 0.92, segs=48, axis=y, at=(ax_r,  0.62, tire_r))
_arch_cut_rr = cyl(arch_r, 0.92, segs=48, axis=y, at=(ax_r, -0.62, tire_r))

# Single contoured inner hull void + FULL OPEN-TOP CABIN WELL (Z = 0.23..1.30)!
# Eliminates the horizontal Z=0.90 blue cap across the cabin that previously looked like blue water through the windows!
_contoured_inner_void = _master_lower | move(0, 0, -0.55) | scale(0.966, 0.912, 0.900) | move(0, 0, 0.55)
_cabin_open_well = extrude2d([
  (-1.42, -0.60),
  (-1.08, -0.71),
  ( 0.62, -0.72),
  ( 0.94, -0.62),
  ( 0.94,  0.62),
  ( 0.62,  0.72),
  (-1.08,  0.71),
  (-1.42,  0.60)
], 0.23, 1.36)
_engine_void = box(1.00, 1.16, 0.50, at=(1.35, 0, 0.45))

_grille_outer_poly = ${fmtPoly(grilleOuterPts)}
_grille_inner_poly = ${fmtPoly(grilleInnerPts)}

_grille_cut_clean = extrude2d(_grille_inner_poly, -0.22, 0.25)
  | rot(90, 0, 90)
  | move(0, 0, -0.40)
  | rot(0, 6, 0)
  | move(2.20, 0, 0.40)

# Authentic 2013 CJ Lancer Angry Shark-Eye Headlight Polygon!
# Notice top-inner corner (0.340, 0.606) aligns RIGHT with the upper chrome bar of the Jet Fighter grille (Z=0.605),
# straddling the upper grille corner while sweeping boldly up to (0.795, 0.668) along the front fender!
_hl_poly_l = [
  (0.334, 0.612),
  (0.372, 0.518),
  (0.640, 0.522),
  (0.822, 0.582),
  (0.792, 0.676),
  (0.545, 0.648)
]
_hl_poly_r = [
  (-0.334, 0.612),
  (-0.545, 0.648),
  (-0.792, 0.676),
  (-0.822, 0.582),
  (-0.640, 0.522),
  (-0.372, 0.518)
]
_hl_mask_l   = extrude2d(_hl_poly_l, 1.72, 2.34) | rot(90, 0, 90)
_hl_mask_r   = extrude2d(_hl_poly_r, 1.72, 2.34) | rot(90, 0, 90)
_hl_pocket_l = extrude2d(_hl_poly_l, 1.80, 2.34) | rot(90, 0, 90)
_hl_pocket_r = extrude2d(_hl_poly_r, 1.80, 2.34) | rot(90, 0, 90)

# Sculpted Trapezoidal Lower Fog-Light Pods
_fog_poly_l = [(0.460, 0.215), (0.730, 0.228), (0.748, 0.335), (0.488, 0.324)]
_fog_poly_r = [(-0.460, 0.215), (-0.488, 0.324), (-0.748, 0.335), (-0.730, 0.228)]
_fog_pocket_l = extrude2d(_fog_poly_l, 1.94, 2.32) | rot(90, 0, 90)
_fog_pocket_r = extrude2d(_fog_poly_r, 1.94, 2.32) | rot(90, 0, 90)

# Authentic 2013 CJ Lancer Angular Teardrop / Raptor-Eye Rear Taillights (aligned with raised 1.02 m rear deck!)
_tl_poly_l = [
  (0.275, 0.858),
  (0.325, 0.810),
  (0.822, 0.806),
  (0.838, 0.948),
  (0.575, 0.956),
  (0.330, 0.902)
]
_tl_poly_r = [
  (-0.275, 0.858),
  (-0.330, 0.902),
  (-0.575, 0.956),
  (-0.838, 0.948),
  (-0.822, 0.806),
  (-0.325, 0.810)
]
_tl_mask_l = extrude2d(_tl_poly_l, -2.34, -1.94) | rot(90, 0, 90)
_tl_mask_r = extrude2d(_tl_poly_r, -2.34, -1.94) | rot(90, 0, 90)

# Rear Bumper Reflector Pockets (carved cleanly so reflectors never z-fight!)
_refl_mask = union([
  extrude2d([(0.51, 0.355), (0.71, 0.362), (0.71, 0.392), (0.51, 0.386)], -2.34, -2.05) | rot(90, 0, 90),
  extrude2d([(-0.51, 0.355), (-0.51, 0.386), (-0.71, 0.392), (-0.71, 0.362)], -2.34, -2.05) | rot(90, 0, 90)
])

_rear_plate_cut = box(0.10, 0.44, 0.145, at=(-2.26, 0, 0.455))
_exhaust_cut    = cyl(0.064, 0.34, segs=28, axis=x, at=(-2.20, 0.52, 0.215))

# Crisp 3 mm Door Shutlines (aligned with A/B/C pillars!)
_door_seams_outer = union([
  box(0.006, 1.84, 0.68, at=( 0.78, 0, 0.58)),
  box(0.006, 1.84, 0.70, at=(-0.06, 0, 0.59)),
  box(0.006, 0.16, 0.46, at=(-0.92,  0.84, 0.72)),
  box(0.006, 0.16, 0.46, at=(-0.92, -0.84, 0.72))
]) | cut(box(2.20, 1.66, 0.96, at=(0, 0, 0.58)))

_carved_lower = _master_lower
  | cut([_arch_cut_fl, _arch_cut_fr, _arch_cut_rl, _arch_cut_rr])
  | cut([_contoured_inner_void, _cabin_open_well, _engine_void])
  | cut([_grille_cut_clean, _hl_pocket_l, _hl_pocket_r, _fog_pocket_l, _fog_pocket_r])
  | cut([_tl_mask_l, _tl_mask_r, _refl_mask, _rear_plate_cut, _exhaust_cut, _door_seams_outer])

# --- 4. Flush Exterior Body Panel Splits ---
_mask_front_bumper = box(0.60, 2.10, 0.66, at=(2.06, 0, 0.35))
_mask_hood         = box(1.24, 1.24, 0.38, at=(1.58, 0, 0.87))
_mask_trunk        = box(0.72, 1.16, 0.28, at=(-1.90, 0, 0.99))
_mask_rear_bumper  = box(0.56, 2.10, 0.58, at=(-2.06, 0, 0.43))

front_bumper = _carved_lower
  | intersect(_mask_front_bumper)
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/front_bumper")
  | pivot((2.04, 0, 0.40))

front_air_dams = _master_lower
  | intersect(box(0.44, 1.62, 0.048, at=(2.10, 0, 0.176)))
  | cut(_grille_cut_clean)
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/front_bumper")
  | pivot((2.10, 0, 0.176))

hood = _carved_lower
  | intersect(_mask_hood)
  | cut(_mask_front_bumper)
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/hood")
  | pivot((0.92, 0, 0.85))

trunk = _carved_lower
  | intersect(_mask_trunk)
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/trunk")
  | pivot((-1.56, 0, 0.96))

_diffuser_zone = box(0.36, 1.32, 0.150, at=(-2.20, 0, 0.232))
rear_bumper = _carved_lower
  | intersect(_mask_rear_bumper)
  | cut(_diffuser_zone)
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/rear_bumper")
  | pivot((-2.04, 0, 0.45))

_diffuser_fins = union([
  box(0.08, 0.014, 0.070, at=(-2.23, -0.32 + i * 0.21, 0.215))
  for i in range(4)
])
rear_diffuser = _master_lower
  | intersect(_diffuser_zone)
  | cut(_exhaust_cut)
  | add(_diffuser_fins)
  | mat("trim_black", color=(0.065, 0.070, 0.080), roughness=0.52)
  | group("trim/rear_diffuser")
  | pivot((-2.20, 0, 0.232))

_cut_fb = box(0.594, 2.10, 0.654, at=(2.063, 0, 0.35))
_cut_hd = box(1.234, 1.234, 0.374, at=(1.58, 0, 0.873))
_cut_tk = box(0.714, 1.154, 0.274, at=(-1.903, 0, 0.993))
_cut_rb = box(0.554, 2.10, 0.574, at=(-2.063, 0, 0.43))

body_lower_sides = _carved_lower
  | cut([_cut_fb, _cut_hd, _cut_tk, _cut_rb])
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/shell")
  | pivot((0, 0, 0.62))

def arch_lip(ax, side_sign) = pipe(arch_r + 0.020, arch_r - 0.002, 0.048, segs=48)
  | rot(90, 0, 0)
  | intersect(box(0.82, 0.12, 0.44, at=(0, 0, 0.17)))
  | move(ax, side_sign * 0.848, tire_r)

wheel_arch_lips = union([
  arch_lip(ax_f,  1),
  arch_lip(ax_f, -1),
  arch_lip(ax_r,  1),
  arch_lip(ax_r, -1)
]) | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/shell")
  | pivot((0, 0, 0.50))

# Sculpted Sport Side Skirts tucked cleanly along the rocker ground line (Z = 0.172..0.268, Y <= 0.858)
_skirt_sec_f = [(-0.172, 0.76), (-0.172, 0.856), (-0.200, 0.862), (-0.258, 0.846), (-0.258, 0.76)]
_skirt_sec_m = [(-0.172, 0.76), (-0.172, 0.852), (-0.198, 0.858), (-0.252, 0.842), (-0.252, 0.76)]
_skirt_sec_r = [(-0.172, 0.76), (-0.172, 0.858), (-0.218, 0.865), (-0.276, 0.848), (-0.276, 0.76)]
_skirt_l = loft([
  (-0.92, _skirt_sec_r),
  (-0.68, _skirt_sec_m),
  ( 0.68, _skirt_sec_m),
  ( 0.95, _skirt_sec_f)
], segs=16) | rot(0, 90, 0)
_skirt_r = _skirt_l | rot(0, 0, 180)
side_skirts = union([_skirt_l, _skirt_r])
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/side_skirts")
  | pivot((0, 0, 0.21))

# --- 5. Cambered 3D Raised Rear Wing Spoiler + 12-LED 3rd Brake Bar ---
def wing_foil_at(y, z_arch, x_sweep) = [
  (-2.14 + x_sweep, z_arch + 0.016),
  (-1.93 + x_sweep, z_arch + 0.004),
  (-1.95 + x_sweep, z_arch + 0.032),
  (-2.06 + x_sweep, z_arch + 0.038),
  (-2.15 + x_sweep, z_arch + 0.024)
]

_wing_blade = loft([
  (-0.66, wing_foil_at(-0.66, 1.124,  0.035)),
  (-0.34, wing_foil_at(-0.34, 1.142,  0.010)),
  ( 0.00, wing_foil_at( 0.00, 1.148,  0.000)),
  ( 0.34, wing_foil_at( 0.34, 1.142,  0.010)),
  ( 0.66, wing_foil_at( 0.66, 1.124,  0.035))
], segs=16) | rot(90, 0, 0)

_pylon_prof = [(-2.11, 1.000), (-1.94, 1.006), (-1.97, 1.134), (-2.10, 1.134)]
_wing_pylon_l = extrude2d(_pylon_prof,  0.545,  0.595) | rot(90, 0, 0)
_wing_pylon_r = extrude2d(_pylon_prof, -0.595, -0.545) | rot(90, 0, 0)
_wing_tip_l = box(0.22, 0.024, 0.058) | bevel(all, 0.009, segs=2) | rot(0, 4, -5) | move(-2.01,  0.658, 1.138)
_wing_tip_r = box(0.22, 0.024, 0.058) | bevel(all, 0.009, segs=2) | rot(0, 4,  5) | move(-2.01, -0.658, 1.138)

spoiler_wing = union([_wing_blade, _wing_pylon_l, _wing_pylon_r, _wing_tip_l, _wing_tip_r])
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/spoiler_wing")
  | pivot((-2.04, 0, 1.12))

wing_brake_led = box(0.024, 0.28, 0.015, at=(-2.142, 0, 1.164))
  | mat("light_brake", color=(0.90, 0.05, 0.05), roughness=0.12, emissive=(1.0, 0.06, 0.04), emissive_strength=2.2)
  | group("lights/wing_brake_led")
  | pivot((-2.04, 0, 1.12))

# Flush-Seated Side Mirrors (anchored right into the front A-pillar corner triangle!), Door Handles, Side Repeaters & Antenna
_mir_cap_l = box(0.140, 0.178, 0.096) | bevel(all, 0.032, segs=3) | rot(0, 4, -14) | move(0.60,  0.918, 0.998)
_mir_cap_r = box(0.140, 0.178, 0.096) | bevel(all, 0.032, segs=3) | rot(0, 4,  14) | move(0.60, -0.918, 0.998)
mirrors_paint = union([_mir_cap_l, _mir_cap_r])
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/mirrors")
  | pivot((0.60, 0, 1.00))

_mir_stalk_l = union([
  box(0.11, 0.036, 0.054) | rot(0, -18, 0) | move(0.67,  0.798, 0.992),
  box(0.10, 0.115, 0.044) | rot(0, 0, -16) | move(0.63,  0.840, 0.975)
])
_mir_stalk_r = union([
  box(0.11, 0.036, 0.054) | rot(0, -18, 0) | move(0.67, -0.798, 0.992),
  box(0.10, 0.115, 0.044) | rot(0, 0,  16) | move(0.63, -0.840, 0.975)
])
mirrors_base = union([_mir_stalk_l, _mir_stalk_r])
  | mat("trim_black", color=(0.06, 0.065, 0.075), roughness=0.48)
  | group("trim/mirrors_base")
  | pivot((0.64, 0, 0.98))

_dh_fl = box(0.165, 0.032, 0.030) | bevel(all, 0.009, segs=2) | move( 0.12,  0.865, 0.855)
_dh_rl = box(0.165, 0.032, 0.030) | bevel(all, 0.009, segs=2) | move(-0.74,  0.870, 0.895)
_dh_fr = box(0.165, 0.032, 0.030) | bevel(all, 0.009, segs=2) | move( 0.12, -0.865, 0.855)
_dh_rr = box(0.165, 0.032, 0.030) | bevel(all, 0.009, segs=2) | move(-0.74, -0.870, 0.895)
door_handles = union([_dh_fl, _dh_rl, _dh_fr, _dh_rr])
  | mat("paint_blue", color=(0.085, 0.365, 0.825), metallic=0.38, roughness=0.22)
  | group("body/door_handles")
  | pivot((-0.28, 0, 0.87))

side_repeaters = union([
  box(0.052, 0.016, 0.020, at=(0.98,  0.874, 0.705)) | bevel(all, 0.005, segs=2),
  box(0.052, 0.016, 0.020, at=(0.98, -0.874, 0.705)) | bevel(all, 0.005, segs=2)
]) | mat("lens_clear", color=(0.95, 0.97, 1.0), roughness=0.05, transmission=0.82, ior=1.5)
  | group("lights/side_repeaters")
  | pivot((0.98, 0, 0.705))

_ant_base = box(0.062, 0.036, 0.022, at=(-0.88, 0, 1.425)) | bevel(all, 0.006, segs=2)
_ant_mast = cyl(0.0045, 0.18, segs=12) | rot(0, -34, 0) | move(-0.94, 0, 1.495)
roof_antenna = union([_ant_base, _ant_mast])
  | mat("trim_black", color=(0.06, 0.065, 0.075), roughness=0.48)
  | group("trim/antenna")
  | pivot((-0.90, 0, 1.46))

# --- 6. Rounded-Trapezoid Reverse-Raked Jet Fighter Chrome Grille ---
grille_chrome_surround = extrude2d(_grille_outer_poly, -0.025, 0.036, holes=[_grille_inner_poly])
  | rot(90, 0, 90)
  | move(0, 0, -0.40)
  | rot(0, 6, 0)
  | move(2.242, 0, 0.40)
  | mat("chrome", color=(0.94, 0.96, 0.99), metallic=0.98, roughness=0.07)
  | group("trim/grille_chrome")
  | pivot((2.24, 0, 0.40))

_grille_back = extrude2d(_grille_inner_poly, -0.05, 0.015)
  | rot(90, 0, 90)
  | move(0, 0, -0.40)
  | rot(0, 6, 0)
  | move(2.205, 0, 0.40)

_grille_beam = box(0.058, 0.72, 0.105, at=(2.225, 0, 0.395))
_mesh_h = [box(0.024, 0.72 - 0.018 * i, 0.008, at=(2.215 + i * 0.003, 0, 0.242 + i * 0.033)) for i in range(10)]
_mesh_v = [box(0.022, 0.008, 0.34, at=(2.222, -0.315 + i * 0.070, 0.40)) for i in range(10)]

grille_mesh = union([_grille_back, _grille_beam] + _mesh_h + _mesh_v)
  | intersect(extrude2d(_grille_inner_poly, -0.20, 0.20) | rot(90, 0, 90) | move(0, 0, -0.40) | rot(0, 6, 0) | move(2.22, 0, 0.40))
  | mat("grille_black", color=(0.045, 0.05, 0.058), metallic=0.12, roughness=0.42)
  | group("trim/grille_mesh")
  | pivot((2.22, 0, 0.40))

def sport_emblem(s) = union([
  extrude2d(
    [(0, 0.88*s), (0.76*s, 0.44*s), (0.76*s, -0.44*s), (0, -0.88*s), (-0.76*s, -0.44*s), (-0.76*s, 0.44*s)],
    0, 0.012,
    holes=[[(0, 0.62*s), (0.54*s, 0.31*s), (0.54*s, -0.31*s), (0, -0.62*s), (-0.54*s, -0.31*s), (-0.54*s, 0.31*s)]]
  ),
  extrude2d(
    [(0, 0.44*s), (0.42*s, -0.18*s), (0.20*s, -0.18*s), (0, 0.14*s), (-0.20*s, -0.18*s), (-0.42*s, -0.18*s)],
    0, 0.015
  )
])

emblem_front = sport_emblem(0.062)
  | rot(90, 0, 90)
  | move(2.266, 0, 0.522)
  | mat("chrome", color=(0.94, 0.96, 0.99), metallic=0.98, roughness=0.07)
  | group("trim/emblem_front")
  | pivot((2.266, 0, 0.522))

emblem_rear = sport_emblem(0.054)
  | rot(90, 0, -90)
  | move(-2.264, 0, 0.878)
  | mat("chrome", color=(0.94, 0.96, 0.99), metallic=0.98, roughness=0.07)
  | group("trim/emblem_rear")
  | pivot((-2.264, 0, 0.878))

# --- 7. UNIQUE FLUSH 2013 CJ LANCER SHARK-EYE BRIGHT-CHROME MULTI-REFLECTOR HEADLIGHTS ---
# Outer flush clear polycarbonate lens: 1.000 -> 0.992 (~14 mm crystal-clear curved cover)
_lens_inner_skin = _master_lower | move(0, 0, -0.55) | scale(0.990, 0.980, 0.976) | move(0, 0, 0.55)
_flush_lens_shell = _master_lower | cut(_lens_inner_skin)

headlight_lenses = _flush_lens_shell
  | intersect(union([_hl_mask_l, _hl_mask_r]))
  | mat("lens_clear", color=(0.97, 0.99, 1.0), roughness=0.02, transmission=0.92, ior=1.52)
  | group("glass/headlight_lenses")
  | pivot((2.08, 0, 0.595))

# Deep recessed backing bucket sits 65 mm BEHIND the clear lens, leaving an open 55 mm optical chamber!
_bucket_front_skin = _master_lower | move(0, 0, -0.55) | scale(0.960, 0.936, 0.930) | move(0, 0, 0.55)
_bucket_back_skin  = _master_lower | move(0, 0, -0.55) | scale(0.940, 0.910, 0.905) | move(0, 0, 0.55)
_deep_bucket_shell = _bucket_front_skin | cut(_bucket_back_skin)

# Open optical chamber right behind the flush clear glass
_optical_chamber = (_master_lower | move(0, 0, -0.55) | scale(0.989, 0.978, 0.974) | move(0, 0, 0.55)) | cut(_bucket_back_skin)
_hl_safe_volume  = _optical_chamber | intersect(union([_hl_pocket_l, _hl_pocket_r]))

# Outer vertical amber corner reflector sliver hugging the outer fender edge (matching ref_ext_04!)
_amb_poly_l = [(0.760, 0.574), (0.818, 0.588), (0.792, 0.670), (0.750, 0.658)]
_amb_poly_r = [(-0.760, 0.574), (-0.750, 0.658), (-0.792, 0.670), (-0.818, 0.588)]
_amb_mask = union([
  extrude2d(_amb_poly_l, 1.72, 2.22) | rot(90, 0, 90),
  extrude2d(_amb_poly_r, 1.72, 2.22) | rot(90, 0, 90)
])

_hl_inner_shell = _master_lower_inset | cut(_master_lower | move(0, 0, -0.55) | scale(0.954, 0.932, 0.925) | move(0, 0, 0.55))

headlight_amber = _hl_inner_shell
  | intersect(_amb_mask)
  | mat("light_amber", color=(0.95, 0.36, 0.02), roughness=0.12, emissive=(1.0, 0.38, 0.02), emissive_strength=1.35)
  | group("lights/headlight_amber")
  | pivot((1.92, 0, 0.615))

# Satin-Silver / Chrome Recessed Reflector Bucket (matching the bright clear-housing CJ Activ/VR headlamps!)
headlight_housings = _deep_bucket_shell
  | intersect(union([_hl_pocket_l, _hl_pocket_r]))
  | cut(_amb_mask)
  | mat("chrome_dark", color=(0.68, 0.72, 0.78), metallic=0.90, roughness=0.18)
  | group("lights/headlight_housings")
  | pivot((2.04, 0, 0.595))

# 3 Gleaming Mirror-Chrome Parabolic Multi-Reflector Bowls & Rings inside the open 55 mm optical chamber!
def hl_chrome_cluster(side_sign) = union([
  # 1. Inner turn/position chrome reflector ring (Y = +/-0.415, X = 2.18)
  pipe(0.038, 0.022, 0.055, segs=24) | rot(0, 90, -side_sign * 14) | move(2.175, side_sign * 0.415, 0.568),
  # 2. Center large bright chrome high-beam parabolic bowl (Y = +/-0.525, X = 2.13)
  pipe(0.056, 0.036, 0.062, segs=28) | rot(0, 90, -side_sign * 19) | move(2.132, side_sign * 0.525, 0.584),
  cone(0.054, 0.020, 0.055, segs=28) | rot(0, -90, -side_sign * 19) | move(2.115, side_sign * 0.525, 0.584),
  # 3. Outer signature round chrome low-beam projector barrel (Y = +/-0.648, X = 2.06)
  pipe(0.054, 0.035, 0.065, segs=28) | rot(0, 90, -side_sign * 24) | move(2.065, side_sign * 0.648, 0.604),
  cone(0.052, 0.022, 0.055, segs=28) | rot(0, -90, -side_sign * 24) | move(2.048, side_sign * 0.648, 0.604)
])

headlight_chrome_rings = union([hl_chrome_cluster(1), hl_chrome_cluster(-1)])
  | intersect(_hl_safe_volume)
  | cut(_amb_mask)
  | mat("chrome", color=(0.96, 0.98, 1.0), metallic=0.99, roughness=0.05)
  | group("lights/headlight_housings")
  | pivot((2.09, 0, 0.585))

headlight_bulbs = union([
  sphere(0.030, segs=20, at=(2.078,  0.648, 0.604)),
  sphere(0.030, segs=20, at=(2.078, -0.648, 0.604)),
  sphere(0.028, segs=20, at=(2.142,  0.525, 0.584)),
  sphere(0.028, segs=20, at=(2.142, -0.525, 0.584)),
  sphere(0.018, segs=16, at=(2.185,  0.415, 0.568)),
  sphere(0.018, segs=16, at=(2.185, -0.415, 0.568))
]) | intersect(_hl_safe_volume)
  | mat("light_headlight", color=(0.99, 0.99, 1.0), roughness=0.05, emissive=(1.0, 0.97, 0.90), emissive_strength=2.5)
  | group("lights/headlight_bulbs")
  | pivot((2.11, 0, 0.590))

# --- 8. FLUSH SCULPTED FOG-LIGHT BEZELS + CHROME-RINGED ROUND PROJECTORS ---
fog_housings = _hl_inner_shell
  | intersect(union([_fog_pocket_l, _fog_pocket_r]))
  | mat("grille_black", color=(0.05, 0.055, 0.065), metallic=0.1, roughness=0.45)
  | group("trim/fog_housings")
  | pivot((2.08, 0, 0.275))

fog_chrome_rings = union([
  pipe(0.042, 0.032, 0.045, segs=24) | rot(0, 90, -20) | move(2.088,  0.625, 0.275),
  pipe(0.042, 0.032, 0.045, segs=24) | rot(0, 90,  20) | move(2.088, -0.625, 0.275)
]) | mat("chrome", color=(0.94, 0.96, 0.99), metallic=0.96, roughness=0.08)
  | group("trim/fog_housings")
  | pivot((2.088, 0, 0.275))

fog_lamps = union([
  sphere(0.031, segs=20, at=(2.095,  0.625, 0.275)),
  sphere(0.031, segs=20, at=(2.095, -0.625, 0.275))
]) | mat("light_fog", color=(0.96, 0.98, 1.0), roughness=0.06, emissive=(1.0, 0.96, 0.86), emissive_strength=1.9)
  | group("lights/fog_lamps")
  | pivot((2.095, 0, 0.275))

# --- 9. UNIQUE FLUSH 2013 CJ LANCER RAPTOR-EYE DUAL-RING TAILLIGHTS ---
taillight_buckets = _hl_inner_shell
  | intersect(union([_tl_mask_l, _tl_mask_r]))
  | mat("grille_black", color=(0.14, 0.03, 0.04), metallic=0.25, roughness=0.30)
  | group("lights/taillight_housings")
  | pivot((-2.15, 0, 0.835))

def tl_red_rings(side_sign) = union([
  torus(0.036, 0.012, segs=24, rings=10) | rot(0, 90, side_sign * 14) | move(-2.195, side_sign * 0.435, 0.876),
  sphere(0.022, segs=16, at=(-2.198, side_sign * 0.435, 0.876)),
  torus(0.040, 0.013, segs=24, rings=10) | rot(0, 90, side_sign * 20) | move(-2.152, side_sign * 0.580, 0.882),
  sphere(0.024, segs=16, at=(-2.155, side_sign * 0.580, 0.882))
])

taillight_red_optics = union([tl_red_rings(1), tl_red_rings(-1)])
  | mat("light_brake", color=(0.94, 0.04, 0.05), roughness=0.10, emissive=(1.0, 0.06, 0.04), emissive_strength=2.5)
  | group("lights/taillight_red")
  | pivot((-2.17, 0, 0.878))

_rev_poly_l = [(0.290, 0.812), (0.500, 0.810), (0.490, 0.844), (0.285, 0.852)]
_rev_poly_r = [(-0.290, 0.812), (-0.285, 0.852), (-0.490, 0.844), (-0.500, 0.810)]
_rev_mask = union([
  extrude2d(_rev_poly_l, -2.34, -2.05) | rot(90, 0, 90),
  extrude2d(_rev_poly_r, -2.34, -2.05) | rot(90, 0, 90)
])

# Outer wraparound amber turn-signal chamber framed cleanly inside each red Raptor-Eye taillight (matching ref_ext_04!)
_tl_amb_poly_l = [(0.715, 0.834), (0.822, 0.830), (0.832, 0.916), (0.715, 0.920)]
_tl_amb_poly_r = [(-0.715, 0.834), (-0.715, 0.920), (-0.832, 0.916), (-0.822, 0.830)]
_tl_amb_mask = union([
  extrude2d(_tl_amb_poly_l, -2.34, -1.94) | rot(90, 0, 90),
  extrude2d(_tl_amb_poly_r, -2.34, -1.94) | rot(90, 0, 90)
])

taillight_amber = _flush_outer_skin
  | intersect(union([_tl_mask_l, _tl_mask_r]))
  | intersect(_tl_amb_mask)
  | mat("light_amber", color=(0.94, 0.35, 0.03), roughness=0.08, emissive=(0.95, 0.36, 0.02), emissive_strength=0.95)
  | group("lights/taillight_amber")
  | pivot((-2.06, 0, 0.878))

taillight_red = _flush_outer_skin
  | intersect(union([_tl_mask_l, _tl_mask_r]))
  | cut([_rev_mask, _tl_amb_mask])
  | mat("light_taillight", color=(0.72, 0.03, 0.05), roughness=0.05, emissive=(0.85, 0.03, 0.03), emissive_strength=1.0, alpha=0.80)
  | group("lights/taillight_red")
  | pivot((-2.14, 0, 0.878))

taillight_clear = _flush_outer_skin
  | intersect(_rev_mask)
  | mat("lens_clear", color=(0.95, 0.97, 1.0), roughness=0.05, transmission=0.82, ior=1.5)
  | group("lights/taillight_clear")
  | pivot((-2.21, 0, 0.832))

rear_reflectors = _flush_outer_skin
  | intersect(_refl_mask)
  | mat("light_reflector", color=(0.82, 0.04, 0.05), roughness=0.14, emissive=(0.55, 0.02, 0.02), emissive_strength=0.6)
  | group("lights/rear_reflectors")
  | pivot((-2.22, 0, 0.375))

wipers = union([
  box(0.020, 0.50, 0.016) | rot(0, 0, 10) | move(0.95, -0.28, 0.970),
  box(0.020, 0.46, 0.016) | rot(0, 0,  8) | move(0.94,  0.24, 0.968)
]) | mat("trim_black", color=(0.05, 0.05, 0.06), roughness=0.48)
  | group("trim/wipers")
  | pivot((0.95, 0, 0.970))

plate_front = box(0.016, 0.372, 0.100, at=(2.254, 0, 0.395))
  | mat("plate_dynamic", color=(0.96, 0.96, 0.97), roughness=0.28)
  | group("trim/plate_front")
  | pivot((2.254, 0, 0.395))

plate_rear = box(0.016, 0.372, 0.100, at=(-2.252, 0, 0.455))
  | mat("plate_dynamic", color=(0.96, 0.96, 0.97), roughness=0.28)
  | group("trim/plate_rear")
  | pivot((-2.252, 0, 0.455))
`;

fs.writeFileSync(outPath, scultaCode, 'utf8');
console.log('[GEN v2] Wrote', outPath);
