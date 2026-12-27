<script lang="ts">
  import { Matrix4, type PerspectiveCamera, Vector3 } from "three";

  export let orient: (direction?: Vector3) => void;
  export let rotate: (axis: number, sign: number) => void;
  const faces: [string, string, number, number, number][] = [
    ["Frente", "Y(0deg)", 0,0,1], ["Dir.", "Y(90deg)", 1,0,0],
    ["Trás", "Y(180deg)", 0,0,-1], ["Esq.", "Y(-90deg)", -1,0,0],
    ["Topo", "X(90deg)", 0,1,0], ["Base", "X(-90deg)", 0,-1,0]
  ];
  const turns: [string, string, string, number, number][] = [
    ["north","↑","Orbitar para cima",0,-1], ["south","↓","Orbitar para baixo",0,1],
    ["west","←","Orbitar para a esquerda",1,-1], ["east","→","Orbitar para a direita",1,1],
    ["ccw","↶","Girar vista 90° à esquerda",2,-1], ["cw","↷","Girar vista 90° à direita",2,1]
  ];
  let cube: HTMLDivElement;
  const matrix = new Matrix4();
  // The CSS cube has +Y up and +Z facing forward. World up is +Z, front is -Y.
  const cubeToWorld = new Matrix4().makeRotationX(Math.PI / 2);
  export function sync(camera: PerspectiveCamera) {
    // Convert the inverse camera rotation to CSS coordinates (Y down).
    const m = matrix.extractRotation(camera.matrixWorldInverse).multiply(cubeToWorld).elements;
    for (const i of [1,4,6,9]) m[i] *= -1;
    cube.style.transform = "matrix3d(" + m.join(",") + ")";
  }
</script>

<div class="orientation" role="group" aria-label="Orientação da câmera">
  <button class="home" title="Vista inicial (Home)" aria-label="Vista inicial" on:click={() => orient()}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 11L12 2 22 11M5 9V21H10V14H14V21H19V9"/></svg>
  </button>
  <div class="cube" bind:this={cube}>
    {#each faces as [name,rotation,x,y,z]}
      <button style:transform={"rotate" + rotation + " translateZ(29px)"} on:click={() => orient(new Vector3(x,-z,y))}>{name}</button>
    {/each}
  </div>
  {#each turns as [position, arrow, label, axis, sign]}
    <button class={"turn " + position} title={label} aria-label={label} on:click={() => rotate(axis, sign)}>{arrow}</button>
  {/each}
</div>

<style>
  .orientation { position:absolute; top:76px; right:8px; width:176px; height:190px; pointer-events:none }
  button { pointer-events:auto; position:absolute; padding:0 }
  .cube { position:absolute; top:75px; right:60px; width:58px; height:58px; transform-style:preserve-3d }
  .cube button { inset:0; background:var(--cube); border:1px solid #899cb1; border-radius:4px; backface-visibility:hidden; font-size:11px; font-weight:650; text-transform:uppercase }
  .cube button:hover { background:var(--selected); color:var(--accent) }
  .turn,.home { width:31px; height:31px; font-size:22px; color:var(--dim) }
  .turn:hover,.home:hover { color:var(--accent) }
  .home { left:7px; top:8px; border:1px solid var(--border); background:var(--panel) }
  .north { right:74px; top:17px } .south { right:74px; top:161px }
  .west { right:143px; top:89px } .east { right:5px; top:89px }
  .ccw { right:44px; top:2px } .cw { right:13px; top:2px }
  @container (max-width:650px) {
    .orientation { transform:scale(.78); transform-origin:top right; top:108px }
  }
</style>
