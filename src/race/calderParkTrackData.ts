// Calder Park Raceway National Circuit (Melbourne, Victoria, Australia) track geometry & spline data
// Calder Park Raceway — National Circuit (Melbourne, Victoria, Australia)
// Length: 2278.2 m · 10 Turns · Clockwise

export type TrackSurface =
  | 'asphalt'
  | 'drag_concrete'
  | 'curb'
  | 'gravel'
  | 'grass'
  | 'wall';

export interface CalderTurnMeta {
  num: number;
  name: string;
  sFraction: number;
  x: number;
  y: number;
  z: number;
  hasCurb: 'left' | 'right' | 'both';
  gravelSide?: 'left' | 'right';
}

export interface TrackSample {
  /** Arc-length distance from Start/Finish in meters [0, trackLength) */
  sM: number;
  /** Normalized progress along lap [0, 1) */
  sFraction: number;
  /** World-space centerline position */
  centerX: number;
  centerY: number;
  centerZ: number;
  /** Forward unit tangent in XZ plane */
  tangentX: number;
  tangentZ: number;
  /** Right-hand unit normal in XZ plane (+lateralOffsetM = driver's right) */
  rightX: number;
  rightZ: number;
  /** Signed lateral offset from track centerline in meters (+ right, - left) */
  lateralOffsetM: number;
  /** Longitudinal slope angle in radians (+ uphill, - downhill) */
  slopePitchRad: number;
  /** Signed local horizontal curvature (rad/m) */
  curvature: number;
  /** Classified driving surface under the car */
  surface: TrackSurface;
  /** True when the car is outside the soft barrier boundary */
  beyondBarrier: boolean;
  /** Distance to outer barrier wall from centerline at this station */
  barrierHalfWidthM: number;
  /** Optional segment index for O(1) local-window nearest queries on subsequent frames */
  segmentIndex?: number;
}

export const CALDER_TRACK_LENGTH_M = 2278.21;
export const CALDER_HALF_WIDTH_M = 6.2;
export const CALDER_CURB_OUTER_M = 7.6;
export const CALDER_OFFTRACK_CUT_M = 8.9;
export const CALDER_BARRIER_HALF_WIDTH_M = 17.5;

/** Sector split fractions along the 2.280 km lap (S1: Start->T3 exit, S2: T3->T7 exit, S3: T7->Finish) */
export const CALDER_SECTOR_FRACTIONS: readonly [number, number] = [0.39, 0.72];

/** Concrete drag-strip launch pad sFraction range exiting Turn 10 (Gloweave Corner) */
export const CALDER_DRAG_CONCRETE_RANGE = { start: 0.84, end: 0.90 } as const;

/** 3D [x, y, z] centerline points in meters (Start/Finish at index 0 heading +X) */
export const CALDER_CENTERLINE_POINTS: ReadonlyArray<readonly [number, number, number]> = [[0,0,0],[8.77,0,0],[17.54,0,0],[26.31,0,0],[35.08,0,0],[43.85,0,0],[52.62,0,0],[61.38,0,0],[70.15,0,0],[78.92,0,0],[87.69,0,0],[96.46,0,0],[105.23,0,0],[114,0,0],[122.77,0,0],[131.54,0,0],[140.31,0,0],[149.08,0,0],[157.85,0,0],[166.62,0,0],[175.38,0,0],[184.15,0,0],[192.92,0,0],[201.69,0,0],[210.46,0,0],[219.23,0,0],[228,0.01,0],[236.77,0.01,0],[245.54,0.01,0],[254.31,0.01,0],[263.08,0.01,0],[271.85,0.01,0],[280.62,0.01,0],[289.38,0.02,0],[298.15,0.02,0],[306.92,0.02,0],[315.69,0.02,0],[324.46,0.02,0],[333.23,0.02,0],[342,0.02,0],[350.77,0.02,0],[359.54,0.02,0],[368.31,0.02,0],[377.08,0.02,0],[385.85,0.01,0],[394.62,0.01,0],[403.38,0,0],[412.15,-0.01,0],[420.92,-0.02,0],[429.69,-0.03,0],[438.46,-0.04,0],[447.23,-0.05,0],[456,-0.06,0],[464.77,-0.08,0],[473.54,-0.09,0],[482.31,-0.1,0],[491.08,-0.11,0],[499.85,-0.12,0],[508.62,-0.13,0],[517.38,-0.13,0],[526.15,-0.13,0],[534.92,-0.12,0],[543.69,-0.11,0.02],[552.46,-0.08,0.14],[561.22,-0.05,0.56],[569.92,-0.02,1.62],[578.44,0.03,3.7],[586.51,0.09,7.11],[593.77,0.16,12.02],[599.75,0.24,18.42],[604.1,0.33,26.02],[606.59,0.43,34.41],[607.02,0.53,43.14],[605.36,0.65,51.72],[601.72,0.78,59.65],[596.32,0.91,66.51],[589.5,1.06,71.96],[581.73,1.2,75.97],[573.46,1.36,78.84],[564.97,1.52,81.03],[556.41,1.68,82.94],[547.83,1.85,84.76],[539.25,2.02,86.57],[530.67,2.19,88.37],[522.08,2.36,90.18],[513.5,2.54,91.98],[504.92,2.71,93.76],[496.32,2.89,95.47],[487.67,3.06,96.9],[478.94,3.24,97.59],[470.25,3.41,96.83],[462.06,3.59,93.9],[455.09,3.76,88.71],[449.46,3.93,82.01],[444.31,4.1,74.92],[438.35,4.27,68.55],[430.87,4.44,64.18],[422.37,4.61,62.4],[413.64,4.77,62.67],[404.99,4.93,64.08],[396.44,5.08,65.99],[387.91,5.24,68.06],[379.39,5.39,70.13],[370.87,5.53,72.18],[362.34,5.67,74.21],[353.8,5.8,76.24],[345.27,5.93,78.26],[336.74,6.06,80.27],[328.2,6.17,82.28],[319.66,6.28,84.29],[311.13,6.39,86.29],[302.59,6.48,88.29],[294.05,6.57,90.29],[285.51,6.65,92.29],[276.97,6.72,94.28],[268.43,6.78,96.28],[259.89,6.84,98.28],[251.35,6.88,100.27],[242.82,6.92,102.27],[234.28,6.95,104.27],[225.74,6.97,106.27],[217.2,6.99,108.27],[208.65,6.99,110.23],[200.07,6.99,112.01],[191.4,6.98,113.24],[182.66,6.97,113.31],[174.05,6.94,111.83],[165.73,6.91,109.11],[157.51,6.88,106.06],[149.07,6.83,103.73],[140.39,6.79,102.78],[131.64,6.73,103.14],[122.96,6.68,104.36],[114.35,6.61,105.98],[105.76,6.55,107.75],[97.18,6.48,109.55],[88.59,6.41,111.36],[80.01,6.33,113.16],[71.43,6.26,114.97],[62.85,6.18,116.78],[54.27,6.1,118.58],[45.69,6.01,120.39],[37.11,5.93,122.2],[28.53,5.84,124],[19.95,5.76,125.81],[11.36,5.67,127.62],[2.78,5.58,129.42],[-5.8,5.49,131.23],[-14.38,5.4,133.03],[-22.96,5.3,134.84],[-31.54,5.21,136.64],[-40.12,5.11,138.45],[-48.71,5.02,140.25],[-57.29,4.92,142.05],[-65.87,4.82,143.86],[-74.45,4.72,145.66],[-83.03,4.61,147.46],[-91.61,4.51,149.27],[-100.2,4.4,151.07],[-108.78,4.29,152.88],[-117.36,4.18,154.68],[-125.94,4.06,156.49],[-134.52,3.95,158.29],[-143.1,3.83,160.1],[-151.68,3.71,161.91],[-160.27,3.59,163.71],[-168.85,3.46,165.52],[-177.43,3.34,167.33],[-186.01,3.21,169.14],[-194.59,3.09,170.96],[-203.17,2.96,172.77],[-211.75,2.83,174.59],[-220.32,2.71,176.41],[-228.9,2.58,178.24],[-237.48,2.45,180.05],[-246.1,2.33,181.66],[-254.8,2.21,182.62],[-263.5,2.09,182.04],[-271.6,1.97,178.96],[-278.13,1.85,173.27],[-282.7,1.74,165.85],[-285.74,1.63,157.65],[-288.07,1.53,149.2],[-290.56,1.43,140.8],[-293.99,1.33,132.75],[-298.85,1.24,125.51],[-305.21,1.15,119.55],[-312.78,1.07,115.24],[-321.14,0.99,112.74],[-329.84,0.92,111.85],[-338.6,0.85,111.92],[-347.37,0.79,112.07],[-356.12,0.73,111.64],[-364.79,0.68,110.41],[-373.36,0.64,108.57],[-381.85,0.6,106.36],[-390.29,0.57,103.98],[-398.71,0.54,101.55],[-407.13,0.52,99.1],[-415.55,0.5,96.63],[-423.91,0.48,94],[-432.12,0.47,90.92],[-439.87,0.47,86.88],[-446.54,0.47,81.27],[-451.02,0.47,73.84],[-452.38,0.47,65.25],[-450.83,0.48,56.64],[-447.32,0.49,48.61],[-442.63,0.5,41.2],[-437.14,0.51,34.36],[-431.04,0.52,28.07],[-424.43,0.53,22.3],[-417.4,0.54,17.06],[-409.99,0.55,12.38],[-402.21,0.56,8.32],[-394.1,0.57,4.99],[-385.68,0.57,2.53],[-377.04,0.57,1.03],[-368.3,0.57,0.31],[-359.54,0.57,0.07],[-350.77,0.56,0.01],[-342,0.55,0],[-333.23,0.54,0],[-324.46,0.52,0],[-315.69,0.51,0],[-306.92,0.49,0],[-298.15,0.46,0],[-289.38,0.44,0],[-280.62,0.42,0],[-271.85,0.39,0],[-263.08,0.37,0],[-254.31,0.34,0],[-245.54,0.31,0],[-236.77,0.29,0],[-228,0.26,0],[-219.23,0.24,0],[-210.46,0.21,0],[-201.69,0.19,0],[-192.92,0.17,0],[-184.15,0.15,0],[-175.38,0.13,0],[-166.62,0.11,0],[-157.85,0.1,0],[-149.08,0.09,0],[-140.31,0.07,0],[-131.54,0.06,0],[-122.77,0.05,0],[-114,0.04,0],[-105.23,0.04,0],[-96.46,0.03,0],[-87.69,0.02,0],[-78.92,0.02,0],[-70.15,0.02,0],[-61.38,0.01,0],[-52.62,0.01,0],[-43.85,0.01,0],[-35.08,0,0],[-26.31,0,0],[-17.54,0,0],[-8.77,0,0]];

export const CALDER_TURNS: ReadonlyArray<CalderTurnMeta> = [
  {
    "num": 1,
    "name": "Turn 1 (End of Main Straight)",
    "sFraction": 0.2731,
    "x": 606.59,
    "y": 0.43,
    "z": 34.41,
    "hasCurb": "both",
    "gravelSide": "left"
  },
  {
    "num": 2,
    "name": "Turn 2 (Infield Switchback)",
    "sFraction": 0.35,
    "x": 462.06,
    "y": 3.59,
    "z": 93.9,
    "hasCurb": "both",
    "gravelSide": "right"
  },
  {
    "num": 3,
    "name": "Turn 3 (Hill Entry)",
    "sFraction": 0.3808,
    "x": 404.99,
    "y": 4.93,
    "z": 64.08,
    "hasCurb": "left"
  },
  {
    "num": 4,
    "name": "Turn 4 (The Hill Crest)",
    "sFraction": 0.4846,
    "x": 174.05,
    "y": 6.94,
    "z": 111.83,
    "hasCurb": "both"
  },
  {
    "num": 5,
    "name": "Turn 5 (Mid Switchback)",
    "sFraction": 0.5077,
    "x": 122.96,
    "y": 6.68,
    "z": 104.36,
    "hasCurb": "both"
  },
  {
    "num": 6,
    "name": "Turn 6 (West Hairpin)",
    "sFraction": 0.6846,
    "x": -271.6,
    "y": 1.97,
    "z": 178.96,
    "hasCurb": "both",
    "gravelSide": "left"
  },
  {
    "num": 7,
    "name": "Turn 7 (Infield Apex)",
    "sFraction": 0.7192,
    "x": -312.78,
    "y": 1.07,
    "z": 115.24,
    "hasCurb": "right"
  },
  {
    "num": 8,
    "name": "Turn 8 (North Esses)",
    "sFraction": 0.7462,
    "x": -373.36,
    "y": 0.64,
    "z": 108.57,
    "hasCurb": "both"
  },
  {
    "num": 9,
    "name": "Turn 9 (North Sweeper)",
    "sFraction": 0.7885,
    "x": -452.38,
    "y": 0.47,
    "z": 65.25,
    "hasCurb": "both",
    "gravelSide": "left"
  },
  {
    "num": 10,
    "name": "Turn 10 (Gloweave Corner)",
    "sFraction": 0.8269,
    "x": -394.1,
    "y": 0.57,
    "z": 4.99,
    "hasCurb": "both"
  }
];

export const CALDER_MINIMAP = {
  viewBox: '0 0 120 241',
  viewW: 120,
  viewH: 241,
  pathD: "M67.48 99.76 L68.16 101.64 L68.85 103.51 L69.54 105.38 L70.22 107.25 L70.91 109.12 L71.6 110.99 L72.29 112.86 L72.97 114.74 L73.66 116.61 L74.35 118.48 L75.03 120.35 L75.72 122.22 L76.41 124.09 L77.1 125.96 L77.78 127.84 L78.47 129.71 L79.16 131.58 L79.84 133.45 L80.53 135.32 L81.22 137.19 L81.9 139.06 L82.59 140.94 L83.28 142.81 L83.97 144.68 L84.65 146.55 L85.34 148.42 L86.03 150.29 L86.71 152.16 L87.4 154.04 L88.09 155.91 L88.78 157.78 L89.46 159.65 L90.15 161.52 L90.84 163.39 L91.52 165.26 L92.21 167.14 L92.9 169.01 L93.58 170.88 L94.27 172.75 L94.96 174.62 L95.65 176.49 L96.33 178.36 L97.02 180.24 L97.71 182.11 L98.39 183.98 L99.08 185.85 L99.77 187.72 L100.45 189.59 L101.14 191.46 L101.83 193.34 L102.52 195.21 L103.2 197.08 L103.89 198.95 L104.58 200.82 L105.26 202.69 L105.95 204.56 L106.64 206.44 L107.33 208.31 L108.01 210.18 L108.7 212.05 L109.39 213.92 L110.07 215.79 L110.73 217.67 L111.33 219.58 L111.78 221.52 L112.01 223.5 L111.91 225.49 L111.43 227.42 L110.54 229.2 L109.26 230.72 L107.66 231.91 L105.83 232.69 L103.87 233.01 L101.89 232.85 L100.01 232.24 L98.31 231.21 L96.84 229.86 L95.58 228.32 L94.45 226.68 L93.37 225.01 L92.31 223.32 L91.26 221.63 L90.2 219.94 L89.14 218.25 L88.08 216.56 L87.03 214.87 L85.99 213.16 L85.01 211.43 L84.18 209.62 L83.66 207.71 L83.64 205.73 L84.21 203.84 L85.19 202.11 L86.3 200.45 L87.19 198.68 L87.54 196.75 L87.25 194.79 L86.51 192.95 L85.53 191.21 L84.46 189.54 L83.35 187.88 L82.24 186.23 L81.13 184.57 L80.03 182.91 L78.93 181.24 L77.83 179.58 L76.73 177.92 L75.63 176.25 L74.54 174.59 L73.44 172.92 L72.35 171.26 L71.25 169.59 L70.16 167.93 L69.06 166.26 L67.97 164.6 L66.87 162.93 L65.78 161.26 L64.68 159.6 L63.59 157.93 L62.49 156.27 L61.39 154.6 L60.31 152.93 L59.25 151.24 L58.31 149.48 L57.61 147.62 L57.25 145.67 L57.18 143.68 L57.19 141.69 L57.02 139.71 L56.55 137.78 L55.78 135.94 L54.84 134.18 L53.82 132.47 L52.77 130.78 L51.72 129.09 L50.66 127.4 L49.6 125.71 L48.54 124.02 L47.49 122.33 L46.43 120.64 L45.37 118.95 L44.31 117.26 L43.25 115.57 L42.2 113.88 L41.14 112.19 L40.08 110.5 L39.02 108.81 L37.97 107.12 L36.91 105.43 L35.85 103.74 L34.79 102.05 L33.74 100.36 L32.68 98.67 L31.62 96.98 L30.57 95.29 L29.51 93.6 L28.45 91.91 L27.39 90.22 L26.34 88.53 L25.28 86.84 L24.22 85.15 L23.16 83.46 L22.11 81.77 L21.05 80.08 L19.99 78.39 L18.93 76.7 L17.87 75.01 L16.81 73.32 L15.76 71.64 L14.7 69.95 L13.64 68.26 L12.58 66.57 L11.51 64.88 L10.46 63.19 L9.44 61.48 L8.55 59.7 L7.99 57.8 L8.01 55.83 L8.72 53.99 L9.94 52.43 L11.45 51.14 L13.07 49.98 L14.67 48.79 L16.12 47.43 L17.28 45.82 L18.06 44 L18.38 42.05 L18.26 40.07 L17.77 38.14 L17.07 36.28 L16.35 34.42 L15.76 32.52 L15.34 30.57 L15.06 28.59 L14.87 26.61 L14.71 24.62 L14.57 22.63 L14.43 20.65 L14.3 18.66 L14.21 16.67 L14.22 14.67 L14.48 12.7 L15.15 10.84 L16.39 9.3 L18.11 8.34 L20.07 7.99 L22.06 8.11 L24.01 8.53 L25.9 9.17 L27.72 9.98 L29.47 10.94 L31.13 12.03 L32.71 13.24 L34.19 14.58 L35.54 16.05 L36.72 17.66 L37.72 19.38 L38.55 21.19 L39.29 23.04 L39.99 24.91 L40.68 26.78 L41.37 28.65 L42.06 30.52 L42.74 32.39 L43.43 34.27 L44.12 36.14 L44.8 38.01 L45.49 39.88 L46.18 41.75 L46.87 43.62 L47.55 45.49 L48.24 47.37 L48.93 49.24 L49.61 51.11 L50.3 52.98 L50.99 54.85 L51.67 56.72 L52.36 58.59 L53.05 60.47 L53.74 62.34 L54.42 64.21 L55.11 66.08 L55.8 67.95 L56.48 69.82 L57.17 71.69 L57.86 73.57 L58.55 75.44 L59.23 77.31 L59.92 79.18 L60.61 81.05 L61.29 82.92 L61.98 84.79 L62.67 86.67 L63.35 88.54 L64.04 90.41 L64.73 92.28 L65.42 94.15 L66.1 96.02 L66.79 97.89 Z",
  startFinish: {"mx":67.48,"my":99.76},
  turns: [{"num":1,"mx":110.36,"my":234.44},{"num":2,"mx":77.37,"my":205.12},{"num":3,"mx":81.96,"my":193.7},{"num":4,"mx":52.22,"my":147.42},{"num":5,"mx":51.73,"my":136.74},{"num":6,"mx":1.58,"my":52.48},{"num":7,"mx":24.1,"my":41.09},{"num":8,"mx":9.68,"my":28.7},{"num":9,"mx":13.82,"my":0.12},{"num":10,"mx":41.65,"my":12.65}],
  transform: {"originSvgX":240.0587,"originSvgY":349.0035,"tx":0.3447,"ty":0.938713,"rx":-0.938713,"ry":0.3447,"invScale":0.796224,"minX":3.6814,"minY":-0.4098,"spanX":420.3716,"spanY":844.0698,"viewW":120,"viewH":241},
} as const;

export function projectWorldToMinimap(x: number, z: number): { mx: number; my: number } {
  const t = CALDER_MINIMAP.transform;
  const sx = t.originSvgX + (x * t.tx + z * t.rx) * t.invScale;
  const sy = t.originSvgY + (x * t.ty + z * t.ry) * t.invScale;
  return {
    mx: ((sx - t.minX) / t.spanX) * t.viewW,
    my: ((sy - t.minY) / t.spanY) * t.viewH,
  };
}

interface SegmentInfo {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  len: number;
  cumStartM: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
  slopePitchRad: number;
  curvature: number;
}

export class CalderTrackSpline {
  public readonly segments: SegmentInfo[];
  public readonly totalLengthM: number;

  constructor(points: ReadonlyArray<readonly [number, number, number]> = CALDER_CENTERLINE_POINTS) {
    const n = points.length;
    const rawSegs: SegmentInfo[] = [];
    let cum = 0;

    for (let i = 0; i < n; i++) {
      const a = points[i];
      const b = points[(i + 1) % n];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const horizLen = Math.max(1e-6, Math.hypot(dx, dz));
      const len3d = Math.hypot(dx, dy, dz);
      const tx = dx / horizLen;
      const tz = dz / horizLen;
      // Right-hand normal when looking down +Y onto (X, Z): forward (+X) -> right (+Z)
      const rx = -tz;
      const rz = tx;
      rawSegs.push({
        ax: a[0],
        ay: a[1],
        az: a[2],
        bx: b[0],
        by: b[1],
        bz: b[2],
        len: len3d,
        cumStartM: cum,
        tx,
        tz,
        rx,
        rz,
        slopePitchRad: Math.atan2(dy, horizLen),
        curvature: 0,
      });
      cum += len3d;
    }

    // Compute signed curvature per segment from neighbor tangent headings
    for (let i = 0; i < n; i++) {
      const prev = rawSegs[(i - 1 + n) % n];
      const curr = rawSegs[i];
      const next = rawSegs[(i + 1) % n];
      const cross = prev.tx * next.tz - prev.tz * next.tx;
      const dot = Math.max(-1, Math.min(1, prev.tx * next.tx + prev.tz * next.tz));
      const dAngle = Math.atan2(cross, dot);
      curr.curvature = dAngle / Math.max(1e-4, curr.len * 2);
    }

    this.segments = rawSegs;
    this.totalLengthM = cum;
  }

  /** Evaluates centerline pose at arc-length distance sM (wrapped modulo totalLengthM). */
  public sampleAtDistance(sM: number): TrackSample {
    const wrapped = ((sM % this.totalLengthM) + this.totalLengthM) % this.totalLengthM;
    // Binary search over cumStartM
    let lo = 0;
    let hi = this.segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.segments[mid].cumStartM <= wrapped) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    const seg = this.segments[lo];
    const t = Math.max(0, Math.min(1, (wrapped - seg.cumStartM) / Math.max(1e-6, seg.len)));
    const sFraction = wrapped / this.totalLengthM;
    return {
      sM: wrapped,
      sFraction,
      centerX: seg.ax + (seg.bx - seg.ax) * t,
      centerY: seg.ay + (seg.by - seg.ay) * t,
      centerZ: seg.az + (seg.bz - seg.az) * t,
      tangentX: seg.tx,
      tangentZ: seg.tz,
      rightX: seg.rx,
      rightZ: seg.rz,
      lateralOffsetM: 0,
      slopePitchRad: seg.slopePitchRad,
      curvature: seg.curvature,
      surface: this.classifySurface(sFraction, 0, seg.curvature),
      beyondBarrier: false,
      barrierHalfWidthM: CALDER_BARRIER_HALF_WIDTH_M,
      segmentIndex: lo,
    };
  }

  /** Finds closest point on the Calder Park centerline to world (x, z). */
  public sampleNearest(x: number, z: number, hintSegmentIdx?: number): TrackSample {
    const segs = this.segments;
    const n = segs.length;
    let bestD2 = Infinity;
    let bestIdx = 0;
    let bestT = 0;

    const testSegment = (idx: number): void => {
      const seg = segs[idx];
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const lenSq = Math.max(1e-8, dx * dx + dz * dz);
      const t = Math.max(0, Math.min(1, ((x - seg.ax) * dx + (z - seg.az) * dz) / lenSq));
      const px = seg.ax + dx * t;
      const pz = seg.az + dz * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = idx;
        bestT = t;
      }
    };

    // Fast O(1) local-window search around previous segment index; fallback to full scan if far
    let usedLocal = false;
    if (hintSegmentIdx !== undefined && hintSegmentIdx >= 0 && hintSegmentIdx < n) {
      const halfWindow = 6;
      for (let off = -halfWindow; off <= halfWindow; off++) {
        testSegment((hintSegmentIdx + off + n) % n);
      }
      // Track corridor max barrier half-width is 17.5 m -> 22^2 = 484 safely stays within local window
      if (bestD2 <= 484) {
        usedLocal = true;
      }
    }

    if (!usedLocal) {
      bestD2 = Infinity;
      for (let i = 0; i < n; i++) {
        testSegment(i);
      }
    }

    const bestSeg = segs[bestIdx];
    const cx = bestSeg.ax + (bestSeg.bx - bestSeg.ax) * bestT;
    const cy = bestSeg.ay + (bestSeg.by - bestSeg.ay) * bestT;
    const cz = bestSeg.az + (bestSeg.bz - bestSeg.az) * bestT;
    const lateralOffsetM = (x - cx) * bestSeg.rx + (z - cz) * bestSeg.rz;
    const sM = (bestSeg.cumStartM + bestSeg.len * bestT) % this.totalLengthM;
    const sFraction = sM / this.totalLengthM;
    const surface = this.classifySurface(sFraction, lateralOffsetM, bestSeg.curvature);

    return {
      sM,
      sFraction,
      centerX: cx,
      centerY: cy,
      centerZ: cz,
      tangentX: bestSeg.tx,
      tangentZ: bestSeg.tz,
      rightX: bestSeg.rx,
      rightZ: bestSeg.rz,
      lateralOffsetM,
      slopePitchRad: bestSeg.slopePitchRad,
      curvature: bestSeg.curvature,
      surface,
      beyondBarrier: Math.abs(lateralOffsetM) >= CALDER_BARRIER_HALF_WIDTH_M,
      barrierHalfWidthM: CALDER_BARRIER_HALF_WIDTH_M,
      segmentIndex: bestIdx,
    };
  }

  private classifySurface(sFraction: number, lateralOffsetM: number, curvature: number): TrackSurface {
    const absLat = Math.abs(lateralOffsetM);
    if (absLat >= CALDER_BARRIER_HALF_WIDTH_M) {
      return 'wall';
    }
    if (absLat <= CALDER_HALF_WIDTH_M) {
      if (
        sFraction >= CALDER_DRAG_CONCRETE_RANGE.start &&
        sFraction <= CALDER_DRAG_CONCRETE_RANGE.end
      ) {
        return 'drag_concrete';
      }
      return 'asphalt';
    }
    if (absLat <= CALDER_CURB_OUTER_M && Math.abs(curvature) > 0.0045) {
      return 'curb';
    }
    // Gravel traps on major heavy-braking outside zones (Turn 1, Turn 2, Turn 6, Turn 9)
    for (const turn of CALDER_TURNS) {
      if (!turn.gravelSide) continue;
      let ds = Math.abs(sFraction - turn.sFraction);
      if (ds > 0.5) ds = 1 - ds;
      if (ds < 0.032) {
        const onGravelSide =
          (turn.gravelSide === 'left' && lateralOffsetM < -CALDER_HALF_WIDTH_M) ||
          (turn.gravelSide === 'right' && lateralOffsetM > CALDER_HALF_WIDTH_M);
        if (onGravelSide) return 'gravel';
      }
    }
    return 'grass';
  }
}

export const sharedCalderTrack = new CalderTrackSpline();
