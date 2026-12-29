const video = document.querySelector("video");
document.querySelector("#watch").addEventListener("click", () => {
  video.play().catch(() => video.focus());
});

const toggle = document.querySelector("#switch-demo");
const clip = document.querySelector("#face-clip");
const preview = document.querySelector(".preview");
toggle.hidden = !window.WebGL2RenderingContext;
toggle.addEventListener("click", async () => {
  if (!clip.hidden) {
    clip.querySelector("video").pause();
    await import("./bracket.js");
    if (!preview.querySelector("canvas")) {
      toggle.hidden = true;
      return;
    }
  }
  clip.hidden = !clip.hidden;
  preview.hidden = !clip.hidden;
  toggle.textContent = clip.hidden ? "Watch face selection · 9.5s" : "Try the interactive bracket";
});
