import * as THREE from 'three';

const sharedLoader = new THREE.TextureLoader();
const baseTextureCache = new Map<string, THREE.Texture>();
const variantTextureCache = new Map<string, THREE.Texture>();

export interface PbrTextureOptions {
  wrapS?: THREE.Wrapping;
  wrapT?: THREE.Wrapping;
  repeatX?: number;
  repeatY?: number;
  anisotropy?: number;
  isColor?: boolean;
}

function resolvePublicAssetUrl(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, '');
  const base =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  return base.endsWith('/') ? `${base}${clean}` : `${base}/${clean}`;
}

/**
 * Loads a Nano Banana generated texture from `public/textures/...` with crisp
 * anisotropic filtering, mipmaps, and proper sRGB / linear color space.
 * Deduplicates network fetches and shares GPU textures across identical configurations.
 * Safe in headless/Vitest environments where `Image` / DOM may not exist.
 */
export function loadEnvironmentTexture(
  relativePath: string,
  options: PbrTextureOptions = {},
): THREE.Texture {
  const {
    wrapS = THREE.RepeatWrapping,
    wrapT = THREE.RepeatWrapping,
    repeatX = 1,
    repeatY = 1,
    anisotropy = 8,
    isColor = true,
  } = options;

  const clampedAniso = Math.min(8, anisotropy);
  const resolvedUrl = resolvePublicAssetUrl(relativePath);
  const variantKey = `${resolvedUrl}|${wrapS}|${wrapT}|${repeatX}|${repeatY}|${clampedAniso}|${isColor ? 1 : 0}`;
  const existing = variantTextureCache.get(variantKey);
  if (existing) {
    return existing;
  }

  let tex: THREE.Texture;
  if (typeof document === 'undefined') {
    tex = new THREE.Texture();
  } else {
    const baseTex = baseTextureCache.get(resolvedUrl);
    if (baseTex) {
      // Share underlying Image / Source so the JPEG is fetched and decoded only once
      tex = baseTex.clone();
      tex.source = baseTex.source;
      if (baseTex.image) {
        tex.needsUpdate = true;
      }
    } else {
      const loaded = sharedLoader.load(resolvedUrl, () => {
        // Ensure any clones created while the image was still loading upload cleanly once ready
        for (const [key, cached] of variantTextureCache) {
          if (key.startsWith(`${resolvedUrl}|`)) {
            cached.needsUpdate = true;
          }
        }
      });
      baseTextureCache.set(resolvedUrl, loaded);
      tex = loaded;
    }
  }

  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = clampedAniso;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  variantTextureCache.set(variantKey, tex);
  return tex;
}

function makeSeededRand(initialSeed: number): () => number {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/**
 * Weathered concrete formwork wall texture (pit lane wall, Thunderdome bowl, drag tower).
 */
export function createWeatheredConcreteTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeededRand(77812);

  ctx.fillStyle = '#9aa1ab';
  ctx.fillRect(0, 0, w, h);

  // Subtle concrete blotches & Melbourne rain patina (pre-bucketed palette avoids 3,800 CSS string parses)
  const palette = [
    'rgba(130,132,135,0.16)',
    'rgba(145,147,150,0.16)',
    'rgba(160,162,165,0.16)',
    'rgba(175,177,180,0.16)',
  ];
  for (let p = 0; p < palette.length; p++) {
    ctx.fillStyle = palette[p];
    for (let i = 0; i < 420; i++) {
      const x = rand() * w;
      const y = rand() * h;
      ctx.fillRect(x, y, 4 + rand() * 10, 3 + rand() * 7);
    }
  }

  // Vertical rain-streak weathering from top edge
  for (let s = 0; s < 48; s++) {
    const sx = rand() * w;
    const sh = 35 + rand() * 140;
    const g = ctx.createLinearGradient(sx, 0, sx, sh);
    g.addColorStop(0, 'rgba(42, 46, 52, 0.28)');
    g.addColorStop(1, 'rgba(42, 46, 52, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx, 0, 2 + rand() * 4, sh);
  }

  // Precast concrete panel vertical seams
  ctx.fillStyle = 'rgba(35, 39, 46, 0.42)';
  for (let x = 0; x < w; x += 128) {
    ctx.fillRect(x, 0, 3, h);
  }

  // Lower rubber scuff band
  const scuff = ctx.createLinearGradient(0, h * 0.55, 0, h);
  scuff.addColorStop(0, 'rgba(22, 24, 28, 0)');
  scuff.addColorStop(1, 'rgba(22, 24, 28, 0.34)');
  ctx.fillStyle = scuff;
  ctx.fillRect(0, h * 0.55, w, h * 0.45);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Authentic Australian Victorian green coastal highway directional sign texture.
 */
export function createAustralianHighwaySignTexture(
  line1: string,
  line2: string,
  routeCode = 'B100',
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Classic Australian Highway Green (#005b3a)
  ctx.fillStyle = '#005b3a';
  ctx.fillRect(0, 0, w, h);

  // Crisp white retroreflective border
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  // Australian gold-on-green route shield badge (B100 = Great Ocean Road!)
  ctx.fillStyle = '#0b442d';
  ctx.fillRect(36, 36, 114, 52);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, 114, 52);
  ctx.fillStyle = '#facc15';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 32px "SF Pro Display", system-ui, sans-serif';
  ctx.fillText(routeCode, 93, 64);

  // Destination typography
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.font = '800 42px "SF Pro Display", system-ui, sans-serif';
  ctx.fillText(line1, 38, 138);
  ctx.fillStyle = '#d1fae5';
  ctx.font = '700 30px "SF Pro Display", system-ui, sans-serif';
  ctx.fillText(line2, 38, 194);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Illuminated Calder Park infield timing scoreboard graphic texture.
 */
export function createCalderScoreboardTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0b111e';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);

  // Top header bar
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(14, 14, w - 28, 76);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 44px "SF Pro Display", system-ui, sans-serif';
  ctx.fillText('CALDER PARK · NATIONAL CIRCUIT TIMING', w / 2, 52);

  // LED timing rows
  const rows: Array<[string, string, string, string]> = [
    ['P1', 'LANCER CJ-R', '00:59.42', '#facc15'],
    ['P2', 'EVO VI TME', '01:00.18', '#38bdf8'],
    ['P3', 'VL GROUP A', '01:01.05', '#4ade80'],
    ['REC', 'OUTRIGHT', '00:52.69', '#f87171'],
  ];

  ctx.font = '800 48px ui-monospace, "SF Mono", Menlo, monospace';
  rows.forEach(([pos, driver, time, col], i) => {
    const ry = 148 + i * 86;
    ctx.fillStyle = '#111b2e';
    ctx.fillRect(36, ry - 32, w - 72, 66);
    ctx.textAlign = 'left';
    ctx.fillStyle = col;
    ctx.fillText(pos, 58, ry + 3);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(driver, 210, ry + 3);
    ctx.textAlign = 'right';
    ctx.fillStyle = col;
    ctx.fillText(time, w - 58, ry + 3);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
