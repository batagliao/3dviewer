import { describe, expect, it } from "vitest";
import { createLatestRequest } from "./latestRequest";

describe("latest request", () => {
  it("ignores earlier requests even when they complete last", async () => {
    const requests = createLatestRequest();
    let finishFirst!: () => void;
    const firstResult = new Promise<void>((resolve) => { finishFirst = resolve; });
    const committed: string[] = [];
    async function load(name: string, result: Promise<void>) {
      const isCurrent = requests.start();
      await result;
      if (isCurrent()) committed.push(name);
    }
    const first = load("first", firstResult);
    await load("second", Promise.resolve());
    finishFirst();
    await first;
    expect(committed).toEqual(["second"]);
  });

  it("invalidates pending work when selection is cleared or the viewport is destroyed", () => {
    const requests = createLatestRequest();
    const isCurrent = requests.start();
    requests.invalidate();
    expect(isCurrent()).toBe(false);
  });
});
