import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";

import { hashPassword } from "./auth.js";
import { seedDemoWorkspace, store } from "./store.js";
import productsRouter from "./routes/products.js";
import companiesRouter from "./routes/companies.js";
import usersRouter from "./routes/users.js";
import projectsRouter from "./routes/projects.js";
import drawingsRouter from "./routes/drawings.js";
import drawingProductsRouter from "./routes/drawingProducts.js";
import bomRouter from "./routes/bom.js";
import templatesRouter from "./routes/templates.js";
import laminatesRouter from "./routes/laminates.js";
import coresRouter from "./routes/cores.js";
import cadcraftRouter from "./routes/cadcraft.js";
import pipelineRouter from "./routes/pipeline.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const FRONTEND_DIR = path.join(ROOT_DIR, "frontend");
const DIST_DIR = path.join(FRONTEND_DIR, "dist");
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === "production";

seedDemoWorkspace(hashPassword);

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "ScriptedLines API",
    version: "1.0.0",
    mode: "in-memory",
    laminates_loaded: store.laminates.length,
    variants_loaded: store.laminateVariants.length,
  });
});

app.use("/api", productsRouter);
app.use("/api", companiesRouter);
app.use("/api", usersRouter);
app.use("/api", projectsRouter);
app.use("/api", drawingsRouter);
app.use("/api", drawingProductsRouter);
app.use("/api", bomRouter);
app.use("/api", templatesRouter);
app.use("/api", laminatesRouter);
app.use("/api", coresRouter);
app.use("/api", cadcraftRouter);
app.use("/api", pipelineRouter);

const DOCS_DIR = path.join(ROOT_DIR, "docs");
app.use("/docs", express.static(DOCS_DIR));

async function start() {
  if (isProd && fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.use((req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      res.sendFile(path.join(DIST_DIR, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      root: FRONTEND_DIR,
      configFile: path.join(FRONTEND_DIR, "vite.config.js"),
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.use((err, _req, res, _next) => {
    console.error("[Server error]", err);
    res.status(500).json({ detail: "Internal server error" });
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `✔ ScriptedLines listening on http://0.0.0.0:${PORT} (${isProd ? "production" : "development"}, ${store.laminates.length} laminates / ${store.laminateVariants.length} variants loaded)`
    );
  });
}

start().catch((err) => {
  console.error("Failed to start ScriptedLines server:", err);
  process.exit(1);
});
