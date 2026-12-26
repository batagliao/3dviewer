import { readFile } from "node:fs/promises";

const results = JSON.parse(await readFile(process.argv[2], "utf8"));
const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const stats = (values) => ({
  median: median(values),
  min: Math.min(...values),
  max: Math.max(...values),
});
const sum = (values) => values.reduce((a, b) => a + b, 0);
const mib = (bytes) => bytes / 1024 ** 2;

for (const filename of [...new Set(results.map((r) => r.path))]) {
  const runs = results.filter((r) => r.path === filename);
  const metric = (fn) => stats(runs.map(fn));
  console.log(JSON.stringify({
    filename,
    runs: runs.length,
    fileMiB: mib(runs[0].fileBytes),
    plateCount: runs[0].plateCount,
    triangles: runs[0].triangles,
    firstGpuCompleteMs: metric((r) => r.firstGpuCompleteMs),
    firstPresentationOpportunityMs: metric((r) => r.firstPresentationOpportunityMs),
    allPlatesMs: metric((r) => r.allPlatesMs),
    firstNativeStages: Object.fromEntries(
      Object.keys(runs[0].native[0].stages).map((stage) =>
        [stage, metric((r) => r.native[0].stages[stage])]),
    ),
    totalNativeWorkerMs: metric((r) => sum(r.native.map((n) => n.workerMs))),
    totalParseMs: metric((r) => sum(r.native.map((n) => n.stages.parseMs))),
    totalEncodeMs: metric((r) => sum(r.native.map((n) => n.stages.encodeMs))),
    totalInvokeMs: metric((r) => sum(r.loads.map((n) => n.invokeMs))),
    totalUnattributedRoundTripMs: metric((r) =>
      sum(r.loads.map((n) => n.invokeMs)) - sum(r.native.map((n) => n.workerMs))),
    totalDecodeMs: metric((r) => sum(r.loads.map((n) => n.decodeMs))),
    firstGeometry: Object.fromEntries(
      Object.keys(runs[0].firstGeometry).map((stage) =>
        [stage, metric((r) => r.firstGeometry[stage])]),
    ),
    largestGeometry: Object.fromEntries(
      Object.keys(runs[0].largestGeometry).map((stage) =>
        [stage, metric((r) => r.largestGeometry[stage])]),
    ),
    firstOrbitFps: metric((r) => r.orbit.fps),
    largestOrbitFps: metric((r) => r.largestOrbit.fps),
    largestOrbitP95Ms: metric((r) => r.largestOrbit.intervalP95Ms),
    baselinePrivateMiB: metric((r) => mib(r.memory.baselinePrivateBytes)),
    peakPrivateMiB: metric((r) => mib(r.memory.peakPrivateBytes)),
    peakLoadingPrivateMiB: metric((r) => mib(r.memory.peakLoadingPrivateBytes)),
    peakNativePrivateMiB: metric((r) => mib(r.memory.peakNativePrivateBytes)),
    retainedGeometryMiB: mib(runs[0].retainedGeometryBytes),
    activeGeometryMiB: mib(runs[0].activeGeometryBytes),
    renderer: runs[0].renderer,
  }, null, 2));
}
