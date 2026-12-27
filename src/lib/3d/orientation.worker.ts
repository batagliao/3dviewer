import { Vector3 } from "three";
import { Support, bestSupport, candidates } from "./orientation";

let options: Support[];
self.onmessage = ({ data }) => {
  if (data.sample || data.normal) {
    const normals = data.normal ? [new Vector3().fromArray(data.normal)] : candidates(data.sample);
    options = normals.map(n => new Support(n, data.tolerance));
  } else {
    for (const option of options) option.scan(data.chunk);
  }
  if (data.last) {
    const best = bestSupport(options);
    self.postMessage({ normal: best.normal.toArray(), depth: best.depth });
  } else self.postMessage(null);
};
