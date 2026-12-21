/** Invalidate earlier asynchronous work when a new selection is made. */
export function createLatestRequest() {
  let generation = 0;
  return {
    start() {
      const current = ++generation;
      return () => current === generation;
    },
    invalidate() {
      generation++;
    }
  };
}
