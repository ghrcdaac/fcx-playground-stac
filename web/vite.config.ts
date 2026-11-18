import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";

// CesiumJS loads web workers, images and styles at runtime from CESIUM_BASE_URL
// (see src/cesium-base.ts). In development they are served straight from node_modules;
// for a production build we copy them next to the app, together with the STAC catalog
// that the Python package writes to ../catalog.
const cesiumBuild = "node_modules/cesium/Build/Cesium";
const catalogDir = resolve(import.meta.dirname, "../catalog");

/** Dev only: serve ../catalog at /catalog so a rebuilt catalog shows up on reload. */
function serveCatalog(): Plugin {
  return {
    name: "serve-catalog",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/catalog", async (req, res, next) => {
        const path = resolve(catalogDir, `.${decodeURIComponent(req.url?.split("?")[0] ?? "/")}`);
        if (!path.startsWith(catalogDir + sep) || !path.endsWith(".json")) return next();
        try {
          const body = await readFile(path);
          res.setHeader("Content-Type", "application/json");
          res.end(body);
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
  };
}

export default defineConfig({
  base: "./", // relative paths: the build works from any folder or static host
  plugins: [
    react(),
    serveCatalog(),
    // Build only: in development these files are served directly (see above).
    ...viteStaticCopy({
      targets: [
        // Glob the files, then strip "node_modules/cesium/Build/Cesium" (4 folders).
        {
          src: `${cesiumBuild}/{Workers,ThirdParty,Assets,Widgets}/**/*`,
          dest: "cesium",
          rename: { stripBase: 4 },
        },
        { src: "../catalog/**/*.json", dest: "catalog", rename: { stripBase: 1 } },
      ],
    }).filter((plugin) => plugin.apply !== "serve"),
  ],
  build: { chunkSizeWarningLimit: 6000 }, // CesiumJS is one large module by design
});
