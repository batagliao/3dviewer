import { FOV, type ViewerCamera } from "./projection";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { RenderMode } from "./types";
import { placeOnBed } from "./placement";

export interface SceneHandle {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: ViewerCamera;
  mesh: THREE.Mesh | null;
  grid: THREE.GridHelper;
  axes: THREE.AxesHelper;
  setTheme: (dark: boolean) => void;
  /** The caller owns geometry and must dispose it after detaching it. */
  setModel: (geo: THREE.BufferGeometry | null) => void;
  setMaterialColor: (color: string | null) => void;
  setRenderMode: (mode: RenderMode) => void;
  setHelpers: (grid: boolean, axes: boolean) => void;
  screenshot: () => string;
  dispose: () => void;
}

export function createScene(canvas: HTMLCanvasElement, invalidate = () => {}): SceneHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  renderer.toneMappingExposure = 0.68;

  let camera: ViewerCamera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 10000);
  camera.up.set(0, 0, 1);
  camera.position.set(65, -100, 92);

  const sky = new THREE.HemisphereLight(0xffffff, 0x444444, 0.9);
  sky.position.set(0, 0, 1);
  scene.add(sky);
  const dir = new THREE.DirectionalLight(0xffffff, 2.0);
  dir.position.set(-3, -1, 2).multiplyScalar(100);
  scene.add(dir);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.34;
  scene.environmentRotation.x = Math.PI / 2;

  const grid = new THREE.GridHelper(480, 48, 0x8092a4, 0x8092a4);
  grid.rotation.x = Math.PI / 2;
  grid.material.transparent = true;
  grid.material.depthFunc = THREE.LessDepth;
  grid.material.opacity = 0.14;
  scene.add(grid);
  const axes = new THREE.AxesHelper(50);
  axes.visible = false;
  scene.add(axes);

  let mesh: THREE.Mesh | null = null;
  let mode: RenderMode = "solid";
  const solidMat = new THREE.MeshStandardMaterial({
    color: 0xf69b49, roughness: 0.78, metalness: 0,
  });
  const wireMat = new THREE.MeshBasicMaterial({ wireframe: true, color: 0xf69b49 });

  let override: string | null = null;
  let darkTheme = true;
  function applyMaterial() {
    if (!mesh) return;
    const material = mode === "wireframe" ? wireMat : solidMat;
    const original = override === null && mesh.geometry.hasAttribute("color");
    if (material.vertexColors !== original) {
      material.vertexColors = original;
      material.needsUpdate = true;
    }
    const fallback = mode === "wireframe" && !darkTheme ? 0x8a4900 : 0xf69b49;
    material.color.set(override ?? (original ? 0xffffff : fallback));
    mesh.material = material;
  }

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    if (camera instanceof THREE.PerspectiveCamera) camera.aspect = w / h;
    else {
      camera.right = camera.top * w / h;
      camera.left = -camera.right;
    }
    camera.updateProjectionMatrix();
    invalidate();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  return {
    renderer,
    scene,
    get camera() { return camera; },
    set camera(next: ViewerCamera) { camera = next; },
    get mesh() {
      return mesh;
    },
    grid,
    axes,
    setTheme(dark: boolean) {
      grid.material.opacity = dark ? 0.14 : 0.28;
      darkTheme = dark;
      applyMaterial();
      invalidate();
    },
    setMaterialColor(color) {
      override = color;
      applyMaterial();
      invalidate();
    },
    setModel(geo: THREE.BufferGeometry | null) {
      if (mesh) scene.remove(mesh);
      mesh = geo ? new THREE.Mesh(geo, solidMat) : null;
      if (mesh) {
        const box = mesh.geometry.boundingBox;
        if (box) {
          const scale = Math.max(...box.getSize(new THREE.Vector3()).toArray(), 0.001) / 120;
          grid.scale.setScalar(scale);
          placeOnBed(mesh, box);
          axes.scale.setScalar(scale);
        }
        scene.add(mesh);
        applyMaterial();
      }
      invalidate();
    },
    setRenderMode(m: RenderMode) {
      mode = m;
      applyMaterial();
      invalidate();
    },
    setHelpers(g: boolean, a: boolean) {
      grid.visible = g;
      axes.visible = a;
      invalidate();
    },
    screenshot() {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL("image/png");
    },
    dispose() {
      ro.disconnect();
      if (mesh) scene.remove(mesh);
      environment.dispose();
      grid.dispose();
      axes.dispose();
      solidMat.dispose();
      wireMat.dispose();
      renderer.dispose();
    }
  };
}
