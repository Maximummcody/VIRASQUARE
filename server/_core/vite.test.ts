import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ViteDevServer } from "vite";
import { setupVite } from "./vite";

let server: Server | undefined;
let vite: ViteDevServer | undefined;

afterEach(async () => {
  await vite?.waitForRequestsIdle();
  await vite?.close();
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
  }
  server = undefined;
  vite = undefined;
  vi.unstubAllEnvs();
});

async function readViteClient(managedPreview: boolean) {
  const app = express();
  server = createServer(app);
  await new Promise<void>(resolve => server!.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  vi.stubEnv("PORT", String(port));
  vi.stubEnv("MANUS_PROJECT_ID", managedPreview ? "preview-test-project" : "");
  vite = await setupVite(app, server, { optimizeDeps: { noDiscovery: true, include: [] } });
  const response = await fetch(`http://127.0.0.1:${port}/@vite/client`);
  expect(response.status).toBe(200);
  return { text: await response.text(), port };
}

describe("Vite middleware HMR configuration", () => {
  it("uses secure Preview port 443 without pinning a stale browser hostname", async () => {
    const { text, port } = await readViteClient(true);
    expect(text).toContain("const hmrPort = 443;");
    expect(text).toContain("null || importMetaUrl.hostname");
    expect(text).toContain(`const directSocketHost = "localhost:${port}/";`);
    expect(text).not.toContain("localhost:5173/");
  }, 20000);

  it("keeps same-origin local defaults and aligns the fallback with the real app port", async () => {
    const { text, port } = await readViteClient(false);
    expect(text).toContain("const hmrPort = null;");
    expect(text).toContain(`const directSocketHost = "localhost:${port}/";`);
    expect(text).not.toContain("localhost:5173/");
  }, 20000);
});
