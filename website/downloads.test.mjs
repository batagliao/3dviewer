import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderDownloads } from "./downloads.mjs";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
function release(...suffixes) {
  return {
    tag_name: "v1.12.3",
    assets: suffixes.map(suffix => {
      const name = "LightQube_1.12.3_" + suffix;
      return { name, size: 100, state: "uploaded",
        browser_download_url: "https://github.com/batagliao/lightqube/releases/download/v1.12.3/" + name };
    }),
  };
}

test("ignores installers for other products", () => {
  const data = release("x64-setup.exe");
  data.assets[0].name = "Other_1.12.3_x64-setup.exe";
  assert.match(renderDownloads(html, data), /lightqube\/releases\/latest/);
});

test("shows only uploaded installers and skips signatures", () => {
  const data = release("x64-setup.exe", "amd64.deb", "amd64.deb.sig", "universal.dmg");
  data.assets.at(-1).state = "starter";
  const page = renderDownloads(html, data);
  assert.match(page, /Get LightQube v1\.12\.3/);
  assert.equal(page.match(/releases\/download\//g).length, 2);
  assert.doesNotMatch(page, /\.sig|\.dmg|notarized|AppImage/);
});

test("includes the Mac note only when the DMG is available", () => {
  const page = renderDownloads(html, release("universal.dmg"));
  assert.match(page, /macOS Universal · DMG/);
  assert.match(page, /notarized/);
});

test("keeps the GitHub fallback without installers and rejects non-public releases", () => {
  assert.match(renderDownloads(html, release()), /releases\/latest/);
  assert.throws(() => renderDownloads(html, { ...release(), draft: true }));
  assert.throws(() => renderDownloads(html, { ...release(), prerelease: true }));
});
