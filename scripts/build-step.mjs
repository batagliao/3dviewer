import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, utimesSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";

const windows = process.platform === "win32";
const mac = process.platform === "darwin";
const dev = process.argv.includes("--dev");
const exe = windows ? ".exe" : "";
const hostArch = process.arch;
const hostTarget = mac ? `${hostArch === "arm64" ? "aarch64" : "x86_64"}-apple-darwin` :
  windows ? "x86_64-pc-windows-msvc" : "x86_64-unknown-linux-gnu";
const binaries = resolve("src-tauri/binaries");
const devReader = resolve(binaries, `lightqube-step-${hostTarget}${exe}`);
if (dev && existsSync(devReader)) {
  const built = statSync(devReader);
  const inputs = [new URL(import.meta.url), "src-tauri/step/CMakeLists.txt", "src-tauri/step/main.cpp"];
  if (built.size > 0 && inputs.every(file => statSync(file).mtimeMs <= built.mtimeMs)) {
    console.log("Using the existing STEP reader.");
    process.exit(0);
  }
}

const root = resolve("src-tauri/target/step");
const run = (command, args) => execFileSync(command, args, { stdio: "inherit" });
const source = resolve(root, "occt");
if (!existsSync(resolve(source, "CMakeLists.txt"))) {
  run("git", ["clone", "--depth", "1", "--branch", "V7_9_3",
    "https://github.com/Open-Cascade-SAS/OCCT.git", source]);
}

const modules = [
  "FoundationClasses", "ModelingData", "ModelingAlgorithms", "Visualization",
  "ApplicationFramework", "DataExchange", "DETools", "Draw",
];
mkdirSync(binaries, { recursive: true });
const arches = mac && !dev ? ["arm64", "x64"] : [mac ? hostArch : "x64"];
const outputs = arches.map(arch => {
  const suffix = mac ? `-${arch}` : "";
  const occtBuild = resolve(root, `occt-build${suffix}`);
  const occtInstall = resolve(root, `occt-install${suffix}`);
  const build = resolve(root, `reader-build${suffix}`);
  const platformArgs = windows ? ["-A", "x64"] :
    mac ? [`-DCMAKE_OSX_ARCHITECTURES=${arch === "arm64" ? "arm64" : "x86_64"}`] : [];
  run("cmake", [
    "-S", source, "-B", occtBuild, ...platformArgs,
    "-DCMAKE_BUILD_TYPE=Release",
    `-DCMAKE_INSTALL_PREFIX=${occtInstall}`, "-DBUILD_LIBRARY_TYPE=Static",
    "-DBUILD_ADDITIONAL_TOOLKITS=TKDESTEP TKMesh",
    ...modules.map(module => `-DBUILD_MODULE_${module}=OFF`),
    "-DUSE_TK=OFF", "-DUSE_FREETYPE=OFF", "-DUSE_OPENGL=OFF", "-DUSE_XLIB=OFF",
  ]);
  run("cmake", ["--build", occtBuild, "--config", "Release", "--target", windows ? "INSTALL" : "install",
    "--parallel", String(Math.min(6, availableParallelism()))]);
  run("cmake", [
    "-S", "src-tauri/step", "-B", build, ...platformArgs,
    "-DCMAKE_BUILD_TYPE=Release", `-DCMAKE_PREFIX_PATH=${occtInstall}`,
  ]);
  run("cmake", ["--build", build, "--config", "Release"]);
  return resolve(build, windows ? "Release" : ".", `lightqube-step${exe}`);
});
const hostReader = outputs[mac && !dev && hostArch === "x64" ? 1 : 0];
const positions = execFileSync(hostReader, [], {
  input: readFileSync(resolve(source, "data/step/screw.step")),
});
if (!positions.length || positions.length % 36 !== 0) {
  throw new Error("The STEP reader did not produce triangle geometry for the Open CASCADE sample");
}
if (mac && !dev) {
  run("lipo", ["-create", ...outputs, "-output", resolve(binaries, "lightqube-step-universal-apple-darwin")]);
  for (const [i, arch] of ["aarch64", "x86_64"].entries()) {
    copyFileSync(outputs[i], resolve(binaries, `lightqube-step-${arch}-apple-darwin`));
  }
} else {
  copyFileSync(hostReader, devReader);
  const now = new Date();
  utimesSync(devReader, now, now);
}
