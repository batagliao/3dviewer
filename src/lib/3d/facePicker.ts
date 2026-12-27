import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Raycaster, Vector2, type Camera } from "three";

export function facePicker(mesh: Mesh, camera: Camera, canvas: HTMLCanvasElement) {
  const ray = new Raycaster();
  const points = new BufferAttribute(new Float32Array(9), 3);
  const geometry = new BufferGeometry().setAttribute("position", points);
  const material = new MeshBasicMaterial({ color: 0x20efbe, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const highlight = new Mesh(geometry, material);
  highlight.visible = false;
  highlight.frustumCulled = false;
  mesh.add(highlight);
  function pick(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2
    ), camera);
    const face = ray.intersectObject(mesh, false)[0]?.face;
    highlight.visible = !!face;
    if (!face) return;
    const position = mesh.geometry.getAttribute("position");
    [face.a, face.b, face.c].forEach((v, i) =>
      points.setXYZ(i, position.getX(v), position.getY(v), position.getZ(v)));
    geometry.boundingBox = null;
    points.needsUpdate = true;
    return face.normal;
  }
  return {
    pick,
    hide() { highlight.visible = false; },
    dispose() { mesh.remove(highlight); geometry.dispose(); material.dispose(); }
  };
}
