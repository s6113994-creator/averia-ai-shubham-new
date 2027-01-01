import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import { componentTagger } from "lovable-tagger";
import { verifyGenesisProjectFiles } from "./server/genesisVerify";
import dailyNewsSyncHandler from "./api/cron/daily-news-sync";
import searchSyncHandler from "./api/news/search-sync";
import verifyUploadHandler from "./api/news/verify-upload";

function genesisVerifyPlugin(): Plugin {
  const attachMiddleware = (middlewares: { use: (path: string, handler: (req: any, res: any, next: () => void) => void) => void }) => {
    middlewares.use("/api/genesis/verify", async (req, res, next) => {
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== "POST") {
        next();
        return;
      }
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const raw = Buffer.concat(chunks).toString("utf8");
        const payload = raw ? JSON.parse(raw) : {};
        const files = Array.isArray(payload.files) ? payload.files : [];
        const result = await verifyGenesisProjectFiles(files, payload.manifest);
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(result));
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Verification error";
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: false, errors: [{ file: "request", line: 1, message, rule: "request-parse" }] }));
      }
    });

    middlewares.use("/api/cron/daily-news-sync", async (req, res, next) => {
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== "GET" && req.method !== "POST") {
        next();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const urlObj = new URL(req.url || "/", "http://localhost");
      const query = Object.fromEntries(urlObj.searchParams.entries());
      const adaptedReq = {
        method: req.method,
        headers: req.headers,
        query,
        body: raw || "{}",
      };
      const adaptedRes = {
        statusCode: 200,
        setHeader(k: string, v: string) { res.setHeader(k, v); },
        status(code: number) { this.statusCode = code; return this; },
        json(data: unknown) {
          res.statusCode = this.statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        },
        end(body?: string) {
          res.statusCode = this.statusCode;
          res.end(body);
        },
      };
      await dailyNewsSyncHandler(adaptedReq, adaptedRes);
    });

    middlewares.use("/api/news/search-sync", async (req, res, next) => {
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== "GET" && req.method !== "POST") {
        next();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const urlObj = new URL(req.url || "/", "http://localhost");
      const query = Object.fromEntries(urlObj.searchParams.entries());
      const adaptedReq = {
        method: req.method,
        headers: req.headers,
        query,
        body: raw || "{}",
      };
      const adaptedRes = {
        statusCode: 200,
        setHeader(k: string, v: string) { res.setHeader(k, v); },
        status(code: number) { this.statusCode = code; return this; },
        json(data: unknown) {
          res.statusCode = this.statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        },
        end(body?: string) {
          res.statusCode = this.statusCode;
          res.end(body);
        },
      };
      await searchSyncHandler(adaptedReq, adaptedRes);
    });

    middlewares.use("/api/news/verify-upload", async (req, res, next) => {
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== "POST") {
        next();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const urlObj = new URL(req.url || "/", "http://localhost");
      const query = Object.fromEntries(urlObj.searchParams.entries());
      const adaptedReq = {
        method: req.method,
        headers: req.headers,
        query,
        body: raw || "{}",
      };
      const adaptedRes = {
        statusCode: 200,
        setHeader(k: string, v: string) { res.setHeader(k, v); },
        status(code: number) { this.statusCode = code; return this; },
        json(data: unknown) {
          res.statusCode = this.statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        },
        end(body?: string) {
          res.statusCode = this.statusCode;
          res.end(body);
        },
      };
      await verifyUploadHandler(adaptedReq, adaptedRes);
    });
  };

  return {
    name: "averia-genesis-verify-middleware",
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

function versionManifestPlugin(buildHash: string): Plugin {
  return {
    name: "averia-version-manifest",
    apply: "build",
    closeBundle() {
      const outDir = path.resolve(__dirname, "dist");
      if (!fs.existsSync(outDir)) return;
      const manifest = {
        version: "1.0.2",
        buildHash,
        buildTime: new Date().toISOString(),
      };
      fs.writeFileSync(path.join(outDir, "version.json"), JSON.stringify(manifest, null, 2), "utf8");
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const buildHash = `${Date.now()}`;
  return {
    define: {
      __APP_BUILD_HASH__: JSON.stringify(buildHash),
      __APP_VERSION__: JSON.stringify("1.0.2"),
    },
    server: {
      host: "::",
      port: 8080,
      hmr: {
        overlay: false,
      },
    },
    plugins: [
      react(),
      genesisVerifyPlugin(),
      versionManifestPlugin(buildHash),
      mode === "development" && componentTagger(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
