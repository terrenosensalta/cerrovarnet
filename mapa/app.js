import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { REPORT_META, CHAPTERS, SPECIES, IUCN_INFO, GROUP_COLORS, EXTRA_FLORA_SUMMARY } from './data.js?v=10';

// ============================================================================
// 1. CONFIGURACIÓN GLOBAL Y ESTADO HYPERFRAMES
// ============================================================================
const TOTAL_DURATION = REPORT_META.totalDuration;
const FPS = REPORT_META.fps;

const state = {
  time: 0,
  isPlaying: true,
  isFreeExplore: false,
  isScrubbing: false,
  manualSun: null,
  activeFilter: 'all',
  selectedSpeciesId: null,
  satelliteMode: false,
  cameraTransition: null,
  activeChapterIndex: 0
};

// Detectar modo headless HyperFrames (para renderizado MP4 determinístico)
const isHeadlessHF = Boolean(window.__HYPERFRAMES__ || navigator.webdriver && window.location.search.includes('hf=1'));
if (isHeadlessHF) {
  document.body.classList.add('hf-render-mode');
  state.isPlaying = false;
}

// ============================================================================
// 2. ESCENA THREE.JS — CERRO VARNET (VAQUEROS, SALTA)
// ============================================================================
const canvas = document.getElementById('webgl-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffffff);
scene.fog = new THREE.FogExp2(0xffffff, 0.0085);

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.2, 260);
camera.position.set(34, 24, 38);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 8;
controls.maxDistance = 82;
controls.target.set(0, 3, 0);

// Si el usuario interactúa con la cámara, pasa suavemente a Exploración Libre
controls.addEventListener('start', () => {
  if (!state.isFreeExplore) {
    setFreeExplore(true);
  }
  state.cameraTransition = null;
});

// ============================================================================
// 3. ILUMINACIÓN EDITORIAL DE ESTUDIO NATURAL (FONDO BLANCO)
// ============================================================================
const hemiLight = new THREE.HemisphereLight(0xffffff, 0xd8f3dc, 1.15);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7e6, 2.0);
sunLight.position.set(28, 38, 22);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 5;
sunLight.shadow.camera.far = 120;
const d = 38;
sunLight.shadow.camera.left = -d;
sunLight.shadow.camera.right = d;
sunLight.shadow.camera.top = d;
sunLight.shadow.camera.bottom = -d;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const rimLight = new THREE.DirectionalLight(0xb7e4c7, 0.75);
rimLight.position.set(-28, 18, -24);
scene.add(rimLight);

// ============================================================================
// 4. TERRENO PROCEDURAL DEL CERRO VARNET + RÍO LA CALDERA + RUTA 9
// ============================================================================
function getTerrainHeight(x, z) {
  // Valle del Río La Caldera serpenteando por el sector sur-este (z ~ 14..22)
  const riverCenterZ = 15.5 + Math.sin(x * 0.11) * 4.2 - x * 0.14;
  const distRiver = Math.abs(z - riverCenterZ);
  const riverCarve = Math.exp(-Math.pow(distRiver / 4.2, 2)) * 3.8;

  // Cumbre principal del Cerro Varnet (noroeste) + loma secundaria (La Terraza)
  const peak1 = 13.5 * Math.exp(-((x + 4) * (x + 4) + (z + 6) * (z + 6)) / 220);
  const peak2 = 8.4 * Math.exp(-((x - 10) * (x - 10) + (z + 9) * (z + 9)) / 180);
  const peak3 = 6.2 * Math.exp(-((x + 15) * (x + 15) + (z - 2) * (z - 2)) / 170);
  const ridge = 2.4 * Math.sin(x * 0.14 + 0.6) * Math.cos(z * 0.13);
  const detail =
    0.85 * Math.sin(x * 0.37 + z * 0.29) +
    0.45 * Math.cos(x * 0.68 - z * 0.52) +
    0.2 * Math.sin(x * 1.15 + z * 1.05);

  // Borde suave circular para presentación tipo diorama topográfico
  const r = Math.hypot(x, z);
  const falloff = Math.max(0, 1 - Math.pow(Math.max(0, r - 24) / 14, 2));

  let h = (peak1 + peak2 + peak3 + ridge + detail + 1.8) * falloff - riverCarve;
  return Math.max(-1.6, h);
}

const TERRAIN_SIZE = 70;
const TERRAIN_SEG = 130;
const terrainGeo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEG, TERRAIN_SEG);
terrainGeo.rotateX(-Math.PI / 2);

const posAttr = terrainGeo.attributes.position;
const colors = [];
// Paleta botánica natural inspirada en cerrovarnet.com.ar
const cRiverBed = new THREE.Color(0xcbc2b0);
const cLowGrass = new THREE.Color(0x74c69d);
const cMidYungas = new THREE.Color(0x40916c);
const cHighMoss = new THREE.Color(0x2d6a4f);
const cSummitRock = new THREE.Color(0x8d877a);
const cEdgeFade = new THREE.Color(0xf4f7f5);

for (let i = 0; i < posAttr.count; i++) {
  const x = posAttr.getX(i);
  const z = posAttr.getZ(i);
  const y = getTerrainHeight(x, z);
  posAttr.setY(i, y);

  const col = new THREE.Color();
  if (y < 0.25) {
    col.copy(cRiverBed);
  } else if (y < 4.5) {
    col.copy(cLowGrass).lerp(cMidYungas, y / 4.5);
  } else if (y < 10.5) {
    col.copy(cMidYungas).lerp(cHighMoss, (y - 4.5) / 6.0);
  } else {
    col.copy(cHighMoss).lerp(cSummitRock, Math.min(1, (y - 10.5) / 5.5));
  }

  // Curvas de nivel claras sutiles cada 2 metros
  const contour = Math.abs((y % 2.0) - 1.0);
  if (contour > 0.94 && y > 0.35) {
    col.lerp(new THREE.Color(0xffffff), 0.28);
  }

  // Fusión suave del borde del diorama hacia blanco editorial
  const r = Math.hypot(x, z);
  if (r > 26) {
    const fade = Math.min(1, (r - 26) / 9);
    col.lerp(cEdgeFade, fade * 0.95);
  }
  colors.push(col.r, col.g, col.b);
}
terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
terrainGeo.computeVertexNormals();

const topoMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.92,
  metalness: 0.04,
  flatShading: false
});

const texLoader = new THREE.TextureLoader();
const satTexture = texLoader.load('assets/species/cerro_varnet.webp');
satTexture.colorSpace = THREE.SRGBColorSpace;
const satMaterial = new THREE.MeshStandardMaterial({
  map: satTexture,
  roughness: 0.88,
  metalness: 0.05
});

const terrainMesh = new THREE.Mesh(terrainGeo, topoMaterial);
terrainMesh.receiveShadow = true;
terrainMesh.castShadow = true;
scene.add(terrainMesh);

// Río La Caldera (plano de agua translúcido celeste-salvia)
const waterGeo = new THREE.CircleGeometry(30, 64);
waterGeo.rotateX(-Math.PI / 2);
const waterMat = new THREE.MeshStandardMaterial({
  color: 0x56b4be,
  roughness: 0.22,
  metalness: 0.15,
  transparent: true,
  opacity: 0.72
});
const waterMesh = new THREE.Mesh(waterGeo, waterMat);
waterMesh.position.y = -0.32;
waterMesh.receiveShadow = true;
scene.add(waterMesh);

// Anillo topográfico minimalista rodeando la maqueta sobre el fondo blanco
const ringGeo = new THREE.RingGeometry(31.2, 31.55, 96);
ringGeo.rotateX(-Math.PI / 2);
const ringMat = new THREE.MeshBasicMaterial({
  color: 0xb7e4c7,
  transparent: true,
  opacity: 0.85,
  side: THREE.DoubleSide
});
const ringMesh = new THREE.Mesh(ringGeo, ringMat);
ringMesh.position.y = -0.3;
scene.add(ringMesh);

// Ruta 9 (traza luminosa sutil bordeando el pie del cerro)
const rutaPoints = [];
for (let x = -28; x <= 28; x += 1.5) {
  const z = 11.2 + Math.sin(x * 0.11) * 3.8 - x * 0.14;
  const y = getTerrainHeight(x, z) + 0.16;
  rutaPoints.push(new THREE.Vector3(x, y, z));
}
const rutaCurve = new THREE.CatmullRomCurve3(rutaPoints);
const rutaGeo = new THREE.TubeGeometry(rutaCurve, 90, 0.16, 6, false);
const rutaMat = new THREE.MeshStandardMaterial({
  color: 0xf5b841,
  emissive: 0x7c5310,
  emissiveIntensity: 0.65,
  roughness: 0.5
});
const rutaMesh = new THREE.Mesh(rutaGeo, rutaMat);
scene.add(rutaMesh);

// ============================================================================
// 5. BOSQUE NATIVO PROCEDURAL (INSTANCED MESH — YUNGAS Y MONTE)
// ============================================================================
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(202203);

const TREE_COUNT = 340;
const trunkGeo = new THREE.CylinderGeometry(0.08, 0.15, 1.0, 5);
trunkGeo.translate(0, 0.5, 0);
const crownGeo = new THREE.IcosahedronGeometry(0.85, 1);
crownGeo.translate(0, 1.35, 0);

const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.95 });
const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });

const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, TREE_COUNT);
const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, TREE_COUNT);
trunkInst.castShadow = true;
crownInst.castShadow = true;
crownInst.receiveShadow = true;

const dummy = new THREE.Object3D();
const treePalette = [
  { color: new THREE.Color(0x1b4332), weight: 0.36 }, // Bosque profundo (--forest)
  { color: new THREE.Color(0x2d6a4f), weight: 0.28 }, // Laurel / Cebil (--leaf)
  { color: new THREE.Color(0x52b788), weight: 0.12 }, // Brotes jóvenes (--moss)
  { color: new THREE.Color(0xe57ba8), weight: 0.10 }, // Lapacho Rosa (ícono Cerro Varnet)
  { color: new THREE.Color(0x9575e6), weight: 0.06 }, // Jacarandá
  { color: new THREE.Color(0xdc5141), weight: 0.04 }, // Ceibo
  { color: new THREE.Color(0xe2b64b), weight: 0.04 }  // Tipa / Churqui en flor
];

function pickTreeColor() {
  let r = rand();
  for (const p of treePalette) {
    if (r <= p.weight) return p.color;
    r -= p.weight;
  }
  return treePalette[0].color;
}

let placed = 0;
let attempts = 0;
while (placed < TREE_COUNT && attempts < 2000) {
  attempts++;
  const x = (rand() - 0.5) * 52;
  const z = (rand() - 0.5) * 52;
  const dist = Math.hypot(x, z);
  const y = getTerrainHeight(x, z);
  if (dist > 26 || y < 0.7 || y > 13.8) continue;

  const scale = 0.75 + rand() * 1.15;
  dummy.position.set(x, y - 0.1, z);
  dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
  dummy.scale.set(scale, scale * (0.9 + rand() * 0.5), scale);
  dummy.updateMatrix();
  trunkInst.setMatrixAt(placed, dummy.matrix);
  crownInst.setMatrixAt(placed, dummy.matrix);

  const c = pickTreeColor().clone();
  c.offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.08);
  crownInst.setColorAt(placed, c);
  placed++;
}
trunkInst.count = placed;
crownInst.count = placed;
trunkInst.instanceMatrix.needsUpdate = true;
crownInst.instanceMatrix.needsUpdate = true;
if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
scene.add(trunkInst);
scene.add(crownInst);

// ============================================================================
// 6. AVES EN VUELO (ANIMACIÓN DETERMINÍSTICA BASADA EN TIEMPO)
// ============================================================================
const birds = [];
function createBirdMesh(colorHex, scale = 1) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.6,
    side: THREE.DoubleSide
  });

  const body = new THREE.Mesh(new THREE.ConeGeometry(0.16 * scale, 0.75 * scale, 5), mat);
  body.rotation.x = Math.PI / 2;
  group.add(body);

  const wingGeo = new THREE.BufferGeometry();
  const verts = new Float32Array([0, 0, 0.2 * scale, 0.95 * scale, 0, -0.05 * scale, 0, 0, -0.22 * scale]);
  wingGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  wingGeo.computeVertexNormals();

  const leftWing = new THREE.Mesh(wingGeo, mat);
  const rightWing = new THREE.Mesh(wingGeo, mat);
  rightWing.scale.x = -1;

  group.add(leftWing, rightWing);
  return { group, leftWing, rightWing };
}

// Águila Poma (grande, majestuosa, planeando sobre la cumbre) + bandada de aves
const birdConfigs = [
  { color: 0x261c17, scale: 1.9, radiusX: 11, radiusZ: 9, center: [-4, -5], alt: 21.5, speed: 0.24, phase: 0, flapAmp: 0.22 },
  { color: 0x38bdf8, scale: 0.85, radiusX: 15, radiusZ: 12, center: [2, -2], alt: 16.5, speed: 0.42, phase: 1.1, flapAmp: 0.55 },
  { color: 0x34d399, scale: 0.75, radiusX: 13, radiusZ: 10, center: [7, 2], alt: 14.5, speed: 0.52, phase: 2.3, flapAmp: 0.6 },
  { color: 0x34d399, scale: 0.7, radiusX: 13.5, radiusZ: 10.5, center: [8, 2.5], alt: 14.2, speed: 0.52, phase: 2.48, flapAmp: 0.6 },
  { color: 0xf59e0b, scale: 1.0, radiusX: 10, radiusZ: 8, center: [5, -6], alt: 17.5, speed: 0.34, phase: 3.9, flapAmp: 0.45 },
  { color: 0x94a3b8, scale: 0.8, radiusX: 16, radiusZ: 7, center: [6, 12], alt: 11.0, speed: 0.48, phase: 5.0, flapAmp: 0.55 }
];

birdConfigs.forEach((cfg) => {
  const mesh = createBirdMesh(cfg.color, cfg.scale);
  scene.add(mesh.group);
  birds.push({ ...cfg, ...mesh });
});

// ============================================================================
// 7. PARTÍCULAS ATMOSFÉRICAS (POLEN Y LUCIÉRNAGAS)
// ============================================================================
const PARTICLE_COUNT = 220;
const particleBase = new Float32Array(PARTICLE_COUNT * 3);
const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
for (let i = 0; i < PARTICLE_COUNT; i++) {
  const x = (rand() - 0.5) * 48;
  const z = (rand() - 0.5) * 48;
  const y = Math.max(0.8, getTerrainHeight(x, z)) + 0.8 + rand() * 8.5;
  particleBase[i * 3] = x;
  particleBase[i * 3 + 1] = y;
  particleBase[i * 3 + 2] = z;
  particlePositions[i * 3] = x;
  particlePositions[i * 3 + 1] = y;
  particlePositions[i * 3 + 2] = z;
}
const particleGeo = new THREE.BufferGeometry();
particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
const particleMat = new THREE.PointsMaterial({
  color: 0xfde68a,
  size: 0.22,
  transparent: true,
  opacity: 0.65,
  depthWrite: false
});
const particles = new THREE.Points(particleGeo, particleMat);
scene.add(particles);

// ============================================================================
// 8. BALIZAS 3D INTERACTIVAS Y PROYECCIÓN DE ETIQUETAS HTML
// ============================================================================
const markersLayer = document.getElementById('markers-layer');
const beaconObjects = [];
const beaconMeshes = [];

SPECIES.forEach((sp) => {
  const groundY = getTerrainHeight(sp.pos[0], sp.pos[1]);
  const worldPos = new THREE.Vector3(sp.pos[0], groundY + sp.yOffset, sp.pos[1]);
  const iucn = IUCN_INFO[sp.iucn] || IUCN_INFO.NE;
  const isThreatened = sp.iucn === 'EN' || sp.iucn === 'VU' || sp.iucn === 'NT';
  const pinColor = isThreatened ? iucn.color : (GROUP_COLORS[sp.group] || '#34d399');

  // Tallo vertical desde el terreno hasta la baliza
  const stemHeight = sp.yOffset;
  const stemGeo = new THREE.CylinderGeometry(0.03, 0.03, stemHeight, 4);
  stemGeo.translate(0, stemHeight / 2, 0);
  const stemMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(pinColor),
    transparent: true,
    opacity: 0.42
  });
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.set(sp.pos[0], groundY, sp.pos[1]);
  scene.add(stem);

  // Esfera luminosa 3D clickable
  const orbGeo = new THREE.SphereGeometry(isThreatened ? 0.42 : 0.3, 14, 14);
  const orbMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(pinColor),
    emissive: new THREE.Color(pinColor),
    emissiveIntensity: isThreatened ? 1.1 : 0.65,
    roughness: 0.2
  });
  const orb = new THREE.Mesh(orbGeo, orbMat);
  orb.position.copy(worldPos);
  orb.userData.speciesId = sp.id;
  scene.add(orb);
  beaconMeshes.push(orb);

  // Etiqueta HTML proyectada
  const pinEl = document.createElement('button');
  pinEl.className = `marker-pin${isThreatened ? ' threatened' : ''}`;
  pinEl.style.setProperty('--pin-color', pinColor);
  pinEl.innerHTML = `
    <span class="marker-dot"></span>
    <span class="marker-label">${sp.commonName}</span>
    ${isThreatened ? `<span class="marker-iucn" style="color:${iucn.color};background:${iucn.bg}">${iucn.short}</span>` : ''}
  `;
  pinEl.addEventListener('click', (e) => {
    e.stopPropagation();
    selectSpecies(sp.id, true);
  });
  markersLayer.appendChild(pinEl);

  beaconObjects.push({
    species: sp,
    worldPos,
    baseY: worldPos.y,
    orb,
    stem,
    pinEl,
    isThreatened
  });
});

// Raycasting sobre las esferas 3D
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };

canvas.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

canvas.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(beaconMeshes, false);
  if (hits.length > 0) {
    selectSpecies(hits[0].object.userData.speciesId, true);
  }
});

// ============================================================================
// 9. MOTOR DETERMINÍSTICO HYPERFRAMES (GSAP TIMELINE + hf-seek)
// ============================================================================
const masterTimeline = gsap.timeline({ paused: true });

// Configurar animaciones de entrada/salida para cada .clip de HyperFrames
CHAPTERS.forEach((ch) => {
  const el = document.getElementById(`clip-${ch.id}`);
  if (!el) return;
  masterTimeline.fromTo(
    el,
    { opacity: 0, y: 22 },
    { opacity: 1, y: 0, duration: 0.75, ease: 'power3.out' },
    ch.start
  );
  // Salida suave al final del clip (salvo el último que permanece visible en el frame final)
  if (ch.start + ch.duration < TOTAL_DURATION) {
    masterTimeline.to(
      el,
      { opacity: 0, y: -14, duration: 0.55, ease: 'power2.in' },
      ch.start + ch.duration - 0.6
    );
  }
});

// Registro oficial de timeline para el runtime de HyperFrames
window.__timelines = window.__timelines || {};
window.__timelines['cerro-varnet-biodiversidad'] = masterTimeline;

// Interpolación determinística de cámara cinematográfica a lo largo de los 36s
function getCinematicCameraAt(t) {
  const clamped = Math.max(0, Math.min(TOTAL_DURATION, t));
  let idx = CHAPTERS.length - 1;
  for (let i = 0; i < CHAPTERS.length; i++) {
    if (clamped >= CHAPTERS[i].start && clamped < CHAPTERS[i].start + CHAPTERS[i].duration) {
      idx = i;
      break;
    }
  }
  const curr = CHAPTERS[idx];
  const next = CHAPTERS[Math.min(CHAPTERS.length - 1, idx + 1)];
  const localT = (clamped - curr.start) / curr.duration;

  // Suave paneo orbital dentro del capítulo + transición al siguiente al final
  const blend = localT > 0.78 && idx < CHAPTERS.length - 1
    ? THREE.MathUtils.smoothstep((localT - 0.78) / 0.22, 0, 1)
    : 0;

  const pos = new THREE.Vector3(...curr.camera.pos).lerp(new THREE.Vector3(...next.camera.pos), blend);
  const target = new THREE.Vector3(...curr.camera.target).lerp(new THREE.Vector3(...next.camera.target), blend);

  // Sutil deriva cinematográfica determinística
  const drift = Math.sin(clamped * 0.35) * 2.2;
  pos.x += drift;
  pos.y += Math.cos(clamped * 0.28) * 0.8;

  const sunAngle = THREE.MathUtils.lerp(curr.sunAngle, next.sunAngle, blend);
  return { pos, target, sunAngle, chapterIndex: idx };
}

function applySunCycle(angleNorm) {
  // Mantiene siempre estética luminosa y fondo blanco/editorial de cerrovarnet.com.ar
  const azimuth = (angleNorm - 0.5) * Math.PI * 1.15;
  const elevation = Math.sin(Math.min(0.98, Math.max(0.15, angleNorm)) * Math.PI) * 36 + 10;
  sunLight.position.set(Math.sin(azimuth) * 42, elevation, Math.cos(azimuth) * 32);

  const bgMorning = new THREE.Color(0xffffff);
  const bgNoon = new THREE.Color(0xf8fbf9);
  const bgGolden = new THREE.Color(0xfdfbf7);
  const bgMist = new THREE.Color(0xf3f8f5);

  const bg = new THREE.Color();
  if (angleNorm < 0.45) {
    bg.copy(bgMorning).lerp(bgNoon, angleNorm / 0.45);
    sunLight.color.setHex(0xfff9ed);
    sunLight.intensity = 1.95 + angleNorm * 0.45;
  } else if (angleNorm < 0.78) {
    bg.copy(bgNoon).lerp(bgGolden, (angleNorm - 0.45) / 0.33);
    sunLight.color.setHex(0xffe1b5);
    sunLight.intensity = 2.05;
  } else {
    bg.copy(bgGolden).lerp(bgMist, (angleNorm - 0.78) / 0.22);
    sunLight.color.setHex(0xd8f3dc);
    sunLight.intensity = 1.65;
  }

  scene.background.copy(bg);
  scene.fog.color.copy(bg);
  particleMat.opacity = 0.55;
  particleMat.color.setHex(0x52b788);

  const sunLabel = document.getElementById('sun-label');
  if (sunLabel) {
    if (angleNorm < 0.3) sunLabel.textContent = 'Mañana';
    else if (angleNorm < 0.62) sunLabel.textContent = 'Mediodía';
    else if (angleNorm < 0.82) sunLabel.textContent = 'Tarde';
    else sunLabel.textContent = 'Bruma';
  }
}

// Actualiza toda la escena de forma 100% determinística para el instante `t`
function evaluateSceneAtTime(t) {
  state.time = ((t % TOTAL_DURATION) + TOTAL_DURATION) % TOTAL_DURATION;
  masterTimeline.time(state.time, false);

  // 1. Aves en vuelo (posición y aleteo determinístico)
  birds.forEach((b) => {
    const a = state.time * b.speed + b.phase;
    const x = b.center[0] + Math.cos(a) * b.radiusX;
    const z = b.center[1] + Math.sin(a) * b.radiusZ;
    const y = b.alt + Math.sin(a * 2.0) * 1.1;
    const nextA = a + 0.05;
    const nx = b.center[0] + Math.cos(nextA) * b.radiusX;
    const nz = b.center[1] + Math.sin(nextA) * b.radiusZ;

    b.group.position.set(x, y, z);
    b.group.lookAt(nx, y, nz);

    const flap = Math.sin(state.time * 7.5 + b.phase * 3) * b.flapAmp;
    b.leftWing.rotation.z = flap;
    b.rightWing.rotation.z = -flap;
  });

  // 2. Partículas flotantes determinísticas
  const pArr = particleGeo.attributes.position.array;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const idx = i * 3;
    pArr[idx] = particleBase[idx] + Math.sin(state.time * 0.6 + i) * 0.65;
    pArr[idx + 1] = particleBase[idx + 1] + Math.cos(state.time * 0.8 + i * 0.7) * 0.45;
    pArr[idx + 2] = particleBase[idx + 2] + Math.cos(state.time * 0.5 + i * 1.1) * 0.65;
  }
  particleGeo.attributes.position.needsUpdate = true;

  // 3. Pulso sutil de balizas 3D
  beaconObjects.forEach((b, i) => {
    const bob = Math.sin(state.time * 2.4 + i * 0.8) * 0.14;
    b.orb.position.y = b.baseY + bob;
    b.worldPos.y = b.baseY + bob;
  });

  // 4. Cámara cinematográfica y luz solar (si no estamos en exploración libre)
  const cine = getCinematicCameraAt(state.time);
  if (cine.chapterIndex !== state.activeChapterIndex) {
    state.activeChapterIndex = cine.chapterIndex;
    updateActiveChapterUI();
  }

  if (!state.isFreeExplore) {
    camera.position.copy(cine.pos);
    controls.target.copy(cine.target);
    camera.lookAt(cine.target);
  }

  const sunVal = state.manualSun !== null ? state.manualSun : cine.sunAngle;
  applySunCycle(sunVal);
  if (state.manualSun === null) {
    const slider = document.getElementById('sun-slider');
    if (slider) slider.value = sunVal.toFixed(2);
  }

  updateTimelineUI();
}

// Protocolo oficial de búsqueda de frames de HyperFrames (`hf-seek`)
window.addEventListener('hf-seek', (event) => {
  const t = event?.detail?.time ?? 0;
  state.isPlaying = false;
  state.isFreeExplore = false;
  evaluateSceneAtTime(t);
  updateProjectedMarkers();
  renderer.render(scene, camera);
});

window.seekHyperFrame = (t) => {
  window.dispatchEvent(new CustomEvent('hf-seek', { detail: { time: t } }));
};

// ============================================================================
// 10. PROYECCIÓN 3D -> 2D DE ETIQUETAS Y FILTROS
// ============================================================================
const tempVec = new THREE.Vector3();

function matchesFilter(sp, filter) {
  if (filter === 'all') return true;
  if (filter === 'threatened') return sp.iucn === 'EN' || sp.iucn === 'VU' || sp.iucn === 'NT';
  if (filter === 'flora') return sp.group === 'arboles' || sp.group === 'flora_menor';
  return sp.group === filter;
}

function updateProjectedMarkers() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const candidates = [];

  beaconObjects.forEach((b) => {
    const visibleByFilter = matchesFilter(b.species, state.activeFilter);
    b.orb.visible = visibleByFilter;
    b.stem.visible = visibleByFilter;

    if (!visibleByFilter) {
      b.pinEl.style.display = 'none';
      return;
    }

    tempVec.copy(b.worldPos).project(camera);
    const inFront = tempVec.z < 1 && tempVec.z > -1;
    const x = (tempVec.x * 0.5 + 0.5) * w;
    const y = (-tempVec.y * 0.5 + 0.5) * h - 16;

    if (!inFront || x < 42 || x > w - 42 || y < 118 || y > h - 110) {
      b.pinEl.style.display = 'none';
      return;
    }

    const dist = camera.position.distanceTo(b.worldPos);
    const isSelected = state.selectedSpeciesId === b.species.id;
    const priority = (isSelected ? 1000 : 0) + (b.isThreatened ? 100 : 0) - dist;
    candidates.push({ b, x, y, dist, isSelected, priority });
  });

  // Ordenar por prioridad y evitar superposición de etiquetas 2D
  candidates.sort((a, b) => b.priority - a.priority);
  const placedBoxes = [];

  candidates.forEach(({ b, x, y, isSelected }) => {
    b.pinEl.style.display = 'flex';
    b.pinEl.style.left = `${x}px`;
    b.pinEl.style.top = `${y}px`;
    b.pinEl.classList.toggle('active', isSelected);
    b.pinEl.classList.remove('dimmed');

    const box = { x1: x - 72, x2: x + 72, y1: y - 16, y2: y + 16 };
    const collides = placedBoxes.some(
      (p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2)
    );

    if (collides && !isSelected) {
      b.pinEl.classList.add('compact');
    } else {
      b.pinEl.classList.remove('compact');
      placedBoxes.push(box);
    }
  });
}

// ============================================================================
// 11. INTERFAZ INTERACTIVA (FICHAS, ATLAS, TIMELINE, CONTROLES)
// ============================================================================
const cardEl = document.getElementById('species-card');
const atlasEl = document.getElementById('atlas-drawer');
const btnMode = document.getElementById('btn-mode');
const btnPlay = document.getElementById('btn-play');

function setFreeExplore(enabled) {
  state.isFreeExplore = enabled;
  if (enabled) {
    state.isPlaying = false;
    btnMode.textContent = 'Exploración';
    btnMode.classList.remove('active');
    btnPlay.textContent = '▶';
  } else {
    state.cameraTransition = null;
    btnMode.textContent = 'Modo Cine';
    btnMode.classList.add('active');
  }
}

function selectSpecies(id, flyCamera = true) {
  const sp = SPECIES.find((s) => s.id === id);
  if (!sp) return;

  state.selectedSpeciesId = id;
  const iucn = IUCN_INFO[sp.iucn] || IUCN_INFO.NE;

  document.getElementById('card-img').src = sp.image;
  document.getElementById('card-img').alt = sp.commonName;
  const iucnBadge = document.getElementById('card-iucn');
  iucnBadge.textContent = iucn.label;
  iucnBadge.style.color = iucn.color;
  iucnBadge.style.background = iucn.bg;
  document.getElementById('card-credit').textContent = `Foto: ${sp.photoCredit}`;
  document.getElementById('card-group').textContent = sp.groupLabel;
  document.getElementById('card-title').textContent = sp.commonName;
  document.getElementById('card-sci').textContent = sp.scientificName;
  document.getElementById('card-stratum').textContent = sp.stratum;
  document.getElementById('card-activity').textContent = sp.activity;
  document.getElementById('card-desc').textContent = sp.summary;

  const tagsEl = document.getElementById('card-tags');
  tagsEl.innerHTML = sp.tags.map((t) => `<span class="tag">${t}</span>`).join('');
  cardEl.classList.add('open');
  syncStoryVisibility();

  if (flyCamera) {
    setFreeExplore(true);
    const groundY = getTerrainHeight(sp.pos[0], sp.pos[1]);
    const target = new THREE.Vector3(sp.pos[0], groundY + sp.yOffset, sp.pos[1]);
    const offset = new THREE.Vector3(10, 7, 12);
    state.cameraTransition = {
      fromPos: camera.position.clone(),
      toPos: target.clone().add(offset),
      fromTarget: controls.target.clone(),
      toTarget: target,
      progress: 0
    };
  }
}

const storyStageEl = document.querySelector('.story-stage');

function syncStoryVisibility() {
  const drawerOpen = cardEl.classList.contains('open') || atlasEl.classList.contains('open');
  if (storyStageEl) storyStageEl.classList.toggle('hidden', drawerOpen);
}

function closeSpeciesCard() {
  state.selectedSpeciesId = null;
  cardEl.classList.remove('open');
  syncStoryVisibility();
}

document.getElementById('btn-close-card').addEventListener('click', closeSpeciesCard);
document.getElementById('btn-prev-species').addEventListener('click', () => {
  const visible = SPECIES.filter((s) => matchesFilter(s, state.activeFilter));
  const idx = visible.findIndex((s) => s.id === state.selectedSpeciesId);
  const prev = visible[(idx - 1 + visible.length) % visible.length];
  if (prev) selectSpecies(prev.id, true);
});
document.getElementById('btn-next-species').addEventListener('click', () => {
  const visible = SPECIES.filter((s) => matchesFilter(s, state.activeFilter));
  const idx = visible.findIndex((s) => s.id === state.selectedSpeciesId);
  const next = visible[(idx + 1) % visible.length];
  if (next) selectSpecies(next.id, true);
});

// Atlas Drawer
function renderAtlasList(query = '') {
  const listEl = document.getElementById('atlas-list');
  const q = query.trim().toLowerCase();
  const filtered = SPECIES.filter((s) =>
    !q ||
    s.commonName.toLowerCase().includes(q) ||
    s.scientificName.toLowerCase().includes(q) ||
    s.groupLabel.toLowerCase().includes(q) ||
    s.iucn.toLowerCase().includes(q)
  );

  listEl.innerHTML = filtered
    .map((s) => {
      const iucn = IUCN_INFO[s.iucn] || IUCN_INFO.NE;
      return `
        <div class="atlas-item" data-id="${s.id}">
          <img src="${s.image.replace('species/', 'species/thumb/')}" alt="${s.commonName}" loading="lazy" width="48" height="48" />
          <div class="atlas-item-info">
            <div class="atlas-item-name">${s.commonName}</div>
            <div class="atlas-item-sci">${s.scientificName}</div>
          </div>
          <span class="marker-iucn" style="color:${iucn.color};background:${iucn.bg}">${iucn.short}</span>
        </div>
      `;
    })
    .join('');

  if (!q) {
    listEl.innerHTML += `
      <div class="atlas-extra">
        <div><strong>Otros arbustos:</strong> ${EXTRA_FLORA_SUMMARY.arbustos.join(' · ')}</div>
        <div style="margin-top:6px"><strong>Herbáceas:</strong> ${EXTRA_FLORA_SUMMARY.herbaceas.join(' · ')}</div>
        <div style="margin-top:6px"><strong>Gramíneas (Poaceae):</strong> ${EXTRA_FLORA_SUMMARY.gramineas.join(' · ')}</div>
        <div style="margin-top:6px"><strong>Helechos:</strong> ${EXTRA_FLORA_SUMMARY.helechos.join(' · ')}</div>
      </div>
    `;
  }

  listEl.querySelectorAll('.atlas-item').forEach((item) => {
    item.addEventListener('click', () => {
      selectSpecies(item.dataset.id, true);
      if (window.innerWidth < 900) atlasEl.classList.remove('open');
    });
  });
}

document.getElementById('species-count').textContent = SPECIES.length;
renderAtlasList();

document.getElementById('btn-atlas').addEventListener('click', () => {
  atlasEl.classList.toggle('open');
  syncStoryVisibility();
});
document.getElementById('btn-close-atlas').addEventListener('click', () => {
  atlasEl.classList.remove('open');
  syncStoryVisibility();
});
document.getElementById('atlas-search').addEventListener('input', (e) => {
  renderAtlasList(e.target.value);
});

// Toggle Satélite (opcional si existe el botón)
const btnSat = document.getElementById('btn-satellite');
if (btnSat) {
  btnSat.addEventListener('click', () => {
    state.satelliteMode = !state.satelliteMode;
    terrainMesh.material = state.satelliteMode ? satMaterial : topoMaterial;
    btnSat.classList.toggle('active', state.satelliteMode);
  });
}

// Toggle Modo Cine / Exploración
btnMode.addEventListener('click', () => {
  if (state.isFreeExplore) {
    setFreeExplore(false);
    state.isPlaying = true;
    btnPlay.textContent = '❚❚';
  } else {
    setFreeExplore(true);
  }
});

// Filtros Taxonómicos
document.querySelectorAll('.filter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.activeFilter = chip.dataset.filter;
    updateProjectedMarkers();
  });
});

// Timeline HyperFrames UI
const chapterPillsEl = document.getElementById('chapter-pills');
const chapterTicksEl = document.getElementById('chapter-ticks');

CHAPTERS.forEach((ch, i) => {
  const pill = document.createElement('button');
  pill.className = `chapter-pill${i === 0 ? ' active' : ''}`;
  pill.textContent = ch.label;
  pill.addEventListener('click', () => {
    setFreeExplore(false);
    state.manualSun = null;
    evaluateSceneAtTime(ch.start + 0.78);
  });
  chapterPillsEl.appendChild(pill);

  if (i > 0) {
    const tick = document.createElement('div');
    tick.className = 'chapter-tick';
    tick.style.left = `${(ch.start / TOTAL_DURATION) * 100}%`;
    chapterTicksEl.appendChild(tick);
  }
});

function updateActiveChapterUI() {
  chapterPillsEl.querySelectorAll('.chapter-pill').forEach((p, idx) => {
    p.classList.toggle('active', idx === state.activeChapterIndex);
  });
}

function formatTimecode(sec) {
  const s = Math.floor(sec);
  const cs = Math.floor((sec - s) * 100);
  const frame = Math.floor(sec * FPS);
  return `00:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')} <span>/ 00:${TOTAL_DURATION}.00 · F${String(frame).padStart(4, '0')}</span>`;
}

function updateTimelineUI() {
  const fill = document.getElementById('scrubber-fill');
  const tc = document.getElementById('timecode');
  if (fill) fill.style.width = `${(state.time / TOTAL_DURATION) * 100}%`;
  if (tc) tc.innerHTML = formatTimecode(state.time);
}

btnPlay.addEventListener('click', () => {
  if (state.isFreeExplore) setFreeExplore(false);
  state.isPlaying = !state.isPlaying;
  btnPlay.textContent = state.isPlaying ? '❚❚' : '▶';
});

const scrubberWrap = document.getElementById('scrubber-wrap');
function scrubFromEvent(e) {
  const rect = scrubberWrap.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  setFreeExplore(false);
  state.manualSun = null;
  evaluateSceneAtTime(ratio * TOTAL_DURATION);
}
scrubberWrap.addEventListener('pointerdown', (e) => {
  state.isScrubbing = true;
  scrubberWrap.setPointerCapture(e.pointerId);
  scrubFromEvent(e);
});
scrubberWrap.addEventListener('pointermove', (e) => {
  if (state.isScrubbing) scrubFromEvent(e);
});
scrubberWrap.addEventListener('pointerup', () => {
  state.isScrubbing = false;
});

document.getElementById('sun-slider').addEventListener('input', (e) => {
  state.manualSun = parseFloat(e.target.value);
  applySunCycle(state.manualSun);
});

// Atajos de teclado
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    btnPlay.click();
  } else if (e.code === 'Escape') {
    closeSpeciesCard();
    atlasEl.classList.remove('open');
  } else if (e.code === 'ArrowRight') {
    setFreeExplore(false);
    evaluateSceneAtTime(state.time + 1);
  } else if (e.code === 'ArrowLeft') {
    setFreeExplore(false);
    evaluateSceneAtTime(Math.max(0, state.time - 1));
  } else if (e.key >= '1' && e.key <= '6') {
    const ch = CHAPTERS[parseInt(e.key, 10) - 1];
    if (ch) {
      setFreeExplore(false);
      evaluateSceneAtTime(ch.start + 0.78);
    }
  }
});

// ============================================================================
// 12. BUCLE DE RENDERIZADO (INTERACTIVO) Y RESIZE
// ============================================================================
// En pantallas verticales (celular) se abre el campo de visión para que entre más mapa
function fitCameraToScreen() {
  const aspect = window.innerWidth / window.innerHeight;
  camera.aspect = aspect;
  const BASE_FOV = 46;
  camera.fov = aspect < 1.2
    ? Math.min(74, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) * 1.2 / aspect)))
    : BASE_FOV;
}
fitCameraToScreen();
camera.updateProjectionMatrix();

window.addEventListener('resize', () => {
  fitCameraToScreen();
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let lastNow = performance.now();
evaluateSceneAtTime(0);

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastNow) / 1000);
  lastNow = now;

  if (state.isPlaying && !state.isScrubbing) {
    evaluateSceneAtTime(state.time + dt);
  } else if (state.isFreeExplore) {
    // Seguir animando aves y partículas suavemente incluso en exploración libre
    evaluateSceneAtTime(state.time + dt * 0.65);
  }

  // Transición suave al enfocar una especie
  if (state.cameraTransition) {
    const tr = state.cameraTransition;
    tr.progress = Math.min(1, tr.progress + dt * 1.9);
    const ease = 1 - Math.pow(1 - tr.progress, 3);
    camera.position.lerpVectors(tr.fromPos, tr.toPos, ease);
    controls.target.lerpVectors(tr.fromTarget, tr.toTarget, ease);
    if (tr.progress >= 1) state.cameraTransition = null;
  }

  if (state.isFreeExplore) {
    controls.update();
  }

  updateProjectedMarkers();
  renderer.render(scene, camera);
}

if (!isHeadlessHF) {
  requestAnimationFrame(animate);
}
