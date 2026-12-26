// Injected by the local benchmark runner. Only the file picker is simulated;
// mesh commands, canvas rendering and UI navigation go through the real app.
(() => {
  const now = () => performance.now();
  const loads = [];
  const requests = [];
  let cancellations = 0;
  let nextFile;
  let draws = 0;
  let lastDraw = 0;
  const fetch = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const command = decodeURIComponent(url.pathname.slice(1));
    if (url.hostname === "ipc.localhost" && command === "plugin:dialog|open") {
      return new Response(JSON.stringify(nextFile), {
        headers: { "Content-Type": "application/json", "Tauri-Response": "ok" },
      });
    }
    if (url.hostname === "ipc.localhost" && command === "cancel_model_prefetch") cancellations++;
    const measured = url.hostname === "ipc.localhost"
      && (command === "begin_model_load" || command === "load_model_plate");
    if (!measured) return fetch(input, options);
    const args = JSON.parse(options.body);
    const plate = args.index ?? 0;
    const speculative = !!args.prefetch;
    requests.push({ plate, speculative });
    const start = now();
    const response = await fetch(input, options);
    const headers = now();
    const read = response.arrayBuffer.bind(response);
    response.arrayBuffer = async () => {
      const buffer = await read();
      loads.push({
        plate, speculative,
        headersMs: headers - start,
        bodyMs: now() - headers,
        responseBytes: buffer.byteLength,
      });
      return buffer;
    };
    return response;
  };

  for (const name of ["drawArrays", "drawElements"]) {
    const draw = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...args) {
      const result = draw.apply(this, args);
      if (this.canvas === document.querySelector(".viewport-wrap canvas")) {
        draws++;
        lastDraw = now();
      }
      return result;
    };
  }

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const button = (text) => [...document.querySelectorAll("button")].find((element) => element.textContent.trim() === text);
  const status = () => document.querySelector(".statusbar span:nth-child(2)").textContent.trim();
  const waitFor = async (check) => {
    const deadline = now() + 15_000;
    while (!check()) {
      if (now() > deadline) throw new Error(`Timed out: ${status()}`);
      await pause(5);
    }
  };
  const display = async (click, ready) => {
    const before = draws;
    const start = now();
    click();
    await waitFor(() => ready() && draws > before);
    return lastDraw - start; // Includes RAF scheduling, excludes GPU completion.
  };
  const navigate = (direction) => document.querySelector(`[aria-label="${direction} plate"]`).click();
  const go = (direction, number) => display(
    () => navigate(direction), () => status().startsWith(`Plate ${number}/9`),
  );

  window.viewerAppProbe = {
    async run(path, round, mode) {
      nextFile = path;
      const multi = path.endsWith(".3mf");
      const firstDrawMs = await display(
        () => button("Open file").click(),
        () => status().startsWith(multi ? "Plate 1/9" : "Loaded "),
      );
      const startIdle = draws;
      if (!multi) await pause(1000);
      else if (mode === "--app-priority") {
        await waitFor(() => requests.some(({ speculative }) => speculative));
        await pause(20);
      } else if (mode === "--app") {
        await waitFor(() => loads.some(({ speculative }) => speculative));
        await pause(250);
      }
      const openingDraws = draws - startIdle;
      const expectedIdle = multi && mode !== "--app-cold" ? "0,1" : "0";
      if (openingDraws !== 0 || requests.map(({ plate }) => plate).join() !== expectedIdle) {
        throw new Error(`Unexpected idle draws or plate requests: ${openingDraws}, ${JSON.stringify(requests)}`);
      }
      let coldNextMs, prefetchedNextMs, cancelledToSelectionMs;
      if (multi && mode === "--app") {
        prefetchedNextMs = await go("Next", 2);
        if (requests.length !== 2) throw new Error("The prefetched plate was requested again");
      } else if (multi && mode === "--app-cold") {
        coldNextMs = await go("Next", 2);
        if (requests.length !== 2 || requests[1].speculative) throw new Error("Expected a foreground plate load");
      } else if (multi) {
        cancelledToSelectionMs = await go("Previous", 9);
        if (cancellations !== 1 || requests.map(({ plate }) => plate).join() !== "0,1,8" ||
            loads.some(({ speculative }) => speculative)) {
          throw new Error(`The speculative request was not preempted: ${JSON.stringify({ requests, loads, cancellations })}`);
        }
      }
      const canvas = document.querySelector(".viewport-wrap canvas");
      const beforeWheel = draws;
      canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, cancelable: true }));
      await waitFor(() => draws > beforeWheel);
      await pause(250);
      const beforeIdle = draws;
      await pause(300);
      if (draws !== beforeIdle) throw new Error("Rendering did not settle after zoom");
      for (const setting of ["Grid", "Axes", "Wireframe", "Solid", "☀ Light"]) {
        await display(() => button(setting).click(), () => true);
      }
      return {
        path, round, mode, firstDrawMs, coldNextMs, prefetchedNextMs, cancelledToSelectionMs,
        openingDraws, viewport: [canvas.width, canvas.height], loads: [...loads], requests: [...requests], cancellations,
      };
    },
  };
})();
