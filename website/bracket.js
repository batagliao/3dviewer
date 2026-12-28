import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const host = document.querySelector("#bracket");
const canvas = document.createElement("canvas");
const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
if (context) showBracket();

function showBracket() {
  host.parentElement.hidden = false;
  host.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  camera.position.set(5, 5.6, 9);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.35, 0);
  controls.enableZoom = controls.enablePan = false;
  controls.update();

  // A 3-4-5 profile gives the bracket three distinct resting faces.
  const profile = new THREE.Shape();
  profile.moveTo(0, 0);
  profile.lineTo(4, 0);
  profile.lineTo(0, 3);
  profile.closePath();
  for (const [x, y, radius] of [[0.85, 0.85, 0.53], [2.46, 0.48, 0.23], [0.47, 2, 0.21]]) {
    const hole = new THREE.Path();
    hole.absarc(x, y, radius, 0, Math.PI * 2, true);
    profile.holes.push(hole);
  }
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: 1.6, bevelSize: 0.045, bevelThickness: 0.045, bevelSegments: 3, curveSegments: 36,
  });
  geometry.center();
  const part = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xff943e, roughness: 0.55,
  }));
  const key = new THREE.DirectionalLight(0xfff3e6, 2.5);
  key.position.set(3, 7, 2);
  scene.add(part, key, new THREE.HemisphereLight(0xffffff, 0x979ab8, 1.55));
  scene.add(new THREE.GridHelper(12, 24, 0x6485aa, 0x35475d));

  const draw = () => renderer.render(scene, camera);
  const buttons = host.parentElement.querySelectorAll("button");
  function place(index) {
    part.rotation.z = [0, Math.PI / 2, Math.PI + Math.atan2(3, 4)][index];
    part.position.set(0, 0, 0);
    const bounds = new THREE.Box3().setFromObject(part, true);
    part.position.set(-bounds.getCenter(new THREE.Vector3()).x, -bounds.min.y, 0);
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    draw();
  }
  buttons.forEach((button, i) => button.addEventListener("click", () => place(i)));
  controls.addEventListener("change", draw);
  new ResizeObserver(() => {
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    draw();
  }).observe(host);
  place(0);
}
