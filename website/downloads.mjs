import { readFileSync, writeFileSync } from "node:fs";

const installers = [
  ["x64-setup.exe", "Windows x64 · EXE"],
  ["universal.dmg", "macOS Universal · DMG"],
  ["amd64.AppImage", "Linux x64 · AppImage"],
  ["amd64.deb", "Linux x64 · DEB"],
];

export function renderDownloads(html, release) {
  const { tag_name: tag, assets, draft, prerelease } = release;
  if (draft || prerelease || !/^v\d+\.\d+\.\d+$/.test(tag) || !Array.isArray(assets)) {
    throw new Error("Expected a published LightQube release with a vX.Y.Z tag");
  }
  const buttons = [];
  let mac = false;
  for (const [suffix, label] of installers) {
    const name = `LightQube_${tag.slice(1)}_${suffix}`;
    const asset = assets.find(a => a.name === name && a.state === "uploaded" && a.size > 0);
    if (!asset) continue;
    const url = `https://github.com/batagliao/lightqube/releases/download/${tag}/${name}`;
    if (asset.browser_download_url !== url) throw new Error(`Unexpected URL for ${name}`);
    buttons.push(`<a class="outline" href="${url}">${label} ↓</a>`);
    if (suffix === "universal.dmg") mac = true;
  }
  const slot = /<div class="links" id="installers">[\s\S]*?<\/div>/;
  if (!slot.test(html)) throw new Error("Missing installer section");
  const page = html.replace("Get LightQube</h2>", `Get LightQube ${tag}</h2>`);
  if (!buttons.length) return page;
  const note = mac ? "<p>The macOS app runs on Apple silicon and Intel Macs. Apple has not notarized this build.</p>" : "";
  return page.replace(slot, `<div class="links">${buttons.join("\n")}</div>${note}`);
}

if (import.meta.main) {
  const file = new URL("./dist/index.html", import.meta.url);
  const release = JSON.parse(readFileSync(0, "utf8"));
  writeFileSync(file, renderDownloads(readFileSync(file, "utf8"), release));
}
