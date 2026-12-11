import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { AeroMultiplayerManager } from './multiplayer.js';

// ==========================================
// GRILLA ESPACIAL RÁPIDA + FÍSICA LIGERA
// ==========================================
const _raycaster = new THREE.Raycaster();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _downVec = new THREE.Vector3(0, -1, 0);
const _box = new THREE.Box3();
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _moveVec = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _forwardDir = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();

const CARDINAL_DIRS = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1)
];

let _sharedDracoLoader = null;
function getDracoLoader() {
  if (!_sharedDracoLoader) {
    _sharedDracoLoader = new DRACOLoader();
    _sharedDracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  }
  return _sharedDracoLoader;
}

function disposeObject3D(root, { removeFromParent = false } = {}) {
  if (!root) return;
  if (removeFromParent && root.parent) {
    root.parent.remove(root);
  }
  root.traverse((obj) => {
    if (obj.geometry) {
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i];
        if (!mat) continue;
        for (const key of Object.keys(mat)) {
          const val = mat[key];
          if (val && val.isTexture) {
            val.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

class SpatialMeshGrid {
  constructor(cellSize = 6.0) {
    this.cellSize = cellSize;
    this.cells = new Map();
    this.allMeshes = [];
  }

  addMesh(mesh) {
    this.allMeshes.push(mesh);
    _box.setFromObject(mesh);
    const minCX = Math.floor(_box.min.x / this.cellSize);
    const maxCX = Math.floor(_box.max.x / this.cellSize);
    const minCZ = Math.floor(_box.min.z / this.cellSize);
    const maxCZ = Math.floor(_box.max.z / this.cellSize);

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const key = `${cx},${cz}`;
        let list = this.cells.get(key);
        if (!list) {
          list = [];
          this.cells.set(key, list);
        }
        if (list.indexOf(mesh) === -1) list.push(mesh);
      }
    }
  }

  queryNear(x, z, radius = 2.0) {
    const minCX = Math.floor((x - radius) / this.cellSize);
    const maxCX = Math.floor((x + radius) / this.cellSize);
    const minCZ = Math.floor((z - radius) / this.cellSize);
    const maxCZ = Math.floor((z + radius) / this.cellSize);

    const result = [];
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const list = this.cells.get(`${cx},${cz}`);
        if (list) {
          for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (result.indexOf(m) === -1) result.push(m);
          }
        }
      }
    }
    return result;
  }

  querySegment(x1, z1, x2, z2) {
    const minX = Math.min(x1, x2) - 0.6;
    const maxX = Math.max(x1, x2) + 0.6;
    const minZ = Math.min(z1, z2) - 0.6;
    const maxZ = Math.max(z1, z2) + 0.6;
    const minCX = Math.floor(minX / this.cellSize);
    const maxCX = Math.floor(maxX / this.cellSize);
    const minCZ = Math.floor(minZ / this.cellSize);
    const maxCZ = Math.floor(maxZ / this.cellSize);

    const result = [];
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const list = this.cells.get(`${cx},${cz}`);
        if (list) {
          for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (result.indexOf(m) === -1) result.push(m);
          }
        }
      }
    }
    return result;
  }
}

function getGroundHeight(x, currentY, z, grid, maxStepUp = 0.85, cachedMeshes = null) {
  const nearMeshes = cachedMeshes || grid.queryNear(x, z, 1.3);
  if (nearMeshes.length === 0) return null;

  _rayOrigin.set(x, currentY + maxStepUp, z);
  _raycaster.set(_rayOrigin, _downVec);
  _raycaster.near = 0.05;
  _raycaster.far = maxStepUp + 3.0;

  const hits = _raycaster.intersectObjects(nearMeshes, false);
  return hits.length > 0 ? hits[0].point.y : null;
}

function resolvePolygonMovement(oldX, oldY, oldZ, desiredX, desiredZ, radius, grid) {
  const dxTotal = desiredX - oldX;
  const dzTotal = desiredZ - oldZ;
  const moveDist = Math.hypot(dxTotal, dzTotal);
  if (moveDist < 0.002) return { x: oldX, y: oldY, z: oldZ };

  const nearMeshes = grid.queryNear(desiredX, desiredZ, radius + 1.2);
  if (nearMeshes.length === 0) return { x: oldX, y: oldY, z: oldZ };

  let curX = desiredX;
  let curZ = desiredZ;

  for (let i = 0; i < CARDINAL_DIRS.length; i++) {
    const dir = CARDINAL_DIRS[i];
    _rayOrigin.set(curX, oldY + 0.58, curZ);
    _raycaster.set(_rayOrigin, dir);
    _raycaster.near = 0.01;
    _raycaster.far = radius + 0.04;

    const hits = _raycaster.intersectObjects(nearMeshes, false);
    if (hits.length > 0 && hits[0].distance < radius) {
      const push = radius - hits[0].distance;
      curX -= dir.x * push;
      curZ -= dir.z * push;
    }
  }

  const groundY = getGroundHeight(curX, oldY, curZ, grid, 0.75, nearMeshes);
  if (groundY !== null) {
    return { x: curX, y: groundY, z: curZ };
  }

  return { x: oldX, y: oldY, z: oldZ };
}

function hasLineOfSight3D(fromX, fromY, fromZ, toX, toY, toZ, grid) {
  const segMeshes = grid.querySegment(fromX, fromZ, toX, toZ);
  if (segMeshes.length === 0) return true;

  _rayOrigin.set(fromX, fromY + 1.0, fromZ);
  _rayDir.set(toX - fromX, (toY + 0.6) - (fromY + 1.0), toZ - fromZ);
  const dist = _rayDir.length();
  if (dist < 0.1) return true;
  _rayDir.divideScalar(dist);

  _raycaster.set(_rayOrigin, _rayDir);
  _raycaster.near = 0.25;
  _raycaster.far = dist - 0.25;

  return _raycaster.intersectObjects(segMeshes, false).length === 0;
}

function isStepWalkable(fromX, fromY, fromZ, dirX, dirZ, dist, radius, grid) {
  const targetX = fromX + dirX * dist;
  const targetZ = fromZ + dirZ * dist;
  const segMeshes = grid.querySegment(fromX, fromZ, targetX, targetZ);
  if (segMeshes.length === 0) return false;

  _rayOrigin.set(fromX, fromY + 0.65, fromZ);
  _rayDir.set(dirX, 0, dirZ).normalize();
  _raycaster.set(_rayOrigin, _rayDir);
  _raycaster.near = 0.05;
  _raycaster.far = dist + radius;
  if (_raycaster.intersectObjects(segMeshes, false).length > 0) return false;

  const gY = getGroundHeight(targetX, fromY, targetZ, grid, 0.85);
  return gY !== null && Math.abs(gY - fromY) < 1.1;
}

// ==========================================
// CARGADOR OPTIMIZADO DEL METRO (.GLB)
// ==========================================
function loadMetroEnvironment(scene) {
  return new Promise((resolve) => {
    const grid = new SpatialMeshGrid(6.0);
    const bounds = { minX: -50, maxX: 50, minZ: -70, maxZ: 70 };

    const loader = new GLTFLoader();
    loader.setDRACOLoader(getDracoLoader());

    loader.load(
      'models/metro.glb',
      (gltf) => {
        const metroRoot = gltf.scene;

        _box.setFromObject(metroRoot);
        _box.getSize(_vecA);

        const maxHoriz = Math.max(_vecA.x, _vecA.z) || 1;
        const scaleFactor = 128 / maxHoriz;
        metroRoot.scale.setScalar(scaleFactor);

        _box.setFromObject(metroRoot);
        _box.getCenter(_vecB);

        metroRoot.position.x -= _vecB.x;
        metroRoot.position.z -= _vecB.z;
        metroRoot.position.y -= _box.min.y;
        metroRoot.updateMatrixWorld(true);

        _box.setFromObject(metroRoot);
        bounds.minX = _box.min.x;
        bounds.maxX = _box.max.x;
        bounds.minZ = _box.min.z;
        bounds.maxZ = _box.max.z;

        metroRoot.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = false;
            child.receiveShadow = false;
            child.matrixAutoUpdate = false;
            child.updateWorldMatrix(true, false);
            grid.addMesh(child);
          }
        });

        scene.add(metroRoot);

        let spawnPos = new THREE.Vector3(0, 1.0, 0);
        const validWaypoints = [];
        const maxY = _box.max.y;
        const minY = _box.min.y;

        for (let z = bounds.minZ + 8; z <= bounds.maxZ - 8; z += 11.0) {
          for (let x = bounds.minX + 8; x <= bounds.maxX - 8; x += 11.0) {
            const cellMeshes = grid.queryNear(x, z, 1.1);
            if (cellMeshes.length === 0) continue;

            _raycaster.set(_rayOrigin.set(x, maxY - 0.5, z), _downVec);
            _raycaster.near = 0.1;
            _raycaster.far = maxY - minY + 2;
            const hits = _raycaster.intersectObjects(cellMeshes, false);

            for (let h = 0; h < hits.length; h++) {
              const pt = hits[h].point;
              const norm = hits[h].face ? hits[h].face.normal : null;
              if (pt.y < maxY - 2.2) {
                const prevHitY = h > 0 ? hits[h - 1].point.y : maxY;
                if (prevHitY - pt.y >= 1.8 && (!norm || Math.abs(norm.y) > 0.5)) {
                  validWaypoints.push(new THREE.Vector3(x, pt.y, z));
                  break;
                }
              }
            }
          }
        }

        if (validWaypoints.length > 0) {
          let bestScore = Infinity;
          for (let i = 0; i < validWaypoints.length; i++) {
            const wp = validWaypoints[i];
            const score = Math.abs(wp.x) + Math.abs(wp.z - bounds.maxZ * 0.35);
            if (score < bestScore) {
              bestScore = score;
              spawnPos.copy(wp);
            }
          }
        }

        resolve({ isCustomGLB: true, bounds, grid, spawnPos, validWaypoints, root: metroRoot });
      },
      undefined,
      () => {
        const concreteMat = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.85 });
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 100), concreteMat);
        floor.rotation.x = -Math.PI / 2;
        scene.add(floor);
        grid.addMesh(floor);

        const validWaypoints = [
          new THREE.Vector3(0, 0, -35),
          new THREE.Vector3(18, 0, -25),
          new THREE.Vector3(-18, 0, -15),
          new THREE.Vector3(0, 0, 20)
        ];
        resolve({
          isCustomGLB: false,
          bounds: { minX: -40, maxX: 40, minZ: -50, maxZ: 50 },
          grid,
          spawnPos: new THREE.Vector3(0, 0, 20),
          validWaypoints,
          root: floor
        });
      }
    );
  });
}

// ==========================================
// CARGADOR DEL MONSTRUO (.GLB)
// ==========================================
function loadSmilyMonster(scene) {
  return new Promise((resolve) => {
    const root = new THREE.Group();

    const auraLight = new THREE.PointLight(0xff1144, 10, 12);
    auraLight.position.set(0, 1.5, 0.4);
    root.add(auraLight);

    const loader = new GLTFLoader();
    loader.setDRACOLoader(getDracoLoader());

    loader.load(
      'models/monster.glb',
      (gltf) => {
        const model = gltf.scene;
        model.updateMatrixWorld(true);

        const meshBox = new THREE.Box3();
        let hasMesh = false;
        model.traverse((c) => {
          if (c.isMesh) {
            c.castShadow = false;
            c.receiveShadow = false;
            meshBox.expandByObject(c);
            hasMesh = true;
          }
        });
        if (!hasMesh) meshBox.setFromObject(model);

        meshBox.getSize(_vecA);
        const maxDim = Math.max(_vecA.y, _vecA.x * 0.8, _vecA.z * 0.8) || 1;
        const scale = 1.9 / maxDim;
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);

        const scaledBox = new THREE.Box3();
        model.traverse((c) => {
          if (c.isMesh) scaledBox.expandByObject(c);
        });
        if (scaledBox.isEmpty()) scaledBox.setFromObject(model);

        scaledBox.getCenter(_vecB);
        model.position.x -= _vecB.x;
        model.position.z -= _vecB.z;
        model.position.y += -scaledBox.min.y + 0.05;

        root.add(model);

        let mixer = null;
        if (gltf.animations && gltf.animations.length > 0) {
          mixer = new THREE.AnimationMixer(model);
          const action = mixer.clipAction(gltf.animations[0]);
          action.play();
        }

        scene.add(root);
        resolve({ mesh: root, visual: model, mixer, auraLight, isCustomGLB: true });
      },
      undefined,
      () => {
        const body = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.45, 1.1, 6, 12),
          new THREE.MeshStandardMaterial({ color: 0x111116, roughness: 0.8 })
        );
        body.position.y = 1.0;
        const smile = new THREE.Mesh(
          new THREE.TorusGeometry(0.24, 0.04, 6, 12, Math.PI),
          new THREE.MeshBasicMaterial({ color: 0xff0033 })
        );
        smile.rotation.z = Math.PI;
        smile.position.set(0, 1.4, 0.46);
        root.add(body, smile);
        scene.add(root);
        resolve({ mesh: root, visual: body, mixer: null, auraLight, isCustomGLB: false });
      }
    );
  });
}

// ==========================================
// MODO SUPERVIVENCIA EN EL METRO CON SELECTOR DE CALIDAD
// ==========================================
export async function startMonsterHouseWorld(deps) {
  const {
    playerConfig,
    audioEngine,
    uiLayer,
    gameHud,
    emoteBar,
    chatBox,
    mobileControls,
    EYES_ICON_HTML,
    isTouchDevice,
    buildCharacterMesh,
    updateCharacterBlink,
    createNameTagSprite,
    savePlayerProfile,
    onExitToMenu,
    onEditCharacter
  } = deps;

  const SURVIVAL_DURATION = 180;
  let timeLeft = SURVIVAL_DURATION;
  let lastDisplayedSec = SURVIVAL_DURATION;
  let isPaused = false;
  let isDying = false;
  let deathTimeoutId = null;
  let animId = null;
  let roundEnded = false;
  let frameCounter = 0;

  const GRACE_SECONDS = 8.0;
  let graceTimer = GRACE_SECONDS;

  const QUALITY_LEVELS = ['media', 'baja', 'alta'];
  const QUALITY_LABELS = { alta: 'Alta', media: 'Media', baja: 'Baja' };
  let qualityMode = localStorage.getItem('aero_metro_quality') || 'media';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030407);
  scene.fog = new THREE.FogExp2(0x040508, 0.028);

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 110);
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = false;
  document.body.appendChild(renderer.domElement);

  uiLayer.style.display = 'flex';
  uiLayer.innerHTML = `
    <div class="aero-window" style="max-width:380px;">
      <div class="aero-titlebar"><span>${EYES_ICON_HTML}Cargando Estación de Metro...</span></div>
      <div class="aero-content" style="text-align:center;">
        <h3 style="margin:6px 0; color:#023e8a;">Sobrevive 3 minutos en las vías...</h3>
        <p style="font-size:13px; color:#333;">Preparando escenario y controles de calidad...</p>
      </div>
    </div>
  `;

  const [metroData, monsterData] = await Promise.all([
    loadMetroEnvironment(scene),
    loadSmilyMonster(scene)
  ]);

  uiLayer.style.display = 'none';

  const ambLight = new THREE.HemisphereLight(0x455a74, 0x141820, 0.7);
  scene.add(ambLight);

  const metroFlickerLights = [];
  const zSpan = (metroData.bounds.maxZ - metroData.bounds.minZ) * 0.36;
  [-zSpan, 0, zSpan].forEach((lz) => {
    const tubeLight = new THREE.PointLight(0x90e0ef, 15, 32);
    tubeLight.position.set(0, metroData.spawnPos.y + 4.5, lz);
    scene.add(tubeLight);
    metroFlickerLights.push({ light: tubeLight, base: 15, phase: Math.random() * 12 });
  });

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.minDistance = 1.6;
  controls.maxDistance = 4.5;
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;

  const PLAYER_SCALE = 0.46;
  const player = buildCharacterMesh(playerConfig);
  player.scale.setScalar(PLAYER_SCALE);
  player.updateMatrixWorld(true);

  const pBox = new THREE.Box3().setFromObject(player);
  const playerBaseOffset = -pBox.min.y + 0.04;
  let playerGroundY = metroData.spawnPos.y;

  player.position.set(metroData.spawnPos.x, playerGroundY + playerBaseOffset, metroData.spawnPos.z);
  const nameTag = createNameTagSprite(playerConfig.username);
  nameTag.position.y = 2.05;
  player.add(nameTag);
  scene.add(player);

  const flashlight = new THREE.SpotLight(0xfff4d6, 80, 42, Math.PI / 4, 0.42, 1.0);
  flashlight.position.set(0, 0.6, 0.45);
  flashlight.target.position.set(0, 0.25, 14);
  flashlight.castShadow = false;
  player.add(flashlight, flashlight.target);

  function applyQualitySettings(mode) {
    qualityMode = mode;
    localStorage.setItem('aero_metro_quality', mode);

    if (mode === 'baja') {
      renderer.setPixelRatio(0.65);
      camera.far = 75;
      scene.fog.density = 0.042;
      ambLight.intensity = 0.95;
      metroFlickerLights.forEach((fl) => (fl.light.visible = false));
      monsterData.auraLight.visible = false;
    } else if (mode === 'media') {
      renderer.setPixelRatio(1.0);
      camera.far = 105;
      scene.fog.density = 0.030;
      ambLight.intensity = 0.7;
      metroFlickerLights.forEach((fl) => (fl.light.visible = true));
      monsterData.auraLight.visible = true;
    } else {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      camera.far = 135;
      scene.fog.density = 0.024;
      ambLight.intensity = 0.58;
      metroFlickerLights.forEach((fl) => (fl.light.visible = true));
      monsterData.auraLight.visible = true;
    }
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  function cycleQualityMode() {
    const nextIdx = (QUALITY_LEVELS.indexOf(qualityMode) + 1) % QUALITY_LEVELS.length;
    applyQualitySettings(QUALITY_LEVELS[nextIdx]);
    audioEngine.playUiClick();
    appendChatMessage('Gráficos', `&#9881; Calidad cambiada a <strong>${QUALITY_LABELS[qualityMode]}</strong>.`, true);
    updateHud();
    renderer.domElement.focus();
  }

  applyQualitySettings(qualityMode);

  camera.position.set(player.position.x, player.position.y + 1.5, player.position.z + 3.4);
  controls.target.set(player.position.x, player.position.y + 0.45, player.position.z);

  const monster = monsterData.mesh;
  const monsterSpawn = metroData.spawnPos.clone();

  if (metroData.validWaypoints.length > 0) {
    const farCandidates = [];
    let bestDist = -1;
    let farthestWp = null;

    for (let i = 0; i < metroData.validWaypoints.length; i++) {
      const wp = metroData.validWaypoints[i];
      const d = Math.hypot(wp.x - player.position.x, wp.z - player.position.z);
      if (d > bestDist) {
        bestDist = d;
        farthestWp = wp;
      }
      if (d >= 30) {
        farCandidates.push(wp);
      }
    }

    if (farCandidates.length > 0) {
      monsterSpawn.copy(farCandidates[Math.floor(Math.random() * farCandidates.length)]);
    } else if (farthestWp) {
      monsterSpawn.copy(farthestWp);
    }
  }

  monster.position.set(monsterSpawn.x, monsterSpawn.y, monsterSpawn.z);

  const hidingSpots = [];
  const lockerGroup = new THREE.Group();
  if (metroData.validWaypoints.length >= 4) {
    const step = Math.floor(metroData.validWaypoints.length / 4);
    const names = [
      'Casillero del Andén Norte',
      'Taquilla Oxidada Central',
      'Cabina de Control Sur',
      'Rincón Oscuro del Túnel'
    ];
    const lockerGeo = new THREE.BoxGeometry(1.4, 2.2, 1.2);
    const lockerMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.6, metalness: 0.5 });

    for (let i = 0; i < 4; i++) {
      const wp = metroData.validWaypoints[(i * step + 2) % metroData.validWaypoints.length];
      hidingSpots.push({ name: names[i], x: wp.x, y: wp.y, z: wp.z });
      const locker = new THREE.Mesh(lockerGeo, lockerMat);
      locker.position.set(wp.x, wp.y + 1.1, wp.z);
      locker.matrixAutoUpdate = false;
      locker.updateMatrix();
      lockerGroup.add(locker);
    }
    scene.add(lockerGroup);
  }

  const panicOverlay = document.createElement('div');
  panicOverlay.style.cssText = `
    position: fixed; inset: 0; pointer-events: none; z-index: 15;
    box-shadow: inset 0 0 130px rgba(210, 0, 25, 0);
  `;
  document.body.appendChild(panicOverlay);

  const staminaWrap = document.createElement('div');
  staminaWrap.style.cssText = `
    position: fixed; bottom: 54px; left: 50%; transform: translateX(-50%);
    width: 220px; height: 10px; background: rgba(0,0,0,0.65);
    border: 1.5px solid rgba(255,255,255,0.45); border-radius: 999px;
    overflow: hidden; z-index: 20; pointer-events: none;
  `;
  const staminaFill = document.createElement('div');
  staminaFill.style.cssText = `
    width: 100%; height: 100%; background: linear-gradient(90deg, #00b4d8, #90e0ef);
  `;
  staminaWrap.appendChild(staminaFill);
  document.body.appendChild(staminaWrap);

  let stamina = 100;
  let isExhausted = false;
  let heartbeatTimer = 0;

  const waypoints = metroData.validWaypoints.length > 0 ? metroData.validWaypoints : [monsterSpawn.clone()];
  let wpIdx = Math.floor(Math.random() * waypoints.length);
  let monsterState = 'patrol';
  let monsterSpeed = 4.6;
  let monsterDirX = 0;
  let monsterDirZ = 1;
  let investigateTarget = null;
  let lookAroundTimer = 0;
  let stuckTimer = 0;
  const lastMonsterPos = monster.position.clone();
  let isHiding = false;
  let currentHideSpot = null;
  let activePromptAction = null;
  let frenzyAnnounced = false;
  let phase2Announced = false;

  function pickNextWaypoint() {
    if (waypoints.length <= 1) return;
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidateIdx = Math.floor(Math.random() * waypoints.length);
      const wp = waypoints[candidateIdx];
      const distFromMonster = Math.hypot(wp.x - monster.position.x, wp.z - monster.position.z);
      if (distFromMonster > 12) {
        wpIdx = candidateIdx;
        return;
      }
    }
    wpIdx = (wpIdx + 1) % waypoints.length;
  }

  let micEnabled = false;
  let micStream = null;
  let micAudioCtx = null;
  let micAnalyser = null;
  let micDataArray = null;

  const chatMessagesEl = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const chatToggleHeader = document.getElementById('chat-toggle-header');
  const chatToggleIcon = document.getElementById('chat-toggle-icon');
  const chatToggleArrow = document.getElementById('chat-toggle-arrow');

  // Inicia cerrado como burbujita desplegable
  chatBox.classList.remove('open');
  chatBox.classList.remove('minimized');
  chatBox.style.display = 'flex';
  chatMessagesEl.innerHTML = '';

  function syncChatBubbleIndicator() {
    const isOpen = chatBox.classList.contains('open');
    if (chatToggleIcon) chatToggleIcon.innerHTML = isOpen ? '&#128172;' : '&#128172;';
    if (chatToggleArrow) chatToggleArrow.innerHTML = isOpen ? '&#9662;' : '&#9656;';
  }
  syncChatBubbleIndicator();

  if (document.activeElement && document.activeElement !== document.body) {
    document.activeElement.blur();
  }
  renderer.domElement.setAttribute('tabindex', '0');
  renderer.domElement.style.outline = 'none';
  renderer.domElement.focus();

  function onCanvasPointerDown() {
    if (document.activeElement === chatInput) chatInput.blur();
    renderer.domElement.focus();
  }
  renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);

  function appendChatMessage(sender, text, isSystem = false) {
    const div = document.createElement('div');
    div.className = `chat-msg ${isSystem ? 'system' : ''}`;
    div.innerHTML = isSystem ? text : `<strong>${sender}:</strong> ${text}`;
    chatMessagesEl.appendChild(div);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  appendChatMessage(
    'Supervivencia',
    '&#9203; <strong>¡Sobrevive 3 minutos!</strong> Tienes unos segundos al inicio para ubicar un escondite.',
    true
  );

  function alertMonsterBySound(sourcePos, reasonMsg) {
    if (roundEnded || isDying || isPaused || graceTimer > 0) return;
    if (!investigateTarget) investigateTarget = new THREE.Vector3();
    investigateTarget.set(sourcePos.x, sourcePos.y, sourcePos.z);
    if (monsterState !== 'chase') {
      monsterState = 'investigate';
      monsterSpeed = timeLeft < 60 ? 9.2 : 7.4;
      updateHud();
    }
    if (reasonMsg) appendChatMessage('Metro', reasonMsg, true);
  }

  function onChatToggle(e) {
    e?.stopPropagation?.();
    chatBox.classList.toggle('open');
    syncChatBubbleIndicator();
    try { audioEngine.playUiClick(); } catch {}
    if (chatBox.classList.contains('open')) {
      chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    } else {
      renderer.domElement.focus();
    }
  }

  function onChatSubmit(e) {
    e.preventDefault();
    const txt = chatInput.value.trim();
    chatInput.value = '';
    chatInput.blur();
    renderer.domElement.focus();
    if (!txt) return;

    audioEngine.playChatPop();
    appendChatMessage(playerConfig.username, txt);
    mpManager.broadcast('chat', { username: playerConfig.username, text: txt });

    const dist = Math.hypot(player.position.x - monster.position.x, player.position.z - monster.position.z);
    if (graceTimer <= 0 && (dist < 48 || txt.includes('!') || txt === txt.toUpperCase())) {
      alertMonsterBySound({ x: player.position.x, y: playerGroundY, z: player.position.z }, '&#128066; <em>El eco del túnel llevó tu voz hasta el monstruo...</em>');
    }
  }

  chatToggleHeader?.addEventListener('click', onChatToggle);
  chatForm?.addEventListener('submit', onChatSubmit);

  async function toggleMicrophone() {
    if (!micEnabled) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micEnabled = true;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        micAudioCtx = new AudioCtx();
        const source = micAudioCtx.createMediaStreamSource(micStream);
        micAnalyser = micAudioCtx.createAnalyser();
        micAnalyser.fftSize = 256;
        source.connect(micAnalyser);
        micDataArray = new Uint8Array(micAnalyser.frequencyBinCount);
        mpManager.setLocalVoiceStream(micStream);
        appendChatMessage('Micrófono', '&#127908; Micrófono activo: ¡Si respiras fuerte o hablas, te encontrará!', true);
      } catch {
        appendChatMessage('Micrófono', 'No se pudo activar el micrófono.', true);
      }
    } else {
      if (micStream) {
        micStream.getTracks().forEach((t) => t.stop());
        micStream = null;
      }
      if (micAudioCtx) {
        micAudioCtx.close();
        micAudioCtx = null;
      }
      micAnalyser = null;
      micDataArray = null;
      micEnabled = false;
      appendChatMessage('Micrófono', '&#127908; Micrófono silenciado.', true);
    }
    renderer.domElement.focus();
    updateHud();
  }

  const remotePlayers = new Map();
  const mpManager = new AeroMultiplayerManager({
    onStatus: (msg) => {
      appendChatMessage('Sala', msg, true);
      updateHud();
    },
    onRemoteState: (senderId, data) => {
      let rp = remotePlayers.get(senderId);
      if (!rp) {
        const mesh = buildCharacterMesh({
          baseColor: data.baseColor || '#00b4d8',
          brightness: data.brightness || 1,
          darkness: data.darkness || 1,
          outfit: data.outfit || 'none',
          accessory: data.accessory || 'none'
        });
        mesh.scale.setScalar(PLAYER_SCALE);
        const rTag = createNameTagSprite(data.username || 'Amigo');
        rTag.position.y = 2.05;
        mesh.add(rTag);
        scene.add(mesh);
        rp = { mesh, targetPos: new THREE.Vector3(data.x, data.y, data.z), targetRotY: 0 };
        remotePlayers.set(senderId, rp);
      }
      rp.targetPos.set(data.x, data.y, data.z);
      rp.targetRotY = data.rotY || 0;
      rp.mesh.visible = !data.isHiding;
    },
    onRemoteChat: (_, data) => {
      audioEngine.playChatPop();
      appendChatMessage(data.username, data.text);
    },
    onRemoteLeave: (senderId) => {
      const rp = remotePlayers.get(senderId);
      if (rp) {
        disposeObject3D(rp.mesh, { removeFromParent: true });
        remotePlayers.delete(senderId);
      }
    }
  });

  if (playerConfig.joinRoomCode) {
    mpManager.joinRoom(playerConfig.joinRoomCode);
    playerConfig.joinRoomCode = '';
  } else {
    mpManager.createRoom();
  }

  const netInterval = setInterval(() => {
    mpManager.broadcast('state', {
      username: playerConfig.username,
      baseColor: playerConfig.baseColor,
      brightness: playerConfig.brightness,
      darkness: playerConfig.darkness,
      outfit: playerConfig.outfit,
      accessory: playerConfig.accessory,
      x: Number(player.position.x.toFixed(2)),
      y: Number(player.position.y.toFixed(2)),
      z: Number(player.position.z.toFixed(2)),
      rotY: Number(player.rotation.y.toFixed(2)),
      isHiding
    });
  }, 80);

  const actionPrompt = document.createElement('div');
  actionPrompt.style.cssText = `
    position: fixed; bottom: 88px; left: 50%; transform: translateX(-50%);
    background: rgba(15, 20, 28, 0.92); color: #90e0ef; padding: 8px 18px;
    border-radius: 999px; border: 2px solid #00b4d8; font-weight: 700;
    font-size: 13.5px; z-index: 25; display: none; cursor: pointer;
    box-shadow: 0 4px 14px rgba(0,0,0,0.65);
  `;
  document.body.appendChild(actionPrompt);

  function executeContextAction() {
    if (isPaused || roundEnded || isDying) return;

    if (isHiding) {
      isHiding = false;
      player.visible = true;
      if (currentHideSpot) {
        const exitRes = resolvePolygonMovement(
          currentHideSpot.x,
          currentHideSpot.y,
          currentHideSpot.z,
          currentHideSpot.x,
          currentHideSpot.z + 1.4,
          0.42,
          metroData.grid
        );
        playerGroundY = exitRes.y;
        player.position.set(exitRes.x, playerGroundY + playerBaseOffset, exitRes.z);
      }
      currentHideSpot = null;
      audioEngine.playUiClick();
      return;
    }

    if (activePromptAction && activePromptAction.type === 'hide') {
      const hs = activePromptAction.target;
      isHiding = true;
      currentHideSpot = hs;
      player.visible = false;
      playerGroundY = hs.y;
      player.position.set(hs.x, playerGroundY + playerBaseOffset, hs.z);
      audioEngine.playUiClick();
    }
  }

  actionPrompt.addEventListener('click', executeContextAction);

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function updateHud() {
    const isFrenzy = timeLeft <= 60;
    const timerColor = isFrenzy ? '#ff0044' : '#023e8a';

    let stateBadge = `<span style="color:#2b9348; font-weight:700;">Acechando vías</span>`;
    if (graceTimer > 0) {
      stateBadge = `<span style="color:#0077b6; font-weight:800;">&#128737; Gracia ${Math.ceil(graceTimer)}s</span>`;
    } else if (monsterState === 'chase') {
      stateBadge = `<span style="color:#ff0055; font-weight:800;">&#9888; ¡TE PERSIGUE!</span>`;
    } else if (monsterState === 'investigate') {
      stateBadge = `<span style="color:#ff9e00; font-weight:800;">&#128066; ¡Escuchó ruido!</span>`;
    }

    const qColor = qualityMode === 'baja' ? '#2b9348' : qualityMode === 'media' ? '#0077b6' : '#9d4edd';

    gameHud.style.display = 'flex';
    gameHud.innerHTML = `
      <span>${EYES_ICON_HTML}<strong>Sobrevive:</strong> <span style="color:${timerColor}; font-weight:900; font-size:14px;">${formatTime(timeLeft)}</span></span>
      <span>|</span>
      <span id="hud-m2-room" style="background:#caf0f8; padding:2px 7px; border-radius:6px; font-weight:800; cursor:pointer; color:#023e8a;">Sala: ${mpManager.roomCode || '...'}</span>
      <span>|</span>
      ${stateBadge}
      <span>|</span>
      <button id="btn-m2-quality" class="hud-icon-btn" style="border-color:${qColor}; color:${qColor}; font-weight:800;" title="Cambiar calidad gráfica">&#9881; ${QUALITY_LABELS[qualityMode]}</button>
      <button id="btn-m2-mic" class="hud-icon-btn ${micEnabled ? 'active' : ''}">&#127908; ${micEnabled ? 'ON' : 'OFF'}</button>
      <button id="btn-m2-pause" class="aero-btn" style="padding:4px 10px; min-height:30px; font-size:11.5px;">&#10074;&#10074;</button>
    `;

    document.getElementById('hud-m2-room')?.addEventListener('click', () => {
      if (mpManager.roomCode && navigator.clipboard) {
        navigator.clipboard.writeText(mpManager.roomCode);
        appendChatMessage('Sala', `&#128203; Código <strong>${mpManager.roomCode}</strong> copiado.`, true);
      }
    });
    document.getElementById('btn-m2-quality')?.addEventListener('click', cycleQualityMode);
    document.getElementById('btn-m2-mic')?.addEventListener('click', toggleMicrophone);
    document.getElementById('btn-m2-pause')?.addEventListener('click', () => setPaused(!isPaused));
  }

  updateHud();
  emoteBar.style.display = 'none';

  const mobileActive = isTouchDevice();
  mobileControls.style.display = mobileActive ? 'block' : 'none';
  const mobileDashBtn = document.getElementById('mobile-dash-btn');
  const mobileFireBtn = document.getElementById('mobile-fire-btn');
  const mobileShatterBtn = document.getElementById('mobile-shatter-btn');
  if (mobileFireBtn) mobileFireBtn.style.display = 'none';
  if (mobileShatterBtn) mobileShatterBtn.style.display = 'none';
  if (mobileDashBtn) mobileDashBtn.textContent = 'CORRER';

  const joyState = { x: 0, y: 0, touchId: null };
  const joyZone = document.getElementById('joystick-zone');
  const joyBase = document.getElementById('joystick-base');
  const joyKnob = document.getElementById('joystick-knob');

  function onJoyMove(touch) {
    if (!joyBase || !joyKnob) return;
    const rect = joyBase.getBoundingClientRect();
    const maxR = rect.width * 0.42;
    let dx = touch.clientX - (rect.left + rect.width / 2);
    let dy = touch.clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    joyState.x = dx / maxR;
    joyState.y = -dy / maxR;
  }

  function onJoyStart(e) {
    e.preventDefault();
    e.stopPropagation();
    if (joyState.touchId !== null) return;
    const t = e.changedTouches[0];
    joyState.touchId = t.identifier;
    onJoyMove(t);
  }
  function onJoyTouchMove(e) {
    e.preventDefault();
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === joyState.touchId) onJoyMove(t);
    }
  }
  function onJoyEnd(e) {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === joyState.touchId) {
        joyState.touchId = null;
        joyState.x = 0;
        joyState.y = 0;
        if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
      }
    }
  }

  joyZone?.addEventListener('touchstart', onJoyStart, { passive: false });
  joyZone?.addEventListener('touchmove', onJoyTouchMove, { passive: false });
  joyZone?.addEventListener('touchend', onJoyEnd);
  joyZone?.addEventListener('touchcancel', onJoyEnd);

  let isSprinting = false;
  function onDashStart(e) {
    e?.stopPropagation?.();
    isSprinting = true;
  }
  function onDashEnd(e) {
    e?.stopPropagation?.();
    isSprinting = false;
  }
  mobileDashBtn?.addEventListener('touchstart', onDashStart, { passive: true });
  mobileDashBtn?.addEventListener('touchend', onDashEnd, { passive: true });
  mobileDashBtn?.addEventListener('touchcancel', onDashEnd, { passive: true });

  const keys = { forward: false, backward: false, left: false, right: false };

  function onKeyDown(e) {
    if (document.activeElement === chatInput) {
      if (e.key === 'Escape') chatInput.blur();
      return;
    }
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      if (!roundEnded && !isDying) setPaused(!isPaused);
      return;
    }
    if (isPaused || roundEnded || isDying) return;

    const k = e.key.toLowerCase();
    if (k === 'e') executeContextAction();
    if (e.key === 'Shift') isSprinting = true;
    if (k === 'w' || e.key === 'ArrowUp') { e.preventDefault(); keys.forward = true; }
    if (k === 's' || e.key === 'ArrowDown') { e.preventDefault(); keys.backward = true; }
    if (k === 'a' || e.key === 'ArrowLeft') { e.preventDefault(); keys.left = true; }
    if (k === 'd' || e.key === 'ArrowRight') { e.preventDefault(); keys.right = true; }
  }

  function onKeyUp(e) {
    const k = e.key.toLowerCase();
    if (e.key === 'Shift') isSprinting = false;
    if (k === 'w' || e.key === 'ArrowUp') keys.forward = false;
    if (k === 's' || e.key === 'ArrowDown') keys.backward = false;
    if (k === 'a' || e.key === 'ArrowLeft') keys.left = false;
    if (k === 'd' || e.key === 'ArrowRight') keys.right = false;
  }

  function onWindowBlur() {
    keys.forward = keys.backward = keys.left = keys.right = false;
    isSprinting = false;
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', onResize);

  function cleanup() {
    if (deathTimeoutId !== null) {
      clearTimeout(deathTimeoutId);
      deathTimeoutId = null;
    }
    clearInterval(netInterval);
    mpManager.destroy();
    if (animId !== null) cancelAnimationFrame(animId);
    controls.dispose();

    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('resize', onResize);
    renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
    chatToggleHeader?.removeEventListener('click', onChatToggle);
    chatForm?.removeEventListener('submit', onChatSubmit);
    joyZone?.removeEventListener('touchstart', onJoyStart);
    joyZone?.removeEventListener('touchmove', onJoyTouchMove);
    joyZone?.removeEventListener('touchend', onJoyEnd);
    joyZone?.removeEventListener('touchcancel', onJoyEnd);
    mobileDashBtn?.removeEventListener('touchstart', onDashStart);
    mobileDashBtn?.removeEventListener('touchend', onDashEnd);
    mobileDashBtn?.removeEventListener('touchcancel', onDashEnd);

    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    if (micAudioCtx) { micAudioCtx.close(); micAudioCtx = null; }

    remotePlayers.forEach((rp) => disposeObject3D(rp.mesh, { removeFromParent: true }));
    remotePlayers.clear();

    disposeObject3D(metroData.root, { removeFromParent: true });
    disposeObject3D(monsterData.mesh, { removeFromParent: true });
    disposeObject3D(lockerGroup, { removeFromParent: true });
    disposeObject3D(player, { removeFromParent: true });

    actionPrompt.remove();
    panicOverlay.remove();
    staminaWrap.remove();
    if (mobileDashBtn) mobileDashBtn.textContent = 'DASH';
    mobileControls.style.display = 'none';
    gameHud.style.display = 'none';
    chatBox.classList.remove('open');
    chatBox.style.display = 'none';
    renderer.dispose();
    renderer.domElement.remove();
  }

  function showEndModal(won, reason) {
    roundEnded = true;
    isDying = false;
    uiLayer.style.display = 'flex';
    uiLayer.innerHTML = `
      <div class="aero-window" style="max-width: 450px;">
        <div class="aero-titlebar">
          <span>${EYES_ICON_HTML}${won ? '¡Sobreviviste los 3 Minutos!' : '¡El Monstruo te Atrapó!'}</span>
          <span>Sala: ${mpManager.roomCode || '-'}</span>
        </div>
        <div class="aero-content" style="text-align:center;">
          <h2>${won ? '&#127942; ¡Sobreviviste!' : '&#128128; Has Muerto'}</h2>
          <p style="font-size:14px; color:#023e8a;">${reason}</p>
          <div style="display:flex; flex-direction:column; gap:10px; margin-top:16px;">
            <button id="btn-m2-retry" class="aero-btn">&#8635; Intentar de Nuevo</button>
            <button id="btn-m2-menu" class="aero-btn secondary">&#8592; Volver al Menú Principal</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-m2-retry')?.addEventListener('click', () => {
      try { audioEngine.playUiClick(); } catch {}
      cleanup();
      uiLayer.style.display = 'none';
      startMonsterHouseWorld(deps);
    });

    document.getElementById('btn-m2-menu')?.addEventListener('click', () => {
      try { audioEngine.playUiClick(); } catch {}
      cleanup();
      onExitToMenu();
    });
  }

  function triggerEndScreen(won, reason) {
    if (roundEnded || isDying) return;
    mobileControls.style.display = 'none';
    actionPrompt.style.display = 'none';
    panicOverlay.style.boxShadow = 'none';
    controls.enabled = false;
    keys.forward = keys.backward = keys.left = keys.right = false;
    isSprinting = false;

    if (!won) {
      isDying = true;
      try {
        audioEngine.playTone(95, 'sawtooth', 0.5, 0.35, 0, 35);
      } catch {}

      camera.getWorldDirection(_forwardDir);
      _forwardDir.y = 0;
      if (_forwardDir.lengthSq() > 0.0001) _forwardDir.normalize();
      else _forwardDir.set(0, 0, -1);

      monster.position.x = camera.position.x + _forwardDir.x * 2.2;
      monster.position.z = camera.position.z + _forwardDir.z * 2.2;
      monster.position.y = playerGroundY + 0.05;
      monster.lookAt(camera.position.x, playerGroundY + 1.1, camera.position.z);

      deathTimeoutId = setTimeout(() => {
        deathTimeoutId = null;
        showEndModal(false, reason);
      }, 450);
    } else {
      try { audioEngine.playFlagCapture(); } catch {}
      showEndModal(true, reason);
    }
  }

  function setPaused(val) {
    if (isDying || roundEnded) return;
    isPaused = val;
    controls.enabled = !isPaused;
    keys.forward = keys.backward = keys.left = keys.right = false;
    isSprinting = false;

    if (isPaused) {
      mobileControls.style.display = 'none';
      uiLayer.style.display = 'flex';
      uiLayer.innerHTML = `
        <div class="aero-window" style="max-width: 420px;">
          <div class="aero-titlebar">
            <span>${EYES_ICON_HTML}Pausa — Supervivencia Metro</span>
            <span>Sala: ${mpManager.roomCode || '-'}</span>
          </div>
          <div class="aero-content" style="text-align:center;">
            <h2 style="margin-bottom:6px;">Juego en Pausa</h2>
            <p style="font-size:13px; color:#00509d; margin-top:0; margin-bottom:14px;">
              Tiempo restante: <strong>${formatTime(timeLeft)}</strong> | Calidad: <strong>${QUALITY_LABELS[qualityMode]}</strong>
            </p>
            <div style="display:flex; flex-direction:column; gap:9px;">
              <button id="btn-p2-resume" class="aero-btn">&#9654; Reanudar</button>
              <button id="btn-p2-quality" class="aero-btn secondary">&#9881; Calidad Gráfica: ${QUALITY_LABELS[qualityMode]}</button>
              <button id="btn-p2-edit" class="aero-btn secondary">&#9998; Editar Personaje</button>
              <button id="btn-p2-menu" class="aero-btn secondary">&#8592; Salir al Menú</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('btn-p2-resume')?.addEventListener('click', () => setPaused(false));
      document.getElementById('btn-p2-quality')?.addEventListener('click', () => {
        cycleQualityMode();
        const btn = document.getElementById('btn-p2-quality');
        if (btn) btn.innerHTML = `&#9881; Calidad Gráfica: ${QUALITY_LABELS[qualityMode]}`;
      });
      document.getElementById('btn-p2-edit')?.addEventListener('click', () => {
        cleanup();
        onEditCharacter();
      });
      document.getElementById('btn-p2-menu')?.addEventListener('click', () => {
        savePlayerProfile(playerConfig);
        cleanup();
        onExitToMenu();
      });
    } else {
      uiLayer.style.display = 'none';
      renderer.domElement.focus();
      if (isTouchDevice()) mobileControls.style.display = 'block';
    }
  }

  function preventCameraWallClipping(targetPos) {
    _rayDir.subVectors(camera.position, targetPos);
    const camDist = _rayDir.length();
    if (camDist < 0.1) return;
    _rayDir.divideScalar(camDist);

    const segMeshes = metroData.grid.querySegment(targetPos.x, targetPos.z, camera.position.x, camera.position.z);
    if (segMeshes.length === 0) return;

    _raycaster.set(targetPos, _rayDir);
    _raycaster.near = 0.15;
    _raycaster.far = camDist;

    const hits = _raycaster.intersectObjects(segMeshes, false);
    if (hits.length > 0) {
      const safeDist = Math.max(0.55, hits[0].distance - 0.35);
      camera.position.copy(targetPos).addScaledVector(_rayDir, safeDist);
    }
  }

  const startTimeMs = performance.now();
  let lastFrameMs = startTimeMs;

  function animate(nowMs = performance.now()) {
    animId = requestAnimationFrame(animate);
    const dt = Math.min((nowMs - lastFrameMs) / 1000, 0.05);
    lastFrameMs = nowMs;
    const elapsed = (nowMs - startTimeMs) / 1000;
    frameCounter++;

    if (isDying) {
      camera.getWorldDirection(_forwardDir);
      _forwardDir.y = 0;
      if (_forwardDir.lengthSq() > 0.0001) _forwardDir.normalize();
      monster.position.x -= _forwardDir.x * 2.0 * dt;
      monster.position.z -= _forwardDir.z * 2.0 * dt;
      camera.position.x += (Math.random() - 0.5) * 0.06;
      camera.position.y += (Math.random() - 0.5) * 0.06;
      renderer.render(scene, camera);
      return;
    }

    if (!isPaused && !roundEnded) {
      updateCharacterBlink(player, dt);
      if (monsterData.mixer && frameCounter % 2 === 0) monsterData.mixer.update(dt * 2);

      if (graceTimer > 0) {
        const prevGraceCeil = Math.ceil(graceTimer);
        graceTimer = Math.max(0, graceTimer - dt);
        if (Math.ceil(graceTimer) !== prevGraceCeil) {
          updateHud();
          if (graceTimer === 0) {
            appendChatMessage('Alerta', '&#9888; <strong>¡El periodo de gracia terminó!</strong> El monstruo ahora caza con normalidad.', true);
          }
        }
      }

      timeLeft -= dt;
      const ceilSec = Math.ceil(timeLeft);
      if (ceilSec !== lastDisplayedSec) {
        lastDisplayedSec = ceilSec;
        updateHud();
        if (ceilSec <= 10 && ceilSec > 0) {
          audioEngine.playTone(520, 'sine', 0.09, 0.16);
        }
      }

      if (timeLeft <= 0) {
        triggerEndScreen(true, '¡Aguantaste los 3 minutos completos en la estación sin que la criatura te atrapara!');
        renderer.render(scene, camera);
        return;
      }

      if (timeLeft <= 120 && !phase2Announced) {
        phase2Announced = true;
        audioEngine.playTone(110, 'sawtooth', 0.5, 0.3, 0, 55);
        appendChatMessage('Alerta', '&#9888; <strong>Quedan 2 minutos:</strong> La criatura se volvió más rápida y las luces están fallando.', true);
      }
      if (timeLeft <= 60 && !frenzyAnnounced) {
        frenzyAnnounced = true;
        audioEngine.playTone(90, 'sawtooth', 0.7, 0.38, 0, 40);
        appendChatMessage('¡FRENESÍ FINAL!', '&#128680; <strong>¡Último minuto!</strong> El monstruo está en frenesí total, ¡escóndete o corre!', true);
      }

      const isFrenzy = timeLeft <= 60;
      const isPhase2 = timeLeft <= 120;

      if (qualityMode !== 'baja' && frameCounter % 3 === 0) {
        for (let i = 0; i < metroFlickerLights.length; i++) {
          const fl = metroFlickerLights[i];
          const wave = Math.sin(elapsed * 16 + fl.phase) * Math.cos(elapsed * 29 + fl.phase);
          const threshold = isFrenzy ? 0.35 : isPhase2 ? 0.58 : 0.76;
          fl.light.intensity = fl.base + (wave > threshold ? -13 : wave * 2.2);
        }
      }

      if (micEnabled && micAnalyser && micDataArray && frameCounter % 5 === 0) {
        micAnalyser.getByteFrequencyData(micDataArray);
        let sum = 0;
        for (let i = 0; i < micDataArray.length; i++) {
          sum += micDataArray[i];
        }
        const avg = sum / micDataArray.length;
        const micBtn = document.getElementById('btn-m2-mic');
        if (micBtn) {
          if (avg > 18) micBtn.classList.add('speaking');
          else micBtn.classList.remove('speaking');
        }
        const micThreshold = isFrenzy ? 22 : 28;
        if (avg > micThreshold && !isHiding && graceTimer <= 0) {
          alertMonsterBySound({ x: player.position.x, y: playerGroundY, z: player.position.z }, '&#127908; <em>¡Tu voz resonó en los túneles del metro!</em>');
        }
      }

      let playerIsRunning = false;
      if (!isHiding) {
        camera.getWorldDirection(_forwardVec);
        _forwardVec.y = 0;
        _forwardVec.normalize();
        _rightVec.crossVectors(_forwardVec, camera.up).normalize();

        const inF = (keys.forward ? 1 : 0) - (keys.backward ? 1 : 0) + joyState.y;
        const inR = (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + joyState.x;
        _moveVec.set(0, 0, 0);
        if (Math.abs(inF) > 0.08) _moveVec.addScaledVector(_forwardVec, inF);
        if (Math.abs(inR) > 0.08) _moveVec.addScaledVector(_rightVec, inR);

        if (_moveVec.lengthSq() > 0.005) {
          const canSprint = isSprinting && !isExhausted && stamina > 0;
          playerIsRunning = canSprint;

          if (canSprint) {
            stamina = Math.max(0, stamina - 25 * dt);
            if (stamina === 0) {
              isExhausted = true;
              alertMonsterBySound({ x: player.position.x, y: playerGroundY, z: player.position.z }, '&#128558; <em>¡Te quedaste sin aliento! Tu jadeo delató tu posición.</em>');
            }
          } else {
            stamina = Math.min(100, stamina + 17 * dt);
            if (isExhausted && stamina >= 35) isExhausted = false;
          }

          const moveSpeed = (canSprint ? 11.5 : isExhausted ? 4.8 : 7.4) * dt;
          _moveVec.normalize().multiplyScalar(moveSpeed);

          const resolved = resolvePolygonMovement(
            player.position.x,
            playerGroundY,
            player.position.z,
            player.position.x + _moveVec.x,
            player.position.z + _moveVec.z,
            0.42,
            metroData.grid
          );
          camera.position.x += resolved.x - player.position.x;
          camera.position.y += resolved.y - playerGroundY;
          camera.position.z += resolved.z - player.position.z;

          player.position.x = resolved.x;
          player.position.z = resolved.z;
          playerGroundY = resolved.y;
          player.rotation.y = Math.atan2(_moveVec.x, _moveVec.z);
        } else {
          stamina = Math.min(100, stamina + 23 * dt);
          if (isExhausted && stamina >= 35) isExhausted = false;
        }

        player.position.y = playerGroundY + playerBaseOffset + Math.abs(Math.sin(elapsed * (playerIsRunning ? 12 : 4))) * 0.04;
      }

      staminaFill.style.width = `${stamina}%`;
      staminaFill.style.background = isExhausted
        ? 'linear-gradient(90deg, #ff0044, #ff758f)'
        : 'linear-gradient(90deg, #00b4d8, #90e0ef)';

      activePromptAction = null;
      if (!isHiding) {
        for (let i = 0; i < hidingSpots.length; i++) {
          const hs = hidingSpots[i];
          if (Math.hypot(player.position.x - hs.x, player.position.z - hs.z) < 2.8 && Math.abs(playerGroundY - hs.y) < 1.5) {
            activePromptAction = { type: 'hide', target: hs };
            break;
          }
        }
      }

      if (isHiding) {
        actionPrompt.style.display = 'block';
        actionPrompt.textContent = 'Escondido en silencio (Pulsa [E] para salir)';
      } else if (activePromptAction) {
        actionPrompt.style.display = 'block';
        actionPrompt.textContent = `Pulsa [E] para esconderte en: ${activePromptAction.target.name}`;
      } else {
        actionPrompt.style.display = 'none';
      }

      // ==========================================
      // IA DEL MONSTRUO OPTIMIZADA
      // ==========================================
      const distToPlayer = Math.hypot(player.position.x - monster.position.x, player.position.z - monster.position.z);
      const heightDiff = Math.abs(playerGroundY - monster.position.y);

      if (distToPlayer < 24 && heightDiff < 3.5 && !isHiding && graceTimer <= 0) {
        const panicRatio = Math.max(0, Math.min(1, (24 - distToPlayer) / 21));
        const pulse = 0.55 + 0.45 * Math.sin(elapsed * (6 + panicRatio * 11));
        panicOverlay.style.boxShadow = `inset 0 0 ${95 + panicRatio * 95}px rgba(210, 0, 25, ${(0.25 + panicRatio * 0.55) * pulse})`;

        heartbeatTimer -= dt;
        if (heartbeatTimer <= 0) {
          heartbeatTimer = Math.max(0.30, 0.95 - panicRatio * 0.65);
          audioEngine.playTone(58, 'sine', 0.12, 0.25 + panicRatio * 0.25, 0, 38);
        }
      } else {
        panicOverlay.style.boxShadow = 'inset 0 0 130px rgba(210, 0, 25, 0)';
      }

      if (monsterState === 'chase' && qualityMode !== 'baja' && frameCounter % 2 === 0) {
        flashlight.intensity = Math.random() > 0.16 ? 80 : 12;
      } else if (monsterState !== 'chase') {
        flashlight.intensity = 80;
      }

      const visionRange = graceTimer > 0 ? 10 : isFrenzy ? 30 : isPhase2 ? 26 : 22;
      const hearingRange = graceTimer > 0 ? 8 : isFrenzy ? 22 : isPhase2 ? 19 : 16;
      const basePatrolSpeed = graceTimer > 0 ? 3.8 : isFrenzy ? 7.6 : isPhase2 ? 6.2 : 4.8;
      const chaseSpeed = graceTimer > 0 ? 4.5 : isFrenzy ? 9.6 : isPhase2 ? 8.5 : 7.5;

      if (frameCounter % 6 === 0) {
        const canSeePlayer =
          !isHiding &&
          graceTimer <= 0 &&
          distToPlayer < visionRange &&
          heightDiff < 3.0 &&
          hasLineOfSight3D(monster.position.x, monster.position.y, monster.position.z, player.position.x, playerGroundY, player.position.z, metroData.grid);

        const heardRunning = !isHiding && graceTimer <= 0 && playerIsRunning && distToPlayer < hearingRange && heightDiff < 3.5;

        if (canSeePlayer) {
          if (monsterState !== 'chase') {
            audioEngine.playTone(130, 'sawtooth', 0.45, 0.34, 0, 48);
            monsterState = 'chase';
            updateHud();
          }
          if (!investigateTarget) investigateTarget = new THREE.Vector3();
          investigateTarget.set(player.position.x, playerGroundY, player.position.z);
          lookAroundTimer = 0;
          monsterSpeed = chaseSpeed;
        } else if (heardRunning && monsterState !== 'chase') {
          if (!investigateTarget) investigateTarget = new THREE.Vector3();
          investigateTarget.set(player.position.x, playerGroundY, player.position.z);
          if (monsterState !== 'investigate') {
            monsterState = 'investigate';
            updateHud();
          }
          monsterSpeed = basePatrolSpeed + 1.1;
        } else if (monsterState === 'chase') {
          monsterState = 'investigate';
          monsterSpeed = basePatrolSpeed + 1.1;
          updateHud();
        }
      }

      let goalX = 0;
      let goalZ = 0;
      if (monsterState === 'chase') {
        goalX = player.position.x;
        goalZ = player.position.z;
      } else if (monsterState === 'investigate' && investigateTarget) {
        goalX = investigateTarget.x;
        goalZ = investigateTarget.z;
      } else {
        const wp = waypoints[wpIdx % waypoints.length];
        goalX = wp.x;
        goalZ = wp.z;
      }

      const toGoalX = goalX - monster.position.x;
      const toGoalZ = goalZ - monster.position.z;
      const distGoal = Math.hypot(toGoalX, toGoalZ);

      if (lookAroundTimer > 0) {
        lookAroundTimer -= dt;
        monster.rotation.y += Math.sin(elapsed * 5.5) * 2.4 * dt;
        if (lookAroundTimer <= 0) {
          monsterState = 'patrol';
          monsterSpeed = basePatrolSpeed;
          pickNextWaypoint();
          updateHud();
        }
      } else if (distGoal < 1.8) {
        if (monsterState === 'patrol') {
          pickNextWaypoint();
        } else if (monsterState === 'investigate') {
          lookAroundTimer = 1.3;
          investigateTarget = null;
        }
      } else {
        if (frameCounter % 5 === 0) {
          let dirX = toGoalX / distGoal;
          let dirZ = toGoalZ / distGoal;

          if (!isStepWalkable(monster.position.x, monster.position.y, monster.position.z, dirX, dirZ, 1.8, 0.55, metroData.grid)) {
            const baseAngle = Math.atan2(dirX, dirZ);
            for (let a = 0; a < 8; a++) {
              const stepIdx = Math.floor(a / 2) + 1;
              const sign = a % 2 === 0 ? 1 : -1;
              const testA = baseAngle + sign * stepIdx * 0.6;
              const tx = Math.sin(testA);
              const tz = Math.cos(testA);
              if (isStepWalkable(monster.position.x, monster.position.y, monster.position.z, tx, tz, 1.8, 0.55, metroData.grid)) {
                dirX = tx;
                dirZ = tz;
                break;
              }
            }
          }
          monsterDirX = dirX;
          monsterDirZ = dirZ;
        }

        const mRes = resolvePolygonMovement(
          monster.position.x,
          monster.position.y,
          monster.position.z,
          monster.position.x + monsterDirX * monsterSpeed * dt,
          monster.position.z + monsterDirZ * monsterSpeed * dt,
          0.55,
          metroData.grid
        );
        monster.position.set(mRes.x, mRes.y, mRes.z);
        monster.rotation.y = Math.atan2(monsterDirX, monsterDirZ);
      }

      if (!monsterData.mixer && monsterData.visual) {
        const stepSpeed = monsterState === 'chase' ? 13 : 7;
        monsterData.visual.rotation.z = Math.sin(elapsed * stepSpeed) * 0.08;
      }

      if (lookAroundTimer <= 0 && monster.position.distanceTo(lastMonsterPos) < 0.02) {
        stuckTimer += dt;
        if (stuckTimer > 0.35) {
          stuckTimer = 0;
          monsterState = 'patrol';
          monsterSpeed = basePatrolSpeed;
          pickNextWaypoint();
          updateHud();
        }
      } else {
        stuckTimer = 0;
      }
      lastMonsterPos.copy(monster.position);

      if (!isHiding && graceTimer <= 0 && distToPlayer < 1.35 && heightDiff < 1.7) {
        triggerEndScreen(false, `Te atrapó cuando faltaban ${formatTime(timeLeft)} para sobrevivir.`);
        renderer.render(scene, camera);
        return;
      }

      remotePlayers.forEach((rp) => {
        rp.mesh.position.lerp(rp.targetPos, 0.22);
        rp.mesh.rotation.y = rp.targetRotY;
      });

      _camTarget.set(player.position.x, player.position.y + 0.42, player.position.z);
      controls.target.copy(_camTarget);
      controls.update();
      if (qualityMode !== 'baja' || frameCounter % 2 === 0) {
        preventCameraWallClipping(_camTarget);
      }

      if (monsterState === 'chase' && distToPlayer < 22 && heightDiff < 3.5) {
        const shake = (1 - distToPlayer / 22) * 0.07;
        camera.position.x += (Math.random() - 0.5) * shake;
        camera.position.y += (Math.random() - 0.5) * shake;
      }
    } else if (!roundEnded) {
      controls.update();
    }

    renderer.render(scene, camera);
  }

  animate();
}

if (typeof startMonsterHouseWorld === 'function') {
  window.startMonsterHouseWorld = startMonsterHouseWorld;
}