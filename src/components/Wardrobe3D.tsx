'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  DoorClosed,
  DoorOpen,
  Expand,
  Eye,
  Layers,
  Ruler,
  Scan,
} from 'lucide-react';
import type { Part3D } from '@/lib/geometry';
import {
  createFinishMaterials,
  disposeTextures,
  type FinishId,
  type FinishMaterialSet,
} from '@/lib/textures3d';
import type { WardrobeSpec } from '@/lib/types';

export type ViewMode = 'realistic' | 'cad' | 'xray';
export type CameraPreset = 'iso' | 'front' | 'side' | 'interior';

export interface Wardrobe3DProps {
  spec: WardrobeSpec;
  parts3D: Part3D[];
  finish?: FinishId;
  onSelectPart?: (part: Part3D | null) => void;
  selectedPartId?: string | null;
  toggleOpenSignal?: number;
}

const MM_TO_M = 0.001;
const GRAIN_TILE_M = 0.85;
const DOOR_OPEN_RAD = (95 * Math.PI) / 180;
const DAMP_SPEED = 7.5;
const CAMERA_LERP_SPEED = 5.5;

type ThinAxis = 'x' | 'y' | 'z';

function getThinAxis(size: [number, number, number]): ThinAxis {
  const [w, h, d] = size;
  if (w <= h && w <= d) return 'x';
  if (h <= w && h <= d) return 'y';
  return 'z';
}

function getDrawerGroupKey(part: Part3D): string | null {
  if (part.role === 'drawer_front' && part.id.startsWith('drawer-front-')) {
    return part.id.slice('drawer-front-'.length);
  }
  if (part.role === 'drawer_box') {
    const match = part.id.match(/^drawer-box-(?:bottom|left|right|back)-(.+)$/);
    if (match) return match[1];
  }
  return null;
}

function formatDimension(mm: number): string {
  const ftRaw = mm / 304.8;
  const ftStr = ftRaw.toFixed(2).replace(/\.?0+$/, '');
  return `${ftStr} ft · ${mm} mm`;
}

/**
 * Adjusts BoxGeometry UVs per face so:
 * - broad faces scale wood grain proportionally to real-world meters (grain along long axis)
 * - thin edges orient multi-ply stripes along the thickness axis (V spans board thickness)
 */
function configurePanelUVs(
  geometry: THREE.BoxGeometry,
  w: number,
  h: number,
  d: number,
  thinAxis: ThinAxis,
): void {
  const uv = geometry.getAttribute('uv');
  if (!(uv instanceof THREE.BufferAttribute)) return;

  const faceDims: [number, number, ThinAxis, ThinAxis][] = [
    [d, h, 'z', 'y'], // +X
    [d, h, 'z', 'y'], // -X
    [w, d, 'x', 'z'], // +Y
    [w, d, 'x', 'z'], // -Y
    [w, h, 'x', 'y'], // +Z
    [w, h, 'x', 'y'], // -Z
  ];

  for (let faceIdx = 0; faceIdx < 6; faceIdx += 1) {
    const [dimU, dimV, axisU, axisV] = faceDims[faceIdx];
    const start = faceIdx * 4;
    const isBroadFace = axisU !== thinAxis && axisV !== thinAxis;

    if (isBroadFace) {
      const rotateGrain = dimV > dimU;
      const scaleU = dimU / GRAIN_TILE_M;
      const scaleV = dimV / GRAIN_TILE_M;
      for (let i = 0; i < 4; i += 1) {
        const u = uv.getX(start + i);
        const v = uv.getY(start + i);
        if (rotateGrain) {
          uv.setXY(start + i, v * scaleV, u * scaleU);
        } else {
          uv.setXY(start + i, u * scaleU, v * scaleV);
        }
      }
    } else {
      const swap = axisU === thinAxis;
      const lengthDim = swap ? dimV : dimU;
      const repeatAlong = Math.max(1, lengthDim / 0.55);
      for (let i = 0; i < 4; i += 1) {
        const u = uv.getX(start + i);
        const v = uv.getY(start + i);
        if (swap) {
          uv.setXY(start + i, v * repeatAlong, u);
        } else {
          uv.setXY(start + i, u * repeatAlong, v);
        }
      }
    }
  }
  uv.needsUpdate = true;
}

/** Builds a 6-material array for BoxGeometry ordered [+X, -X, +Y, -Y, +Z, -Z]. */
function getPanelMaterials(
  part: Part3D,
  finish: FinishId,
  mats: FinishMaterialSet,
  thinAxis: ThinAxis,
): THREE.MeshStandardMaterial[] {
  const isSlate = finish === 'matte-slate';
  const isInteriorRole =
    part.role === 'divider' ||
    part.role === 'shelf' ||
    part.role === 'back' ||
    part.role === 'drawer_box';

  const broadMat = isSlate && isInteriorRole ? mats.interiorFace : mats.face;
  const edgeMat = isSlate && isInteriorRole ? mats.interiorEdge : mats.edge;

  const faceMats: THREE.MeshStandardMaterial[] = [
    thinAxis === 'x' ? broadMat : edgeMat,
    thinAxis === 'x' ? broadMat : edgeMat,
    thinAxis === 'y' ? broadMat : edgeMat,
    thinAxis === 'y' ? broadMat : edgeMat,
    thinAxis === 'z' ? broadMat : edgeMat,
    thinAxis === 'z' ? broadMat : edgeMat,
  ];

  if (isSlate && part.role === 'carcass') {
    if (part.id === 'carcass-left') {
      faceMats[0] = mats.interiorFace;
      faceMats[1] = mats.face;
      faceMats[2] = mats.edge;
      faceMats[3] = mats.edge;
      faceMats[4] = mats.edge;
      faceMats[5] = mats.edge;
    } else if (part.id === 'carcass-right') {
      faceMats[0] = mats.face;
      faceMats[1] = mats.interiorFace;
      faceMats[2] = mats.edge;
      faceMats[3] = mats.edge;
      faceMats[4] = mats.edge;
      faceMats[5] = mats.edge;
    } else if (part.id === 'carcass-top') {
      faceMats[0] = mats.edge;
      faceMats[1] = mats.edge;
      faceMats[2] = mats.face;
      faceMats[3] = mats.interiorFace;
      faceMats[4] = mats.edge;
      faceMats[5] = mats.edge;
    } else if (part.id === 'carcass-bottom') {
      faceMats[0] = mats.edge;
      faceMats[1] = mats.edge;
      faceMats[2] = mats.interiorFace;
      faceMats[3] = mats.face;
      faceMats[4] = mats.edge;
      faceMats[5] = mats.edge;
    }
  }

  return faceMats;
}

function getExplodeVector(part: Part3D, spec: WardrobeSpec, wx: number, wy: number): THREE.Vector3 {
  const wM = spec.widthMm * MM_TO_M;
  const hM = spec.heightMm * MM_TO_M;
  const halfW = wM * 0.5;
  const halfH = hM * 0.5;

  if (part.role === 'carcass') {
    if (part.id === 'carcass-left') return new THREE.Vector3(-0.38, 0, 0);
    if (part.id === 'carcass-right') return new THREE.Vector3(0.38, 0, 0);
    if (part.id === 'carcass-top') return new THREE.Vector3(0, 0.34, 0);
    if (part.id === 'carcass-bottom') return new THREE.Vector3(0, -0.22, 0);
  }
  if (part.role === 'back') {
    const nx = halfW > 0 ? wx / halfW : 0;
    return new THREE.Vector3(nx * 0.08, 0, -0.36);
  }
  if (part.role === 'door') {
    const nx = halfW > 0 ? wx / halfW : 0;
    return new THREE.Vector3(nx * 0.22, 0, 0.58);
  }
  if (part.role === 'drawer_front') {
    return new THREE.Vector3(0, 0, 0.36);
  }
  if (part.role === 'drawer_box') {
    return new THREE.Vector3(0, 0, 0.24);
  }
  if (part.role === 'divider') {
    const [wMm, hMm] = part.size;
    if (hMm > wMm) {
      // Vertical divider
      const nx = halfW > 0 ? wx / halfW : 0;
      return new THREE.Vector3(nx * 0.14, 0, 0.04);
    }
    // Horizontal divider
    const ny = halfH > 0 ? (wy - halfH) / halfH : 0;
    return new THREE.Vector3(0, ny * 0.08, 0.08);
  }
  if (part.role === 'shelf') {
    const ny = halfH > 0 ? (wy - halfH) / halfH : 0;
    return new THREE.Vector3(0, ny * 0.07, 0.12);
  }
  if (part.role === 'rod') {
    return new THREE.Vector3(0, 0.08, 0.14);
  }
  return new THREE.Vector3();
}

function createBarHandle(
  orientation: 'vertical' | 'horizontal',
  lengthM: number,
  steelMat: THREE.MeshStandardMaterial,
  trackGeometry: <T extends THREE.BufferGeometry>(geom: T) => T,
  part: Part3D,
  assemblyKey?: string,
  selectableOut?: THREE.Object3D[],
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'handle';

  const barRadius = 0.0055;
  const standoffRadius = 0.004;
  const standoffDepth = 0.022;
  const halfSpan = Math.max(0.02, lengthM * 0.5 - 0.024);

  const registerMesh = (mesh: THREE.Mesh) => {
    mesh.userData.part = part;
    mesh.userData.isSteel = true;
    mesh.userData.isHandle = true;
    if (assemblyKey) mesh.userData.assemblyKey = assemblyKey;
    mesh.userData.realisticMat = steelMat;
    if (selectableOut) selectableOut.push(mesh);
  };

  const barGeo = trackGeometry(new THREE.CylinderGeometry(barRadius, barRadius, lengthM, 16));
  const barMesh = new THREE.Mesh(barGeo, steelMat);
  if (orientation === 'horizontal') {
    barMesh.rotation.z = Math.PI / 2;
  }
  barMesh.position.z = standoffDepth + barRadius;
  barMesh.castShadow = true;
  barMesh.receiveShadow = true;
  registerMesh(barMesh);
  group.add(barMesh);

  const capGeo = trackGeometry(new THREE.SphereGeometry(barRadius, 12, 8));
  for (const sign of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, steelMat);
    if (orientation === 'vertical') {
      cap.position.set(0, sign * (lengthM * 0.5), standoffDepth + barRadius);
    } else {
      cap.position.set(sign * (lengthM * 0.5), 0, standoffDepth + barRadius);
    }
    cap.castShadow = true;
    registerMesh(cap);
    group.add(cap);
  }

  const standoffGeo = trackGeometry(
    new THREE.CylinderGeometry(standoffRadius, standoffRadius, standoffDepth, 12),
  );
  for (const sign of [-1, 1]) {
    const post = new THREE.Mesh(standoffGeo, steelMat);
    post.rotation.x = Math.PI / 2;
    if (orientation === 'vertical') {
      post.position.set(0, sign * halfSpan, standoffDepth * 0.5);
    } else {
      post.position.set(sign * halfSpan, 0, standoffDepth * 0.5);
    }
    post.castShadow = true;
    registerMesh(post);
    group.add(post);
  }

  return group;
}

function getCameraPresetTransform(
  preset: CameraPreset,
  spec: WardrobeSpec,
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const wM = spec.widthMm * MM_TO_M;
  const hM = spec.heightMm * MM_TO_M;
  const dM = spec.depthMm * MM_TO_M;
  const maxSpan = Math.max(wM, hM, dM * 1.4);
  const dist = maxSpan * 1.82;

  switch (preset) {
    case 'front':
      return {
        target: new THREE.Vector3(0, hM * 0.5, 0),
        position: new THREE.Vector3(0, hM * 0.52, Math.max(wM, hM) * 1.62 + dM * 0.5),
      };
    case 'side':
      return {
        target: new THREE.Vector3(0, hM * 0.5, 0),
        position: new THREE.Vector3(Math.max(hM * 1.55, dM * 2.8) + wM * 0.5, hM * 0.52, 0.25),
      };
    case 'interior':
      return {
        target: new THREE.Vector3(0, hM * 0.48, -dM * 0.14),
        position: new THREE.Vector3(
          wM * 0.24,
          hM * 0.54,
          dM * 0.5 + Math.max(wM * 0.78, hM * 0.62, 1.35),
        ),
      };
    case 'iso':
    default:
      return {
        target: new THREE.Vector3(0, hM * 0.5, 0),
        position: new THREE.Vector3(dist * 0.72, hM * 0.66 + 0.22, dist * 1.02),
      };
  }
}

interface DoorAnimEntry {
  key: string;
  pivot: THREE.Group;
  hingeSide: 'left' | 'right';
  basePos: THREE.Vector3;
  explodeVec: THREE.Vector3;
  open: boolean;
  currentAngle: number;
}

interface DrawerAnimEntry {
  key: string;
  group: THREE.Group;
  maxSlideM: number;
  open: boolean;
  currentSlide: number;
  parts: {
    mesh: THREE.Object3D;
    basePos: THREE.Vector3;
    explodeVec: THREE.Vector3;
  }[];
}

interface ExplodableEntry {
  object: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeVec: THREE.Vector3;
}

interface ViewModeMaterials {
  realistic: FinishMaterialSet;
  cadPanel: THREE.MeshStandardMaterial;
  cadSteel: THREE.MeshStandardMaterial;
  xrayShell: THREE.MeshStandardMaterial;
  xrayDoor: THREE.MeshStandardMaterial;
  xrayDrawerFront: THREE.MeshStandardMaterial;
  dispose: () => void;
}

interface DimensionAnchor {
  width: THREE.Vector3;
  height: THREE.Vector3;
  depth: THREE.Vector3;
}

interface SceneHandles {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  wardrobeRoot: THREE.Group;
  dimensionGroup: THREE.Group;
  keyLight: THREE.DirectionalLight;
  pmrem: THREE.PMREMGenerator;
  envTarget: THREE.WebGLRenderTarget;
  floorGeo: THREE.CircleGeometry;
  floorMat: THREE.MeshBasicMaterial;
  shadowGeo: THREE.PlaneGeometry;
  shadowMat: THREE.ShadowMaterial;
  gridMajor: THREE.GridHelper;
  gridMinor: THREE.GridHelper;
  outlineMat: THREE.LineBasicMaterial;
  selectedOutlineMat: THREE.LineBasicMaterial;
  dimLineMat: THREE.LineBasicMaterial;
  disposables: {
    geometries: THREE.BufferGeometry[];
    dimGeometries: THREE.BufferGeometry[];
    viewMaterials: ViewModeMaterials | null;
  };
  selectableMeshes: THREE.Object3D[];
  doors: Map<string, DoorAnimEntry>;
  drawers: Map<string, DrawerAnimEntry>;
  explodables: ExplodableEntry[];
  dimAnchors: DimensionAnchor | null;
  cameraTransition: {
    active: boolean;
    targetPos: THREE.Vector3;
    targetLookAt: THREE.Vector3;
  };
}

function clearWardrobeGroup(handles: SceneHandles): void {
  handles.wardrobeRoot.clear();
  handles.dimensionGroup.clear();
  for (const geom of handles.disposables.geometries) {
    geom.dispose();
  }
  handles.disposables.geometries = [];
  for (const geom of handles.disposables.dimGeometries) {
    geom.dispose();
  }
  handles.disposables.dimGeometries = [];
  if (handles.disposables.viewMaterials) {
    handles.disposables.viewMaterials.dispose();
    handles.disposables.viewMaterials = null;
  }
  handles.selectableMeshes = [];
  handles.doors.clear();
  handles.drawers.clear();
  handles.explodables = [];
  handles.dimAnchors = null;
}

function applyViewMode(
  handles: SceneHandles,
  viewMode: ViewMode,
  showOutlines: boolean,
): void {
  const vm = handles.disposables.viewMaterials;
  if (!vm) return;

  if (viewMode === 'cad') {
    handles.scene.background = new THREE.Color('#f7f5f0');
    handles.scene.fog = new THREE.Fog('#f7f5f0', 11, 26);
    handles.floorMat.color.set('#f4f1ec');
    handles.shadowMat.opacity = 0.08;
    handles.outlineMat.color.set('#1c1917');
    handles.outlineMat.opacity = 0.9;
  } else if (viewMode === 'xray') {
    handles.scene.background = new THREE.Color('#eeeae3');
    handles.scene.fog = new THREE.Fog('#eeeae3', 10, 24);
    handles.floorMat.color.set('#e8e2d8');
    handles.shadowMat.opacity = 0.14;
    handles.outlineMat.color.set('#1e293b');
    handles.outlineMat.opacity = 0.58;
  } else {
    handles.scene.background = new THREE.Color('#f2eee8');
    handles.scene.fog = new THREE.Fog('#f2eee8', 9, 22);
    handles.floorMat.color.set('#ede7de');
    handles.shadowMat.opacity = 0.22;
    handles.outlineMat.color.set('#2b2620');
    handles.outlineMat.opacity = 0.42;
  }

  const effectiveOutlines = viewMode === 'cad' ? true : showOutlines;

  handles.wardrobeRoot.traverse((obj) => {
    if (obj.name === 'outline' && obj instanceof THREE.LineSegments) {
      obj.visible = effectiveOutlines;
      return;
    }
    if (!(obj instanceof THREE.Mesh)) return;

    const part = obj.userData.part as Part3D | undefined;
    const isSteel = Boolean(obj.userData.isSteel);
    const isHandle = Boolean(obj.userData.isHandle);
    const realisticMat = obj.userData.realisticMat as
      | THREE.Material
      | THREE.Material[]
      | undefined;
    if (!realisticMat) return;

    if (viewMode === 'realistic') {
      obj.material = realisticMat;
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.renderOrder = 0;
    } else if (viewMode === 'cad') {
      obj.material = isSteel ? vm.cadSteel : vm.cadPanel;
      obj.castShadow = !isHandle;
      obj.receiveShadow = true;
      obj.renderOrder = 0;
    } else {
      // xray
      if (part?.role === 'door') {
        obj.material = vm.xrayDoor;
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.renderOrder = 3;
      } else if (part?.role === 'carcass') {
        obj.material = vm.xrayShell;
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.renderOrder = 2;
      } else if (part?.role === 'drawer_front' && !isHandle) {
        obj.material = vm.xrayDrawerFront;
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.renderOrder = 2;
      } else {
        obj.material = realisticMat;
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.renderOrder = 1;
      }
    }
  });
}

function buildDimensionLines(handles: SceneHandles, spec: WardrobeSpec): void {
  const wM = spec.widthMm * MM_TO_M;
  const hM = spec.heightMm * MM_TO_M;
  const dM = spec.depthMm * MM_TO_M;
  const halfW = wM * 0.5;
  const halfD = dM * 0.5;

  const pad = 0.22;
  const tick = 0.055;
  const yFloor = 0.008;

  const segments: [THREE.Vector3, THREE.Vector3][] = [
    // Width line (front floor edge)
    [new THREE.Vector3(-halfW, yFloor, halfD + pad), new THREE.Vector3(halfW, yFloor, halfD + pad)],
    [new THREE.Vector3(-halfW, yFloor, halfD + 0.04), new THREE.Vector3(-halfW, yFloor, halfD + pad + tick)],
    [new THREE.Vector3(halfW, yFloor, halfD + 0.04), new THREE.Vector3(halfW, yFloor, halfD + pad + tick)],

    // Height line (right front vertical edge)
    [new THREE.Vector3(halfW + pad, 0, halfD), new THREE.Vector3(halfW + pad, hM, halfD)],
    [new THREE.Vector3(halfW + 0.04, 0, halfD), new THREE.Vector3(halfW + pad + tick, 0, halfD)],
    [new THREE.Vector3(halfW + 0.04, hM, halfD), new THREE.Vector3(halfW + pad + tick, hM, halfD)],

    // Depth line (right floor edge)
    [new THREE.Vector3(halfW + pad, yFloor, -halfD), new THREE.Vector3(halfW + pad, yFloor, halfD)],
    [new THREE.Vector3(halfW + 0.04, yFloor, -halfD), new THREE.Vector3(halfW + pad + tick, yFloor, -halfD)],
    [new THREE.Vector3(halfW + 0.04, yFloor, halfD), new THREE.Vector3(halfW + pad + tick, yFloor, halfD)],
  ];

  const positions: number[] = [];
  for (const [a, b] of segments) {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  handles.disposables.dimGeometries.push(geo);

  const lines = new THREE.LineSegments(geo, handles.dimLineMat);
  handles.dimensionGroup.add(lines);

  handles.dimAnchors = {
    width: new THREE.Vector3(0, yFloor, halfD + pad + 0.06),
    height: new THREE.Vector3(halfW + pad + 0.06, hM * 0.5, halfD),
    depth: new THREE.Vector3(halfW + pad + 0.06, yFloor, 0),
  };
}

function fitShadowFrustum(handles: SceneHandles, spec: WardrobeSpec): void {
  const wM = spec.widthMm * MM_TO_M;
  const hM = spec.heightMm * MM_TO_M;
  const dM = spec.depthMm * MM_TO_M;
  const maxSpan = Math.max(wM, hM, dM * 1.4);

  handles.camera.near = 0.05;
  handles.camera.far = Math.max(40, maxSpan * 16);
  handles.camera.updateProjectionMatrix();

  handles.controls.minDistance = Math.max(0.45, maxSpan * 0.28);
  handles.controls.maxDistance = Math.max(8, maxSpan * 5.2);

  const halfExtent = Math.max(wM, hM, dM) * 1.15 + 0.7;
  const sc = handles.keyLight.shadow.camera;
  sc.left = -halfExtent;
  sc.right = halfExtent;
  sc.top = halfExtent * 1.25;
  sc.bottom = -halfExtent * 0.9;
  sc.near = 0.5;
  sc.far = 16;
  sc.updateProjectionMatrix();
}

export function Wardrobe3D({
  spec,
  parts3D,
  finish = 'warm-oak',
  onSelectPart,
  selectedPartId = null,
  toggleOpenSignal,
}: Wardrobe3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SceneHandles | null>(null);
  const onSelectPartRef = useRef(onSelectPart);
  const lastToggleSignalRef = useRef(toggleOpenSignal);
  const hasFramedRef = useRef(false);
  const lastSizeRef = useRef<string>('');

  const dimWidthRef = useRef<HTMLDivElement | null>(null);
  const dimHeightRef = useRef<HTMLDivElement | null>(null);
  const dimDepthRef = useRef<HTMLDivElement | null>(null);

  const [showOutlines, setShowOutlines] = useState(true);
  const [showDims, setShowDims] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('realistic');
  const [allOpen, setAllOpen] = useState(false);
  const [explodePct, setExplodePct] = useState(0);
  const [activePreset, setActivePreset] = useState<CameraPreset>('iso');

  const showOutlinesRef = useRef(showOutlines);
  const showDimsRef = useRef(showDims);
  const viewModeRef = useRef(viewMode);
  const explodeTargetRef = useRef(0);
  const explodeCurrentRef = useRef(0);

  useEffect(() => {
    onSelectPartRef.current = onSelectPart;
  }, [onSelectPart]);

  useEffect(() => {
    showOutlinesRef.current = showOutlines;
  }, [showOutlines]);

  useEffect(() => {
    showDimsRef.current = showDims;
    if (sceneRef.current) {
      sceneRef.current.dimensionGroup.visible = showDims;
    }
  }, [showDims]);

  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  useEffect(() => {
    explodeTargetRef.current = explodePct / 100;
  }, [explodePct]);

  const handleToggleAllOpen = useCallback(() => {
    setAllOpen((prev) => {
      const next = !prev;
      const handles = sceneRef.current;
      if (handles) {
        for (const door of handles.doors.values()) {
          door.open = next;
        }
        for (const drawer of handles.drawers.values()) {
          drawer.open = next;
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (toggleOpenSignal === lastToggleSignalRef.current) return;
    lastToggleSignalRef.current = toggleOpenSignal;
    if (toggleOpenSignal === undefined) return;
    handleToggleAllOpen();
  }, [toggleOpenSignal, handleToggleAllOpen]);

  const handleCameraPreset = useCallback(
    (preset: CameraPreset) => {
      setActivePreset(preset);
      const handles = sceneRef.current;
      if (!handles) return;
      const { position, target } = getCameraPresetTransform(preset, spec);
      handles.cameraTransition.targetPos.copy(position);
      handles.cameraTransition.targetLookAt.copy(target);
      handles.cameraTransition.active = true;
    },
    [spec],
  );

  // Mount Three.js renderer, studio lighting, environment, floor, controls, ResizeObserver, RAF loop
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = true;
    // Three.js r186+ removed PCFSoftShadowMap; PCFShadowMap is now soft PCF.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f2eee8');
    scene.fog = new THREE.Fog('#f2eee8', 9, 22);

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 50);
    camera.position.set(2.8, 1.9, 3.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minPolarAngle = 0.06;
    controls.screenSpacePanning = true;

    const hemiLight = new THREE.HemisphereLight('#fffdf9', '#d2c6b4', 0.55);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff8ee', 1.85);
    keyLight.position.set(3.4, 4.9, 3.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.015;
    keyLight.shadow.radius = 3;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#f2dac0', 0.65);
    fillLight.position.set(-3.2, 2.2, 2.6);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#e0e9f5', 0.45);
    rimLight.position.set(-1.6, 3.2, -3.6);
    scene.add(rimLight);

    // Warm drafting-studio floor + subtle architectural grid + ShadowMaterial catcher
    const floorGeo = new THREE.CircleGeometry(18, 64);
    const floorMat = new THREE.MeshBasicMaterial({ color: '#ede7de' });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.003;
    scene.add(floorMesh);

    const gridMinor = new THREE.GridHelper(12, 48, '#ddd5c9', '#e3dcd1');
    gridMinor.position.y = -0.002;
    const minorMats = Array.isArray(gridMinor.material)
      ? gridMinor.material
      : [gridMinor.material];
    for (const m of minorMats) {
      m.transparent = true;
      m.opacity = 0.55;
      m.depthWrite = false;
    }
    scene.add(gridMinor);

    const gridMajor = new THREE.GridHelper(12, 12, '#c8beb0', '#cfc6b8');
    gridMajor.position.y = -0.001;
    const majorMats = Array.isArray(gridMajor.material)
      ? gridMajor.material
      : [gridMajor.material];
    for (const m of majorMats) {
      m.transparent = true;
      m.opacity = 0.68;
      m.depthWrite = false;
    }
    scene.add(gridMajor);

    const shadowGeo = new THREE.PlaneGeometry(18, 18);
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.22, color: '#2b231c' });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    const wardrobeRoot = new THREE.Group();
    wardrobeRoot.name = 'wardrobe-root';
    scene.add(wardrobeRoot);

    const dimensionGroup = new THREE.Group();
    dimensionGroup.name = 'dimension-lines';
    dimensionGroup.visible = showDimsRef.current;
    scene.add(dimensionGroup);

    const outlineMat = new THREE.LineBasicMaterial({
      color: '#2b2620',
      transparent: true,
      opacity: 0.42,
    });
    const selectedOutlineMat = new THREE.LineBasicMaterial({
      color: '#0f6b6e',
      transparent: false,
    });
    const dimLineMat = new THREE.LineBasicMaterial({
      color: '#57534e',
      transparent: true,
      opacity: 0.65,
    });

    const handles: SceneHandles = {
      renderer,
      scene,
      camera,
      controls,
      wardrobeRoot,
      dimensionGroup,
      keyLight,
      pmrem,
      envTarget,
      floorGeo,
      floorMat,
      shadowGeo,
      shadowMat,
      gridMajor,
      gridMinor,
      outlineMat,
      selectedOutlineMat,
      dimLineMat,
      disposables: {
        geometries: [],
        dimGeometries: [],
        viewMaterials: null,
      },
      selectableMeshes: [],
      doors: new Map(),
      drawers: new Map(),
      explodables: [],
      dimAnchors: null,
      cameraTransition: {
        active: false,
        targetPos: new THREE.Vector3(),
        targetLookAt: new THREE.Vector3(),
      },
    };
    sceneRef.current = handles;

    const onControlsStart = () => {
      handles.cameraTransition.active = false;
    };
    controls.addEventListener('start', onControlsStart);

    // Click-to-open & click-to-select raycasting (ignores drag/orbit gestures)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (event: PointerEvent) => {
      downX = event.clientX;
      downY = event.clientY;
    };

    const onPointerUp = (event: PointerEvent) => {
      const dx = event.clientX - downX;
      const dy = event.clientY - downY;
      if (Math.hypot(dx, dy) > 5) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(handles.selectableMeshes, false);
      if (hits.length === 0) {
        onSelectPartRef.current?.(null);
        return;
      }

      const hitObj = hits[0].object;
      const part = hitObj.userData.part as Part3D | undefined;
      const assemblyKey = hitObj.userData.assemblyKey as string | undefined;

      if (part?.role === 'door' && assemblyKey) {
        const door = handles.doors.get(assemblyKey);
        if (door) {
          door.open = !door.open;
        }
      } else if (
        (part?.role === 'drawer_front' || part?.role === 'drawer_box') &&
        assemblyKey
      ) {
        const drawer = handles.drawers.get(assemblyKey);
        if (drawer) {
          drawer.open = !drawer.open;
        }
      }

      // Sync global Open/Close toggle state cleanly
      let anyOpen = false;
      for (const d of handles.doors.values()) {
        if (d.open) anyOpen = true;
      }
      for (const dr of handles.drawers.values()) {
        if (dr.open) anyOpen = true;
      }
      setAllOpen(anyOpen);

      onSelectPartRef.current?.(part ?? null);
    };

    // Subtle pointer cursor feedback when hovering interactive doors/drawers
    const onPointerMove = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(handles.selectableMeshes, false);
      const topPart = hits[0]?.object.userData.part as Part3D | undefined;
      const interactive =
        topPart?.role === 'door' ||
        topPart?.role === 'drawer_front' ||
        topPart?.role === 'drawer_box';
      renderer.domElement.style.cursor = interactive ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    let viewportW = width;
    let viewportH = height;
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.max(1, Math.floor(entry.contentRect.width));
        const nextH = Math.max(1, Math.floor(entry.contentRect.height));
        viewportW = nextW;
        viewportH = nextH;
        camera.aspect = nextW / nextH;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(nextW, nextH, false);
      }
    });
    resizeObserver.observe(container);

    const projectVec = new THREE.Vector3();
    const updateCalloutEl = (
      el: HTMLDivElement | null,
      worldPos: THREE.Vector3 | undefined,
    ) => {
      if (!el) return;
      if (!showDimsRef.current || !worldPos) {
        el.style.opacity = '0';
        return;
      }
      projectVec.copy(worldPos).project(camera);
      if (projectVec.z > 1 || projectVec.z < -1) {
        el.style.opacity = '0';
        return;
      }
      const sx = (projectVec.x * 0.5 + 0.5) * viewportW;
      const sy = (-projectVec.y * 0.5 + 0.5) * viewportH;
      if (sx < -60 || sx > viewportW + 60 || sy < -30 || sy > viewportH + 30) {
        el.style.opacity = '0';
        return;
      }
      el.style.opacity = '1';
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    };

    let rafId = 0;
    let lastTime = performance.now();

    const renderLoop = (now: number) => {
      rafId = window.requestAnimationFrame(renderLoop);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;

      const dampAlpha = 1 - Math.exp(-DAMP_SPEED * dt);

      // Smoothly damp Exploded View factor
      const prevExplode = explodeCurrentRef.current;
      const nextExplode =
        prevExplode + (explodeTargetRef.current - prevExplode) * dampAlpha;
      explodeCurrentRef.current =
        Math.abs(explodeTargetRef.current - nextExplode) < 0.0005
          ? explodeTargetRef.current
          : nextExplode;
      const e = explodeCurrentRef.current;

      // Update static explodable panels
      for (const item of handles.explodables) {
        item.object.position.set(
          item.basePos.x + item.explodeVec.x * e,
          item.basePos.y + item.explodeVec.y * e,
          item.basePos.z + item.explodeVec.z * e,
        );
      }

      // Smoothly damp hinged doors around their actual hinge edges
      for (const door of handles.doors.values()) {
        const targetAngle = door.open
          ? door.hingeSide === 'left'
            ? -DOOR_OPEN_RAD
            : DOOR_OPEN_RAD
          : 0;
        door.currentAngle += (targetAngle - door.currentAngle) * dampAlpha;
        if (Math.abs(targetAngle - door.currentAngle) < 0.0005) {
          door.currentAngle = targetAngle;
        }
        door.pivot.rotation.y = door.currentAngle;
        door.pivot.position.set(
          door.basePos.x + door.explodeVec.x * e,
          door.basePos.y + door.explodeVec.y * e,
          door.basePos.z + door.explodeVec.z * e,
        );
      }

      // Smoothly damp sliding drawers along +Z and compose with explode offset
      for (const drawer of handles.drawers.values()) {
        const targetSlide = drawer.open ? drawer.maxSlideM : 0;
        drawer.currentSlide += (targetSlide - drawer.currentSlide) * dampAlpha;
        if (Math.abs(targetSlide - drawer.currentSlide) < 0.0005) {
          drawer.currentSlide = targetSlide;
        }
        drawer.group.position.set(0, 0, drawer.currentSlide);
        for (const sub of drawer.parts) {
          sub.mesh.position.set(
            sub.basePos.x + sub.explodeVec.x * e,
            sub.basePos.y + sub.explodeVec.y * e,
            sub.basePos.z + sub.explodeVec.z * e,
          );
        }
      }

      // Smooth camera preset lerping
      if (handles.cameraTransition.active) {
        const camAlpha = 1 - Math.exp(-CAMERA_LERP_SPEED * dt);
        camera.position.lerp(handles.cameraTransition.targetPos, camAlpha);
        controls.target.lerp(handles.cameraTransition.targetLookAt, camAlpha);
        const posDist = camera.position.distanceTo(handles.cameraTransition.targetPos);
        const tgtDist = controls.target.distanceTo(handles.cameraTransition.targetLookAt);
        if (posDist < 0.004 && tgtDist < 0.004) {
          camera.position.copy(handles.cameraTransition.targetPos);
          controls.target.copy(handles.cameraTransition.targetLookAt);
          handles.cameraTransition.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Update floating 3D dimension callout positions without React re-renders
      const anchors = handles.dimAnchors;
      updateCalloutEl(dimWidthRef.current, anchors?.width);
      updateCalloutEl(dimHeightRef.current, anchors?.height);
      updateCalloutEl(dimDepthRef.current, anchors?.depth);
    };
    rafId = window.requestAnimationFrame(renderLoop);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();

      clearWardrobeGroup(handles);
      disposeTextures();

      floorGeo.dispose();
      floorMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      gridMinor.geometry.dispose();
      for (const m of minorMats) m.dispose();
      gridMajor.geometry.dispose();
      for (const m of majorMats) m.dispose();
      outlineMat.dispose();
      selectedOutlineMat.dispose();
      dimLineMat.dispose();

      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
      hasFramedRef.current = false;
      lastSizeRef.current = '';
    };
  }, []);

  // Build / rebuild wardrobe geometry whenever spec, parts3D, or finish changes
  useEffect(() => {
    const handles = sceneRef.current;
    if (!handles) return;

    // Preserve current open state by id across finish switches
    const prevDoorOpen = new Map<string, boolean>();
    for (const [key, entry] of handles.doors) {
      prevDoorOpen.set(key, entry.open);
    }
    const prevDrawerOpen = new Map<string, boolean>();
    for (const [key, entry] of handles.drawers) {
      prevDrawerOpen.set(key, entry.open);
    }

    clearWardrobeGroup(handles);

    const maxAniso = handles.renderer.capabilities.getMaxAnisotropy();
    const realistic = createFinishMaterials(finish, maxAniso);
    const cadPanel = new THREE.MeshStandardMaterial({
      color: '#f5f2ec',
      roughness: 0.94,
      metalness: 0,
    });
    const cadSteel = new THREE.MeshStandardMaterial({
      color: '#b8b3aa',
      roughness: 0.65,
      metalness: 0.2,
    });
    const xrayShell = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      transparent: true,
      opacity: 0.14,
      roughness: 0.6,
      metalness: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const xrayDoor = new THREE.MeshStandardMaterial({
      color: '#64748b',
      transparent: true,
      opacity: 0.11,
      roughness: 0.5,
      metalness: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const xrayDrawerFront = new THREE.MeshStandardMaterial({
      color: '#a89f91',
      transparent: true,
      opacity: 0.28,
      roughness: 0.6,
      metalness: 0,
      depthWrite: false,
    });

    handles.disposables.viewMaterials = {
      realistic,
      cadPanel,
      cadSteel,
      xrayShell,
      xrayDoor,
      xrayDrawerFront,
      dispose: () => {
        realistic.dispose();
        cadPanel.dispose();
        cadSteel.dispose();
        xrayShell.dispose();
        xrayDoor.dispose();
        xrayDrawerFront.dispose();
      },
    };

    const trackGeometry = <T extends THREE.BufferGeometry>(geom: T): T => {
      handles.disposables.geometries.push(geom);
      return geom;
    };

    const offsetXMm = -spec.widthMm * 0.5;
    const offsetZMm = -spec.depthMm * 0.5;
    const maxDrawerSlideM = Math.min(0.3, spec.depthMm * MM_TO_M * 0.5);

    const ensureDrawerEntry = (key: string): DrawerAnimEntry => {
      let entry = handles.drawers.get(key);
      if (!entry) {
        const group = new THREE.Group();
        group.name = `drawer-group-${key}`;
        handles.wardrobeRoot.add(group);
        const isOpen = prevDrawerOpen.get(key) ?? false;
        entry = {
          key,
          group,
          maxSlideM: maxDrawerSlideM,
          open: isOpen,
          currentSlide: isOpen ? maxDrawerSlideM : 0,
          parts: [],
        };
        group.position.z = entry.currentSlide;
        handles.drawers.set(key, entry);
      }
      return entry;
    };

    for (const part of parts3D) {
      const [wMm, hMm, dMm] = part.size;
      const [cxMm, cyMm, czMm] = part.position;

      const w = wMm * MM_TO_M;
      const h = hMm * MM_TO_M;
      const d = dMm * MM_TO_M;
      const wx = (cxMm + offsetXMm) * MM_TO_M;
      const wy = cyMm * MM_TO_M;
      const wz = (czMm + offsetZMm) * MM_TO_M;

      if (part.role === 'rod') {
        const rodGroup = new THREE.Group();
        rodGroup.name = part.id;
        const basePos = new THREE.Vector3(wx, wy, wz);
        rodGroup.position.copy(basePos);

        const radius = Math.max(0.008, h * 0.5);
        const flangeThick = 0.008;
        const flangeRadius = radius * 1.65;

        const addRodPart = (geo: THREE.BufferGeometry, x: number) => {
          const mesh = new THREE.Mesh(geo, realistic.steel);
          mesh.rotation.z = Math.PI / 2;
          mesh.position.x = x;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData.part = part;
          mesh.userData.isSteel = true;
          mesh.userData.realisticMat = realistic.steel;
          rodGroup.add(mesh);
          handles.selectableMeshes.push(mesh);
        };

        addRodPart(
          trackGeometry(
            new THREE.CylinderGeometry(radius, radius, Math.max(0.01, w - flangeThick), 24),
          ),
          0,
        );

        const flangeGeo = trackGeometry(
          new THREE.CylinderGeometry(flangeRadius, flangeRadius * 1.08, flangeThick, 20),
        );
        const collarGeo = trackGeometry(
          new THREE.CylinderGeometry(radius * 1.24, radius * 1.24, 0.014, 20),
        );
        for (const sign of [-1, 1]) {
          addRodPart(flangeGeo, sign * (w * 0.5 - flangeThick * 0.5));
          addRodPart(collarGeo, sign * (w * 0.5 - flangeThick - 0.007));
        }

        handles.explodables.push({
          object: rodGroup,
          basePos,
          explodeVec: getExplodeVector(part, spec, wx, wy),
        });
        handles.wardrobeRoot.add(rodGroup);
        continue;
      }

      // Standard carpentry panel/box mesh
      const boxGeo = trackGeometry(new THREE.BoxGeometry(w, h, d));
      const thinAxis = getThinAxis(part.size);
      configurePanelUVs(boxGeo, w, h, d, thinAxis);

      const panelMats = getPanelMaterials(part, finish, realistic, thinAxis);
      const mesh = new THREE.Mesh(boxGeo, panelMats);
      mesh.name = part.id;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.part = part;
      mesh.userData.realisticMat = panelMats;

      const edgesGeo = trackGeometry(new THREE.EdgesGeometry(boxGeo, 28));
      const outline = new THREE.LineSegments(edgesGeo, handles.outlineMat);
      outline.name = 'outline';
      outline.visible = viewModeRef.current === 'cad' ? true : showOutlinesRef.current;
      mesh.add(outline);

      if (part.role === 'door') {
        const hingeSide = part.hingeSide ?? 'left';
        const pivotX = hingeSide === 'left' ? wx - w * 0.5 : wx + w * 0.5;
        const pivotZ = wz - d * 0.5; // rear door face so opening never clips carcass
        const pivot = new THREE.Group();
        pivot.name = `door-pivot-${part.id}`;
        const basePos = new THREE.Vector3(pivotX, wy, pivotZ);
        pivot.position.copy(basePos);

        mesh.position.set(hingeSide === 'left' ? w * 0.5 : -w * 0.5, 0, d * 0.5);
        mesh.userData.assemblyKey = part.id;

        const handleLen = Math.min(0.2, Math.max(0.11, h * 0.24));
        const handle = createBarHandle(
          'vertical',
          handleLen,
          realistic.steel,
          trackGeometry,
          part,
          part.id,
          handles.selectableMeshes,
        );
        const insetX = Math.min(0.048, w * 0.16);
        const handleX = hingeSide === 'left' ? w * 0.5 - insetX : -w * 0.5 + insetX;
        const targetGlobalY = 1.05;
        const localErgonomicY = targetGlobalY - wy;
        const marginY = handleLen * 0.5 + 0.06;
        const clampedLocalY =
          h > marginY * 2 + 0.12
            ? Math.max(-h * 0.5 + marginY, Math.min(h * 0.5 - marginY, localErgonomicY))
            : 0;
        handle.position.set(handleX, clampedLocalY, d * 0.5);
        mesh.add(handle);

        pivot.add(mesh);
        handles.selectableMeshes.push(mesh);
        handles.wardrobeRoot.add(pivot);

        const isOpen = prevDoorOpen.get(part.id) ?? false;
        const initialAngle = isOpen
          ? hingeSide === 'left'
            ? -DOOR_OPEN_RAD
            : DOOR_OPEN_RAD
          : 0;
        pivot.rotation.y = initialAngle;

        handles.doors.set(part.id, {
          key: part.id,
          pivot,
          hingeSide,
          basePos,
          explodeVec: getExplodeVector(part, spec, wx, wy),
          open: isOpen,
          currentAngle: initialAngle,
        });
        continue;
      }

      const drawerKey = getDrawerGroupKey(part);
      if (drawerKey) {
        const entry = ensureDrawerEntry(drawerKey);
        const basePos = new THREE.Vector3(wx, wy, wz);
        mesh.position.copy(basePos);
        mesh.userData.assemblyKey = drawerKey;

        if (part.role === 'drawer_front') {
          const handleLen = Math.min(0.17, Math.max(0.09, w * 0.38));
          const handle = createBarHandle(
            'horizontal',
            handleLen,
            realistic.steel,
            trackGeometry,
            part,
            drawerKey,
            handles.selectableMeshes,
          );
          handle.position.set(0, 0, d * 0.5);
          mesh.add(handle);
        }

        entry.parts.push({
          mesh,
          basePos,
          explodeVec: getExplodeVector(part, spec, wx, wy),
        });
        handles.selectableMeshes.push(mesh);
        entry.group.add(mesh);
        continue;
      }

      // Carcass, divider, shelf, back
      const basePos = new THREE.Vector3(wx, wy, wz);
      mesh.position.copy(basePos);
      handles.explodables.push({
        object: mesh,
        basePos,
        explodeVec: getExplodeVector(part, spec, wx, wy),
      });
      handles.selectableMeshes.push(mesh);
      handles.wardrobeRoot.add(mesh);
    }

    buildDimensionLines(handles, spec);
    applyViewMode(handles, viewModeRef.current, showOutlinesRef.current);

    let anyOpen = false;
    for (const d of handles.doors.values()) {
      if (d.open) anyOpen = true;
    }
    for (const dr of handles.drawers.values()) {
      if (dr.open) anyOpen = true;
    }
    setAllOpen(anyOpen);

    // Reframe camera immediately on initial mount or when overall envelope changes
    const sizeKey = `${spec.widthMm}x${spec.heightMm}x${spec.depthMm}`;
    fitShadowFrustum(handles, spec);
    if (!hasFramedRef.current || lastSizeRef.current !== sizeKey) {
      const { position, target } = getCameraPresetTransform('iso', spec);
      handles.camera.position.copy(position);
      handles.controls.target.copy(target);
      handles.controls.update();
      handles.cameraTransition.active = false;
      setActivePreset('iso');
      hasFramedRef.current = true;
      lastSizeRef.current = sizeKey;
    }
  }, [spec, parts3D, finish]);

  // Apply View Mode & Outline visibility instantly without rebuilding geometry
  useEffect(() => {
    const handles = sceneRef.current;
    if (!handles) return;
    applyViewMode(handles, viewMode, showOutlines);
  }, [viewMode, showOutlines]);

  // Highlight selected part outline without rebuilding geometry or resetting camera/doors
  useEffect(() => {
    const handles = sceneRef.current;
    if (!handles) return;
    const effectiveOutlines = viewMode === 'cad' ? true : showOutlines;
    handles.wardrobeRoot.traverse((obj) => {
      if (obj.name === 'outline' && obj instanceof THREE.LineSegments) {
        const parentPart = obj.parent?.userData.part as Part3D | undefined;
        const isSelected = Boolean(selectedPartId) && parentPart?.id === selectedPartId;
        obj.material = isSelected ? handles.selectedOutlineMat : handles.outlineMat;
        obj.visible = isSelected ? true : effectiveOutlines;
      }
    });
  }, [selectedPartId, viewMode, showOutlines, spec, parts3D, finish]);

  const widthLabel = formatDimension(spec.widthMm);
  const heightLabel = formatDimension(spec.heightMm);
  const depthLabel = formatDimension(spec.depthMm);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-stone-300/80 bg-[#f2eee8] select-none">
      <div ref={containerRef} className="h-full w-full" />

      {/* 3D Dimension Callout Overlay (positioned directly in RAF loop — zero React re-renders) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          ref={dimWidthRef}
          className="absolute top-0 left-0 whitespace-nowrap rounded-md border border-stone-300/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-medium text-stone-800 shadow-sm backdrop-blur-sm transition-opacity duration-150"
          style={{ opacity: 0 }}
        >
          W {widthLabel}
        </div>
        <div
          ref={dimHeightRef}
          className="absolute top-0 left-0 whitespace-nowrap rounded-md border border-stone-300/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-medium text-stone-800 shadow-sm backdrop-blur-sm transition-opacity duration-150"
          style={{ opacity: 0 }}
        >
          H {heightLabel}
        </div>
        <div
          ref={dimDepthRef}
          className="absolute top-0 left-0 whitespace-nowrap rounded-md border border-stone-300/90 bg-white/90 px-2 py-0.5 font-mono text-[11px] font-medium text-stone-800 shadow-sm backdrop-blur-sm transition-opacity duration-150"
          style={{ opacity: 0 }}
        >
          D {depthLabel}
        </div>
      </div>

      {/* Top-left: View Mode pills */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
        <div
          className="pointer-events-auto inline-flex items-center rounded-lg border border-stone-300/90 bg-white/88 p-0.5 shadow-sm backdrop-blur-sm"
          role="group"
          aria-label="View mode"
        >
          {(
            [
              { id: 'realistic', label: 'Realistic', icon: Eye },
              { id: 'cad', label: 'CAD Wire', icon: Box },
              { id: 'xray', label: 'X-Ray', icon: Scan },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewMode(id)}
              aria-pressed={viewMode === id}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === id
                  ? 'bg-stone-900 text-stone-50 shadow-sm'
                  : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Top-right: Camera presets */}
      <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-1.5">
        <div
          className="pointer-events-auto inline-flex items-center rounded-lg border border-stone-300/90 bg-white/88 p-0.5 shadow-sm backdrop-blur-sm"
          role="group"
          aria-label="Camera presets"
        >
          {(
            [
              { id: 'iso', label: 'Iso' },
              { id: 'front', label: 'Front' },
              { id: 'side', label: 'Side' },
              { id: 'interior', label: 'Interior' },
            ] as const
          ).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => handleCameraPreset(id)}
              aria-pressed={activePreset === id}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                activePreset === id
                  ? 'bg-stone-900 text-stone-50 shadow-sm'
                  : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom toolbar: Open/Close, Exploded View slider, Edges & Dims toggles */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg border border-stone-300/90 bg-white/88 px-2.5 py-1.5 shadow-sm backdrop-blur-sm">
          <button
            type="button"
            onClick={handleToggleAllOpen}
            aria-pressed={allOpen}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
              allOpen
                ? 'border-amber-700/40 bg-amber-600 text-white hover:bg-amber-700'
                : 'border-stone-300 bg-stone-50 text-stone-800 hover:bg-stone-100'
            }`}
          >
            {allOpen ? (
              <DoorClosed className="h-3.5 w-3.5" />
            ) : (
              <DoorOpen className="h-3.5 w-3.5" />
            )}
            {allOpen ? 'Close All' : 'Open All'}
          </button>

          <div className="h-4 w-px bg-stone-300/80" />

          <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
            <Expand className="h-3.5 w-3.5 text-stone-500" />
            <span>Explode</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={explodePct}
              onChange={(e) => setExplodePct(Number(e.target.value))}
              aria-label="Exploded view percentage"
              className="h-1.5 w-24 cursor-pointer accent-stone-900"
            />
            <span className="w-8 text-right font-mono text-[11px] tabular-nums text-stone-600">
              {explodePct}%
            </span>
          </label>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowDims((prev) => !prev)}
            aria-pressed={showDims}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-sm backdrop-blur-sm transition ${
              showDims
                ? 'border-stone-800 bg-stone-900 text-stone-50'
                : 'border-stone-300 bg-white/88 text-stone-700 hover:bg-white'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            Dims
          </button>

          <button
            type="button"
            onClick={() => setShowOutlines((prev) => !prev)}
            disabled={viewMode === 'cad'}
            aria-pressed={viewMode === 'cad' ? true : showOutlines}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-sm backdrop-blur-sm transition disabled:opacity-65 ${
              showOutlines || viewMode === 'cad'
                ? 'border-stone-800 bg-stone-900 text-stone-50'
                : 'border-stone-300 bg-white/88 text-stone-700 hover:bg-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Edges
          </button>
        </div>
      </div>
    </div>
  );
}
