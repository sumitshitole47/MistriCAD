'use client';

import * as THREE from 'three';

export type FinishId = 'raw-ply' | 'warm-oak' | 'teak' | 'matte-slate';

export interface FinishMeta {
  id: FinishId;
  label: string;
  swatch: string;
}

export const FINISH_OPTIONS: readonly FinishMeta[] = [
  { id: 'raw-ply', label: 'Raw Birch Ply', swatch: '#d8bc93' },
  { id: 'warm-oak', label: 'Warm Oak', swatch: '#b98b57' },
  { id: 'teak', label: 'Indian Teak', swatch: '#844b24' },
  { id: 'matte-slate', label: 'Matte Slate', swatch: '#353b43' },
] as const;

export interface FinishMaterialSet {
  /** Broad visible exterior face (or primary face for non-slate finishes). */
  face: THREE.MeshStandardMaterial;
  /** Thin edge-band or multi-ply edge material (stripes run along the V axis / horizontally). */
  edge: THREE.MeshStandardMaterial;
  /** Interior carcass/shelf/divider/drawer face material. */
  interiorFace: THREE.MeshStandardMaterial;
  /** Interior carcass/shelf/divider/drawer edge material. */
  interiorEdge: THREE.MeshStandardMaterial;
  /** Brushed stainless steel for hanging rods, flanges, and handles. */
  steel: THREE.MeshStandardMaterial;
  dispose: () => void;
}

interface TexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const textureCache = new Map<string, TexturePair>();

/** Deterministic PRNG (Mulberry32) so procedural grain is reproducible across reloads. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, Math.min(maxAnisotropy, 8));
  tex.needsUpdate = true;
  return tex;
}

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return value | 0;
}

/**
 * Generates a tileable wood-grain diffuse + bump pair with horizontal fibers along U
 * (so panels can align grain naturally along either axis via UVs).
 */
function buildWoodGrainTextures(
  opts: {
    baseRgb: [number, number, number];
    darkRgb: [number, number, number];
    highlightRgb: [number, number, number];
    seed: number;
    ringFreq: number;
    poreStrength: number;
    contrast: number;
    waveAmp: number;
  },
  maxAnisotropy: number,
): TexturePair {
  const size = 512;
  const diffCanvas = makeCanvas(size, size);
  const bumpCanvas = makeCanvas(size, size);
  const diffCtx = diffCanvas.getContext('2d');
  const bumpCtx = bumpCanvas.getContext('2d');
  if (!diffCtx || !bumpCtx) {
    throw new Error('Could not acquire 2D canvas context for procedural wood texture');
  }

  const diffImg = diffCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const rng = createRng(opts.seed);

  // Per-row random variation for fine linear fibers
  const rowOffsets = new Float32Array(size);
  const rowTone = new Float32Array(size);
  for (let y = 0; y < size; y += 1) {
    rowOffsets[y] = (rng() - 0.5) * 0.45;
    rowTone[y] = (rng() - 0.5) * 2;
  }

  // Smooth the row tone vertically for organic broad veneer bands
  const smoothRow = new Float32Array(size);
  for (let y = 0; y < size; y += 1) {
    let sum = 0;
    for (let k = -3; k <= 3; k += 1) {
      sum += rowTone[(y + k + size) % size];
    }
    smoothRow[y] = sum / 7;
  }

  // Two subtle cathedral-arch centers for realism
  const knot1X = rng() * size;
  const knot1Y = (0.28 + rng() * 0.16) * size;
  const knot2X = (knot1X + size * 0.5) % size;
  const knot2Y = (0.68 + rng() * 0.18) * size;

  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y += 1) {
    const ny = y / size;
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;

      // Seamless periodic domain warp
      const warp =
        Math.sin(nx * twoPi + ny * twoPi * 0.5) * opts.waveAmp +
        Math.sin(nx * twoPi * 2 + 1.3) * (opts.waveAmp * 0.45);

      // Gentle radial distortion around knot centers
      const dx1 = Math.min(Math.abs(x - knot1X), size - Math.abs(x - knot1X)) / size;
      const dy1 = Math.min(Math.abs(y - knot1Y), size - Math.abs(y - knot1Y)) / size;
      const d1 = Math.sqrt(dx1 * dx1 * 0.14 + dy1 * dy1);

      const dx2 = Math.min(Math.abs(x - knot2X), size - Math.abs(x - knot2X)) / size;
      const dy2 = Math.min(Math.abs(y - knot2Y), size - Math.abs(y - knot2Y)) / size;
      const d2 = Math.sqrt(dx2 * dx2 * 0.18 + dy2 * dy2);

      const cathedral =
        Math.exp(-d1 * 18) * 0.22 + Math.exp(-d2 * 22) * 0.16;

      const ringPhase = (ny + warp + cathedral) * opts.ringFreq * twoPi;
      const ringRaw = 0.5 + 0.5 * Math.sin(ringPhase + Math.sin(ringPhase * 0.5) * 0.65);
      // Sharpen dark earlywood/latewood lines
      const ring = Math.pow(ringRaw, 1.35);

      const fineStreak =
        0.5 +
        0.5 * Math.sin((ny * 130 + warp * 12) * twoPi) * 0.5 +
        smoothRow[y] * 0.28 +
        rowOffsets[y] * 0.22;

      const poreNoise =
        Math.sin((nx * 96 + ny * 31) * twoPi) *
        Math.cos((nx * 23 - ny * 140) * twoPi);
      const pore = poreNoise > 0.72 ? (poreNoise - 0.72) * opts.poreStrength : 0;

      const grain = Math.max(0, Math.min(1, ring * 0.62 + fineStreak * 0.38));
      const shade = (grain - 0.5) * opts.contrast;

      let r = opts.baseRgb[0];
      let g = opts.baseRgb[1];
      let b = opts.baseRgb[2];

      if (shade < 0) {
        const t = Math.min(1, -shade * 1.45);
        r += (opts.darkRgb[0] - r) * t;
        g += (opts.darkRgb[1] - g) * t;
        b += (opts.darkRgb[2] - b) * t;
      } else {
        const t = Math.min(1, shade * 1.15);
        r += (opts.highlightRgb[0] - r) * t;
        g += (opts.highlightRgb[1] - g) * t;
        b += (opts.highlightRgb[2] - b) * t;
      }

      const poreDarken = pore * 38;
      const micro = (rng() - 0.5) * 4.5;

      const idx = (y * size + x) * 4;
      diffImg.data[idx] = clampByte(r - poreDarken + micro);
      diffImg.data[idx + 1] = clampByte(g - poreDarken * 0.9 + micro);
      diffImg.data[idx + 2] = clampByte(b - poreDarken * 0.8 + micro);
      diffImg.data[idx + 3] = 255;

      const bumpVal = clampByte(128 + (grain - 0.5) * 90 - pore * 120 + micro * 2);
      bumpImg.data[idx] = bumpVal;
      bumpImg.data[idx + 1] = bumpVal;
      bumpImg.data[idx + 2] = bumpVal;
      bumpImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    map: finalizeTexture(diffCanvas, true, maxAnisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAnisotropy),
  };
}

/**
 * Generates striped birch multi-ply edge texture.
 * Stripes run horizontally across U so V spans the 18mm board thickness.
 */
function buildMultiPlyEdgeTextures(maxAnisotropy: number): TexturePair {
  const width = 512;
  const height = 128;
  const diffCanvas = makeCanvas(width, height);
  const bumpCanvas = makeCanvas(width, height);
  const diffCtx = diffCanvas.getContext('2d');
  const bumpCtx = bumpCanvas.getContext('2d');
  if (!diffCtx || !bumpCtx) {
    throw new Error('Could not acquire 2D canvas context for multi-ply edge texture');
  }

  const diffImg = diffCtx.createImageData(width, height);
  const bumpImg = bumpCtx.createImageData(width, height);
  const rng = createRng(9127);

  // 11 realistic birch plies across thickness
  const plyCount = 11;
  const plyBase = Array.from({ length: plyCount }, (_, i) => {
    const isLight = i % 2 === 0;
    const jitter = (rng() - 0.5) * 10;
    return isLight
      ? [220 + jitter, 194 + jitter * 0.9, 152 + jitter * 0.8]
      : [164 + jitter, 128 + jitter * 0.85, 88 + jitter * 0.7];
  });

  const twoPi = Math.PI * 2;
  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const wobble =
        Math.sin(u * twoPi * 2) * 0.008 + Math.sin(u * twoPi * 5 + 0.7) * 0.003;
      const plyPos = Math.max(0, Math.min(0.9999, v + wobble)) * plyCount;
      const plyIdx = Math.floor(plyPos);
      const frac = plyPos - plyIdx;

      // Thin dark phenolic glue line between veneers
      const glueDist = Math.min(frac, 1 - frac);
      const glueFactor = glueDist < 0.09 ? 1 - glueDist / 0.09 : 0;

      const base = plyBase[plyIdx];
      const fiber = Math.sin((u * 38 + plyIdx * 1.9) * twoPi) * 6 + (rng() - 0.5) * 7;
      const isEndGrain = plyIdx % 2 === 1;
      const grainMod = isEndGrain
        ? Math.sin(u * twoPi * 88 + v * 12) * 8 + fiber
        : fiber * 0.6;

      const r = base[0] + grainMod - glueFactor * 74;
      const g = base[1] + grainMod * 0.85 - glueFactor * 66;
      const b = base[2] + grainMod * 0.7 - glueFactor * 48;

      const idx = (y * width + x) * 4;
      diffImg.data[idx] = clampByte(r);
      diffImg.data[idx + 1] = clampByte(g);
      diffImg.data[idx + 2] = clampByte(b);
      diffImg.data[idx + 3] = 255;

      const bump = clampByte(132 - glueFactor * 55 + grainMod * 1.6);
      bumpImg.data[idx] = bump;
      bumpImg.data[idx + 1] = bump;
      bumpImg.data[idx + 2] = bump;
      bumpImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    map: finalizeTexture(diffCanvas, true, maxAnisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAnisotropy),
  };
}

/** Architectural matte charcoal-slate powder/laminate texture with fine mineral grain. */
function buildMatteSlateTextures(maxAnisotropy: number): TexturePair {
  const size = 256;
  const diffCanvas = makeCanvas(size, size);
  const bumpCanvas = makeCanvas(size, size);
  const diffCtx = diffCanvas.getContext('2d');
  const bumpCtx = bumpCanvas.getContext('2d');
  if (!diffCtx || !bumpCtx) {
    throw new Error('Could not acquire 2D canvas context for matte slate texture');
  }

  const diffImg = diffCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const rng = createRng(4051);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y += 1) {
    const ny = y / size;
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;
      const cloud =
        Math.sin(nx * twoPi * 2 + Math.cos(ny * twoPi * 2)) * 4.5 +
        Math.cos((nx + ny) * twoPi * 3) * 2.5;
      const grit = (rng() - 0.5) * 6;
      const delta = cloud + grit;

      const idx = (y * size + x) * 4;
      diffImg.data[idx] = clampByte(56 + delta);
      diffImg.data[idx + 1] = clampByte(62 + delta);
      diffImg.data[idx + 2] = clampByte(70 + delta);
      diffImg.data[idx + 3] = 255;

      const bump = clampByte(128 + delta * 6);
      bumpImg.data[idx] = bump;
      bumpImg.data[idx + 1] = bump;
      bumpImg.data[idx + 2] = bump;
      bumpImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    map: finalizeTexture(diffCanvas, true, maxAnisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAnisotropy),
  };
}

/** Fine linear brushed stainless-steel texture for rods and handles. */
function buildBrushedSteelTextures(maxAnisotropy: number): TexturePair {
  const size = 256;
  const diffCanvas = makeCanvas(size, size);
  const bumpCanvas = makeCanvas(size, size);
  const diffCtx = diffCanvas.getContext('2d');
  const bumpCtx = bumpCanvas.getContext('2d');
  if (!diffCtx || !bumpCtx) {
    throw new Error('Could not acquire 2D canvas context for brushed steel texture');
  }

  const diffImg = diffCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);
  const rng = createRng(7719);

  for (let y = 0; y < size; y += 1) {
    const streak = (rng() - 0.5) * 22;
    for (let x = 0; x < size; x += 1) {
      const fine = (rng() - 0.5) * 8;
      const val = 208 + streak * 0.8 + fine * 0.4;
      const idx = (y * size + x) * 4;
      diffImg.data[idx] = clampByte(val);
      diffImg.data[idx + 1] = clampByte(val + 3);
      diffImg.data[idx + 2] = clampByte(val + 7);
      diffImg.data[idx + 3] = 255;

      const bump = clampByte(128 + streak * 3 + fine * 1.5);
      bumpImg.data[idx] = bump;
      bumpImg.data[idx + 1] = bump;
      bumpImg.data[idx + 2] = bump;
      bumpImg.data[idx + 3] = 255;
    }
  }

  diffCtx.putImageData(diffImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    map: finalizeTexture(diffCanvas, true, maxAnisotropy),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAnisotropy),
  };
}

function getOrCreateTexture(key: string, maxAnisotropy: number): TexturePair {
  const existing = textureCache.get(key);
  if (existing) return existing;

  let pair: TexturePair;
  switch (key) {
    case 'birch-face':
      pair = buildWoodGrainTextures(
        {
          baseRgb: [222, 198, 160],
          darkRgb: [188, 155, 112],
          highlightRgb: [238, 222, 192],
          seed: 1103,
          ringFreq: 5.5,
          poreStrength: 0.45,
          contrast: 0.72,
          waveAmp: 0.055,
        },
        maxAnisotropy,
      );
      break;
    case 'birch-edge':
      pair = buildMultiPlyEdgeTextures(maxAnisotropy);
      break;
    case 'oak-face':
      pair = buildWoodGrainTextures(
        {
          baseRgb: [194, 149, 98],
          darkRgb: [134, 92, 50],
          highlightRgb: [220, 184, 134],
          seed: 2207,
          ringFreq: 7.2,
          poreStrength: 0.9,
          contrast: 0.95,
          waveAmp: 0.065,
        },
        maxAnisotropy,
      );
      break;
    case 'oak-edge':
      pair = buildWoodGrainTextures(
        {
          baseRgb: [176, 132, 84],
          darkRgb: [122, 84, 46],
          highlightRgb: [204, 166, 118],
          seed: 2293,
          ringFreq: 14,
          poreStrength: 0.55,
          contrast: 0.85,
          waveAmp: 0.02,
        },
        maxAnisotropy,
      );
      break;
    case 'teak-face':
      pair = buildWoodGrainTextures(
        {
          baseRgb: [142, 82, 40],
          darkRgb: [78, 40, 18],
          highlightRgb: [178, 114, 62],
          seed: 3313,
          ringFreq: 8.5,
          poreStrength: 0.8,
          contrast: 1.05,
          waveAmp: 0.048,
        },
        maxAnisotropy,
      );
      break;
    case 'teak-edge':
      pair = buildWoodGrainTextures(
        {
          baseRgb: [120, 68, 32],
          darkRgb: [68, 34, 16],
          highlightRgb: [154, 96, 52],
          seed: 3391,
          ringFreq: 15,
          poreStrength: 0.5,
          contrast: 0.85,
          waveAmp: 0.018,
        },
        maxAnisotropy,
      );
      break;
    case 'slate-face':
      pair = buildMatteSlateTextures(maxAnisotropy);
      break;
    case 'steel':
      pair = buildBrushedSteelTextures(maxAnisotropy);
      break;
    default:
      throw new Error(`Unknown procedural texture key: ${key}`);
  }

  textureCache.set(key, pair);
  return pair;
}

/**
 * Returns fresh MeshStandardMaterial instances for the requested finish, backed by
 * module-cached procedural CanvasTextures. Call `result.dispose()` when rebuilding a scene
 * and `disposeTextures()` on full viewer teardown to release GPU texture memory.
 */
export function createFinishMaterials(
  finish: FinishId,
  maxAnisotropy = 4,
): FinishMaterialSet {
  const birchFaceTex = getOrCreateTexture('birch-face', maxAnisotropy);
  const birchEdgeTex = getOrCreateTexture('birch-edge', maxAnisotropy);
  const steelTex = getOrCreateTexture('steel', maxAnisotropy);

  const steel = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: steelTex.map,
    bumpMap: steelTex.bumpMap,
    bumpScale: 0.0008,
    metalness: 0.88,
    roughness: 0.28,
  });

  let face: THREE.MeshStandardMaterial;
  let edge: THREE.MeshStandardMaterial;
  let interiorFace: THREE.MeshStandardMaterial;
  let interiorEdge: THREE.MeshStandardMaterial;

  if (finish === 'raw-ply') {
    face = new THREE.MeshStandardMaterial({
      map: birchFaceTex.map,
      bumpMap: birchFaceTex.bumpMap,
      bumpScale: 0.0018,
      roughness: 0.72,
      metalness: 0.02,
    });
    edge = new THREE.MeshStandardMaterial({
      map: birchEdgeTex.map,
      bumpMap: birchEdgeTex.bumpMap,
      bumpScale: 0.0024,
      roughness: 0.8,
      metalness: 0.02,
    });
    interiorFace = face;
    interiorEdge = edge;
  } else if (finish === 'warm-oak') {
    const oakFaceTex = getOrCreateTexture('oak-face', maxAnisotropy);
    const oakEdgeTex = getOrCreateTexture('oak-edge', maxAnisotropy);
    face = new THREE.MeshStandardMaterial({
      map: oakFaceTex.map,
      bumpMap: oakFaceTex.bumpMap,
      bumpScale: 0.0022,
      roughness: 0.62,
      metalness: 0.02,
    });
    edge = new THREE.MeshStandardMaterial({
      map: oakEdgeTex.map,
      bumpMap: oakEdgeTex.bumpMap,
      bumpScale: 0.0018,
      roughness: 0.66,
      metalness: 0.02,
    });
    interiorFace = face;
    interiorEdge = edge;
  } else if (finish === 'teak') {
    const teakFaceTex = getOrCreateTexture('teak-face', maxAnisotropy);
    const teakEdgeTex = getOrCreateTexture('teak-edge', maxAnisotropy);
    face = new THREE.MeshStandardMaterial({
      map: teakFaceTex.map,
      bumpMap: teakFaceTex.bumpMap,
      bumpScale: 0.002,
      roughness: 0.48,
      metalness: 0.04,
    });
    edge = new THREE.MeshStandardMaterial({
      map: teakEdgeTex.map,
      bumpMap: teakEdgeTex.bumpMap,
      bumpScale: 0.0018,
      roughness: 0.54,
      metalness: 0.03,
    });
    interiorFace = face;
    interiorEdge = edge;
  } else {
    // matte-slate exterior with warm birch ply interior
    const slateTex = getOrCreateTexture('slate-face', maxAnisotropy);
    face = new THREE.MeshStandardMaterial({
      map: slateTex.map,
      bumpMap: slateTex.bumpMap,
      bumpScale: 0.0012,
      roughness: 0.78,
      metalness: 0.06,
    });
    edge = new THREE.MeshStandardMaterial({
      color: 0x2d3239,
      bumpMap: slateTex.bumpMap,
      bumpScale: 0.001,
      roughness: 0.8,
      metalness: 0.05,
    });
    interiorFace = new THREE.MeshStandardMaterial({
      map: birchFaceTex.map,
      bumpMap: birchFaceTex.bumpMap,
      bumpScale: 0.0018,
      roughness: 0.72,
      metalness: 0.02,
    });
    interiorEdge = new THREE.MeshStandardMaterial({
      map: birchEdgeTex.map,
      bumpMap: birchEdgeTex.bumpMap,
      bumpScale: 0.0024,
      roughness: 0.8,
      metalness: 0.02,
    });
  }

  const uniqueMaterials = new Set<THREE.MeshStandardMaterial>([
    face,
    edge,
    interiorFace,
    interiorEdge,
    steel,
  ]);

  return {
    face,
    edge,
    interiorFace,
    interiorEdge,
    steel,
    dispose: () => {
      for (const mat of uniqueMaterials) {
        mat.dispose();
      }
    },
  };
}

/** Disposes all cached procedural CanvasTextures and clears the cache. */
export function disposeTextures(): void {
  for (const pair of textureCache.values()) {
    pair.map.dispose();
    pair.bumpMap.dispose();
  }
  textureCache.clear();
}
