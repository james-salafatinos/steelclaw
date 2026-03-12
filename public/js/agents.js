import * as THREE from 'three';

const agentMeshes = new Map();
const speechBubbles = [];

export function createAgentMesh(scene, agentData) {
  const color = new THREE.Color(agentData.identity.avatarColor);
  const group = new THREE.Group();

  // Body - capsule shape
  const bodyGeo = new THREE.CapsuleGeometry(0.35, 0.8, 8, 16);
  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.4,
    metalness: 0.3,
    emissive: color,
    emissiveIntensity: 0.15,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.75;
  body.castShadow = true;
  group.add(body);

  // Head - sphere
  const headGeo = new THREE.SphereGeometry(0.3, 16, 16);
  const headMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.3,
    metalness: 0.4,
    emissive: color,
    emissiveIntensity: 0.2,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.55;
  head.castShadow = true;
  group.add(head);

  // Eyes - two small glowing spheres
  const eyeGeo = new THREE.SphereGeometry(0.06, 8, 8);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.8,
  });
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.1, 1.58, 0.25);
  group.add(leftEye);

  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.1, 1.58, 0.25);
  group.add(rightEye);

  // Glow ring at feet
  const ringGeo = new THREE.RingGeometry(0.5, 0.6, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.3,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  group.add(ring);

  // Name label (as sprite)
  const nameSprite = createTextSprite(agentData.identity.name, agentData.identity.avatarColor);
  nameSprite.position.y = 2.1;
  nameSprite.scale.set(1.5, 0.4, 1);
  group.add(nameSprite);

  // Set initial position
  if (agentData.position) {
    group.position.set(agentData.position.x, 0, agentData.position.z);
  }

  group.userData = {
    agentId: agentData.id,
    agentName: agentData.identity.name,
    bodyMat,
    headMat,
    ringMat,
    ring,
    body,
    head,
  };

  scene.add(group);
  agentMeshes.set(agentData.id, group);
  return group;
}

function createTextSprite(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'transparent';
  ctx.fillRect(0, 0, 256, 64);

  ctx.font = 'bold 28px Segoe UI, Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 40);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  return new THREE.Sprite(material);
}

export function updateAgentMesh(agentId, state, position) {
  const group = agentMeshes.get(agentId);
  if (!group) return;

  const { bodyMat, ringMat, ring, body, head } = group.userData;

  // Smooth position interpolation
  if (position) {
    group.position.x += (position.x - group.position.x) * 0.08;
    group.position.z += (position.z - group.position.z) * 0.08;
  }

  // Status-based visual effects
  const time = Date.now() * 0.001;

  if (state) {
    switch (state.status) {
      case 'thinking':
        bodyMat.emissiveIntensity = 0.2 + Math.sin(time * 3) * 0.15;
        ring.scale.set(1 + Math.sin(time * 2) * 0.1, 1 + Math.sin(time * 2) * 0.1, 1);
        ringMat.opacity = 0.4 + Math.sin(time * 2) * 0.2;
        body.rotation.y += 0.02;
        break;
      case 'working':
        bodyMat.emissiveIntensity = 0.3;
        ring.scale.set(1, 1, 1);
        ringMat.opacity = 0.5;
        body.position.y = 0.75 + Math.sin(time * 4) * 0.03;
        break;
      case 'chatting':
        bodyMat.emissiveIntensity = 0.25 + Math.sin(time * 5) * 0.1;
        head.scale.y = 1 + Math.sin(time * 8) * 0.05;
        break;
      case 'creating':
        bodyMat.emissiveIntensity = 0.2 + Math.sin(time * 2) * 0.2;
        group.rotation.y = Math.sin(time * 0.5) * 0.3;
        ringMat.opacity = 0.3 + Math.sin(time * 3) * 0.3;
        break;
      case 'sleeping':
        bodyMat.emissiveIntensity = 0.05;
        ringMat.opacity = 0.1;
        body.position.y = 0.75 + Math.sin(time * 0.5) * 0.02;
        break;
      default: // idle
        bodyMat.emissiveIntensity = 0.15;
        ringMat.opacity = 0.2 + Math.sin(time) * 0.1;
        body.position.y = 0.75 + Math.sin(time * 1.5) * 0.015;
        body.rotation.y *= 0.98; // slowly stop rotating
        head.scale.y = 1;
    }
  }
}

export function showSpeechBubble(agentId, text, camera, renderer) {
  const group = agentMeshes.get(agentId);
  if (!group) return;

  // Project 3D position to screen
  const pos = new THREE.Vector3();
  pos.copy(group.position);
  pos.y += 2.5;
  pos.project(camera);

  const x = (pos.x * 0.5 + 0.5) * renderer.domElement.clientWidth;
  const y = (-pos.y * 0.5 + 0.5) * renderer.domElement.clientHeight;

  const bubble = document.createElement('div');
  bubble.className = 'speech-bubble';
  bubble.textContent = text.slice(0, 80) + (text.length > 80 ? '...' : '');
  bubble.style.left = `${x}px`;
  bubble.style.top = `${y - 40}px`;
  document.getElementById('app').appendChild(bubble);

  setTimeout(() => bubble.remove(), 4000);
}

export function getAgentMeshes() {
  return agentMeshes;
}
