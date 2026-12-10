import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// 1. Escena y cielo azul vibrante estilo Frutiger Aero
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x00b4d8);
scene.fog = new THREE.FogExp2(0x90e0ef, 0.03);

// 2. Cámara y Renderizador
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 1.5, 5);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
document.body.style.margin = '0';
document.body.innerHTML = '';
document.body.appendChild(renderer.domElement);

// 3. Entorno de reflejos (para que el cristal refleje luz y brillo)
const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

// 4. Controles de ratón (arrastrar para girar, rueda para zoom)
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// 5. Material Cristal / Agua Frutiger Aero
const glassMaterial = new THREE.MeshPhysicalMaterial({
  color: 0xffffff,
  transmission: 0.95,      // Transparencia con refracción real
  opacity: 1,
  transparent: true,
  roughness: 0.05,         // Superficie ultra pulida
  ior: 1.33,               // Índice de refracción del agua
  thickness: 1.5,          // Grosor para distorsión interna
  clearcoat: 1.0,          // Capa extra de barniz brillante
  clearcoatRoughness: 0.05,
  attenuationColor: new THREE.Color(0x00f5d4), // Tinte interno aguamarina
  attenuationDistance: 2.0
});

// Esfera central de cristal
const mainSphere = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), glassMaterial);
mainSphere.position.y = 1;
scene.add(mainSphere);

// Núcleo verde lima brillante dentro del cristal
const coreMesh = new THREE.Mesh(
  new THREE.SphereGeometry(0.45, 32, 32),
  new THREE.MeshStandardMaterial({ color: 0x70e000, roughness: 0.1, metalness: 0.1 })
);
mainSphere.add(coreMesh);

// Suelo blanco brillante minimalista
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(30, 30),
  new THREE.MeshStandardMaterial({ color: 0xf8f9fa, roughness: 0.15, metalness: 0.05 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// 6. Burbujas flotantes
const bubbles = [];
const bubbleGeo = new THREE.SphereGeometry(0.15, 24, 24);
for (let i = 0; i < 20; i++) {
  const bubble = new THREE.Mesh(bubbleGeo, glassMaterial);
  bubble.position.set(
    (Math.random() - 0.5) * 8,
    Math.random() * 4 + 0.3,
    (Math.random() - 0.5) * 8
  );
  const scale = Math.random() * 1.2 + 0.4;
  bubble.scale.set(scale, scale, scale);
  scene.add(bubble);
  bubbles.push({
    mesh: bubble,
    speed: Math.random() * 0.01 + 0.005,
    offset: Math.random() * Math.PI * 2
  });
}

// 7. Luz principal
const sunLight = new THREE.DirectionalLight(0xffffff, 2.5);
sunLight.position.set(5, 10, 7);
scene.add(sunLight);

// Ajuste automático si cambias el tamaño de la ventana
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// 8. Bucle de animación
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const elapsed = clock.getElapsedTime();

  mainSphere.position.y = 1.2 + Math.sin(elapsed * 2) * 0.15;
  coreMesh.rotation.y = elapsed;

  bubbles.forEach((b) => {
    b.mesh.position.y += b.speed;
    b.mesh.position.x += Math.sin(elapsed + b.offset) * 0.003;
    if (b.mesh.position.y > 5) b.mesh.position.y = 0.2;
  });

  controls.update();
  renderer.render(scene, camera);
}
animate();