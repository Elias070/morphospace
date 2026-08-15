import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Morphospace laboratory", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Morphospace — Emergence Laboratory<\/title>/i);
  assert.match(html, /MORPHOSPACE/);
  assert.match(html, /CYCLIC/);
  assert.match(html, /PHYSARUM/);
  assert.match(html, /PARTICLE LIFE/);
  assert.match(html, /SAVE SPECIMEN/);
  assert.match(html, /Interactive Cyclic CA simulation/);
  assert.doesNotMatch(html, /Your site is taking shape|react-loading-skeleton/i);
});

test("ships GPU kernels, mutation controls and a local archive", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const layout = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const packageJson = await readFile(new URL("../package.json", import.meta.url), "utf8");

  assert.match(page, /getContext\("webgl2"/);
  assert.match(page, /const CA_UPDATE/);
  assert.match(page, /const PHYS_AGENT_UPDATE/);
  assert.match(page, /const PARTICLE_UPDATE/);
  assert.match(page, /setInterval\(mutate, 9000\)/);
  assert.match(page, /morphospace-specimens/);
  assert.match(page, /toDataURL\("image\/jpeg"/);
  assert.match(layout, /Morphospace — Emergence Laboratory/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});
