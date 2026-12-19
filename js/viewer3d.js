// 3D viewers (three.js, self-hosted): hero arm with draggable joints + simple orbit viewer.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ARM_JOINTS, zup } from './arm-joints.js';

const draco = new DRACOLoader().setDecoderPath(new URL('./draco/', import.meta.url).href);
const loader = new GLTFLoader().setDRACOLoader(draco);
const DEFAULT_LIMIT = 90;             // ±90° per joint unless the joint table says otherwise
const HILITE = new THREE.Color('#c8f040');

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); }
  catch { return false; }
}

// Shared scene setup: renderer, camera, env light, orbit controls, resize + visibility-aware render loop
function baseViewer(container, { fov = 30, autoRotateSpeed = 1.2, polar } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(fov, 1, 0.005, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableZoom: false, enablePan: false, enableDamping: true, dampingFactor: 0.08,
    autoRotate: true, autoRotateSpeed });
  if (polar) { controls.minPolarAngle = polar[0]; controls.maxPolarAngle = polar[1]; }

  // pause auto-rotate while the visitor interacts, resume after a few idle seconds
  let idleTimer;
  const pause = () => { controls.autoRotate = false; clearTimeout(idleTimer); };
  const resumeLater = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => (controls.autoRotate = true), 6000); };
  renderer.domElement.addEventListener('pointerdown', pause);
  window.addEventListener('pointerup', resumeLater);

  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);

  const tick = () => {
    requestAnimationFrame(tick);
    if (!container.offsetParent) return;          // hidden tab: skip rendering
    controls.update();
    renderer.render(scene, camera);
  };

  // frame the object: put its bounding sphere in view
  const frame = (obj, { zoom = 1, theta = -0.6, phi = 1.25 } = {}) => {
    const box = new THREE.Box3().setFromObject(obj);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    obj.position.sub(sphere.center);              // center at origin
    const dist = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(fov / 2))) * zoom;
    camera.position.setFromSphericalCoords(dist, phi, theta);
    controls.target.set(0, 0, 0);
    camera.near = dist / 100; camera.far = dist * 10; camera.updateProjectionMatrix();
    controls.update();
  };

  resize(); tick();
  return { renderer, scene, camera, controls, frame, pause, resumeLater };
}

const hidePoster = (container) => container.querySelector('.viewer-poster')?.remove();

// Plain orbit viewer (squat rack)
export async function initOrbitViewer(container) {
  if (!webglOK()) return;
  const v = baseViewer(container, { autoRotateSpeed: 1.0 });
  const gltf = await loader.loadAsync(container.dataset.src);
  const wrap = new THREE.Group(); wrap.add(gltf.scene); v.scene.add(wrap);
  v.frame(wrap, { zoom: Number(container.dataset.zoom || 1), theta: 0.6, phi: 1.2 });
  hidePoster(container);
}

// Hero arm: drag a link to rotate its joint (±90°, base 360°), drag empty space to orbit, double-click to reset
export async function initArmViewer(container) {
  if (!webglOK()) return;
  const v = baseViewer(container, { autoRotateSpeed: 1.2 });
  const gltf = await loader.loadAsync(container.dataset.src);
  const model = gltf.scene;
  model.updateMatrixWorld(true);

  // Build the joint chain: each joint is a Group at its pivot, nested parent → child
  const joints = [];
  let parent = model;
  ARM_JOINTS.forEach((J, k) => {
    const g = new THREE.Group();
    g.position.copy(zup(J.pivot));
    model.add(g); g.updateMatrixWorld(true);
    parent.attach(g);
    joints.push({ group: g, axis: zup(J.axis, true).normalize(), angle: 0, meshes: [],
      limit: THREE.MathUtils.degToRad(J.limit ?? DEFAULT_LIMIT) });
    parent = g;
  });
  // attach each part to its joint, keep world transform; clone materials for per-part highlight
  const jointOfMesh = new Map();
  ARM_JOINTS.forEach((J, k) => J.own.forEach(n => {
    const node = model.getObjectByName('p' + n);
    if (!node) return;
    joints[k].group.attach(node);
    node.traverse(m => {
      if (!m.isMesh) return;
      m.material = m.material.clone();
      jointOfMesh.set(m, k);
      joints[k].meshes.push(m);
    });
  }));

  const wrap = new THREE.Group(); wrap.add(model); v.scene.add(wrap);
  v.frame(wrap, { zoom: Number(container.dataset.zoom || 1), theta: -0.55, phi: 1.3 });
  hidePoster(container);

  const setAngle = (k, a) => {
    const j = joints[k];
    j.angle = Number.isFinite(j.limit) ? THREE.MathUtils.clamp(a, -j.limit, j.limit) : a;
    j.group.quaternion.setFromAxisAngle(j.axis, j.angle);
  };

  // ---- picking & dragging ----
  const el = v.renderer.domElement;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pick = (e) => {
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, v.camera);
    const hit = ray.intersectObject(wrap, true).find(h => jointOfMesh.has(h.object));
    return hit ? jointOfMesh.get(hit.object) : -1;
  };

  let hover = -1;
  const highlight = (k) => {
    if (k === hover) return;
    if (hover >= 0) joints[hover].meshes.forEach(m => m.material.emissive?.setRGB(0, 0, 0));
    hover = k;
    if (k >= 0) joints[k].meshes.forEach(m => m.material.emissive?.copy(HILITE).multiplyScalar(0.12));
  };

  let drag = null;
  const planeHit = (e, P, A) => {
    pick(e);   // refresh ray
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(A, P);
    const out = new THREE.Vector3();
    return ray.ray.intersectPlane(plane, out) ? out.sub(P) : null;
  };

  el.addEventListener('pointerdown', (e) => {
    const k = pick(e);
    if (k < 0) return;                         // empty space / base → orbit
    v.controls.enabled = false;
    const j = joints[k];
    const P = j.group.getWorldPosition(new THREE.Vector3());
    const A = j.axis.clone().transformDirection(j.group.parent.matrixWorld);
    const edgeOn = Math.abs(ray.ray.direction.dot(A)) < 0.25;
    drag = { k, P, A, edgeOn, start: j.angle, x0: e.clientX, v0: edgeOn ? null : planeHit(e, P, A) };
    if (!drag.edgeOn && !drag.v0) drag.edgeOn = true;
    el.setPointerCapture(e.pointerId);
    el.style.cursor = 'grabbing';
  }, { capture: true });

  el.addEventListener('pointermove', (e) => {
    if (!drag) { highlight(pick(e)); el.style.cursor = hover >= 0 ? 'pointer' : 'grab'; return; }
    let a;
    if (drag.edgeOn) {
      a = drag.start + (e.clientX - drag.x0) * 0.012;
    } else {
      const v1 = planeHit(e, drag.P, drag.A);
      if (!v1) return;
      const cross = new THREE.Vector3().crossVectors(drag.v0, v1);
      a = drag.start + Math.atan2(cross.dot(drag.A), drag.v0.dot(v1));
    }
    setAngle(drag.k, a);
  });

  const end = (e) => {
    if (!drag) return;
    drag = null; v.controls.enabled = true;
    el.style.cursor = 'grab';
    try { el.releasePointerCapture(e.pointerId); } catch {}
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', () => { if (!drag) highlight(-1); });

  // double-click: ease every joint back to zero
  el.addEventListener('dblclick', () => {
    joints.forEach((j, k) => { if (!Number.isFinite(j.limit)) setAngle(k, Math.atan2(Math.sin(j.angle), Math.cos(j.angle))); });
    const from = joints.map(j => j.angle), t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / 500), ease = 1 - Math.pow(1 - p, 3);
      from.forEach((a, k) => setAngle(k, a * (1 - ease)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

document.querySelectorAll('[data-viewer="arm"]').forEach(c => initArmViewer(c).catch(console.error));
document.querySelectorAll('[data-viewer="orbit"]').forEach(c => initOrbitViewer(c).catch(console.error));
