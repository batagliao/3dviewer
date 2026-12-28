<script lang="ts">
  import { Matrix4, type PerspectiveCamera, Vector3 } from "three";

  export let orient: (direction?: Vector3) => void;
  export let rotate: (axis: number, sign: number) => void;
  const faces: [string, string, number, number, number][] = [
    ["Frente", "Y(0deg)", 0,0,1], ["Dir.", "Y(90deg)", 1,0,0],
    ["Trás", "Y(180deg)", 0,0,-1], ["Esq.", "Y(-90deg)", -1,0,0],
    ["Topo", "X(90deg)", 0,1,0], ["Base", "X(-90deg)", 0,-1,0]
  ];
  const turns: [string, string, number, number][] = [
    ["north","Orbitar para cima",0,-1], ["south","Orbitar para baixo",0,1],
    ["west","Orbitar para a esquerda",1,-1], ["east","Orbitar para a direita",1,1],
    ["ccw","Girar vista 90° à esquerda",2,-1], ["cw","Girar vista 90° à direita",2,1]
  ];
  let cube: HTMLDivElement;
  const matrix = new Matrix4();
  // The CSS cube has +Y up and +Z facing forward. World up is +Z, front is -Y.
  const cubeToWorld = new Matrix4().makeRotationX(Math.PI / 2);
  export function sync(camera: PerspectiveCamera) {
    // Convert the inverse camera rotation to CSS coordinates (Y down).
    const m = matrix.extractRotation(camera.matrixWorldInverse).multiply(cubeToWorld).elements;
    // Project each face normal onto a light above and left of the camera.
    faces.forEach(([, , x, y, z], i) => {
      const j = x ? 0 : y ? 4 : 8;
      const light = (x || y || z) * (-.4 * m[j] + .75 * m[j+1] + .5 * m[j+2]);
      (cube.children[i] as HTMLElement).style.filter = "brightness(" + (.86 + .18 * light).toFixed(3) + ")";
    });
    for (const i of [1,4,6,9]) m[i] *= -1;
    cube.style.transform = "matrix3d(" + m.join(",") + ")";
  }
</script>

<div class="orientation" role="group" aria-label="Orientação da câmera">
  <button class="home" data-tip="Vista inicial (Home)" aria-label="Vista inicial" on:click={() => orient()}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 11L12 2 22 11M5 9V21H10V14H14V21H19V9"/></svg>
  </button>
  <div class="cube" bind:this={cube}>
    {#each faces as [name,rotation,x,y,z]}
      <button data-tip={"Vista · " + name} style:transform={"rotate" + rotation + " translateZ(32px)"} on:click={() => orient(new Vector3(x,-z,y))}>{name}</button>
    {/each}
  </div>
  {#each turns as [position, label, axis, sign]}
    <button class={"turn " + position} class:orbit={axis !== 2} aria-label={label} on:click={() => rotate(axis, sign)}>
      {#if axis === 2}
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M9 7Q20 10 25 22" fill="none" stroke="currentColor" stroke-width="6"/>
          <path d="M15.5 21L30.5 15 28 30.5Z"/>
        </svg>
      {:else}
        <svg viewBox="0 0 24 18" aria-hidden="true"><path d="M3 13L12 4 21 13Z"/></svg>
      {/if}
    </button>
  {/each}
</div>

<style>
  .orientation { position:absolute; top:56px; right:8px; width:176px; height:190px; pointer-events:none }
  button { pointer-events:auto; cursor:pointer; position:absolute; padding:0 }
  svg { pointer-events:none }
  .cube { position:absolute; top:64px; left:56px; width:64px; height:64px; transform-style:preserve-3d }
  .cube button {
    inset:0; backface-visibility:hidden; border-radius:3px;
    background:linear-gradient(145deg,#f7fafc,#dae2e9);
    color:#273645; border:1px solid #748494;
    box-shadow:inset 0 0 0 3px #ffffff70, inset 0 0 0 4px #71849842;
    font-size:11px; font-weight:650; letter-spacing:.04em; text-transform:uppercase;
  }
  .cube button:enabled:hover, .cube button:focus-visible {
    background:#a9dcff; border-color:#247dc0; color:#103c61;
  }
  .turn,.home { width:32px; height:32px; color:var(--dim) }
  .turn svg { width:22px; height:22px; fill:currentColor; stroke:none }
  button.orbit:enabled:hover { background:transparent }
  .orbit svg { width:24px; height:18px; border-radius:4px }
  .orbit:hover svg { background:var(--hover) }
  .home { left:20px; top:18px }
  .home svg { width:21px; height:21px; stroke-width:2.1 }
  .north { left:72px; top:12px } .south { left:72px; top:148px }
  .west { left:4px; top:80px } .east { left:140px; top:80px }
  .south svg { transform:rotate(180deg) }
  .west svg { transform:rotate(-90deg) }
  .east svg { transform:rotate(90deg) }
  .ccw { left:108px; top:12px }
  .cw { left:140px; top:44px }
  .ccw svg { width:30px; height:30px; transform:translate(1px,1px) rotate(-90deg) scaleY(-1) rotate(20deg) }
  .cw svg { width:30px; height:30px; transform:translate(-1px,-1px) rotate(20deg) }
  @container (max-width:650px) {
    .orientation { transform:scale(.78); transform-origin:top right; top:96px }
  }
</style>
