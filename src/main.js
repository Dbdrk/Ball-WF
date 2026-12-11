import './style.css';
import './main2.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AeroMultiplayerManager } from './multiplayer.js';

// ==========================================
// MOTOR DE AUDIO PROCEDURAL FRUTIGER AERO (WEB AUDIO API)
// ==========================================
class AeroAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.musicTimer = null;
    this.musicStep = 0;
    this.currentTrack = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.ensureContext();
    this.muted = !this.muted;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  playTone(freq, type = 'sine', duration = 0.25, gainVal = 0.25, delay = 0, slideTo = null) {
    if (this.muted) return;
    this.ensureContext();
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNoise(duration = 0.35, gainVal = 0.3, filterFreq = 800, filterType = 'lowpass') {
    if (this.muted) return;
    this.ensureContext();
    const now = this.ctx.currentTime;
    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
  }

  playBubbleDrop() {
    const base = 520 + Math.random() * 280;
    this.playTone(base, 'sine', 0.14, 0.18, 0, base * 1.65);
  }

  playDash() {
    this.playTone(320, 'sine', 0.24, 0.28, 0, 960);
    this.playTone(640, 'triangle', 0.2, 0.16, 0.03, 1280);
    this.playNoise(0.18, 0.14, 2400, 'bandpass');
  }

  playEmote(type) {
    if (type === 'wave') {
      this.playTone(587.33, 'sine', 0.15, 0.22, 0);
      this.playTone(783.99, 'sine', 0.22, 0.24, 0.11);
      this.playTone(1046.5, 'triangle', 0.25, 0.18, 0.22);
    } else if (type === 'confused') {
      this.playTone(440, 'triangle', 0.18, 0.2, 0, 560);
      this.playTone(392, 'sine', 0.24, 0.2, 0.18, 620);
    } else if (type === 'laugh') {
      [0, 0.11, 0.22, 0.33].forEach((d, idx) => {
        this.playTone(660 + idx * 75, 'sine', 0.1, 0.22, d, 880 + idx * 60);
      });
    } else if (type === 'love') {
      this.playTone(523.25, 'sine', 0.22, 0.22, 0, 659.25);
      this.playTone(659.25, 'sine', 0.24, 0.22, 0.14, 783.99);
      this.playTone(1046.5, 'triangle', 0.34, 0.18, 0.28, 1174.66);
    } else if (type === 'vomit') {
      this.playTone(230, 'sawtooth', 0.35, 0.16, 0, 125);
      this.playNoise(0.55, 0.26, 950, 'bandpass');
      this.playTone(145, 'sawtooth', 0.45, 0.18, 0.55, 72);
    } else if (type === 'disgust') {
      this.playTone(260, 'sawtooth', 0.22, 0.14, 0, 140);
      this.playTone(190, 'triangle', 0.35, 0.18, 0.16, 110);
    } else if (type === 'dizzy') {
      [0, 0.14, 0.28, 0.42, 0.56].forEach((d, idx) => {
        const notes = [784, 659, 698, 587, 523];
        this.playTone(notes[idx], 'sine', 0.16, 0.2, d, notes[idx] * 0.92);
      });
    }
  }

  playOrbCollect() {
    this.playTone(659.25, 'sine', 0.16, 0.24, 0);
    this.playTone(987.77, 'sine', 0.24, 0.24, 0.08);
    this.playTone(1318.5, 'triangle', 0.3, 0.2, 0.16);
  }

  playFlagCapture() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.playTone(n, 'triangle', 0.25, 0.24, i * 0.09));
  }

  playBazookaLaunch() {
    this.playNoise(0.32, 0.28, 1200, 'lowpass');
    this.playTone(180, 'sawtooth', 0.28, 0.22, 0, 65);
  }

  playExplosion() {
    this.playNoise(0.65, 0.48, 650, 'lowpass');
    this.playTone(110, 'sawtooth', 0.5, 0.32, 0, 32);
    this.playTone(75, 'sine', 0.6, 0.36, 0.02, 28);
  }

  playChatPop() {
    this.playTone(740, 'sine', 0.09, 0.14, 0, 980);
  }

  playUiClick() {
    this.playTone(880, 'sine', 0.07, 0.12, 0, 1120);
  }

  startMusic(mode) {
    this.stopMusic();
    this.currentTrack = mode;
    this.musicStep = 0;

    if (mode === 'coleccion' || mode === 'velocidad') {
      const bassNotes = [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83];
      const leadNotes = [440, 523.25, 659.25, 587.33, 659.25, 783.99, 659.25, 523.25];
      this.musicTimer = setInterval(() => {
        if (this.muted || !this.ctx) return;
        const step = this.musicStep % 8;
        this.playTone(bassNotes[step], 'sawtooth', 0.18, 0.11);
        if (step % 2 === 0) {
          this.playTone(leadNotes[step], 'triangle', 0.22, 0.1);
        }
        if (step === 2 || step === 6) {
          this.playNoise(0.08, 0.08, 2800, 'highpass');
        }
        this.musicStep++;
      }, 240);
    } else {
      const chords = [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0]
      ];
      this.musicTimer = setInterval(() => {
        if (this.muted || !this.ctx) return;
        const chord = chords[this.musicStep % chords.length];
        chord.forEach((freq, idx) => {
          this.playTone(freq, 'sine', 1.6, 0.065, idx * 0.12);
        });
        this.musicStep++;
      }, 2100);
    }
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}

const audioEngine = new AeroAudioEngine();

// ==========================================
// ESTILOS DE OJOS NEGROS PARPADEANDO
// ==========================================
const customEyeStyle = document.createElement('style');
customEyeStyle.textContent = `
  .aero-eyes-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 4px 8px;
    margin-right: 6px;
    border-radius: 10px;
    background: linear-gradient(180deg, #90e0ef 0%, #00b4d8 100%);
    border: 1.5px solid #ffffff;
    box-shadow: 0 2px 6px rgba(0, 40, 80, 0.25), inset 0 2px 4px rgba(255, 255, 255, 0.7);
    vertical-align: middle;
    flex-shrink: 0;
  }
  .aero-eyes-badge .eye-dot {
    width: 6px;
    height: 6px;
    background-color: #021d3a;
    border-radius: 50%;
    animation: globalEyeBlink 3.6s infinite ease-in-out;
  }
  .profile-avatar-box {
    width: 78px;
    height: 78px;
    margin: 0 auto 12px auto;
    border-radius: 20px;
    border: 2.5px solid #ffffff;
    box-shadow: 0 8px 20px rgba(0, 40, 80, 0.28), inset 0 4px 10px rgba(255, 255, 255, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 15px;
    position: relative;
    overflow: hidden;
  }
  .profile-avatar-box::after {
    content: '';
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 46%;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.58) 0%, rgba(255, 255, 255, 0) 100%);
    pointer-events: none;
  }
  .avatar-eye-dot {
    width: 12px;
    height: 12px;
    background-color: #021d3a;
    border-radius: 50%;
    box-shadow: 0 1px 2px rgba(255, 255, 255, 0.6);
    animation: globalEyeBlink 3.6s infinite ease-in-out;
  }
  @keyframes globalEyeBlink {
    0%, 90%, 100% { transform: scaleY(1); }
    95% { transform: scaleY(0.1); }
  }
`;
document.head.appendChild(customEyeStyle);

const EYES_ICON_HTML = `<span class="aero-eyes-badge"><span class="eye-dot"></span><span class="eye-dot"></span></span>`;

function isTouchDevice() {
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(max-width: 768px)').matches
  );
}

// ==========================================
// SISTEMA DE GUARDADO PERSISTENTE (localStorage)
// ==========================================
const STORAGE_KEY = 'frutiger_aero_profiles_v1';
const ACTIVE_USER_KEY = 'frutiger_aero_active_user_v1';

const MAP_LIMITS = {
  acuario: 135,
  cielo: 265,
  ciudad: 135,
  chrome: 95,
  ctf: 112
};

const defaultState = {
  baseColor: '#00b4d8',
  brightness: 1.0,
  darkness: 1.0,
  outfit: 'none',
  accessory: 'none',
  username: 'Explorador_Aero',
  answers: { q1: 'acuario', q2: 'relax', q3: 'no' },
  chromeTime: 'day',
  position: { x: 0, y: 1.2, z: 0 }
};

function getSavedProfiles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function savePlayerProfile(config) {
  const profiles = getSavedProfiles();
  const cleanConfig = { ...config };
  delete cleanConfig.joinRoomCode;
  profiles[config.username] = {
    ...cleanConfig,
    lastPlayed: new Date().toLocaleDateString()
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
  localStorage.setItem(ACTIVE_USER_KEY, config.username);
}

function getActiveProfile() {
  const profiles = getSavedProfiles();
  const activeName = localStorage.getItem(ACTIVE_USER_KEY);
  if (activeName && profiles[activeName]) {
    return { ...defaultState, ...profiles[activeName] };
  }
  return null;
}

let playerConfig = { ...defaultState };
let previewAnimId = null;

function ensureContainer(id, className = '') {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    if (className) el.className = className;
    document.body.appendChild(el);
  }
  return el;
}

const uiLayer = ensureContainer('ui-layer');
const gameHud = ensureContainer('game-hud');
const emoteBar = ensureContainer('emote-bar');
const chatBox = ensureContainer('aero-chat-box');
chatBox.innerHTML = `
  <span id="chat-unread-badge" class="chat-unread-badge">0</span>
  <div class="chat-header" id="chat-toggle-header">
    <span>&#128172; Chat Aero</span>
    <span id="chat-toggle-icon">&#128172;</span>
  </div>
  <div id="chat-messages"></div>
  <form id="chat-form">
    <input type="text" id="chat-input" maxlength="80" placeholder="Escribe un mensaje..." autocomplete="off" />
    <button type="submit" id="chat-send-btn">Enviar</button>
  </form>
`;

const mobileControls = ensureContainer('mobile-controls');
mobileControls.innerHTML = `
  <div id="joystick-zone">
    <div id="joystick-base">
      <div id="joystick-knob"></div>
    </div>
  </div>
  <div id="camera-touch-zone"></div>
  <div class="mobile-action-cluster">
    <button id="mobile-shatter-btn" class="action-circle-btn">CRISTAL</button>
    <button id="mobile-fire-btn" class="action-circle-btn">FUEGO</button>
    <button id="mobile-dash-btn" class="action-circle-btn">DASH</button>
  </div>
`;

// ==========================================
// TEXTURAS PROCEDURALES, BAZOOKA, SPRITE VOZ Y PERSONAJE 3D
// ==========================================
function createChromePanelTextures(isNight) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  if (isNight) {
    grad.addColorStop(0, '#1f2836');
    grad.addColorStop(0.5, '#2c384a');
    grad.addColorStop(1, '#18202c');
  } else {
    grad.addColorStop(0, '#cfd6de');
    grad.addColorStop(0.5, '#eef2f6');
    grad.addColorStop(1, '#bcc5d0');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = isNight ? '#0b0f17' : '#7b8794';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 506);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createAeroArenaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f4f9fc';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#bce0fd';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 504);

  ctx.beginPath();
  ctx.arc(256, 256, 70, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0, 180, 216, 0.25)';
  ctx.lineWidth = 6;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  return tex;
}

function createAeroBazookaMesh() {
  const bazooka = new THREE.Group();
  const tubeMat = new THREE.MeshStandardMaterial({
    color: 0xf8f9fa,
    metalness: 0.85,
    roughness: 0.14
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: 0x00f5d4,
    emissive: 0x00b4d8,
    emissiveIntensity: 0.7,
    roughness: 0.1,
    clearcoat: 1
  });

  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 1.85, 20), tubeMat);
  tube.rotation.x = Math.PI / 2;
  tube.castShadow = true;
  bazooka.add(tube);

  const frontMuzzle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 10, 24), accentMat);
  frontMuzzle.position.z = 0.92;
  bazooka.add(frontMuzzle);

  return bazooka;
}

function createVoiceIndicatorSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 256, 128);

  // Burbuja verde Frutiger Aero
  ctx.fillStyle = 'rgba(112, 224, 0, 0.92)';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(46, 26, 110, 74, 34);
  ctx.fill();
  ctx.stroke();

  // Ícono de micrófono
  ctx.fillStyle = '#032b43';
  ctx.beginPath();
  ctx.roundRect(86, 42, 30, 38, 15);
  ctx.fill();
  ctx.strokeStyle = '#032b43';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(101, 66, 22, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(101, 88);
  ctx.lineTo(101, 96);
  ctx.stroke();

  // Ondas sonoras a la derecha
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  [24, 42, 60].forEach((radius, idx) => {
    ctx.globalAlpha = 1 - idx * 0.22;
    ctx.beginPath();
    ctx.arc(166, 63, radius, -0.32 * Math.PI, 0.32 * Math.PI);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.45, 0.72, 1);
  sprite.renderOrder = 25;
  sprite.visible = false;
  return sprite;
}

function createHeartGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.12);
  shape.bezierCurveTo(0, 0.28, -0.26, 0.32, -0.26, 0.1);
  shape.bezierCurveTo(-0.26, -0.08, 0, -0.22, 0, -0.34);
  shape.bezierCurveTo(0, -0.22, 0.26, -0.08, 0.26, 0.1);
  shape.bezierCurveTo(0.26, 0.32, 0, 0.28, 0, 0.12);

  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 3
  });
}

function buildCharacterMesh(config) {
  const root = new THREE.Group();
  const visualGroup = new THREE.Group();
  root.add(visualGroup);

  const baseColorHex = config.baseColor || '#00b4d8';
  const colorObj = new THREE.Color(baseColorHex);
  colorObj.multiplyScalar((config.brightness || 1) * (config.darkness || 1));
  const baseColorCopy = colorObj.clone();
  const sickYellowColor = new THREE.Color(0xc8e600);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: colorObj,
    transmission: 0.82,
    opacity: 1,
    transparent: true,
    roughness: 0.08,
    ior: 1.35,
    thickness: 1.4,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    emissive: colorObj.clone(),
    emissiveIntensity: Math.max(0, ((config.brightness || 1) - 1) * 0.45)
  });

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 36), bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  visualGroup.add(body);

  // Banda superior que se vuelve amarilla de en medio hacia arriba al dar vómito
  const upperSickMat = new THREE.MeshPhysicalMaterial({
    color: sickYellowColor.clone(),
    transmission: 0.55,
    opacity: 0,
    transparent: true,
    roughness: 0.16,
    clearcoat: 0.9
  });
  const upperSickDome = new THREE.Mesh(
    new THREE.SphereGeometry(1.015, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.54),
    upperSickMat
  );
  upperSickDome.visible = false;
  visualGroup.add(upperSickDome);

  const innerCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 20, 20),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colorObj.clone(),
      emissiveIntensity: 0.7,
      roughness: 0.1
    })
  );
  visualGroup.add(innerCore);

  // Ojos normales
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x021d3a, roughness: 0.15 });
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 14), eyeMat);
  leftEye.position.set(-0.32, 0.18, 0.93);
  const rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 14), eyeMat);
  rightEye.position.set(0.32, 0.18, 0.93);
  visualGroup.add(leftEye, rightEye);

  // Ojos entrecerrados / cerrados para saludar, amor o vómito
  const squintGroup = new THREE.Group();
  squintGroup.visible = false;
  const squintBarGeo = new THREE.BoxGeometry(0.24, 0.055, 0.05);
  const leftSquint = new THREE.Mesh(squintBarGeo, eyeMat);
  leftSquint.position.set(-0.32, 0.18, 0.98);
  const rightSquint = new THREE.Mesh(squintBarGeo, eyeMat);
  rightSquint.position.set(0.32, 0.18, 0.98);
  squintGroup.add(leftSquint, rightSquint);
  visualGroup.add(squintGroup);

  // Corazoncitos flotantes para emote de amor
  const heartsGroup = new THREE.Group();
  heartsGroup.visible = false;
  const heartGeo = createHeartGeometry();
  const heartMat = new THREE.MeshStandardMaterial({
    color: 0xff2a85,
    emissive: 0xff006e,
    emissiveIntensity: 0.65,
    roughness: 0.2
  });
  const hearts = [];
  const heartOffsets = [
    { x: -0.45, y: 1.35, z: 0.25, scale: 0.85, phase: 0 },
    { x: 0.45, y: 1.5, z: 0.2, scale: 0.75, phase: 1.9 },
    { x: 0.0, y: 1.72, z: 0.35, scale: 1.05, phase: 3.7 }
  ];
  heartOffsets.forEach((ho) => {
    const hMesh = new THREE.Mesh(heartGeo, heartMat);
    hMesh.position.set(ho.x, ho.y, ho.z);
    hMesh.scale.setScalar(ho.scale);
    heartsGroup.add(hMesh);
    hearts.push({ mesh: hMesh, ...ho });
  });
  visualGroup.add(heartsGroup);

  // Partículas/chorro de vómito verde
  const vomitGroup = new THREE.Group();
  vomitGroup.visible = false;
  const vomitMat = new THREE.MeshStandardMaterial({
    color: 0x70e000,
    emissive: 0x38b000,
    emissiveIntensity: 0.55,
    roughness: 0.25
  });
  const vomitDrops = [];
  for (let i = 0; i < 14; i++) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.11 + (i % 3) * 0.03, 10, 10), vomitMat);
    vomitGroup.add(drop);
    vomitDrops.push({
      mesh: drop,
      seed: i * 0.73,
      spreadX: ((i % 5) - 2) * 0.14
    });
  }
  visualGroup.add(vomitGroup);

  const equippedBazooka = createAeroBazookaMesh();
  equippedBazooka.position.set(1.12, 0.35, 0.15);
  equippedBazooka.visible = false;
  visualGroup.add(equippedBazooka);

  const qMarkGroup = new THREE.Group();
  qMarkGroup.visible = false;
  const qMat = new THREE.MeshStandardMaterial({
    color: 0xffbe0b,
    emissive: 0xff9e00,
    emissiveIntensity: 0.65,
    roughness: 0.15
  });
  const qHook = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.055, 10, 20, Math.PI * 1.35), qMat);
  qHook.position.y = 1.72;
  const qDot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), qMat);
  qDot.position.y = 1.32;
  qMarkGroup.add(qHook, qDot);
  visualGroup.add(qMarkGroup);

  const starsGroup = new THREE.Group();
  starsGroup.visible = false;
  starsGroup.position.y = 1.42;
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffe169,
    emissive: 0xffbe0b,
    emissiveIntensity: 0.9
  });
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), starMat);
    star.position.set(Math.cos(ang) * 0.72, 0, Math.sin(ang) * 0.72);
    starsGroup.add(star);
  }
  visualGroup.add(starsGroup);

  if (config.outfit === 'ring') {
    const ringMat = new THREE.MeshPhysicalMaterial({
      color: 0x90e0ef,
      roughness: 0.1,
      metalness: 0.2,
      clearcoat: 1
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.28, 0.1, 12, 36), ringMat);
    ring.rotation.x = Math.PI / 2.3;
    ring.castShadow = true;
    visualGroup.add(ring);
  } else if (config.outfit === 'scarf') {
    const scarfMat = new THREE.MeshStandardMaterial({ color: 0x70e000, roughness: 0.3 });
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.16, 12, 28), scarfMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.45;
    collar.castShadow = true;
    visualGroup.add(collar);
  } else if (config.outfit === 'core') {
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.6,
      roughness: 0.15
    });
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(1.03, 1.03, 0.24, 24), armorMat);
    belt.position.y = -0.15;
    belt.castShadow = true;
    visualGroup.add(belt);
  }

  if (config.accessory === 'halo') {
    const haloMat = new THREE.MeshStandardMaterial({
      color: 0xfff3b0,
      emissive: 0xffd166,
      emissiveIntensity: 0.8
    });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 12, 28), haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 1.32;
    visualGroup.add(halo);
  } else if (config.accessory === 'visor') {
    const visorMat = new THREE.MeshPhysicalMaterial({
      color: 0x00f5d4,
      transmission: 0.7,
      roughness: 0.05,
      clearcoat: 1
    });
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(1.04, 1.04, 0.32, 24, 1, true, -Math.PI / 3, (2 * Math.PI) / 3),
      visorMat
    );
    visor.position.y = 0.18;
    visualGroup.add(visor);
  } else if (config.accessory === 'crown') {
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0xffbe0b,
      metalness: 0.8,
      roughness: 0.15
    });
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.45, 6), crownMat);
    crown.position.y = 1.2;
    crown.castShadow = true;
    visualGroup.add(crown);
  }

  root.userData.rig = {
    visualGroup,
    body,
    bodyMat,
    baseColorCopy,
    sickYellowColor,
    upperSickDome,
    upperSickMat,
    innerCore,
    leftEye,
    rightEye,
    squintGroup,
    leftSquint,
    rightSquint,
    heartsGroup,
    hearts,
    vomitGroup,
    vomitDrops,
    equippedBazooka,
    qMarkGroup,
    starsGroup,
    blinkTimer: 1.0,
    blinkProgress: 0,
    isBlinking: false
  };

  return root;
}

function updateCharacterBlink(characterMesh, dt) {
  const rig = characterMesh?.userData?.rig;
  if (!rig || !rig.leftEye.visible) return;

  if (!rig.isBlinking) {
    rig.blinkTimer -= dt;
    if (rig.blinkTimer <= 0) {
      rig.isBlinking = true;
      rig.blinkProgress = 0;
    }
  } else {
    rig.blinkProgress += dt * 6.5;
    const eyeScaleY = Math.max(0.08, Math.abs(Math.cos(rig.blinkProgress * Math.PI)));
    rig.leftEye.scale.set(1 + (1 - eyeScaleY) * 0.2, eyeScaleY, 1);
    rig.rightEye.scale.set(1 + (1 - eyeScaleY) * 0.2, eyeScaleY, 1);

    if (rig.blinkProgress >= 1) {
      rig.isBlinking = false;
      rig.leftEye.scale.set(1, 1, 1);
      rig.rightEye.scale.set(1, 1, 1);
      rig.blinkTimer = 2.0 + Math.random() * 1.8;
    }
  }
}

function applyEmoteAnimationToRig(rig, emoteId, progressRatio, elapsed) {
  if (!rig) return;

  // Reset limpio al inicio de cada frame
  rig.leftEye.visible = true;
  rig.rightEye.visible = true;
  rig.squintGroup.visible = false;
  rig.heartsGroup.visible = false;
  rig.vomitGroup.visible = false;
  rig.qMarkGroup.visible = false;
  rig.starsGroup.visible = false;
  rig.upperSickDome.visible = false;
  rig.upperSickMat.opacity = 0;
  rig.bodyMat.color.copy(rig.baseColorCopy);
  rig.visualGroup.rotation.set(0, 0, 0);
  rig.visualGroup.position.set(0, 0, 0);

  if (!emoteId) return;

  if (emoteId === 'wave') {
    // Ojos entrecerrados alegres + saludo
    rig.leftEye.visible = false;
    rig.rightEye.visible = false;
    rig.squintGroup.visible = true;
    rig.leftSquint.rotation.z = 0.28;
    rig.rightSquint.rotation.z = -0.28;
    rig.leftSquint.scale.set(1.1, 0.85, 1);
    rig.rightSquint.scale.set(1.1, 0.85, 1);
    rig.visualGroup.rotation.z = Math.sin(elapsed * 12) * 0.2;
    rig.visualGroup.position.y = Math.abs(Math.sin(elapsed * 8)) * 0.14;
  } else if (emoteId === 'confused') {
    rig.qMarkGroup.visible = true;
    rig.qMarkGroup.position.y = Math.sin(elapsed * 6) * 0.12;
    rig.visualGroup.rotation.z = Math.sin(elapsed * 5) * 0.12;
  } else if (emoteId === 'laugh') {
    rig.leftEye.visible = false;
    rig.rightEye.visible = false;
    rig.squintGroup.visible = true;
    rig.leftSquint.rotation.z = 0.22;
    rig.rightSquint.rotation.z = -0.22;
    rig.visualGroup.position.y = Math.abs(Math.sin(elapsed * 16)) * 0.26;
  } else if (emoteId === 'dizzy') {
    rig.starsGroup.visible = true;
    rig.starsGroup.rotation.y += 0.08;
    rig.visualGroup.rotation.z = Math.sin(elapsed * 14) * 0.22;
  } else if (emoteId === 'love') {
    // Ojos entrecerrados tiernos + 3 corazoncitos subiendo
    rig.leftEye.visible = false;
    rig.rightEye.visible = false;
    rig.squintGroup.visible = true;
    rig.leftSquint.rotation.z = 0.34;
    rig.rightSquint.rotation.z = -0.34;
    rig.leftSquint.scale.set(1.15, 0.8, 1);
    rig.rightSquint.scale.set(1.15, 0.8, 1);

    rig.heartsGroup.visible = true;
    rig.hearts.forEach((h) => {
      const cycle = (elapsed * 0.9 + h.phase) % 1;
      h.mesh.position.y = 1.15 + cycle * 0.95;
      h.mesh.position.x = h.x + Math.sin(elapsed * 3.5 + h.phase) * 0.14;
      const pulse = Math.sin(cycle * Math.PI) * h.scale;
      h.mesh.scale.setScalar(Math.max(0.05, pulse));
      h.mesh.rotation.y = Math.sin(elapsed * 2.5 + h.phase) * 0.35;
    });
  } else if (emoteId === 'vomit') {
    // Fase 1 (0 -> 0.55): se pone amarillo de la parte de enmedio hacia arriba
    // Fase 2 (0.55 -> 1): cierra los ojos y vomita hacia adelante
    const yellowProgress = Math.min(1, progressRatio / 0.55);
    rig.upperSickDome.visible = true;
    rig.upperSickMat.opacity = yellowProgress * 0.88;
    const domeScaleY = 0.45 + yellowProgress * 0.57;
    rig.upperSickDome.scale.set(1.01, domeScaleY, 1.01);
    rig.upperSickDome.position.y = (1 - domeScaleY) * 0.48;

    if (progressRatio >= 0.52) {
      // Cierra los ojos por completo al vomitar
      rig.leftEye.visible = false;
      rig.rightEye.visible = false;
      rig.squintGroup.visible = true;
      rig.leftSquint.rotation.z = 0;
      rig.rightSquint.rotation.z = 0;
      rig.leftSquint.scale.set(1.2, 0.45, 1);
      rig.rightSquint.scale.set(1.2, 0.45, 1);

      rig.visualGroup.rotation.x = 0.24;
      rig.vomitGroup.visible = true;
      const vomitPhase = (progressRatio - 0.52) / 0.48;

      rig.vomitDrops.forEach((d, idx) => {
        const t = (vomitPhase * 1.6 + idx * 0.08) % 1;
        d.mesh.position.set(
          d.spreadX + Math.sin(elapsed * 22 + d.seed) * 0.08,
          -0.05 - t * t * 0.85,
          0.95 + t * 1.55
        );
        const s = Math.sin(t * Math.PI) * (0.7 + (idx % 3) * 0.25);
        d.mesh.scale.setScalar(Math.max(0.05, s));
      });
    } else {
      rig.visualGroup.rotation.x = Math.sin(elapsed * 18) * 0.08 * yellowProgress;
    }
  }
}

function createNameTagSprite(username) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const grad = ctx.createLinearGradient(0, 18, 0, 110);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(1, 'rgba(144, 224, 239, 0.85)');
  ctx.fillStyle = grad;

  const x = 36;
  const y = 22;
  const w = canvas.width - 72;
  const h = canvas.height - 44;
  const r = 34;

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = 5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#023e8a';
  ctx.font = 'bold 42px "Segoe UI", Tahoma, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(username || 'Explorador').slice(0, 18), canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.2, 0.55, 1);
  sprite.renderOrder = 20;
  return sprite;
}

// ==========================================
// ELEMENTOS 3D DE BIOMAS Y TERRENO
// ==========================================
function createDetailedFish(primaryColor = 0xff7b00, stripeColor = 0xffffff) {
  const fish = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 16, 16),
    new THREE.MeshPhysicalMaterial({ color: primaryColor, roughness: 0.12, clearcoat: 1.0 })
  );
  body.scale.set(0.7, 0.9, 1.8);
  fish.add(body);

  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.55, 4),
    new THREE.MeshPhysicalMaterial({ color: stripeColor, roughness: 0.15, side: THREE.DoubleSide })
  );
  tail.rotation.x = -Math.PI / 2;
  tail.position.z = -0.68;
  fish.add(tail);

  fish.userData.tail = tail;
  return fish;
}

function createLoraxCityTree(canopyColor = 0x70e000, accentColor = 0x00f5d4) {
  const tree = new THREE.Group();
  const planter = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.25, 0.35, 20),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15 })
  );
  planter.position.y = 0.17;
  tree.add(planter);

  const glowRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.12, 0.04, 8, 24),
    new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.7 })
  );
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.y = 0.35;
  tree.add(glowRing);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.26, 3.8, 12),
    new THREE.MeshStandardMaterial({ color: 0xf8f9fa, roughness: 0.18 })
  );
  trunk.position.y = 2.0;
  trunk.castShadow = true;
  tree.add(trunk);

  const leafMat = new THREE.MeshPhysicalMaterial({ color: canopyColor, roughness: 0.12, clearcoat: 1.0 });
  const tier1 = new THREE.Mesh(new THREE.ConeGeometry(1.55, 2.2, 18), leafMat);
  tier1.position.y = 4.2;
  tier1.castShadow = true;

  const tier2 = new THREE.Mesh(new THREE.ConeGeometry(1.15, 1.9, 18), leafMat);
  tier2.position.y = 5.3;
  tier2.castShadow = true;

  tree.add(tier1, tier2);
  return tree;
}

function getRiverDistance(mapType, x, z) {
  if (mapType === 'cielo') {
    const riverCenterX = Math.sin(z * 0.018) * 48 + 26;
    return Math.abs(x - riverCenterX);
  }
  if (mapType === 'acuario') {
    const riverCenterZ = Math.cos(x * 0.025) * 28 - 22;
    return Math.abs(z - riverCenterZ);
  }
  const riverCenterX = Math.sin(z * 0.02) * 18 + 34;
  return Math.abs(x - riverCenterX);
}

function getTerrainHeight(mapType, x, z) {
  if (mapType === 'chrome') return 0;

  if (mapType === 'ctf') {
    const dGreen = Math.hypot(x - -55, z - -45);
    const dBlue = Math.hypot(x - 58, z - -42);
    const dRed = Math.hypot(x - 0, z - 68);
    if (dGreen < 11 || dBlue < 11 || dRed < 11) return 0.65;
    return 0;
  }

  const distFromCenter = Math.hypot(x, z);
  const flatFactor = Math.min(1, Math.max(0, (distFromCenter - 12) / 25));
  const riverDist = getRiverDistance(mapType, x, z);

  if (mapType === 'cielo') {
    const plains =
      (Math.sin(x * 0.018) * Math.cos(z * 0.018) * 7.5 +
        Math.sin(x * 0.009 + z * 0.011) * 9.0) *
      flatFactor;
    const riverWidth = 14;
    if (riverDist < riverWidth) {
      const riverFactor = Math.cos((riverDist / riverWidth) * (Math.PI / 2));
      return plains * (1 - riverFactor * 0.85) - riverFactor * 2.2;
    }
    return plains;
  }

  if (mapType === 'acuario') {
    const dunes = Math.sin(x * 0.06) * Math.cos(z * 0.06) * 2.2 * flatFactor;
    const riverWidth = 11;
    if (riverDist < riverWidth) {
      const riverFactor = Math.cos((riverDist / riverWidth) * (Math.PI / 2));
      return dunes - riverFactor * 1.8;
    }
    return dunes;
  }

  let baseH = 0;
  if (distFromCenter > 28 && distFromCenter < 55) baseH = 1.2;
  else if (distFromCenter >= 55 && distFromCenter < 95) baseH = 2.4;

  const riverWidth = 9;
  if (riverDist < riverWidth) {
    const riverFactor = Math.cos((riverDist / riverWidth) * (Math.PI / 2));
    return baseH - riverFactor * 1.6;
  }
  return baseH;
}

function buildRiverMesh(scene, mapType, length, width, waterLevelY, colorHex) {
  const riverGeo = new THREE.PlaneGeometry(width, length, 8, 48);
  riverGeo.rotateX(-Math.PI / 2);
  const pos = riverGeo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);

    if (mapType === 'cielo') {
      const centerX = Math.sin(lz * 0.018) * 48 + 26;
      pos.setX(i, lx + centerX);
      pos.setY(i, waterLevelY);
    } else if (mapType === 'acuario') {
      const wx = lz;
      const centerZ = Math.cos(wx * 0.025) * 28 - 22;
      pos.setX(i, wx);
      pos.setZ(i, lx + centerZ);
      pos.setY(i, waterLevelY);
    } else {
      const centerX = Math.sin(lz * 0.02) * 18 + 34;
      pos.setX(i, lx + centerX);
      pos.setY(i, waterLevelY);
    }
  }
  riverGeo.computeVertexNormals();

  const riverMesh = new THREE.Mesh(
    riverGeo,
    new THREE.MeshPhysicalMaterial({
      color: colorHex,
      transmission: 0.85,
      transparent: true,
      opacity: 0.88,
      roughness: 0.05,
      ior: 1.33,
      clearcoat: 1.0
    })
  );
  riverMesh.receiveShadow = true;
  scene.add(riverMesh);
}

function buildGiantMountains(scene, colliders, baseColorHex, peakColorHex, radius = 148) {
  const mountainCount = 24;
  const baseMat = new THREE.MeshStandardMaterial({ color: baseColorHex, roughness: 0.45 });
  const peakMat = new THREE.MeshPhysicalMaterial({ color: peakColorHex, roughness: 0.15, clearcoat: 0.8 });

  for (let i = 0; i < mountainCount; i++) {
    const angle = (i / mountainCount) * Math.PI * 2;
    const dist = radius + (i % 2 === 0 ? 4 : -4);
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;

    const mtnRadius = 26 + (i % 4) * 7;
    const mtnHeight = 45 + (i % 5) * 11;

    const mtnGroup = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(mtnRadius, mtnHeight, 10), baseMat);
    body.position.y = mtnHeight / 2 - 2;
    body.castShadow = true;
    mtnGroup.add(body);

    const capHeight = mtnHeight * 0.34;
    const capRadius = mtnRadius * 0.34;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(capRadius, capHeight, 10), peakMat);
    cap.position.y = mtnHeight - capHeight / 2 - 1.9;
    mtnGroup.add(cap);

    mtnGroup.position.set(x, 0, z);
    mtnGroup.rotation.y = i * 0.7;
    scene.add(mtnGroup);
    colliders.push({ x, z, radius: mtnRadius * 0.92 });
  }
}

function buildWorldByMode(scene, config) {
  const gameMode = config.answers?.q2 || 'relax';
  const selectedBiome = config.answers?.q1 || 'acuario';
  const isNight = config.chromeTime === 'night';

  const worldData = {
    mode: gameMode,
    mapKey: gameMode === 'coleccion' ? 'chrome' : gameMode === 'velocidad' ? 'ctf' : selectedBiome,
    bubbles: [],
    fishes: [],
    clouds: [],
    colliders: [],
    orbs: [],
    flags: [],
    rockets: []
  };

  if (gameMode === 'coleccion') {
    scene.background = new THREE.Color(isNight ? 0x060911 : 0xb8c4d0);
    scene.fog = new THREE.FogExp2(isNight ? 0x090e1a : 0xcbd5e1, 0.012);

    const metalTex = createChromePanelTextures(isNight);
    const floorTex = metalTex.clone();
    floorTex.needsUpdate = true;
    floorTex.repeat.set(24, 24);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(210, 210),
      new THREE.MeshStandardMaterial({ map: floorTex, metalness: 0.9, roughness: 0.16 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const orbGeo = new THREE.OctahedronGeometry(0.62, 2);
    const orbMat = new THREE.MeshPhysicalMaterial({
      color: isNight ? 0x00f5d4 : 0xffbe0b,
      emissive: isNight ? 0x00b4d8 : 0xff9e00,
      emissiveIntensity: 1.1,
      roughness: 0.05,
      clearcoat: 1
    });

    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const rad = 14 + (i % 4) * 14;
      const ox = Math.cos(ang) * rad;
      const oz = Math.sin(ang) * rad;
      const oy = 1.4 + (i % 3) * 1.2;

      const orbGroup = new THREE.Group();
      const core = new THREE.Mesh(orbGeo, orbMat);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.05, 8, 20),
        new THREE.MeshBasicMaterial({ color: isNight ? 0x90e0ef : 0xffffff })
      );
      orbGroup.add(core, halo);
      orbGroup.position.set(ox, oy, oz);
      scene.add(orbGroup);
      worldData.orbs.push({ mesh: orbGroup, halo, collected: false, baseY: oy });
    }

    return worldData;
  }

  if (gameMode === 'velocidad') {
    scene.background = new THREE.Color(0x0077b6);
    scene.fog = new THREE.FogExp2(0xade8f4, 0.0065);

    const arenaTex = createAeroArenaTexture();
    const arenaFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(114, 116, 1.5, 48),
      new THREE.MeshStandardMaterial({ map: arenaTex, roughness: 0.18, metalness: 0.08 })
    );
    arenaFloor.position.y = -0.75;
    arenaFloor.receiveShadow = true;
    scene.add(arenaFloor);

    buildGiantMountains(scene, [], 0x0096c7, 0xffffff, 152);

    const flagConfigs = [
      { id: 'green', name: 'Bandera Verde', color: 0x38b000, x: -55, z: -45 },
      { id: 'blue', name: 'Bandera Azul', color: 0x0077b6, x: 58, z: -42 },
      { id: 'red', name: 'Bandera Roja', color: 0xe63946, x: 0, z: 68 }
    ];

    flagConfigs.forEach((fc) => {
      const baseGroup = new THREE.Group();
      baseGroup.position.set(fc.x, 0, fc.z);

      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(6.2, 7.0, 0.8, 28),
        new THREE.MeshStandardMaterial({ color: fc.color, roughness: 0.2 })
      );
      pad.position.y = 0.4;
      pad.receiveShadow = true;
      baseGroup.add(pad);

      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.2, 8.8, 12),
        new THREE.MeshStandardMaterial({ color: 0xf8f9fa, metalness: 0.88, roughness: 0.1 })
      );
      pole.position.y = 4.6;
      baseGroup.add(pole);

      const clothGeo = new THREE.PlaneGeometry(3.4, 1.9, 8, 3);
      clothGeo.translate(1.7, 0, 0);
      const cloth = new THREE.Mesh(
        clothGeo,
        new THREE.MeshStandardMaterial({
          color: fc.color,
          emissive: fc.color,
          emissiveIntensity: 0.35,
          roughness: 0.35,
          side: THREE.DoubleSide
        })
      );
      cloth.position.set(0.15, 7.6, 0);
      baseGroup.add(cloth);

      scene.add(baseGroup);
      worldData.flags.push({ ...fc, captured: false, mesh: baseGroup, cloth });
    });

    return worldData;
  }

  const glassBubbleMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transmission: 0.9,
    transparent: true,
    roughness: 0.05,
    ior: 1.33,
    clearcoat: 1
  });

  if (selectedBiome === 'acuario') {
    scene.background = new THREE.Color(0x006494);
    scene.fog = new THREE.FogExp2(0x0077b6, 0.0085);

    const groundGeo = new THREE.PlaneGeometry(340, 340, 48, 48);
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.attributes.position;
    const colors = [];
    const cSand = new THREE.Color(0xe0fbfc);
    const cGrass = new THREE.Color(0x40916c);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, getTerrainHeight('acuario', vx, vz));
      const mix = (Math.sin(vx * 0.06) * Math.cos(vz * 0.06) + 1) * 0.5;
      const col = cSand.clone().lerp(cGrass, mix * 0.7);
      colors.push(col.r, col.g, col.b);
    }
    groundGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();

    const floor = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 }));
    floor.receiveShadow = true;
    scene.add(floor);

    buildRiverMesh(scene, 'acuario', 320, 22, -0.5, 0x00f5d4);
    buildGiantMountains(scene, worldData.colliders, 0x0096c7, 0x90e0ef, 148);

    for (let i = 0; i < 36; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 14 + Math.random() * 105;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (getRiverDistance('acuario', x, z) < 13) continue;
      const tree = createLoraxCityTree(i % 2 === 0 ? 0x00f5d4 : 0x70e000, 0x90e0ef);
      tree.position.set(x, getTerrainHeight('acuario', x, z), z);
      scene.add(tree);
      worldData.colliders.push({ x, z, radius: 1.4 });
    }

    const fishPalettes = [
      [0xff7b00, 0xffffff],
      [0xffbe0b, 0x0077b6],
      [0x00f5d4, 0xffffff],
      [0xff006e, 0xffd166]
    ];
    for (let i = 0; i < 28; i++) {
      const [c1, c2] = fishPalettes[i % fishPalettes.length];
      const fish = createDetailedFish(c1, c2);
      const orbitRadius = 12 + Math.random() * 90;
      const angle = Math.random() * Math.PI * 2;
      const height = 4 + Math.random() * 12;
      fish.position.set(Math.cos(angle) * orbitRadius, height, Math.sin(angle) * orbitRadius);
      scene.add(fish);
      worldData.fishes.push({
        mesh: fish,
        radius: orbitRadius,
        angle,
        speed: (0.14 + Math.random() * 0.14) * (i % 2 === 0 ? 1 : -1),
        baseY: height,
        phase: Math.random() * Math.PI * 2
      });
    }

    const bubbleGeo = new THREE.SphereGeometry(0.32, 12, 12);
    for (let i = 0; i < 65; i++) {
      const b = new THREE.Mesh(bubbleGeo, glassBubbleMat);
      b.position.set((Math.random() - 0.5) * 210, Math.random() * 22, (Math.random() - 0.5) * 210);
      scene.add(b);
      worldData.bubbles.push({
        mesh: b,
        speed: 0.02 + Math.random() * 0.02,
        offset: Math.random() * 6,
        maxH: 26
      });
    }
  } else if (selectedBiome === 'cielo') {
    scene.background = new THREE.Color(0x0096c7);
    scene.fog = new THREE.FogExp2(0xade8f4, 0.0042);

    const groundGeo = new THREE.PlaneGeometry(600, 600, 48, 48);
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.attributes.position;
    const colors = [];
    const cBrightGreen = new THREE.Color(0x80ed99);
    const cDeepGreen = new THREE.Color(0x38a3a5);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const vy = getTerrainHeight('cielo', vx, vz);
      pos.setY(i, vy);
      const t = Math.min(1, Math.max(0, (vy + 4) / 16));
      const col = cDeepGreen.clone().lerp(cBrightGreen, t);
      colors.push(col.r, col.g, col.b);
    }
    groundGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();

    const terrain = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }));
    terrain.receiveShadow = true;
    scene.add(terrain);

    buildRiverMesh(scene, 'cielo', 580, 28, -0.65, 0x00b4d8);

    for (let i = 0; i < 55; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 16 + Math.random() * 210;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (getRiverDistance('cielo', x, z) < 16) continue;
      const tree = createLoraxCityTree(i % 3 === 0 ? 0x9ef01a : 0x70e000, 0x00b4d8);
      tree.position.set(x, getTerrainHeight('cielo', x, z), z);
      scene.add(tree);
      worldData.colliders.push({ x, z, radius: 1.4 });
    }

    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
    for (let i = 0; i < 24; i++) {
      const cloud = new THREE.Group();
      for (let j = 0; j < 4; j++) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(4.2 - j * 0.5, 12, 12), cloudMat);
        puff.position.x = (j - 1.5) * 3.1;
        cloud.add(puff);
      }
      cloud.position.set((Math.random() - 0.5) * 420, 32 + Math.random() * 14, (Math.random() - 0.5) * 420);
      scene.add(cloud);
      worldData.clouds.push(cloud);
    }
  } else {
    scene.background = new THREE.Color(0x00b4d8);
    scene.fog = new THREE.FogExp2(0xcaf0f8, 0.007);

    const groundGeo = new THREE.PlaneGeometry(340, 340, 48, 48);
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, getTerrainHeight('ciudad', pos.getX(i), pos.getZ(i)));
    }
    groundGeo.computeVertexNormals();

    const baseFloor = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({ color: 0xe0fbfc, roughness: 0.2, metalness: 0.05 })
    );
    baseFloor.receiveShadow = true;
    scene.add(baseFloor);

    buildRiverMesh(scene, 'ciudad', 300, 18, -0.35, 0x00f5d4);
    buildGiantMountains(scene, worldData.colliders, 0x48cae4, 0xffffff, 148);

    const archMat = new THREE.MeshPhysicalMaterial({
      color: 0x90e0ef,
      transmission: 0.85,
      transparent: true,
      roughness: 0.05,
      clearcoat: 1
    });

    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const ax = Math.cos(angle) * 42;
      const az = Math.sin(angle) * 42;
      if (getRiverDistance('ciudad', ax, az) < 12) continue;

      const arch = new THREE.Mesh(new THREE.TorusGeometry(9, 0.65, 12, 32, Math.PI), archMat);
      arch.position.set(ax, 1.2, az);
      arch.rotation.y = -angle + Math.PI / 2;
      arch.castShadow = true;
      scene.add(arch);

      const tx = Math.cos(angle + 0.14) * 45;
      const tz = Math.sin(angle + 0.14) * 45;
      if (getRiverDistance('ciudad', tx, tz) >= 12) {
        const tree = createLoraxCityTree(0x70e000, 0x00b4d8);
        tree.position.set(tx, getTerrainHeight('ciudad', tx, tz), tz);
        scene.add(tree);
        worldData.colliders.push({ x: tx, z: tz, radius: 1.5 });
      }
    }
  }

  const mapLimit = MAP_LIMITS[selectedBiome] || 135;
  const borderWall = new THREE.Mesh(
    new THREE.CylinderGeometry(mapLimit + 1.5, mapLimit + 1.5, 8, 48, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x90e0ef, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
  );
  borderWall.position.y = 4;
  scene.add(borderWall);

  return worldData;
}

// ==========================================
// PANTALLAS DE BIENVENIDA, CUESTIONARIO Y CREADOR
// ==========================================
let activeWorldCleanup = null;

function stopPreviewLoop() {
  if (previewAnimId) {
    cancelAnimationFrame(previewAnimId);
    previewAnimId = null;
  }
}

function showWelcomeScreen() {
  stopPreviewLoop();
  if (activeWorldCleanup) {
    activeWorldCleanup();
    activeWorldCleanup = null;
  }

  gameHud.style.display = 'none';
  emoteBar.style.display = 'none';
  chatBox.style.display = 'none';
  chatBox.classList.remove('expanded');
  mobileControls.style.display = 'none';
  uiLayer.style.display = 'flex';

  const saved = getActiveProfile();
  const profiles = getSavedProfiles();
  const profileNames = Object.keys(profiles);

  if (saved) {
    playerConfig = { ...defaultState, ...saved };
    const colorObj = new THREE.Color(playerConfig.baseColor);
    colorObj.multiplyScalar((playerConfig.brightness || 1) * (playerConfig.darkness || 1));
    const hexBg = `#${colorObj.getHexString()}`;

    uiLayer.innerHTML = `
      <div class="aero-window" style="max-width: 460px;">
        <div class="aero-titlebar">
          <span>${EYES_ICON_HTML}Frutiger Aero 3D — Perfil Guardado</span>
          <span>v1.0</span>
        </div>
        <div class="aero-content" style="text-align:center;">
          <div class="profile-avatar-box" style="background:${hexBg};">
            <span class="avatar-eye-dot"></span>
            <span class="avatar-eye-dot"></span>
          </div>
          <h2>¡Hola de nuevo, ${playerConfig.username}!</h2>
          <p>Tu personaje y configuración están guardados en este dispositivo.</p>
          <div style="display:flex; flex-direction:column; gap:10px; margin-top:16px;">
            <button id="btn-continue-saved" class="aero-btn">&#9654; Continuar con ${playerConfig.username}</button>
            <button id="btn-quick-metro" class="aero-btn secondary">&#128646; Entrar Directo a Supervivencia Metro</button>
            <button id="btn-edit-saved" class="aero-btn secondary">&#9998; Editar Personaje o Modo</button>
            <button id="btn-new-profile" class="aero-btn secondary">+ Nuevo Perfil / Cambiar Cuenta</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-continue-saved').addEventListener('click', () => {
      audioEngine.playUiClick();
      savePlayerProfile(playerConfig);
      launchSelectedWorld();
    });

    document.getElementById('btn-quick-metro').addEventListener('click', () => {
      audioEngine.playUiClick();
      playerConfig.answers = { ...(playerConfig.answers || {}), q2: 'metro' };
      savePlayerProfile(playerConfig);
      launchSelectedWorld();
    });

    document.getElementById('btn-edit-saved').addEventListener('click', () => {
      audioEngine.playUiClick();
      showCharacterCreator();
    });

    document.getElementById('btn-new-profile').addEventListener('click', () => {
      audioEngine.playUiClick();
      playerConfig = {
        ...defaultState,
        username: `Explorador_${Math.floor(100 + Math.random() * 900)}`
      };
      showQuestionnaireScreen();
    });
    return;
  }

  showQuestionnaireScreen(profileNames);
}

function showQuestionnaireScreen(existingNames = []) {
  stopPreviewLoop();
  uiLayer.style.display = 'flex';

  const q1 = playerConfig.answers?.q1 || 'acuario';
  const q2 = playerConfig.answers?.q2 || 'relax';
  const q3 = playerConfig.answers?.q3 || 'no';

  uiLayer.innerHTML = `
    <div class="aero-window" style="max-width: 560px;">
      <div class="aero-titlebar">
        <span>${EYES_ICON_HTML}Configuración de Mundo Frutiger Aero</span>
        <span>Paso 1 de 2</span>
      </div>
      <div class="aero-content">
        <h2>Elige tu Experiencia</h2>
        <p>Personaliza tu nombre, bioma y modo de juego antes de entrar.</p>

        <div class="question-card">
          <label for="input-username">Nombre de Explorador</label>
          <input id="input-username" class="aero-input" style="margin:0;" maxlength="18" value="${playerConfig.username}" />
          ${
            existingNames.length > 0
              ? `<div style="margin-top:8px; font-size:12px; color:#00509d;">Perfiles guardados: ${existingNames.join(', ')}</div>`
              : ''
          }
        </div>

        <div class="question-card">
          <label>1. ¿Qué bioma Frutiger Aero prefieres?</label>
          <div class="aero-options" id="q1-options">
            <button type="button" class="option-btn ${q1 === 'acuario' ? 'selected' : ''}" data-val="acuario">&#128032; Acuario Cristal</button>
            <button type="button" class="option-btn ${q1 === 'cielo' ? 'selected' : ''}" data-val="cielo">&#9729; Cielo &amp; Colinas</button>
            <button type="button" class="option-btn ${q1 === 'ciudad' ? 'selected' : ''}" data-val="ciudad">&#127961; Ciudad Aero</button>
          </div>
        </div>

        <div class="question-card">
          <label>2. ¿Qué modo quieres jugar?</label>
          <div class="aero-options" id="q2-options">
            <button type="button" class="option-btn ${q2 === 'relax' ? 'selected' : ''}" data-val="relax">&#127754; Exploración Relax</button>
            <button type="button" class="option-btn ${q2 === 'coleccion' ? 'selected' : ''}" data-val="coleccion">&#129680; Chrome &amp; Orbes</button>
            <button type="button" class="option-btn ${q2 === 'velocidad' ? 'selected' : ''}" data-val="velocidad">&#128681; Banderas &amp; Bazooka</button>
            <button type="button" class="option-btn ${q2 === 'metro' ? 'selected' : ''}" data-val="metro">&#128646; Supervivencia Metro (3 min)</button>
          </div>
        </div>

        <div class="question-card">
          <label>3. ¿Unirte a una sala multijugador por código? (Opcional)</label>
          <div class="aero-options" id="q3-options" style="margin-bottom:8px;">
            <button type="button" class="option-btn ${q3 === 'no' ? 'selected' : ''}" data-val="no">Crear Sala Nueva</button>
            <button type="button" class="option-btn ${q3 === 'yes' ? 'selected' : ''}" data-val="yes">Unirme por Código</button>
          </div>
          <input id="input-room-code" class="aero-input" style="margin:0; display:${q3 === 'yes' ? 'block' : 'none'}; text-transform:uppercase;" maxlength="6" placeholder="Código de sala (Ej. A7K2)" value="${playerConfig.joinRoomCode || ''}" />
        </div>

        <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:14px;">
          <button id="btn-to-creator" class="aero-btn">Siguiente: Personalizar Burbuja &#8594;</button>
        </div>
      </div>
    </div>
  `;

  playerConfig.answers = { q1, q2, q3 };

  const bindOptionGroup = (containerId, key, afterSelect) => {
    const container = document.getElementById(containerId);
    container.querySelectorAll('.option-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioEngine.playUiClick();
        container.querySelectorAll('.option-btn').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        playerConfig.answers[key] = btn.dataset.val;
        if (afterSelect) afterSelect(btn.dataset.val);
      });
    });
  };

  bindOptionGroup('q1-options', 'q1');
  bindOptionGroup('q2-options', 'q2');
  bindOptionGroup('q3-options', 'q3', (val) => {
    const roomInput = document.getElementById('input-room-code');
    if (roomInput) roomInput.style.display = val === 'yes' ? 'block' : 'none';
  });

  document.getElementById('btn-to-creator').addEventListener('click', () => {
    audioEngine.playUiClick();
    const nameVal = document.getElementById('input-username').value.trim();
    playerConfig.username = nameVal || 'Explorador_Aero';
    const roomVal = document.getElementById('input-room-code')?.value.trim().toUpperCase() || '';
    playerConfig.joinRoomCode = playerConfig.answers.q3 === 'yes' ? roomVal : '';
    showCharacterCreator();
  });
}

function showCharacterCreator() {
  stopPreviewLoop();
  uiLayer.style.display = 'flex';

  const palette = ['#00b4d8', '#00f5d4', '#70e000', '#ffbe0b', '#ff006e', '#9d4edd', '#3a86ff', '#fb5607', '#ffffff', '#48cae4'];
  const outfits = [
    { id: 'none', label: 'Sin aro' },
    { id: 'ring', label: 'Aro Cristal' },
    { id: 'scarf', label: 'Collar Lima' },
    { id: 'core', label: 'Cinturón Aero' }
  ];
  const accessories = [
    { id: 'none', label: 'Sin accesorio' },
    { id: 'halo', label: 'Halo Solar' },
    { id: 'visor', label: 'Visor Cian' },
    { id: 'crown', label: 'Corona Dorada' }
  ];

  uiLayer.innerHTML = `
    <div class="aero-window" style="max-width: 720px;">
      <div class="aero-titlebar">
        <span>${EYES_ICON_HTML}Creador de Burbuja — ${playerConfig.username}</span>
        <span>Paso 2 de 2</span>
      </div>
      <div class="aero-content">
        <div class="creator-layout">
          <div class="preview-panel">
            <div id="preview-canvas-box"></div>
            <div class="slider-box">
              <div class="slider-row">
                <label><span>Brillo</span><span id="val-bright">${playerConfig.brightness.toFixed(2)}</span></label>
                <input id="slider-bright" type="range" min="0.65" max="1.45" step="0.05" value="${playerConfig.brightness}" />
              </div>
              <div class="slider-row">
                <label><span>Contraste / Profundidad</span><span id="val-dark">${playerConfig.darkness.toFixed(2)}</span></label>
                <input id="slider-dark" type="range" min="0.65" max="1.25" step="0.05" value="${playerConfig.darkness}" />
              </div>
            </div>
          </div>

          <div class="customizer-panel">
            <div class="tabs-bar">
              <button type="button" class="tab-btn active" data-tab="color">Color</button>
              <button type="button" class="tab-btn" data-tab="outfit">Estilo</button>
              <button type="button" class="tab-btn" data-tab="acc">Accesorio</button>
            </div>
            <div id="tab-content-area"></div>
          </div>
        </div>

        <div class="creator-footer">
          <button id="btn-back-q" class="aero-btn secondary">&#8592; Atrás</button>
          <button id="btn-start-world" class="aero-btn">&#10024; Entrar al Mundo</button>
        </div>
      </div>
    </div>
  `;

  const box = document.getElementById('preview-canvas-box');
  const pScene = new THREE.Scene();
  const pCamera = new THREE.PerspectiveCamera(45, Math.max(1, box.clientWidth) / Math.max(1, box.clientHeight), 0.1, 50);
  pCamera.position.set(0, 0.4, 4.2);

  const pRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  pRenderer.setSize(Math.max(1, box.clientWidth), Math.max(1, box.clientHeight));
  pRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const pmrem = new THREE.PMREMGenerator(pRenderer);
  pScene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pScene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
  dirLight.position.set(3, 5, 4);
  pScene.add(dirLight);
  box.appendChild(pRenderer.domElement);

  let previewChar = null;
  function rebuildPreviewChar() {
    if (previewChar) pScene.remove(previewChar);
    previewChar = buildCharacterMesh(playerConfig);
    pScene.add(previewChar);
  }
  rebuildPreviewChar();

  const pTimer = new THREE.Timer();
  function animatePreview() {
    previewAnimId = requestAnimationFrame(animatePreview);
    pTimer.update();
    const dt = Math.min(pTimer.getDelta(), 0.05);
    if (previewChar) {
      previewChar.rotation.y += dt * 0.85;
      updateCharacterBlink(previewChar, dt);
    }
    pRenderer.render(pScene, pCamera);
  }
  animatePreview();

  const tabArea = document.getElementById('tab-content-area');
  function renderTab(tabName) {
    if (tabName === 'color') {
      tabArea.innerHTML = `
        <div style="font-size:13px; font-weight:700; color:#023e8a;">Selecciona el tono de tu burbuja:</div>
        <div class="palette-grid">
          ${palette
            .map(
              (hex) =>
                `<button type="button" class="color-swatch ${playerConfig.baseColor.toLowerCase() === hex.toLowerCase() ? 'active' : ''}" style="background:${hex};" data-hex="${hex}"></button>`
            )
            .join('')}
        </div>
      `;
      tabArea.querySelectorAll('.color-swatch').forEach((sw) => {
        sw.addEventListener('click', () => {
          audioEngine.playUiClick();
          playerConfig.baseColor = sw.dataset.hex;
          rebuildPreviewChar();
          renderTab('color');
        });
      });
    } else if (tabName === 'outfit') {
      tabArea.innerHTML = `
        <div style="font-size:13px; font-weight:700; color:#023e8a;">Elige un aro o detalle:</div>
        <div class="item-grid">
          ${outfits
            .map(
              (o) =>
                `<button type="button" class="item-card ${playerConfig.outfit === o.id ? 'active' : ''}" data-id="${o.id}">${o.label}</button>`
            )
            .join('')}
        </div>
      `;
      tabArea.querySelectorAll('.item-card').forEach((card) => {
        card.addEventListener('click', () => {
          audioEngine.playUiClick();
          playerConfig.outfit = card.dataset.id;
          rebuildPreviewChar();
          renderTab('outfit');
        });
      });
    } else {
      tabArea.innerHTML = `
        <div style="font-size:13px; font-weight:700; color:#023e8a;">Elige un accesorio superior:</div>
        <div class="item-grid">
          ${accessories
            .map(
              (a) =>
                `<button type="button" class="item-card ${playerConfig.accessory === a.id ? 'active' : ''}" data-id="${a.id}">${a.label}</button>`
            )
            .join('')}
        </div>
      `;
      tabArea.querySelectorAll('.item-card').forEach((card) => {
        card.addEventListener('click', () => {
          audioEngine.playUiClick();
          playerConfig.accessory = card.dataset.id;
          rebuildPreviewChar();
          renderTab('acc');
        });
      });
    }
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      audioEngine.playUiClick();
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderTab(btn.dataset.tab);
    });
  });
  renderTab('color');

  const brightSlider = document.getElementById('slider-bright');
  const darkSlider = document.getElementById('slider-dark');
  brightSlider.addEventListener('input', () => {
    playerConfig.brightness = parseFloat(brightSlider.value);
    document.getElementById('val-bright').textContent = playerConfig.brightness.toFixed(2);
    rebuildPreviewChar();
  });
  darkSlider.addEventListener('input', () => {
    playerConfig.darkness = parseFloat(darkSlider.value);
    document.getElementById('val-dark').textContent = playerConfig.darkness.toFixed(2);
    rebuildPreviewChar();
  });

  document.getElementById('btn-back-q').addEventListener('click', () => {
    audioEngine.playUiClick();
    showQuestionnaireScreen();
  });

  document.getElementById('btn-start-world').addEventListener('click', () => {
    audioEngine.playUiClick();
    savePlayerProfile(playerConfig);
    launchSelectedWorld();
  });
}

// ==========================================
// LANZADOR SEGURO (CONECTA CON main2.js)
// ==========================================
function getMetroStarterFn() {
  if (typeof window.startMonsterHouseWorld === 'function') {
    return window.startMonsterHouseWorld;
  }
  if (typeof startMonsterHouseWorld === 'function') {
    return startMonsterHouseWorld;
  }
  return null;
}

function launchSelectedWorld() {
  stopPreviewLoop();
  if (activeWorldCleanup) {
    activeWorldCleanup();
    activeWorldCleanup = null;
  }

  const mode = playerConfig.answers?.q2 || 'relax';

  if (mode === 'metro') {
    const metroStarter = getMetroStarterFn();
    if (!metroStarter) {
      uiLayer.style.display = 'flex';
      uiLayer.innerHTML = `
        <div class="aero-window" style="max-width:460px;">
          <div class="aero-titlebar">
            <span>${EYES_ICON_HTML}Aviso de Modo Metro</span>
            <span>main2.js</span>
          </div>
          <div class="aero-content" style="text-align:center;">
            <h2>No se encontró startMonsterHouseWorld</h2>
            <p>Revisa que <code>src/main2.js</code> defina <code>startMonsterHouseWorld</code> (o <code>window.startMonsterHouseWorld</code>) y no tenga errores al cargar.</p>
            <button id="btn-back-from-metro-err" class="aero-btn" style="margin-top:12px;">Volver al Menú</button>
          </div>
        </div>
      `;
      document.getElementById('btn-back-from-metro-err')?.addEventListener('click', showWelcomeScreen);
      return;
    }

    uiLayer.style.display = 'none';
    audioEngine.stopMusic();
    metroStarter({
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
      onExitToMenu: () => {
        showWelcomeScreen();
      },
      onEditCharacter: () => {
        showCharacterCreator();
      }
    });
    return;
  }

  activeWorldCleanup = startAeroMainWorld(mode);
}

// ==========================================
// MUNDO PRINCIPAL FRUTIGER AERO (RELAX / ORBES / BANDERAS)
// ==========================================
function startAeroMainWorld(mode) {
  uiLayer.style.display = 'none';
  audioEngine.startMusic(mode);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 450);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x0077b6, 1.05);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 1.45);
  dirLight.position.set(35, 65, 30);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  scene.add(dirLight);

  const worldData = buildWorldByMode(scene, playerConfig);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI / 2 - 0.03;
  controls.minDistance = 2.2;
  controls.maxDistance = 12;

  const player = buildCharacterMesh(playerConfig);
  const startX = playerConfig.position?.x ?? 0;
  const startZ = playerConfig.position?.z ?? 0;
  const startY = getTerrainHeight(worldData.mapKey, startX, startZ) + 1.0;
  player.position.set(startX, startY, startZ);

  const nameTag = createNameTagSprite(playerConfig.username);
  nameTag.position.y = 1.65;
  player.add(nameTag);

  const localVoiceSprite = createVoiceIndicatorSprite();
  localVoiceSprite.position.set(0, 2.35, 0);
  player.add(localVoiceSprite);
  scene.add(player);

  camera.position.set(startX, startY + 2.4, startZ + 6.2);
  controls.target.set(startX, startY + 0.5, startZ);

  let orbsCollected = 0;
  let flagsCaptured = 0;
  const hasBazooka = mode === 'velocidad';
  let isPaused = false;
  let animId = null;

  if (hasBazooka && player.userData.rig?.equippedBazooka) {
    player.userData.rig.equippedBazooka.visible = true;
  }

  // ==========================================
  // MICRÓFONO Y ONDAS DE VOZ (LOCAL + REMOTO)
  // ==========================================
  let micEnabled = false;
  let isLocalSpeaking = false;
  let micStream = null;
  let micAudioCtx = null;
  let micAnalyser = null;
  let micMeterTimer = null;

  function stopMicrophone() {
    micEnabled = false;
    isLocalSpeaking = false;
    localVoiceSprite.visible = false;
    if (micMeterTimer) {
      clearInterval(micMeterTimer);
      micMeterTimer = null;
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    if (micAudioCtx) {
      micAudioCtx.close().catch(() => {});
      micAudioCtx = null;
      micAnalyser = null;
    }
  }

  async function toggleMicrophone() {
    audioEngine.playUiClick();
    if (micEnabled) {
      stopMicrophone();
      mpManager?.broadcast('voice', { speaking: false });
      updateHud();
      return;
    }

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        appendChat('Micrófono', 'Tu navegador no soporta captura de micrófono.', true);
        return;
      }
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      micAudioCtx = new AudioCtx();
      const source = micAudioCtx.createMediaStreamSource(micStream);
      micAnalyser = micAudioCtx.createAnalyser();
      micAnalyser.fftSize = 256;
      source.connect(micAnalyser);

      micEnabled = true;
      const dataArr = new Uint8Array(micAnalyser.frequencyBinCount);
      let lastSpeakBroadcast = 0;

      micMeterTimer = setInterval(() => {
        if (!micEnabled || !micAnalyser) return;
        micAnalyser.getByteFrequencyData(dataArr);
        let sum = 0;
        for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
        const avg = sum / dataArr.length;
        const speakingNow = avg > 14;

        if (speakingNow !== isLocalSpeaking) {
          isLocalSpeaking = speakingNow;
          localVoiceSprite.visible = isLocalSpeaking;
          updateMicButtonVisual();
        }

        const now = performance.now();
        if (now - lastSpeakBroadcast > 140) {
          lastSpeakBroadcast = now;
          mpManager?.broadcast('voice', { speaking: isLocalSpeaking, level: Math.min(1, avg / 65) });
        }
      }, 80);

      appendChat('Micrófono', '&#127908; Micrófono activado. Habla para mostrar ondas sobre tu burbuja.', true);
      updateHud();
    } catch {
      appendChat('Micrófono', 'No se pudo acceder al micrófono (revisa permisos del navegador).', true);
    }
  }

  function updateMicButtonVisual() {
    const micBtn = document.getElementById('btn-hud-mic');
    if (!micBtn) return;
    micBtn.classList.toggle('active', micEnabled);
    micBtn.classList.toggle('speaking', isLocalSpeaking);
    micBtn.innerHTML = isLocalSpeaking
      ? '&#127908; Ondas'
      : micEnabled
      ? '&#127908; ON'
      : '&#127908; Mic';
  }

  // ==========================================
  // CHAT CON CONTADOR EN BURBUJA (1, 2, 3...)
  // ==========================================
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

  appendChat('Sistema', `&#10024; Mapa <strong>${worldData.mapKey.toUpperCase()}</strong> listo. Muévete con WASD/Flechas.`, true, false);

  function onChatToggle() {
    audioEngine.playUiClick();
    const isExpanded = chatBox.classList.toggle('expanded');
    if (isExpanded) {
      unreadCount = 0;
    }
    renderUnreadBadge();
    if (chatToggleIcon) {
      chatToggleIcon.innerHTML = isExpanded ? '&#10005;' : '&#128172;';
    }
  }

  function onChatSubmit(e) {
    e.preventDefault();
    const txt = chatInput.value.trim();
    chatInput.value = '';
    chatInput.blur();
    if (!txt) return;
    audioEngine.playChatPop();
    appendChat(playerConfig.username, txt, false, true);
    mpManager.broadcast('chat', { username: playerConfig.username, text: txt });
  }

  chatToggleHeader.addEventListener('click', onChatToggle);
  chatForm.addEventListener('submit', onChatSubmit);

  // ==========================================
  // EMOTES SINCRONIZADOS (INCLUYE AMOR Y VÓMITO)
  // ==========================================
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

  function startLocalEmote(emoteId) {
    activeEmote = emoteId;
    emoteElapsed = 0;
    audioEngine.playEmote(emoteId);
  }

  function triggerEmote(emoteId) {
    if (isPaused) return;
    startLocalEmote(emoteId);
    appendChat('Emote', `&#10024; <strong>${playerConfig.username}</strong> usó <em>${emoteId}</em>`, true, true);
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

  function fireBazooka() {
    if (!hasBazooka || isPaused) return;
    audioEngine.playBazookaLaunch();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    dir.y = Math.max(0.05, dir.y + 0.12);
    dir.normalize();

    const rocket = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x00f5d4 })
    );
    rocket.position.copy(player.position).addScaledVector(dir, 1.4);
    scene.add(rocket);
    worldData.rockets.push({ mesh: rocket, vel: dir.multiplyScalar(42), life: 2.2 });
    mpManager.broadcast('fire', { x: rocket.position.x, y: rocket.position.y, z: rocket.position.z });
  }

  // ==========================================
  // MULTIJUGADOR
  // ==========================================
  const remotePlayers = new Map();
  const mpManager = new AeroMultiplayerManager({
    onStatus: (msg) => {
      appendChat('Sala', msg, true, false);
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
        const tag = createNameTagSprite(data.username || 'Amigo');
        tag.position.y = 1.65;
        mesh.add(tag);

        const vSprite = createVoiceIndicatorSprite();
        vSprite.position.set(0, 2.35, 0);
        mesh.add(vSprite);

        scene.add(mesh);
        rp = {
          mesh,
          voiceSprite: vSprite,
          targetPos: new THREE.Vector3(data.x, data.y, data.z),
          targetRotY: 0,
          activeEmote: null,
          emoteElapsed: 0,
          speakingTimer: 0
        };
        remotePlayers.set(senderId, rp);
      }
      rp.targetPos.set(data.x, data.y, data.z);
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
        audioEngine.playEmote(data.emote);
        appendChat('Emote', `&#10024; <strong>${data.username || 'Amigo'}</strong> usó <em>${data.emote}</em>`, true, true);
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
      }
    },
    onRemoteLeave: (senderId) => {
      const rp = remotePlayers.get(senderId);
      if (rp) {
        scene.remove(rp.mesh);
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
      rotY: Number(player.rotation.y.toFixed(2))
    });
  }, 60);

  function updateHud() {
    let modeStat = `<span style="color:#0077b6; font-weight:700;">Modo Relax</span>`;
    if (mode === 'coleccion') {
      modeStat = `<strong>Orbes:</strong> ${orbsCollected}/${worldData.orbs.length}`;
    } else if (mode === 'velocidad') {
      modeStat = `<strong>Banderas:</strong> ${flagsCaptured}/${worldData.flags.length}`;
    }

    gameHud.style.display = 'flex';
    gameHud.innerHTML = `
      <span>${EYES_ICON_HTML}<strong>${playerConfig.username}</strong></span>
      <span>|</span>
      ${modeStat}
      <span>|</span>
      <span id="hud-room-badge" style="background:#caf0f8; padding:2px 7px; border-radius:6px; font-weight:800; cursor:pointer;">Sala: ${mpManager.roomCode || '...'}</span>
      <button id="btn-hud-mic" class="hud-icon-btn ${micEnabled ? 'active' : ''} ${isLocalSpeaking ? 'speaking' : ''}">${isLocalSpeaking ? '&#127908; Ondas' : micEnabled ? '&#127908; ON' : '&#127908; Mic'}</button>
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

    document.getElementById('btn-hud-mic')?.addEventListener('click', toggleMicrophone);

    document.getElementById('btn-hud-metro')?.addEventListener('click', () => {
      audioEngine.playUiClick();
      playerConfig.answers = { ...(playerConfig.answers || {}), q2: 'metro' };
      savePlayerProfile(playerConfig);
      launchSelectedWorld();
    });

    document.getElementById('btn-hud-mute')?.addEventListener('click', () => {
      audioEngine.toggleMute();
      updateHud();
    });

    document.getElementById('btn-hud-pause')?.addEventListener('click', () => {
      setWorldPaused(!isPaused);
    });
  }
  updateHud();

  function setWorldPaused(val) {
    isPaused = val;
    controls.enabled = !isPaused;
    if (isPaused) {
      mobileControls.style.display = 'none';
      uiLayer.style.display = 'flex';
      uiLayer.innerHTML = `
        <div class="aero-window" style="max-width:420px;">
          <div class="aero-titlebar">
            <span>${EYES_ICON_HTML}Pausa — Frutiger Aero 3D</span>
            <span>Sala: ${mpManager.roomCode || '-'}</span>
          </div>
          <div class="aero-content" style="text-align:center;">
            <h2>Juego en Pausa</h2>
            <div style="display:flex; flex-direction:column; gap:9px; margin-top:14px;">
              <button id="btn-w-resume" class="aero-btn">&#9654; Reanudar</button>
              <button id="btn-w-metro" class="aero-btn secondary">&#128646; Ir a Supervivencia Metro</button>
              <button id="btn-w-edit" class="aero-btn secondary">&#9998; Editar Personaje</button>
              <button id="btn-w-menu" class="aero-btn secondary">&#8592; Volver al Menú</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('btn-w-resume').addEventListener('click', () => setWorldPaused(false));
      document.getElementById('btn-w-metro').addEventListener('click', () => {
        playerConfig.answers = { ...(playerConfig.answers || {}), q2: 'metro' };
        savePlayerProfile(playerConfig);
        launchSelectedWorld();
      });
      document.getElementById('btn-w-edit').addEventListener('click', () => {
        if (activeWorldCleanup) {
          activeWorldCleanup();
          activeWorldCleanup = null;
        }
        showCharacterCreator();
      });
      document.getElementById('btn-w-menu').addEventListener('click', () => {
        playerConfig.position = { x: player.position.x, y: player.position.y, z: player.position.z };
        savePlayerProfile(playerConfig);
        showWelcomeScreen();
      });
    } else {
      uiLayer.style.display = 'none';
      if (isTouchDevice()) mobileControls.style.display = 'block';
    }
  }

  // Controles teclado y táctiles
  const keys = { forward: false, backward: false, left: false, right: false };
  let isDashing = false;
  let dashCooldown = 0;

  const mobileActive = isTouchDevice();
  mobileControls.style.display = mobileActive ? 'block' : 'none';
  const mobileDashBtn = document.getElementById('mobile-dash-btn');
  const mobileFireBtn = document.getElementById('mobile-fire-btn');
  mobileFireBtn.style.display = hasBazooka ? 'flex' : 'none';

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
    if (dashCooldown > 0 || isPaused) return;
    isDashing = true;
    dashCooldown = 1.1;
    audioEngine.playDash();
    setTimeout(() => {
      isDashing = false;
    }, 220);
  }

  mobileDashBtn.onclick = triggerDash;
  mobileFireBtn.onclick = fireBazooka;

  function onKeyDown(e) {
    if (document.activeElement === chatInput) {
      if (e.key === 'Escape') chatInput.blur();
      return;
    }
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      setWorldPaused(!isPaused);
      return;
    }
    if (isPaused) return;

    const k = e.key.toLowerCase();
    if (k === 'w' || e.key === 'ArrowUp') { e.preventDefault(); keys.forward = true; }
    if (k === 's' || e.key === 'ArrowDown') { e.preventDefault(); keys.backward = true; }
    if (k === 'a' || e.key === 'ArrowLeft') { e.preventDefault(); keys.left = true; }
    if (k === 'd' || e.key === 'ArrowRight') { e.preventDefault(); keys.right = true; }
    if (e.key === 'Shift' || e.code === 'Space') { e.preventDefault(); triggerDash(); }
    if (k === 'f') fireBazooka();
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
    chatBox.style.display = 'none';
    chatBox.classList.remove('expanded');
    unreadCount = 0;
    renderUnreadBadge();
    mobileControls.style.display = 'none';
    pmrem.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }

  const timer = new THREE.Timer();
  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const limitR = MAP_LIMITS[worldData.mapKey] || 135;

  function animate() {
    animId = requestAnimationFrame(animate);
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    const elapsed = timer.getElapsed();

    if (dashCooldown > 0) dashCooldown = Math.max(0, dashCooldown - dt);

    const rig = player.userData.rig;
    if (rig) {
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
        const speed = (isDashing ? 28 : 11.5) * dt;
        move.normalize().multiplyScalar(speed);
        let nx = player.position.x + move.x;
        let nz = player.position.z + move.z;

        const rDist = Math.hypot(nx, nz);
        if (rDist > limitR) {
          nx = (nx / rDist) * limitR;
          nz = (nz / rDist) * limitR;
        }

        const ny = getTerrainHeight(worldData.mapKey, nx, nz) + 1.0;
        camera.position.x += nx - player.position.x;
        camera.position.y += ny - player.position.y;
        camera.position.z += nz - player.position.z;

        player.position.set(nx, ny, nz);
        player.rotation.y = Math.atan2(move.x, move.z);
      }

      worldData.fishes.forEach((f) => {
        f.angle += f.speed * dt;
        f.mesh.position.x = Math.cos(f.angle) * f.radius;
        f.mesh.position.z = Math.sin(f.angle) * f.radius;
        f.mesh.position.y = f.baseY + Math.sin(elapsed * 2.2 + f.phase) * 0.8;
        f.mesh.rotation.y = -f.angle + (f.speed > 0 ? Math.PI : 0);
        if (f.mesh.userData?.tail) f.mesh.userData.tail.rotation.y = Math.sin(elapsed * 10 + f.phase) * 0.35;
      });

      worldData.bubbles.forEach((b) => {
        b.mesh.position.y += b.speed * 18 * dt;
        b.mesh.position.x += Math.sin(elapsed * 1.5 + b.offset) * 0.015;
        if (b.mesh.position.y > b.maxH) {
          b.mesh.position.y = 0.5;
        }
      });

      worldData.clouds.forEach((c) => {
        c.position.x += dt * 1.4;
        if (c.position.x > 250) c.position.x = -250;
      });

      worldData.orbs.forEach((orb) => {
        if (orb.collected) return;
        orb.mesh.rotation.y += dt * 2.2;
        orb.mesh.position.y = orb.baseY + Math.sin(elapsed * 3) * 0.25;
        if (player.position.distanceTo(orb.mesh.position) < 2.2) {
          orb.collected = true;
          orb.mesh.visible = false;
          orbsCollected++;
          audioEngine.playOrbCollect();
          updateHud();
        }
      });

      worldData.flags.forEach((fl) => {
        if (fl.cloth) {
          fl.cloth.rotation.y = Math.sin(elapsed * 6) * 0.25;
        }
        if (!fl.captured && Math.hypot(player.position.x - fl.x, player.position.z - fl.z) < 6.2) {
          fl.captured = true;
          flagsCaptured++;
          audioEngine.playFlagCapture();
          appendChat('Bandera', `&#128681; ¡Capturaste <strong>${fl.name}</strong>!`, true, true);
          updateHud();
        }
      });

      for (let i = worldData.rockets.length - 1; i >= 0; i--) {
        const rk = worldData.rockets[i];
        rk.life -= dt;
        rk.mesh.position.addScaledVector(rk.vel, dt);
        if (rk.life <= 0 || rk.mesh.position.y <= 0.2) {
          audioEngine.playExplosion();
          scene.remove(rk.mesh);
          worldData.rockets.splice(i, 1);
        }
      }

      remotePlayers.forEach((rp) => {
        rp.mesh.position.lerp(rp.targetPos, 0.22);
        rp.mesh.rotation.y = rp.targetRotY;

        if (rp.speakingTimer > 0) {
          rp.speakingTimer -= dt;
          if (rp.speakingTimer <= 0 && rp.voiceSprite) {
            rp.voiceSprite.visible = false;
          }
        }

        const rRig = rp.mesh.userData?.rig;
        if (rRig) {
          if (rp.activeEmote) {
            rp.emoteElapsed += dt;
            const rRatio = Math.min(1, rp.emoteElapsed / EMOTE_DURATION);
            applyEmoteAnimationToRig(rRig, rp.activeEmote, rRatio, elapsed);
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

      controls.target.set(player.position.x, player.position.y + 0.45, player.position.z);
    }

    controls.update();
    renderer.render(scene, camera);
  }

  animate();
  return cleanup;
}

// ==========================================
// ARRANQUE INICIAL
// ==========================================
showWelcomeScreen();