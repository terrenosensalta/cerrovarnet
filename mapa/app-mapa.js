import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { REPORT_META, CHAPTERS, SPECIES, IUCN_INFO, GROUP_COLORS, EXTRA_FLORA_SUMMARY } from './data.js?v=10';
import { MAP_DIMS, RESERVE_BOUNDARY, TRAILS, LANDMARKS } from './reserve_geo.js?v=10';

const TOTAL_DURATION = REPORT_META.totalDuration;
const FPS = REPORT_META.fps;

// Reposicionamiento georreferenciado de especies sobre el mapa ampliado (Cerro Varnet -> Gallinato)
const GEO_OVERRIDES = {
  // Sector Cerro Varnet Oeste & Hitos Oficiales
  'lapacho-rosa': [-26.18, -19.07],     // Zona Lapachos
  'pava-de-monte': [-29.16, -12.73],    // Zona Pavas
  'cuyes': [-32.54, -11.67],            // Zona Liebres
  'pecari-de-collar': [-30.01, -20.85], // Zona Corzuela
  'reinamora-grande': [-34.82, 2.61],   // Cascada Cerro Varnet
  'arana-pollito': [-24.54, -9.46],     // Acuífero Colgante
  'arana-lobo': [-30.09, -13.69],       // Inicio Senderos
  'atajacamino': [-40.5, -2.5],         // Valle Río La Caldera
  'chingolo': [-36.2, -14.2],           // Borde Entrada Principal
  'calandria-grande': [-43.5, 6.2],     // Borde Ruta 9 / Puente Wierna

  // Sector Cumbres, Laderas Centrales y Expansión hacia Gallinato (Este / Sudeste)
  'aguila-poma': [-14.0, -14.5],        // Cumbres sobre Sendero Águila Poma y Mirador
  'tucan-grande': [-10.5, -4.5],        // Dosel alto central
  'zorro': [-16.0, 2.0],                // Laderas medias
  'avispa-san-jorge': [-19.5, -16.0],   // Claros serranos
  'zorzal-chalchalero': [-18.0, -8.5],  // Bosque de Chal Chal
  'zorzal-chiguanco': [-6.0, -18.5],    // Ladera norte
  'cotorra': [-21.0, 9.5],              // Quebrada sur
  'urraca-comun': [6.5, -9.0],          // Bosque central hacia Gallinato
  'jacaranda': [-8.5, -12.0],           // Ladera alta
  'tipa-blanca': [2.5, 2.5],            // Cordón central
  'ceibo': [-22.5, 4.5],                // Quebrada húmeda
  'chal-chal': [-15.5, -6.0],           // Sotobosque medio
  'laurel-del-cerro': [16.0, -3.5],     // Selva montana hacia Gallinato
  'cebil': [12.5, 9.5],                 // Ladera sudeste
  'horco-molle': [26.0, 5.5],           // Quebradas profundas hacia Gallinato
  'churqui': [22.0, 18.5],              // Sector sur-este
  'mistol': [33.5, 13.0],               // Laderas camino a Gallinato
  'caracolillo': [4.0, 14.5],           // Borde de bosque sur
  'orquidea-gomesa': [39.1, 19.8]       // Sector Gallinato (Lvl 3)
};

const state = {
  time: 0,
  isPlaying: true,
  isFreeExplore: false,
  isScrubbing: false,
  manualSun: null,
  activeFilter: 'all',
  selectedSpeciesId: null,
  cameraTransition: null,
  activeChapterIndex: 0
};

const isHeadlessHF = Boolean(window.__HYPERFRAMES__ || (navigator.webdriver && window.location.search.includes('hf=1')));
if (isHeadlessHF) {
  document.body.classList.add('hf-render-mode');
  state.isPlaying = false;
}

// ============================================================================
// ESCENA THREE.JS — MAPA SATELITAL OFICIAL EN RELIEVE SOBRE FONDO BLANCO
// ============================================================================
const canvas = document.getElementById('webgl-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffffff);
scene.fog = new THREE.FogExp2(0xffffff, 0.0028);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.3, 460);
camera.position.set(-48, 56, 68);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 12;
controls.maxDistance = 185;
controls.target.set(-4, 2, -2);

controls.addEventListener('start', () => {
  if (!state.isFreeExplore) setFreeExplore(true);
  state.cameraTransition = null;
});

const hemiLight = new THREE.HemisphereLight(0xffffff, 0xeaf5ee, 1.25);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff9ee, 1.55);
sunLight.position.set(42, 68, 34);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
const d = 78;
sunLight.shadow.camera.left = -d;
sunLight.shadow.camera.right = d;
sunLight.shadow.camera.top = d;
sunLight.shadow.camera.bottom = -d;
scene.add(sunLight);

// Relieve ampliado: valle del Río La Caldera al oeste (x < -36),
// elevándose por Cerro Varnet y extendiéndose en cordones serranos hacia Gallinato (este/sudeste)
function getMapHeight(x, z) {
  const eastRise = Math.max(0, Math.min(1.15, (x + 36) / 68));
  const mainRange = 12.5 * Math.pow(eastRise, 1.15);
  const miradorPeak = 4.2 * Math.exp(-((x + 24) * (x + 24) + (z + 21) * (z + 21)) / 240);
  const gallinatoRidge = 5.4 * Math.exp(-((x - 24) * (x - 24) + (z - 8) * (z - 8)) / 780);
  const ridge = 1.8 * Math.sin(x * 0.095 + 0.4) * Math.cos(z * 0.11);
  const micro = 0.45 * Math.sin(x * 0.28 + z * 0.24);

  const nx = Math.abs(x) / (MAP_DIMS.width * 0.5);
  const nz = Math.abs(z) / (MAP_DIMS.height * 0.5);
  const edge = Math.max(nx, nz);
  const edgeDamp = edge > 0.90 ? Math.max(0, 1 - (edge - 0.90) / 0.10) : 1;
  return Math.max(0, (mainRange + miradorPeak + gallinatoRidge + ridge + micro) * edgeDamp);
}

// Placa de terreno georreferenciada de alta resolución (130 x 92.9)
const terrainGeo = new THREE.PlaneGeometry(MAP_DIMS.width, MAP_DIMS.height, 176, 128);
terrainGeo.rotateX(-Math.PI / 2);
const posAttr = terrainGeo.attributes.position;
for (let i = 0; i < posAttr.count; i++) {
  const x = posAttr.getX(i);
  const z = posAttr.getZ(i);
  posAttr.setY(i, getMapHeight(x, z));
}
terrainGeo.computeVertexNormals();

const texLoader = new THREE.TextureLoader();
const mapTex = texLoader.load('assets/reserve_map.webp?v=3');
mapTex.colorSpace = THREE.SRGBColorSpace;
mapTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

const terrainMat = new THREE.MeshStandardMaterial({
  map: mapTex,
  roughness: 0.9,
  metalness: 0.02
});

const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
terrainMesh.receiveShadow = true;
scene.add(terrainMesh);

// Marco arquitectónico limpio alrededor del mapa sobre el fondo blanco
const frameGeo = new THREE.BoxGeometry(MAP_DIMS.width + 0.8, 0.55, MAP_DIMS.height + 0.8);
const frameMat = new THREE.MeshStandardMaterial({ color: 0xf4f7f5, roughness: 0.8 });
const frameMesh = new THREE.Mesh(frameGeo, frameMat);
frameMesh.position.y = -0.35;
scene.add(frameMesh);

// ============================================================================
// PERÍMETRO OFICIAL DE LA RESERVA + SENDEROS GPS EN 3D
// ============================================================================
if (RESERVE_BOUNDARY.length > 2) {
  const bPts = RESERVE_BOUNDARY.map(([x, z]) => new THREE.Vector3(x, getMapHeight(x, z) + 0.28, z));
  const bCurve = new THREE.CatmullRomCurve3(bPts, true);
  const bGeo = new THREE.TubeGeometry(bCurve, 220, 0.16, 6, true);
  const bMat = new THREE.MeshStandardMaterial({
    color: 0x1b4332,
    emissive: 0x2d6a4f,
    emissiveIntensity: 0.45,
    roughness: 0.4
  });
  scene.add(new THREE.Mesh(bGeo, bMat));
}

TRAILS.forEach((tr) => {
  if (!tr.points || tr.points.length < 3) return;
  const pts = tr.points.map(([x, z]) => new THREE.Vector3(x, getMapHeight(x, z) + 0.34, z));
  const curve = new THREE.CatmullRomCurve3(pts);
  const radius = tr.name.includes('Águila') || tr.name.includes('Pino') ? 0.15 : 0.11;
  const geo = new THREE.TubeGeometry(curve, Math.min(200, pts.length * 4), radius, 6, false);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(tr.color),
    emissive: new THREE.Color(tr.color),
    emissiveIntensity: 0.3,
    roughness: 0.45
  });
  scene.add(new THREE.Mesh(geo, mat));
});

// Hitos oficiales del mapa de cerrovarnet.com.ar
const landmarksLayer = document.getElementById('landmarks-layer');
const landmarkObjs = [];
LANDMARKS.forEach((lm) => {
  const [x, z] = lm.pos;
  const y = getMapHeight(x, z) + 0.55;
  const dot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.5, 10),
    new THREE.MeshStandardMaterial({ color: 0x1b4332, emissive: 0x52b788, emissiveIntensity: 0.35 })
  );
  dot.position.set(x, y, z);
  scene.add(dot);

  const el = document.createElement('div');
  el.className = 'landmark-pin';
  el.textContent = lm.name;
  landmarksLayer.appendChild(el);
  landmarkObjs.push({ pos: new THREE.Vector3(x, y + 0.5, z), el });
});

// Aves en vuelo sobre el mapa
const birds = [];
function createBirdMesh(colorHex, scale = 1) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.6, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.16 * scale, 0.75 * scale, 5), mat);
  body.rotation.x = Math.PI / 2;
  group.add(body);
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0.2 * scale, 0.95 * scale, 0, -0.05 * scale, 0, 0, -0.22 * scale]), 3));
  wingGeo.computeVertexNormals();
  const leftWing = new THREE.Mesh(wingGeo, mat);
  const rightWing = new THREE.Mesh(wingGeo, mat);
  rightWing.scale.x = -1;
  group.add(leftWing, rightWing);
  return { group, leftWing, rightWing };
}

[
  { color: 0x1b1613, scale: 2.2, radiusX: 22, radiusZ: 15, center: [-6, -8], alt: 23.5, speed: 0.22, phase: 0, flapAmp: 0.22 },
  { color: 0x0284c7, scale: 1.0, radiusX: 28, radiusZ: 18, center: [8, 2], alt: 20.5, speed: 0.36, phase: 1.5, flapAmp: 0.55 },
  { color: 0x2d6a4f, scale: 0.95, radiusX: 18, radiusZ: 14, center: [-22, -10], alt: 17.2, speed: 0.44, phase: 3.1, flapAmp: 0.6 }
].forEach((cfg) => {
  const mesh = createBirdMesh(cfg.color, cfg.scale);
  scene.add(mesh.group);
  birds.push({ ...cfg, ...mesh });
});

// ============================================================================
// BALIZAS 3D DE ESPECIES POSICIONADAS SOBRE EL MAPA OFICIAL
// ============================================================================
const markersLayer = document.getElementById('markers-layer');
const beaconObjects = [];
const beaconMeshes = [];

SPECIES.forEach((sp) => {
  const [x, z] = GEO_OVERRIDES[sp.id] || [sp.pos[0] * 0.85 - 4, sp.pos[1] * 0.75 - 4];
  const groundY = getMapHeight(x, z);
  const lift = sp.group === 'aves' ? Math.min(6.2, sp.yOffset * 0.65) : Math.min(3.5, sp.yOffset * 0.55 + 0.9);
  const worldPos = new THREE.Vector3(x, groundY + lift, z);
  const iucn = IUCN_INFO[sp.iucn] || IUCN_INFO.NE;
  const isThreatened = sp.iucn === 'EN' || sp.iucn === 'VU' || sp.iucn === 'NT';
  const pinColor = isThreatened ? iucn.color : (GROUP_COLORS[sp.group] || '#2d6a4f');

  const stemGeo = new THREE.CylinderGeometry(0.035, 0.035, lift, 4);
  stemGeo.translate(0, lift / 2, 0);
  const stem = new THREE.Mesh(stemGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(pinColor), transparent: true, opacity: 0.55 }));
  stem.position.set(x, groundY, z);
  scene.add(stem);

  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(isThreatened ? 0.42 : 0.3, 14, 14),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(pinColor), emissive: new THREE.Color(pinColor), emissiveIntensity: 0.75, roughness: 0.25 })
  );
  orb.position.copy(worldPos);
  orb.userData.speciesId = sp.id;
  scene.add(orb);
  beaconMeshes.push(orb);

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

  beaconObjects.push({ species: sp, worldPos, baseY: worldPos.y, orb, stem, pinEl, isThreatened, mapPos: [x, z] });
});

// Raycasting
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => { pointerDownPos = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(beaconMeshes, false);
  if (hits.length > 0) selectSpecies(hits[0].object.userData.speciesId, true);
});

// ============================================================================
// HYPERFRAMES TIMELINE + CÁMARAS SOBRE LOS SECTORES DE LA RESERVA
// ============================================================================
const MAP_CAMERAS = [
  { pos: [-46, 58, 70], target: [0, 3, -1] },        // I. Vista panorámica Cerro Varnet -> Gallinato
  { pos: [-40, 30, 14], target: [-16, 8, -13] },     // II. Aves / Sendero Águila Poma & Zona Pavas
  { pos: [-44, 24, -4], target: [-28, 5, -16] },     // III. Mamíferos / Corzuela & Liebres
  { pos: [-38, 22, 16], target: [-26, 4, -5] },      // IV. Artrópodos / Acuífero & Cascada
  { pos: [14, 34, -36], target: [-4, 8, -4] },       // V. Flora / Zona Lapachos hacia Gallinato
  { pos: [52, 54, 62], target: [6, 5, 4] }           // VI. Conservación desde sector Gallinato
];

const masterTimeline = gsap.timeline({ paused: true });
CHAPTERS.forEach((ch) => {
  const el = document.getElementById(`clip-${ch.id}`);
  if (!el) return;
  masterTimeline.fromTo(el, { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.75, ease: 'power3.out' }, ch.start);
  if (ch.start + ch.duration < TOTAL_DURATION) {
    masterTimeline.to(el, { opacity: 0, y: -14, duration: 0.55, ease: 'power2.in' }, ch.start + ch.duration - 0.6);
  }
});

window.__timelines = window.__timelines || {};
window.__timelines['cerro-varnet-mapa-reserva'] = masterTimeline;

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
  const nextIdx = Math.min(CHAPTERS.length - 1, idx + 1);
  const localT = (clamped - curr.start) / curr.duration;
  const blend = localT > 0.78 && idx < CHAPTERS.length - 1 ? THREE.MathUtils.smoothstep((localT - 0.78) / 0.22, 0, 1) : 0;

  const pos = new THREE.Vector3(...MAP_CAMERAS[idx].pos).lerp(new THREE.Vector3(...MAP_CAMERAS[nextIdx].pos), blend);
  const target = new THREE.Vector3(...MAP_CAMERAS[idx].target).lerp(new THREE.Vector3(...MAP_CAMERAS[nextIdx].target), blend);
  pos.x += Math.sin(clamped * 0.32) * 1.8;
  return { pos, target, sunAngle: THREE.MathUtils.lerp(curr.sunAngle, CHAPTERS[nextIdx].sunAngle, blend), chapterIndex: idx };
}

function applySunCycle(angleNorm) {
  const azimuth = (angleNorm - 0.5) * Math.PI * 1.15;
  const elevation = Math.sin(Math.min(0.98, Math.max(0.18, angleNorm)) * Math.PI) * 38 + 12;
  sunLight.position.set(Math.sin(azimuth) * 42, elevation, Math.cos(azimuth) * 32);
  const sunLabel = document.getElementById('sun-label');
  if (sunLabel) {
    if (angleNorm < 0.3) sunLabel.textContent = 'Mañana';
    else if (angleNorm < 0.62) sunLabel.textContent = 'Mediodía';
    else if (angleNorm < 0.82) sunLabel.textContent = 'Tarde';
    else sunLabel.textContent = 'Bruma';
  }
}

function evaluateSceneAtTime(t) {
  state.time = ((t % TOTAL_DURATION) + TOTAL_DURATION) % TOTAL_DURATION;
  masterTimeline.time(state.time, false);

  birds.forEach((b) => {
    const a = state.time * b.speed + b.phase;
    const x = b.center[0] + Math.cos(a) * b.radiusX;
    const z = b.center[1] + Math.sin(a) * b.radiusZ;
    const y = b.alt + Math.sin(a * 2) * 0.9;
    b.group.position.set(x, y, z);
    b.group.lookAt(b.center[0] + Math.cos(a + 0.05) * b.radiusX, y, b.center[1] + Math.sin(a + 0.05) * b.radiusZ);
    const flap = Math.sin(state.time * 7.5 + b.phase * 3) * b.flapAmp;
    b.leftWing.rotation.z = flap;
    b.rightWing.rotation.z = -flap;
  });

  beaconObjects.forEach((b, i) => {
    const bob = Math.sin(state.time * 2.4 + i * 0.8) * 0.12;
    b.orb.position.y = b.baseY + bob;
    b.worldPos.y = b.baseY + bob;
  });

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
  updateTimelineUI();
}

window.addEventListener('hf-seek', (e) => {
  state.isPlaying = false;
  state.isFreeExplore = false;
  evaluateSceneAtTime(e?.detail?.time ?? 0);
  updateProjectedMarkers();
  renderer.render(scene, camera);
});

const tempVec = new THREE.Vector3();
function matchesFilter(sp, filter) {
  if (filter === 'all') return true;
  if (filter === 'threatened') return sp.iucn === 'EN' || sp.iucn === 'VU' || sp.iucn === 'NT';
  return sp.group === filter;
}

function updateProjectedMarkers() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const placedBoxes = [];

  // Proyectar hitos oficiales de la reserva
  landmarkObjs.forEach((lm) => {
    tempVec.copy(lm.pos).project(camera);
    const x = (tempVec.x * 0.5 + 0.5) * w;
    const y = (-tempVec.y * 0.5 + 0.5) * h;
    if (tempVec.z >= 1 || tempVec.z <= -1 || x < 50 || x > w - 50 || y < 145 || y > h - 115) {
      lm.el.style.display = 'none';
      return;
    }
    const box = { x1: x - 62, x2: x + 62, y1: y - 13, y2: y + 13 };
    const collides = placedBoxes.some((p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2));
    if (collides) {
      lm.el.style.display = 'none';
    } else {
      lm.el.style.display = 'flex';
      lm.el.style.left = `${x}px`;
      lm.el.style.top = `${y}px`;
      placedBoxes.push(box);
    }
  });

  // Proyectar especies con prioridad y anti-colisión
  const candidates = [];
  beaconObjects.forEach((b) => {
    const visible = matchesFilter(b.species, state.activeFilter);
    b.orb.visible = visible;
    b.stem.visible = visible;
    if (!visible) { b.pinEl.style.display = 'none'; return; }

    tempVec.copy(b.worldPos).project(camera);
    const x = (tempVec.x * 0.5 + 0.5) * w;
    const y = (-tempVec.y * 0.5 + 0.5) * h - 16;
    if (tempVec.z >= 1 || tempVec.z <= -1 || x < 42 || x > w - 42 || y < 145 || y > h - 110) {
      b.pinEl.style.display = 'none';
      return;
    }
    const dist = camera.position.distanceTo(b.worldPos);
    const isSelected = state.selectedSpeciesId === b.species.id;
    candidates.push({ b, x, y, isSelected, priority: (isSelected ? 1000 : 0) + (b.isThreatened ? 100 : 0) - dist });
  });

  candidates.sort((a, b) => b.priority - a.priority);
  candidates.forEach(({ b, x, y, isSelected }) => {
    b.pinEl.style.display = 'flex';
    b.pinEl.style.left = `${x}px`;
    b.pinEl.style.top = `${y}px`;
    b.pinEl.classList.toggle('active', isSelected);
    const box = { x1: x - 70, x2: x + 70, y1: y - 16, y2: y + 16 };
    const collides = placedBoxes.some((p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2));
    if (collides && !isSelected) {
      b.pinEl.classList.add('compact');
    } else {
      b.pinEl.classList.remove('compact');
      placedBoxes.push(box);
    }
  });
}

// ============================================================================
// UI INTERACTIVA (FICHAS, ATLAS, TIMELINE)
// ============================================================================
const cardEl = document.getElementById('species-card');
const atlasEl = document.getElementById('atlas-drawer');
const storyStageEl = document.querySelector('.story-stage');
const btnMode = document.getElementById('btn-mode');
const btnPlay = document.getElementById('btn-play');

function syncStoryVisibility() {
  const open = cardEl.classList.contains('open') || atlasEl.classList.contains('open');
  if (storyStageEl) storyStageEl.classList.toggle('hidden', open);
}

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
  const beacon = beaconObjects.find((b) => b.species.id === id);
  if (!sp || !beacon) return;

  state.selectedSpeciesId = id;
  const iucn = IUCN_INFO[sp.iucn] || IUCN_INFO.NE;
  document.getElementById('card-img').src = sp.image;
  document.getElementById('card-img').alt = sp.commonName;
  const iucnBadge = document.getElementById('card-iucn');
  iucnBadge.textContent = iucn.label;
  iucnBadge.style.color = iucn.color;
  document.getElementById('card-credit').textContent = `Foto: ${sp.photoCredit}`;
  document.getElementById('card-group').textContent = sp.groupLabel;
  document.getElementById('card-title').textContent = sp.commonName;
  document.getElementById('card-sci').textContent = sp.scientificName;
  document.getElementById('card-stratum').textContent = sp.stratum;
  document.getElementById('card-activity').textContent = sp.activity;
  document.getElementById('card-desc').textContent = sp.summary;
  document.getElementById('card-tags').innerHTML = sp.tags.map((t) => `<span class="tag">${t}</span>`).join('');
  cardEl.classList.add('open');
  syncStoryVisibility();

  if (flyCamera) {
    setFreeExplore(true);
    const target = beacon.worldPos.clone();
    state.cameraTransition = {
      fromPos: camera.position.clone(),
      toPos: target.clone().add(new THREE.Vector3(-10, 11, 13)),
      fromTarget: controls.target.clone(),
      toTarget: target,
      progress: 0
    };
  }
}

document.getElementById('btn-close-card').addEventListener('click', () => {
  state.selectedSpeciesId = null;
  cardEl.classList.remove('open');
  syncStoryVisibility();
});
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

function renderAtlasList(query = '') {
  const listEl = document.getElementById('atlas-list');
  const q = query.trim().toLowerCase();
  const filtered = SPECIES.filter((s) => !q || s.commonName.toLowerCase().includes(q) || s.scientificName.toLowerCase().includes(q) || s.iucn.toLowerCase().includes(q));
  listEl.innerHTML = filtered.map((s) => {
    const iucn = IUCN_INFO[s.iucn] || IUCN_INFO.NE;
    return `<div class="atlas-item" data-id="${s.id}"><img src="${s.image.replace('species/', 'species/thumb/')}" alt="${s.commonName}" loading="lazy" width="48" height="48" /><div class="atlas-item-info"><div class="atlas-item-name">${s.commonName}</div><div class="atlas-item-sci">${s.scientificName}</div></div><span class="marker-iucn" style="color:${iucn.color};background:${iucn.bg}">${iucn.short}</span></div>`;
  }).join('');
  if (!q) {
    listEl.innerHTML += `<div class="atlas-extra"><div><strong>Otros arbustos:</strong> ${EXTRA_FLORA_SUMMARY.arbustos.join(' · ')}</div><div style="margin-top:6px"><strong>Herbáceas:</strong> ${EXTRA_FLORA_SUMMARY.herbaceas.join(' · ')}</div></div>`;
  }
  listEl.querySelectorAll('.atlas-item').forEach((item) => item.addEventListener('click', () => selectSpecies(item.dataset.id, true)));
}
document.getElementById('species-count').textContent = SPECIES.length;
renderAtlasList();

document.getElementById('btn-atlas').addEventListener('click', () => { atlasEl.classList.toggle('open'); syncStoryVisibility(); });
document.getElementById('btn-close-atlas').addEventListener('click', () => { atlasEl.classList.remove('open'); syncStoryVisibility(); });
document.getElementById('atlas-search').addEventListener('input', (e) => renderAtlasList(e.target.value));
btnMode.addEventListener('click', () => { if (state.isFreeExplore) { setFreeExplore(false); state.isPlaying = true; btnPlay.textContent = '❚❚'; } else setFreeExplore(true); });

document.querySelectorAll('.filter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.activeFilter = chip.dataset.filter;
    updateProjectedMarkers();
  });
});

const chapterPillsEl = document.getElementById('chapter-pills');
const chapterTicksEl = document.getElementById('chapter-ticks');
CHAPTERS.forEach((ch, i) => {
  const pill = document.createElement('button');
  pill.className = `chapter-pill${i === 0 ? ' active' : ''}`;
  pill.textContent = ch.label;
  pill.addEventListener('click', () => { setFreeExplore(false); evaluateSceneAtTime(ch.start + 0.78); });
  chapterPillsEl.appendChild(pill);
  if (i > 0) {
    const tick = document.createElement('div');
    tick.className = 'chapter-tick';
    tick.style.left = `${(ch.start / TOTAL_DURATION) * 100}%`;
    chapterTicksEl.appendChild(tick);
  }
});

function updateActiveChapterUI() {
  chapterPillsEl.querySelectorAll('.chapter-pill').forEach((p, idx) => p.classList.toggle('active', idx === state.activeChapterIndex));
}
function updateTimelineUI() {
  const fill = document.getElementById('scrubber-fill');
  const tc = document.getElementById('timecode');
  const s = Math.floor(state.time);
  const cs = Math.floor((state.time - s) * 100);
  const frame = Math.floor(state.time * FPS);
  if (fill) fill.style.width = `${(state.time / TOTAL_DURATION) * 100}%`;
  if (tc) tc.innerHTML = `00:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')} <span>/ 00:${TOTAL_DURATION}.00 · F${String(frame).padStart(4, '0')}</span>`;
}

btnPlay.addEventListener('click', () => { if (state.isFreeExplore) setFreeExplore(false); state.isPlaying = !state.isPlaying; btnPlay.textContent = state.isPlaying ? '❚❚' : '▶'; });
const scrubberWrap = document.getElementById('scrubber-wrap');
function scrubFromEvent(e) {
  const rect = scrubberWrap.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  setFreeExplore(false);
  evaluateSceneAtTime(ratio * TOTAL_DURATION);
}
scrubberWrap.addEventListener('pointerdown', (e) => { state.isScrubbing = true; scrubberWrap.setPointerCapture(e.pointerId); scrubFromEvent(e); });
scrubberWrap.addEventListener('pointermove', (e) => { if (state.isScrubbing) scrubFromEvent(e); });
scrubberWrap.addEventListener('pointerup', () => { state.isScrubbing = false; });
document.getElementById('sun-slider').addEventListener('input', (e) => { state.manualSun = parseFloat(e.target.value); applySunCycle(state.manualSun); });

// En pantallas verticales (celular) se abre el campo de visión para que entre más mapa
function fitCameraToScreen() {
  const aspect = window.innerWidth / window.innerHeight;
  camera.aspect = aspect;
  const BASE_FOV = 44;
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
evaluateSceneAtTime(0.8);

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastNow) / 1000);
  lastNow = now;
  if (state.isPlaying && !state.isScrubbing) evaluateSceneAtTime(state.time + dt);
  else if (state.isFreeExplore) evaluateSceneAtTime(state.time + dt * 0.65);

  if (state.cameraTransition) {
    const tr = state.cameraTransition;
    tr.progress = Math.min(1, tr.progress + dt * 1.9);
    const ease = 1 - Math.pow(1 - tr.progress, 3);
    camera.position.lerpVectors(tr.fromPos, tr.toPos, ease);
    controls.target.lerpVectors(tr.fromTarget, tr.toTarget, ease);
    if (tr.progress >= 1) state.cameraTransition = null;
  }
  if (state.isFreeExplore) controls.update();
  updateProjectedMarkers();
  renderer.render(scene, camera);
}

if (!isHeadlessHF) requestAnimationFrame(animate);
