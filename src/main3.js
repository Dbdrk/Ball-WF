import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function generateVillageRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function createSeekerWeaponMesh() {
  const gun = new THREE.Group();
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.2, 1.75, 18),
    new THREE.MeshStandardMaterial({ color: 0x1d2432, metalness: 0.85, roughness: 0.2 })
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.castShadow = true;
  gun.add(barrel);

  const core = new THREE.Mesh(
    new THREE.TorusGeometry(0.19, 0.045, 10, 22),
    new THREE.MeshStandardMaterial({
      color: 0xff2a55,
      emissive: 0xff0040,
      emissiveIntensity: 1.1,
      roughness: 0.15
    })
  );
  core.position.z = 0.86;
  gun.add(core);
  return gun;
}

function createNoiseSilhouetteMesh() {
  const geo = new THREE.SphereGeometry(1.24, 24, 24);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffbe0b,
    transparent: true,
    opacity: 0.58,
    wireframe: false,
    depthTest: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 30;
  mesh.visible = false;
  return mesh;
}

export function startVillageWorld(deps) {
  const {
    playerConfig,
    audioEngine,
    SqueakyEchoVoiceController,
    AeroMultiplayerManager,
    AERO_SERVERS = [],
    MAP_LIMITS = {},
    uiLayer,
    gameHud,
    emoteBar,
    chatBox,
    playersPanel,
    mobileControls,
    EYES_ICON_HTML = '',
    isTouchDevice,
    buildCharacterMesh,
    updateCharacterBlink,
    applyEmoteAnimationToRig,
    createNameTagSprite,
    createVoiceIndicatorSprite,
    savePlayerProfile,
    onExitToMenu,
    onEditCharacter
  } = deps;

  uiLayer.style.display = 'none';
  audioEngine.startMusic('relax');

  // Ambiente nocturno
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060b16);
  scene.fog = new THREE.FogExp2(0x091224, 0.0075);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  document.body.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.35;

  const hemiLight = new THREE.HemisphereLight(0x56cfe1, 0x090d16, 0.6);
  scene.add(hemiLight);

  const moonLight = new THREE.DirectionalLight(0x90e0ef, 0.95);
  moonLight.position.set(45, 80, 35);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(1024, 1024);
  scene.add(moonLight);

  const baseFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(440, 440),
    new THREE.MeshStandardMaterial({ color: 0x0f1726, roughness: 0.75, metalness: 0.1 })
  );
  baseFloor.rotation.x = -Math.PI / 2;
  baseFloor.receiveShadow = true;
  scene.add(baseFloor);

  const limitR = MAP_LIMITS.village || 150;
  const borderWall = new THREE.Mesh(
    new THREE.CylinderGeometry(limitR + 1.5, limitR + 1.5, 8, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x00b4d8, transparent: true, opacity: 0.1, side: THREE.DoubleSide })
  );
  borderWall.position.y = 4;
  scene.add(borderWall);

  // Pantalla negra para el buscador durante los 20s de escondite
  const seekerBlackout = document.createElement('div');
  seekerBlackout.id = 'village-seeker-blackout';
  seekerBlackout.style.cssText = `
    position: fixed;
    inset: 0;
    z-index: 18;
    background: #000000;
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: #e0fbfc;
    text-align: center;
    pointer-events: none;
    font-family: "Trebuchet MS", "Segoe UI", sans-serif;
  `;
  seekerBlackout.innerHTML = `
    <div style="font-size: 28px; font-weight: 900; letter-spacing: 0.04em; color: #ff4d6d;">ERES EL BUSCADOR</div>
    <div id="blackout-timer-text" style="font-size: 46px; font-weight: 900; color: #ffffff;">20s</div>
    <div style="font-size: 14px; color: #90e0ef; max-width: 380px; padding: 0 16px;">
      Pantalla en negro mientras los demás se esconden... Prepárate con tu arma explosiva.
    </div>
  `;
  document.body.appendChild(seekerBlackout);

  let villageModel = null;
  let modelDisposed = false;
  const modelMeshes = [];
  const raycaster = new THREE.Raycaster();
  const downDir = new THREE.Vector3(0, -1, 0);

  // Encuentra el piso real encima de la calle sin caer debajo ni saltar a techos altos
  function getStreetFloorY(x, z, currentGroundY = null) {
    if (!modelMeshes.length) return currentGroundY ?? 0;
    raycaster.set(new THREE.Vector3(x, 85, z), downDir);
    const hits = raycaster.intersectObjects(modelMeshes, false);
    if (!hits.length) return currentGroundY ?? 0;

    // Filtramos impactos razonables de suelo/calle
    const validHits = hits
      .map((h) => h.point.y)
      .filter((y) => y >= -8 && y <= 24);

    if (!validHits.length) return currentGroundY ?? 0;

    // Tomamos el suelo más alto dentro de la zona caminable (evita la malla inferior invertida)
    let bestFloor = validHits[0];
    for (let i = 1; i < validHits.length; i++) {
      if (validHits[i] > bestFloor) {
        bestFloor = validHits[i];
      }
    }

    if (currentGroundY !== null) {
      // Limita subidas bruscas para no trepar muros o cables por accidente
      if (bestFloor - currentGroundY > 1.35) {
        return currentGroundY;
      }
    }
    return bestFloor;
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI / 2 - 0.03;
  controls.minDistance = 2.2;
  controls.maxDistance = 14;

  const player = buildCharacterMesh(playerConfig);
  const startX = Math.max(-limitR + 4, Math.min(limitR - 4, playerConfig.position?.x ?? 0));
  const startZ = Math.max(-limitR + 4, Math.min(limitR - 4, playerConfig.position?.z ?? 0));
  const startY = 1.15;
  player.position.set(startX, startY, startZ);

  const nameTag = createNameTagSprite(playerConfig.username);
  nameTag.position.y = 1.65;
  player.add(nameTag);

  const localVoiceSprite = createVoiceIndicatorSprite();
  localVoiceSprite.position.set(0, 2.35, 0);
  player.add(localVoiceSprite);

  const seekerWeapon = createSeekerWeaponMesh();
  seekerWeapon.position.set(1.08, 0.25, 0.25);
  seekerWeapon.visible = false;
  player.add(seekerWeapon);

  const localNoiseSilhouette = createNoiseSilhouetteMesh();
  player.add(localNoiseSilhouette);

  scene.add(player);

  camera.position.set(startX, startY + 2.8, startZ + 6.8);
  controls.target.set(startX, startY + 0.5, startZ);

  function snapToStreet(x = player.position.x, z = player.position.z, withCamera = true) {
    const floorY = getStreetFloorY(x, z, null);
    const py = floorY + 1.15;
    if (withCamera) {
      camera.position.x += x - player.position.x;
      camera.position.y += py - player.position.y;
      camera.position.z += z - player.position.z;
    }
    player.position.set(x, py, z);
    controls.target.set(x, py + 0.5, z);
    controls.update();
  }

  // Estado Hide & Seek: 20s para esconderse, luego búsqueda
  const HIDE_PHASE_SECONDS = 20;
  let hideTimeLeft = HIDE_PHASE_SECONDS;
  let isSearchPhase = false;
  let myRole = 'hider'; // 'seeker' | 'hider'
  let isEliminated = false;
  let noisyTimer = 0;

  const rockets = [];
  const explosions = [];

  function syncRoleVisuals() {
    const amSeeker = myRole === 'seeker';
    seekerWeapon.visible = amSeeker && !isEliminated;
    const shouldBlackout = amSeeker && !isSearchPhase && !isPaused;
    seekerBlackout.style.display = shouldBlackout ? 'flex' : 'none';
    const pctEl = document.getElementById('blackout-timer-text');
    if (pctEl) pctEl.textContent = `${Math.max(0, Math.ceil(hideTimeLeft))}s`;
    if (mobileFireBtn) {
      mobileFireBtn.style.display = amSeeker && isSearchPhase && !isEliminated ? 'flex' : 'none';
    }
    player.visible = !isEliminated;
  }

  function assignRole(role, announce = true) {
    myRole = role === 'seeker' ? 'seeker' : 'hider';
    isEliminated = false;
    syncRoleVisuals();
    if (announce) {
      appendChat(
        'Hide & Seek',
        myRole === 'seeker'
          ? '&#128308; Eres el <strong>BUSCADOR</strong>. Pantalla en negro durante 20s mientras se esconden.'
          : '&#127795; Eres <strong>ESCONDIDO</strong>. ¡Tienes <strong>20 segundos</strong> para esconderte! Si haces ruido en la búsqueda, se verá tu silueta.',
        true,
        false
      );
    }
    broadcastLocalState();
    updateHud();
  }

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    'models/calle.glb',
    (gltf) => {
      if (modelDisposed) return;
      villageModel = gltf.scene;
      modelMeshes.length = 0;

      villageModel.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            child.material.side = THREE.DoubleSide;
          }
          modelMeshes.push(child);
        }
      });

      const box = new THREE.Box3().setFromObject(villageModel);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.z) || 1;
      const targetSpan = 145;
      const autoScale = targetSpan / maxDim;
      villageModel.scale.setScalar(autoScale);

      box.setFromObject(villageModel);
      const center = new THREE.Vector3();
      box.getCenter(center);
      villageModel.position.set(-center.x, -box.min.y, -center.z);

      scene.add(villageModel);
      snapToStreet(startX, startZ, true);
      appendChat('Village', '&#127769; Mapa nocturno <strong>calle.glb</strong> listo. ¡Ronda Hide & Seek iniciada!', true, false);
    },
    undefined,
    (err) => {
      console.error('Error al cargar models/calle.glb:', err);
      appendChat('Village', 'No se pudo cargar <strong>models/calle.glb</strong>.', true, false);
    }
  );

  let isPaused = false;
  let animId = null;

  let micEnabled = false;
  let selfMonitor = Boolean(playerConfig.selfMonitorVoice);
  let isLocalSpeaking = false;
  let voiceCtrl = null;
  let micMeterTimer = null;
  let playersPanelOpen = false;
  const remotePlayers = new Map();

  function broadcastLocalState() {
    mpManager?.broadcast('state', {
      username: playerConfig.username,
      baseColor: playerConfig.baseColor,
      brightness: playerConfig.brightness,
      darkness: playerConfig.darkness,
      outfit: playerConfig.outfit,
      accessory: playerConfig.accessory,
      role: myRole,
      eliminated: isEliminated,
      noisy: noisyTimer > 0 && myRole === 'hider' && isSearchPhase,
      x: Number(player.position.x.toFixed(2)),
      y: Number(player.position.y.toFixed(2)),
      z: Number(player.position.z.toFixed(2)),
      rotY: Number(player.rotation.y.toFixed(2))
    });
  }

  function stopMicrophone() {
    micEnabled = false;
    isLocalSpeaking = false;
    localVoiceSprite.visible = false;
    if (micMeterTimer) {
      clearInterval(micMeterTimer);
      micMeterTimer = null;
    }
    if (voiceCtrl) {
      voiceCtrl.stop();
      voiceCtrl = null;
    }
    mpManager?.setLocalVoiceStream(null);
  }

  async function ensureMicrophoneAlwaysOn(notify = false) {
    if (micEnabled && voiceCtrl) return true;
    try {
      const ctx = audioEngine.ensureContext();
      voiceCtrl = new SqueakyEchoVoiceController(ctx);
      const { processedStream, analyser } = await voiceCtrl.start(selfMonitor);
      mpManager?.setLocalVoiceStream(processedStream);

      micEnabled = true;
      const dataArr = new Uint8Array(analyser.frequencyBinCount);
      let lastSpeakBroadcast = 0;

      micMeterTimer = setInterval(() => {
        if (!micEnabled || !analyser) return;
        analyser.getByteFrequencyData(dataArr);
        let sum = 0;
        for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
        const avg = sum / dataArr.length;
        const speakingNow = avg > 13;

        if (speakingNow !== isLocalSpeaking) {
          isLocalSpeaking = speakingNow;
          localVoiceSprite.visible = isLocalSpeaking;
          updateMicButtonVisual();
        }

        // Si hace ruido un escondido durante la búsqueda, muestra su silueta
        if (speakingNow && myRole === 'hider' && isSearchPhase && !isEliminated) {
          noisyTimer = 1.6;
          localNoiseSilhouette.visible = true;
        }

        const now = performance.now();
        if (now - lastSpeakBroadcast > 120) {
          lastSpeakBroadcast = now;
          mpManager?.broadcast('voice', {
            speaking: isLocalSpeaking,
            noisy: noisyTimer > 0 && myRole === 'hider' && isSearchPhase,
            level: Math.min(1, avg / 65)
          });
        }
      }, 75);

      if (notify) {
        appendChat('Micrófono', '&#127908; Micrófono <strong>siempre activo</strong> (voz chillona + eco).', true, false);
      }
      updateHud();
      return true;
    } catch {
      return false;
    }
  }

  function toggleSelfMonitor() {
    audioEngine.playUiClick();
    selfMonitor = !selfMonitor;
    playerConfig.selfMonitorVoice = selfMonitor;
    savePlayerProfile(playerConfig);
    if (voiceCtrl) {
      voiceCtrl.setSelfMonitor(selfMonitor);
    }
    updateHud();
  }

  function updateMicButtonVisual() {
    const micBtn = document.getElementById('btn-hud-mic');
    if (!micBtn) return;
    micBtn.classList.toggle('active', micEnabled);
    micBtn.classList.toggle('speaking', isLocalSpeaking);
    micBtn.innerHTML = isLocalSpeaking
      ? '&#127908; Ruido'
      : micEnabled
      ? '&#127908; Activo'
      : '&#127908; Mic';
  }

  function spawnExplosionEffect(pos) {
    audioEngine.playExplosion();
    const ring = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 18, 18),
      new THREE.MeshBasicMaterial({
        color: 0xff5400,
        transparent: true,
        opacity: 0.85
      })
    );
    ring.position.copy(pos);
    scene.add(ring);
    explosions.push({ mesh: ring, age: 0, maxAge: 0.45 });
  }

  function fireSeekerExplosive() {
    if (isPaused || isEliminated) return;
    if (myRole !== 'seeker') {
      appendChat('Arma', 'Solo el <strong>Buscador</strong> puede usar el arma explosiva.', true, false);
      return;
    }
    if (!isSearchPhase) {
      appendChat('Arma', 'Espera a que terminen los <strong>20s de escondite</strong>.', true, false);
      return;
    }

    audioEngine.playBazookaLaunch();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    dir.y = Math.max(-0.15, dir.y + 0.08);
    dir.normalize();

    const rocket = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xff2a55 })
    );
    rocket.position.copy(player.position).addScaledVector(dir, 1.5);
    scene.add(rocket);

    rockets.push({
      mesh: rocket,
      vel: dir.multiplyScalar(46),
      life: 2.4
    });

    mpManager?.broadcast('fire', {
      x: rocket.position.x,
      y: rocket.position.y,
      z: rocket.position.z,
      vx: dir.x * 46,
      vy: dir.y * 46,
      vz: dir.z * 46
    });
  }

  function renderPlayersPanel() {
    if (!playersPanelOpen) {
      playersPanel.style.display = 'none';
      return;
    }
    playersPanel.style.display = 'flex';
    const entries = Array.from(remotePlayers.entries());
    const srv = AERO_SERVERS.find((s) => s.id === playerConfig.selectedServerId);

    playersPanel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; font-weight:800; border-bottom:1px solid #90e0ef; padding-bottom:5px;">
        <span>Jugadores (${mpManager.getPlayerCount()}/${srv?.maxPlayers || 16})</span>
        <button id="btn-close-players" class="hud-icon-btn" style="padding:2px 6px; min-height:22px;">&#10005;</button>
      </div>
      <div style="font-size:11px; color:#00509d;">
        Tú: <strong>${playerConfig.username}</strong> (${myRole === 'seeker' ? 'Buscador' : 'Escondido'})
      </div>
      ${
        entries.length === 0
          ? `<div style="font-size:11.5px; color:#00509d; padding:4px 0;">No hay otros jugadores conectados aún.</div>`
          : entries
              .map(([peerId, rp]) => {
                const muted = mpManager.isPeerMuted(peerId);
                const isSolo = mpManager.soloPeerId === peerId;
                return `
                  <div class="player-voice-row">
                    <span style="font-weight:700; overflow:hidden; text-overflow:ellipsis;">${rp.username || 'Amigo'}</span>
                    <div style="display:flex; gap:4px;">
                      <button class="hud-icon-btn ${isSolo ? 'active' : ''}" data-solo="${peerId}" style="padding:2px 6px; min-height:24px;">Solo</button>
                      <button class="hud-icon-btn ${muted ? 'active' : ''}" data-mute="${peerId}" style="padding:2px 6px; min-height:24px;">${muted ? 'Mut' : 'Voz'}</button>
                    </div>
                  </div>
                `;
              })
              .join('')
      }
    `;

    document.getElementById('btn-close-players')?.addEventListener('click', () => {
      playersPanelOpen = false;
      renderPlayersPanel();
    });

    playersPanel.querySelectorAll('[data-mute]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mpManager.togglePeerMute(btn.dataset.mute);
        renderPlayersPanel();
      });
    });

    playersPanel.querySelectorAll('[data-solo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mpManager.setSoloPeer(btn.dataset.solo);
        renderPlayersPanel();
      });
    });
  }

  const chatMessagesEl = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const chatToggleHeader = document.getElementById('chat-toggle-header');
  const chatToggleIcon = document.getElementById('chat-toggle-icon');
  const chatUnreadBadge = document.getElementById('chat-unread-badge');

  let unreadCount = 0;

  function renderUnreadBadge() {
    if (!chatUnreadBadge) return;
    const isExpanded = chatBox.classList.contains('expanded');
    if (unreadCount > 0 && !isExpanded) {
      chatUnreadBadge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
      chatUnreadBadge.classList.add('has-count');
    } else {
      chatUnreadBadge.textContent = '0';
      chatUnreadBadge.classList.remove('has-count');
    }
  }

  chatBox.style.display = 'flex';
  chatBox.classList.remove('expanded');
  if (chatToggleIcon) chatToggleIcon.innerHTML = '&#128172;';
  chatMessagesEl.innerHTML = '';
  renderUnreadBadge();

  function appendChat(sender, text, isSystem = false, countTowardBadge = false) {
    const div = document.createElement('div');
    div.className = `chat-msg ${isSystem ? 'system' : ''}`;
    div.innerHTML = isSystem ? text : `<strong>${sender}:</strong> ${text}`;
    chatMessagesEl.appendChild(div);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;

    if (countTowardBadge && !chatBox.classList.contains('expanded')) {
      unreadCount += 1;
      renderUnreadBadge();
    }
  }

  function onChatToggle() {
    audioEngine.playUiClick();
    const isExpanded = chatBox.classList.toggle('expanded');
    if (isExpanded) unreadCount = 0;
    renderUnreadBadge();
    if (chatToggleIcon) chatToggleIcon.innerHTML = isExpanded ? '&#10005;' : '&#128172;';
  }

  function onChatSubmit(e) {
    e.preventDefault();
    const txt = chatInput.value.trim();
    chatInput.value = '';
    chatInput.blur();
    if (!txt) return;
    audioEngine.playChatPop();
    appendChat(playerConfig.username, txt, false, false);
    mpManager.broadcast('chat', { username: playerConfig.username, text: txt });
  }

  chatToggleHeader.addEventListener('click', onChatToggle);
  chatForm.addEventListener('submit', onChatSubmit);

  const emotes = [
    { id: 'wave', label: '&#128075; Saludar' },
    { id: 'confused', label: '&#129300; Dudar' },
    { id: 'laugh', label: '&#128514; Reír' },
    { id: 'love', label: '&#129392; Amor' },
    { id: 'vomit', label: '&#129326; Vómito' },
    { id: 'dizzy', label: '&#128171; Mareo' }
  ];

  const EMOTE_DURATION = 2.2;
  let activeEmote = null;
  let emoteElapsed = 0;

  function triggerEmote(emoteId) {
    if (isPaused || isEliminated) return;
    activeEmote = emoteId;
    emoteElapsed = 0;
    audioEngine.playEmote(emoteId);
    if (myRole === 'hider' && isSearchPhase) {
      noisyTimer = 1.6;
      localNoiseSilhouette.visible = true;
    }
    appendChat('Emote', `&#10024; <strong>${playerConfig.username}</strong> usó <em>${emoteId}</em>`, true, false);
    mpManager.broadcast('emote', { username: playerConfig.username, emote: emoteId });
  }

  emoteBar.style.display = 'flex';
  emoteBar.innerHTML = emotes
    .map((em) => `<button type="button" class="option-btn emote-btn" data-emote="${em.id}">${em.label}</button>`)
    .join('');

  const emoteHandlers = [];
  emoteBar.querySelectorAll('.emote-btn').forEach((btn) => {
    const fn = () => triggerEmote(btn.dataset.emote);
    btn.addEventListener('click', fn);
    emoteHandlers.push({ btn, fn });
  });

  const mpManager = new AeroMultiplayerManager({
    onStatus: (msg) => {
      appendChat('Sala', msg, true, false);
      updateHud();
    },
    onPeerJoined: () => {
      broadcastLocalState();
      updateHud();
      renderPlayersPanel();
    },
    onRosterChange: () => {
      updateHud();
      renderPlayersPanel();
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
        const tag = createNameTagSprite(data.username || 'Amigo');
        tag.position.y = 1.65;
        mesh.add(tag);

        const vSprite = createVoiceIndicatorSprite();
        vSprite.position.set(0, 2.35, 0);
        mesh.add(vSprite);

        const silMesh = createNoiseSilhouetteMesh();
        mesh.add(silMesh);

        scene.add(mesh);
        rp = {
          username: data.username || 'Amigo',
          mesh,
          voiceSprite: vSprite,
          silhouetteMesh: silMesh,
          role: data.role || 'hider',
          eliminated: Boolean(data.eliminated),
          targetPos: new THREE.Vector3(data.x ?? 0, data.y ?? 1.15, data.z ?? 0),
          targetRotY: 0,
          activeEmote: null,
          emoteElapsed: 0,
          speakingTimer: 0,
          noisyTimer: 0
        };
        remotePlayers.set(senderId, rp);

        // Si ya hay otro jugador y todos somos hiders, el primer remoto o local toma rol
        if (data.role === 'seeker' && myRole === 'seeker') {
          assignRole('hider', false);
        }
        updateHud();
        renderPlayersPanel();
      }
      if (data.username) rp.username = data.username;
      if (data.role) rp.role = data.role;
      rp.eliminated = Boolean(data.eliminated);
      rp.mesh.visible = !rp.eliminated;
      if (data.noisy && rp.role === 'hider' && isSearchPhase && !rp.eliminated) {
        rp.noisyTimer = 1.6;
        if (rp.silhouetteMesh) rp.silhouetteMesh.visible = true;
      }
      rp.targetPos.set(data.x ?? rp.targetPos.x, data.y ?? rp.targetPos.y, data.z ?? rp.targetPos.z);
      rp.targetRotY = data.rotY || 0;
    },
    onRemoteChat: (_, data) => {
      audioEngine.playChatPop();
      appendChat(data.username, data.text, false, true);
    },
    onRemoteEmote: (senderId, data) => {
      const rp = remotePlayers.get(senderId);
      if (rp && data?.emote) {
        rp.activeEmote = data.emote;
        rp.emoteElapsed = 0;
        if (rp.role === 'hider' && isSearchPhase && !rp.eliminated) {
          rp.noisyTimer = 1.6;
          if (rp.silhouetteMesh) rp.silhouetteMesh.visible = true;
        }
        audioEngine.playEmote(data.emote);
        appendChat('Emote', `&#10024; <strong>${data.username || rp.username}</strong> usó <em>${data.emote}</em>`, true, true);
      }
    },
    onRemoteVoice: (senderId, data) => {
      const rp = remotePlayers.get(senderId);
      if (rp) {
        rp.speakingTimer = data?.speaking ? 0.35 : 0;
        if (rp.voiceSprite) {
          rp.voiceSprite.visible = Boolean(data?.speaking);
          const waveScale = 1 + (data?.level || 0.25) * 0.28;
          rp.voiceSprite.scale.set(1.45 * waveScale, 0.72 * waveScale, 1);
        }
        if ((data?.speaking || data?.noisy) && rp.role === 'hider' && isSearchPhase && !rp.eliminated) {
          rp.noisyTimer = 1.6;
          if (rp.silhouetteMesh) rp.silhouetteMesh.visible = true;
        }
      }
    },
    onRemoteFire: (_, data) => {
      if (!data) return;
      const rocket = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xff2a55 })
      );
      rocket.position.set(data.x ?? 0, data.y ?? 2, data.z ?? 0);
      scene.add(rocket);
      rockets.push({
        mesh: rocket,
        vel: new THREE.Vector3(data.vx ?? 0, data.vy ?? 0, data.vz ?? 0),
        life: 2.4
      });
    },
    onRemoteLeave: (senderId) => {
      const rp = remotePlayers.get(senderId);
      if (rp) {
        scene.remove(rp.mesh);
        remotePlayers.delete(senderId);
        updateHud();
        renderPlayersPanel();
      }
    }
  });

  const entryKind = playerConfig.answers?.q3 || 'public';
  const srv = AERO_SERVERS.find((s) => s.id === playerConfig.selectedServerId) || AERO_SERVERS[0];

  if (entryKind === 'public') {
    const targetRoom = playerConfig.selectedServerId === 'srv-village-5' ? 'VILL5' : srv?.roomCode || 'VILL5';
    playerConfig.joinRoomCode = targetRoom;
    mpManager.connectToPublicServer(targetRoom, playerConfig.selectedServerId || 'srv-village-5');
  } else if (entryKind === 'create') {
    const createdCode = playerConfig.joinRoomCode || playerConfig.customRoomCode || generateVillageRoomCode();
    playerConfig.customRoomCode = createdCode;
    playerConfig.joinRoomCode = createdCode;
    mpManager.createRoom(createdCode, playerConfig.selectedServerId || 'srv-village-5');
  } else {
    mpManager.joinRoom(playerConfig.joinRoomCode || 'VILL5', playerConfig.selectedServerId || 'srv-village-5');
  }

  // Rol inicial: si no hay buscador todavía, el jugador local inicia como buscador o escondido según orden
  setTimeout(() => {
    const hasRemoteSeeker = Array.from(remotePlayers.values()).some((rp) => rp.role === 'seeker');
    if (!hasRemoteSeeker) {
      // Si entras solo o primero en sala, arrancas como buscador con 20s en negro para que pruebes
      assignRole('seeker', true);
    } else {
      assignRole('hider', true);
    }
  }, 450);

  // Micrófono siempre activo automáticamente (y reintento en primer clic/toque si el navegador lo exige)
  ensureMicrophoneAlwaysOn(true);
  const unlockMicOnce = () => {
    ensureMicrophoneAlwaysOn(false);
    window.removeEventListener('pointerdown', unlockMicOnce);
    window.removeEventListener('keydown', unlockMicOnce);
  };
  window.addEventListener('pointerdown', unlockMicOnce);
  window.addEventListener('keydown', unlockMicOnce);

  const netInterval = setInterval(() => {
    broadcastLocalState();
  }, 60);

  function updateHud() {
    const currentSrv = AERO_SERVERS.find((s) => s.id === playerConfig.selectedServerId);
    const popTxt = `${mpManager.getPlayerCount()}/${currentSrv?.maxPlayers || 16}`;
    const phaseTxt = !isSearchPhase
      ? `<span style="color:#d90429; font-weight:800;">Escondite: ${Math.max(0, Math.ceil(hideTimeLeft))}s</span>`
      : `<span style="color:#0077b6; font-weight:800;">Búsqueda Activa</span>`;
    const roleTxt = myRole === 'seeker' ? 'Buscador' : isEliminated ? 'Eliminado' : 'Escondido';

    gameHud.style.display = 'flex';
    gameHud.innerHTML = `
      <span>${EYES_ICON_HTML}<strong>${playerConfig.username}</strong> (${roleTxt})</span>
      <span>|</span>
      ${phaseTxt}
      <span>|</span>
      <span id="hud-room-badge" style="background:#caf0f8; padding:2px 7px; border-radius:6px; font-weight:800; cursor:pointer;">${mpManager.roomCode || 'VILL5'} (${popTxt})</span>
      ${myRole === 'seeker' && isSearchPhase ? `<button id="btn-hud-fire" class="hud-icon-btn active">&#128165; Explotar [F]</button>` : ''}
      <button id="btn-hud-role-swap" class="hud-icon-btn" title="Cambiar rol Buscador/Escondido">&#128260; Rol</button>
      <button id="btn-hud-players" class="hud-icon-btn ${playersPanelOpen ? 'active' : ''}">&#128101; Jugadores</button>
      <button id="btn-hud-mic" class="hud-icon-btn ${micEnabled ? 'active' : ''} ${isLocalSpeaking ? 'speaking' : ''}">${isLocalSpeaking ? '&#127908; Ruido' : micEnabled ? '&#127908; Activo' : '&#127908; Mic'}</button>
      <button id="btn-hud-monitor" class="hud-icon-btn ${selfMonitor ? 'active' : ''}" title="Escucharte a ti mismo">${selfMonitor ? '&#127911; Escúchate' : '&#127911; Off'}</button>
      <button id="btn-hud-metro" class="hud-icon-btn">&#128646; Metro</button>
      <button id="btn-hud-mute" class="hud-icon-btn">${audioEngine.muted ? '&#128263;' : '&#128266;'}</button>
      <button id="btn-hud-pause" class="aero-btn" style="padding:4px 10px; min-height:30px; font-size:11.5px;">&#10074;&#10074;</button>
    `;

    document.getElementById('hud-room-badge')?.addEventListener('click', () => {
      if (mpManager.roomCode && navigator.clipboard) {
        navigator.clipboard.writeText(mpManager.roomCode).catch(() => {});
        appendChat('Sala', `&#128203; Código <strong>${mpManager.roomCode}</strong> copiado.`, true, false);
      }
    });
    document.getElementById('btn-hud-fire')?.addEventListener('click', fireSeekerExplosive);
    document.getElementById('btn-hud-role-swap')?.addEventListener('click', () => {
      audioEngine.playUiClick();
      assignRole(myRole === 'seeker' ? 'hider' : 'seeker', true);
    });
    document.getElementById('btn-hud-players')?.addEventListener('click', () => {
      playersPanelOpen = !playersPanelOpen;
      renderPlayersPanel();
      updateHud();
    });
    document.getElementById('btn-hud-mic')?.addEventListener('click', () => {
      ensureMicrophoneAlwaysOn(true);
    });
    document.getElementById('btn-hud-monitor')?.addEventListener('click', toggleSelfMonitor);
    document.getElementById('btn-hud-metro')?.addEventListener('click', () => {
      audioEngine.playUiClick();
      playerConfig.answers = { ...(playerConfig.answers || {}), q2: 'metro' };
      savePlayerProfile(playerConfig);
      onExitToMenu?.();
    });
    document.getElementById('btn-hud-mute')?.addEventListener('click', () => {
      audioEngine.toggleMute();
      updateHud();
    });
    document.getElementById('btn-hud-pause')?.addEventListener('click', () => setVillagePaused(!isPaused));
  }
  updateHud();

  function setVillagePaused(val) {
    isPaused = val;
    controls.enabled = !isPaused;
    syncRoleVisuals();
    if (isPaused) {
      mobileControls.style.display = 'none';
      playersPanel.style.display = 'none';
      uiLayer.style.display = 'flex';
      uiLayer.innerHTML = `
        <div class="aero-window" style="max-width:420px;">
          <div class="aero-titlebar"><span>${EYES_ICON_HTML}Pausa — Village Hide &amp; Seek</span><span>Sala: ${mpManager.roomCode || 'VILL5'}</span></div>
          <div class="aero-content" style="text-align:center;">
            <h2>Juego en Pausa</h2>
            <div style="display:flex; flex-direction:column; gap:9px; margin-top:14px;">
              <button id="btn-v-resume" class="aero-btn">&#9654; Reanudar</button>
              <button id="btn-v-restart-round" class="aero-btn secondary">&#128260; Reiniciar Ronda (20s)</button>
              <button id="btn-v-edit" class="aero-btn secondary">&#9998; Editar Personaje</button>
              <button id="btn-v-menu" class="aero-btn secondary">&#8592; Volver al Menú</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('btn-v-resume').addEventListener('click', () => setVillagePaused(false));
      document.getElementById('btn-v-restart-round').addEventListener('click', () => {
        hideTimeLeft = HIDE_PHASE_SECONDS;
        isSearchPhase = false;
        isEliminated = false;
        syncRoleVisuals();
        updateHud();
        setVillagePaused(false);
        appendChat('Hide & Seek', '&#9200; ¡Nueva ronda! <strong>20 segundos</strong> para esconderse.', true, false);
      });
      document.getElementById('btn-v-edit').addEventListener('click', () => {
        onEditCharacter?.();
      });
      document.getElementById('btn-v-menu').addEventListener('click', () => {
        playerConfig.position = { x: player.position.x, y: player.position.y, z: player.position.z };
        savePlayerProfile(playerConfig);
        onExitToMenu?.();
      });
    } else {
      uiLayer.style.display = 'none';
      if (playersPanelOpen) renderPlayersPanel();
      if (isTouchDevice()) mobileControls.style.display = 'block';
    }
  }

  const keys = { forward: false, backward: false, left: false, right: false };
  let isDashing = false;
  let dashCooldown = 0;

  const mobileActive = isTouchDevice();
  mobileControls.style.display = mobileActive ? 'block' : 'none';
  const mobileDashBtn = document.getElementById('mobile-dash-btn');
  const mobileFireBtn = document.getElementById('mobile-fire-btn');
  mobileFireBtn.style.display = 'none';

  const joyState = { x: 0, y: 0, touchId: null };
  const joyZone = document.getElementById('joystick-zone');
  const joyBase = document.getElementById('joystick-base');
  const joyKnob = document.getElementById('joystick-knob');

  function onJoyMove(touch) {
    const rect = joyBase.getBoundingClientRect();
    const maxR = Math.max(12, rect.width * 0.42);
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
    if (joyState.touchId !== null) return;
    const t = e.changedTouches[0];
    joyState.touchId = t.identifier;
    onJoyMove(t);
  }
  function onJoyTouchMove(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === joyState.touchId) onJoyMove(t);
    }
  }
  function onJoyEnd(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === joyState.touchId) {
        joyState.touchId = null;
        joyState.x = 0;
        joyState.y = 0;
        joyKnob.style.transform = 'translate(0px, 0px)';
      }
    }
  }

  joyZone.addEventListener('touchstart', onJoyStart, { passive: false });
  joyZone.addEventListener('touchmove', onJoyTouchMove, { passive: false });
  joyZone.addEventListener('touchend', onJoyEnd);

  function triggerDash() {
    if (dashCooldown > 0 || isPaused || isEliminated) return;
    isDashing = true;
    dashCooldown = 1.1;
    audioEngine.playDash();
    setTimeout(() => { isDashing = false; }, 220);
  }

  mobileDashBtn.onclick = triggerDash;
  mobileFireBtn.onclick = fireSeekerExplosive;

  function onKeyDown(e) {
    if (document.activeElement === chatInput) {
      if (e.key === 'Escape') chatInput.blur();
      return;
    }
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      setVillagePaused(!isPaused);
      return;
    }
    if (isPaused) return;

    const k = e.key.toLowerCase();
    if (k === 'w' || e.key === 'ArrowUp') { e.preventDefault(); keys.forward = true; }
    if (k === 's' || e.key === 'ArrowDown') { e.preventDefault(); keys.backward = true; }
    if (k === 'a' || e.key === 'ArrowLeft') { e.preventDefault(); keys.left = true; }
    if (k === 'd' || e.key === 'ArrowRight') { e.preventDefault(); keys.right = true; }
    if (e.key === 'Shift' || e.code === 'Space') { e.preventDefault(); triggerDash(); }
    if (k === 'f') { e.preventDefault(); fireSeekerExplosive(); }
  }

  function onKeyUp(e) {
    const k = e.key.toLowerCase();
    if (k === 'w' || e.key === 'ArrowUp') keys.forward = false;
    if (k === 's' || e.key === 'ArrowDown') keys.backward = false;
    if (k === 'a' || e.key === 'ArrowLeft') keys.left = false;
    if (k === 'd' || e.key === 'ArrowRight') keys.right = false;
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', onResize);

  function cleanup() {
    modelDisposed = true;
    seekerBlackout.remove();
    window.removeEventListener('pointerdown', unlockMicOnce);
    window.removeEventListener('keydown', unlockMicOnce);
    stopMicrophone();
    clearInterval(netInterval);
    mpManager.destroy();
    audioEngine.stopMusic();
    cancelAnimationFrame(animId);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', onResize);
    chatToggleHeader.removeEventListener('click', onChatToggle);
    chatForm.removeEventListener('submit', onChatSubmit);
    emoteHandlers.forEach(({ btn, fn }) => btn.removeEventListener('click', fn));
    joyZone.removeEventListener('touchstart', onJoyStart);
    joyZone.removeEventListener('touchmove', onJoyTouchMove);
    joyZone.removeEventListener('touchend', onJoyEnd);
    gameHud.style.display = 'none';
    emoteBar.style.display = 'none';
    playersPanel.style.display = 'none';
    chatBox.style.display = 'none';
    chatBox.classList.remove('expanded');
    unreadCount = 0;
    renderUnreadBadge();
    mobileControls.style.display = 'none';
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }

  const timer = new THREE.Timer();
  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();

  function animate() {
    animId = requestAnimationFrame(animate);
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    const elapsed = timer.getElapsed();

    if (!isPaused) {
      if (!isSearchPhase) {
        hideTimeLeft = Math.max(0, hideTimeLeft - dt);
        syncRoleVisuals();
        if (Math.ceil(hideTimeLeft) !== Math.ceil(hideTimeLeft + dt)) {
          updateHud();
        }
        if (hideTimeLeft <= 0) {
          isSearchPhase = true;
          syncRoleVisuals();
          updateHud();
          appendChat('Hide & Seek', '&#128680; ¡Se acabaron los 20s! Comienza la <strong>BÚSQUEDA</strong>.', true, true);
        }
      }

      if (noisyTimer > 0) {
        noisyTimer = Math.max(0, noisyTimer - dt);
        localNoiseSilhouette.visible = noisyTimer > 0 && myRole === 'hider' && isSearchPhase && !isEliminated;
        if (localNoiseSilhouette.visible) {
          const pulse = 1.18 + Math.sin(elapsed * 16) * 0.14;
          localNoiseSilhouette.scale.setScalar(pulse);
        }
      } else {
        localNoiseSilhouette.visible = false;
      }
    }

    if (dashCooldown > 0) dashCooldown = Math.max(0, dashCooldown - dt);

    const rig = player.userData.rig;
    if (rig && !isEliminated) {
      if (activeEmote) {
        emoteElapsed += dt;
        const ratio = Math.min(1, emoteElapsed / EMOTE_DURATION);
        applyEmoteAnimationToRig(rig, activeEmote, ratio, elapsed);
        if (emoteElapsed >= EMOTE_DURATION) {
          activeEmote = null;
          emoteElapsed = 0;
          applyEmoteAnimationToRig(rig, null, 0, elapsed);
        }
      } else {
        applyEmoteAnimationToRig(rig, null, 0, elapsed);
        updateCharacterBlink(player, dt);
      }
    }

    if (localVoiceSprite.visible) {
      localVoiceSprite.position.y = 2.35 + Math.sin(elapsed * 12) * 0.08;
    }

    if (!isPaused) {
      camera.getWorldDirection(forwardVec);
      forwardVec.y = 0;
      if (forwardVec.lengthSq() < 1e-6) forwardVec.set(0, 0, -1);
      forwardVec.normalize();
      rightVec.crossVectors(forwardVec, camera.up).normalize();

      const inF = (keys.forward ? 1 : 0) - (keys.backward ? 1 : 0) + joyState.y;
      const inR = (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + joyState.x;
      const move = new THREE.Vector3();
      if (Math.abs(inF) > 0.08) move.addScaledVector(forwardVec, inF);
      if (Math.abs(inR) > 0.08) move.addScaledVector(rightVec, inR);

      if (move.lengthSq() > 0.005) {
        const speed = (isDashing ? 26 : 11.5) * dt;
        move.normalize().multiplyScalar(speed);
        let nx = player.position.x + move.x;
        let nz = player.position.z + move.z;

        const rDist = Math.hypot(nx, nz);
        if (rDist > limitR) {
          nx = (nx / rDist) * limitR;
          nz = (nz / rDist) * limitR;
        }

        const currentGroundY = player.position.y - 1.15;
        const targetGroundY = getStreetFloorY(nx, nz, currentGroundY);
        const ny = targetGroundY + 1.15;

        camera.position.x += nx - player.position.x;
        camera.position.y += ny - player.position.y;
        camera.position.z += nz - player.position.z;

        player.position.set(nx, ny, nz);
        player.rotation.y = Math.atan2(move.x, move.z);
      }

      // Actualizar proyectiles explosivos
      for (let i = rockets.length - 1; i >= 0; i--) {
        const rk = rockets[i];
        rk.life -= dt;
        rk.mesh.position.addScaledVector(rk.vel, dt);
        const groundAtRocket = getStreetFloorY(rk.mesh.position.x, rk.mesh.position.z, 0);

        let hitRemote = false;
        remotePlayers.forEach((rp) => {
          if (!rp.eliminated && rp.role === 'hider' && rp.mesh.position.distanceTo(rk.mesh.position) < 3.6) {
            hitRemote = true;
            rp.eliminated = true;
            rp.mesh.visible = false;
            appendChat('Explosión', `&#128165; ¡<strong>${rp.username}</strong> fue eliminado por el Buscador!`, true, true);
          }
        });

        if (hitRemote || rk.life <= 0 || rk.mesh.position.y <= groundAtRocket + 0.25) {
          spawnExplosionEffect(rk.mesh.position);
          scene.remove(rk.mesh);
          rockets.splice(i, 1);
        }
      }

      // Actualizar ondas de explosión
      for (let i = explosions.length - 1; i >= 0; i--) {
        const ex = explosions[i];
        ex.age += dt;
        const t = ex.age / ex.maxAge;
        ex.mesh.scale.setScalar(1 + t * 8.5);
        ex.mesh.material.opacity = Math.max(0, 0.85 * (1 - t));
        if (ex.age >= ex.maxAge) {
          scene.remove(ex.mesh);
          ex.mesh.geometry.dispose();
          ex.mesh.material.dispose();
          explosions.splice(i, 1);
        }
      }

      remotePlayers.forEach((rp) => {
        rp.mesh.position.lerp(rp.targetPos, 0.22);
        rp.mesh.rotation.y = rp.targetRotY;
        if (rp.speakingTimer > 0) {
          rp.speakingTimer -= dt;
          if (rp.speakingTimer <= 0 && rp.voiceSprite) rp.voiceSprite.visible = false;
        }
        if (rp.noisyTimer > 0) {
          rp.noisyTimer = Math.max(0, rp.noisyTimer - dt);
          if (rp.silhouetteMesh) {
            const showSil = rp.noisyTimer > 0 && rp.role === 'hider' && isSearchPhase && !rp.eliminated;
            rp.silhouetteMesh.visible = showSil;
            if (showSil) {
              rp.silhouetteMesh.scale.setScalar(1.18 + Math.sin(elapsed * 16) * 0.14);
            }
          }
        } else if (rp.silhouetteMesh) {
          rp.silhouetteMesh.visible = false;
        }
        const rRig = rp.mesh.userData?.rig;
        if (rRig && !rp.eliminated) {
          if (rp.activeEmote) {
            rp.emoteElapsed += dt;
            applyEmoteAnimationToRig(rRig, rp.activeEmote, Math.min(1, rp.emoteElapsed / EMOTE_DURATION), elapsed);
            if (rp.emoteElapsed >= EMOTE_DURATION) {
              rp.activeEmote = null;
              rp.emoteElapsed = 0;
              applyEmoteAnimationToRig(rRig, null, 0, elapsed);
            }
          } else {
            applyEmoteAnimationToRig(rRig, null, 0, elapsed);
            updateCharacterBlink(rp.mesh, dt);
          }
        }
      });

      controls.target.set(player.position.x, player.position.y + 0.5, player.position.z);
    }

    controls.update();
    renderer.render(scene, camera);
  }

  animate();
  return cleanup;
}

window.startVillageWorld = startVillageWorld;