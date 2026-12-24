import express, { type Express } from "express";
import fs from "fs";
import { type Server } from "http";
import { nanoid } from "nanoid";
import path from "path";
import { createServer as createViteServer, type InlineConfig } from "vite";
import viteConfig from "../../vite.config";

export async function setupVite(
  app: Express,
  server: Server,
  testConfig: Pick<InlineConfig, "optimizeDeps"> = {}
) {
  const appPort = Number(process.env.PORT) || 3000;
  const isManusPreview = Boolean(process.env.MANUS_PROJECT_ID);
  const serverOptions = {
    middlewareMode: true,
    port: appPort,
    hmr: { server, ...(isManusPreview ? { clientPort: 443 } : {}) },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    optimizeDeps: { ...viteConfig.optimizeDeps, ...testConfig.optimizeDeps },
    configFile: false,
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "../..",
        "client",
        "index.html"
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`
      );
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
  return vite;
}

export function serveStatic(app: Express) {
  const distPath =
    process.env.NODE_ENV === "development"
      ? path.resolve(import.meta.dirname, "../..", "dist", "public")
      : path.resolve(import.meta.dirname, "public");
  if (!fs.existsSync(distPath)) {
    console.error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }

  app.use(express.static(distPath));

  // fall through to index.html if the file doesn't exist
  app.use("*", (_req, res) => {
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
