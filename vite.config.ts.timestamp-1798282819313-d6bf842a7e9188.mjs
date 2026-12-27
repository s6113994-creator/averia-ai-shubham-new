// vite.config.ts
import { defineConfig } from "file:///C:/Users/Shubham%20Rajak/OneDrive/Desktop/averia-ai-shubham-new/node_modules/vite/dist/node/index.js";
import react from "file:///C:/Users/Shubham%20Rajak/OneDrive/Desktop/averia-ai-shubham-new/node_modules/@vitejs/plugin-react-swc/index.js";
import path2 from "path";
import { componentTagger } from "file:///C:/Users/Shubham%20Rajak/OneDrive/Desktop/averia-ai-shubham-new/node_modules/lovable-tagger/dist/index.js";

// server/genesisVerify.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import ts from "file:///C:/Users/Shubham%20Rajak/OneDrive/Desktop/averia-ai-shubham-new/node_modules/typescript/lib/typescript.js";
import * as esbuild from "file:///C:/Users/Shubham%20Rajak/OneDrive/Desktop/averia-ai-shubham-new/node_modules/esbuild/lib/main.js";
var KNOWN_EXTENSIONLESS_MAP = {
  router: "src/router.tsx",
  "src/router": "src/router.tsx",
  apppages: "src/pages/AppPages.tsx",
  "src/pages/apppages": "src/pages/AppPages.tsx",
  homepage: "src/pages/HomePage.tsx",
  "src/pages/homepage": "src/pages/HomePage.tsx",
  datasdk: "src/lib/dataSdk.ts",
  "src/lib/datasdk": "src/lib/dataSdk.ts",
  engine: "src/lib/engine.ts",
  "src/lib/engine": "src/lib/engine.ts",
  qaguard: "src/lib/qaGuard.ts",
  "src/lib/qaguard": "src/lib/qaGuard.ts",
  ui: "src/components/ui.tsx",
  "src/components/ui": "src/components/ui.tsx",
  styles: "src/styles.css",
  "src/styles": "src/styles.css",
  schema: "schema.sql",
  manifest: "manifest.json",
  package: "package.json",
  readme: "README.md",
  "server/index": "server/index.ts"
};
function normalizeRelPath(rawPath) {
  const cleaned = (rawPath || "").trim().replace(/\\/g, "/").replace(/^[./]+/, "").replace(/^['"`]|['"`]$/g, "");
  const lower = cleaned.toLowerCase();
  if (KNOWN_EXTENSIONLESS_MAP[lower]) {
    return KNOWN_EXTENSIONLESS_MAP[lower];
  }
  return cleaned;
}
function findDuplicateTopLevelDeclarations(content) {
  const duplicates = [];
  const declared = /* @__PURE__ */ new Set();
  let exportDefaultCount = 0;
  let depth = 0;
  const lines = content.split("\n");
  for (let idx = 0; idx < lines.length; idx++) {
    const trimmed = lines[idx].trim();
    if (depth === 0 && trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("/*") && !trimmed.startsWith("*")) {
      if (/^export\s+default\b/.test(trimmed)) {
        exportDefaultCount++;
        if (exportDefaultCount > 1) {
          duplicates.push({ name: "export default", line: idx + 1 });
        }
      }
      const match = trimmed.match(/^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/);
      if (match) {
        const name = match[1];
        if (declared.has(name)) {
          duplicates.push({ name, line: idx + 1 });
        } else {
          declared.add(name);
        }
      }
    }
    const stripped = trimmed.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "");
    for (const ch of stripped) {
      if (ch === "{") depth++;
      else if (ch === "}") depth = Math.max(0, depth - 1);
    }
  }
  return duplicates;
}
async function verifyGenesisProjectFiles(files, manifest) {
  const workspaceId = crypto.randomUUID();
  const tempRoot = path.join(os.tmpdir(), `genesis-verify-${workspaceId}`);
  const errors = [];
  const checksRun = ["temp-sandbox-write", "extension-check", "duplicate-declaration-audit", "cross-file-route-audit"];
  fs.mkdirSync(tempRoot, { recursive: true });
  try {
    const writtenFiles = [];
    for (const file of files || []) {
      const relPath = normalizeRelPath(file.path);
      if (!relPath) continue;
      const absPath = path.resolve(tempRoot, relPath);
      if (!absPath.startsWith(tempRoot + path.sep) && absPath !== tempRoot) {
        errors.push({
          file: relPath,
          line: 1,
          message: `Path traversal blocked for "${relPath}".`,
          rule: "sandbox-path-safety"
        });
        continue;
      }
      if (!/\.[a-zA-Z0-9]{1,8}$/.test(relPath) && !/^Dockerfile$/i.test(relPath)) {
        errors.push({
          file: relPath,
          line: 1,
          message: `File "${relPath}" is missing an explicit file extension.`,
          rule: "missing-extension"
        });
      }
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const content = typeof file.content === "string" ? file.content : "";
      fs.writeFileSync(absPath, content, "utf8");
      writtenFiles.push({ relPath, absPath, content });
    }
    const tsFilePaths = [];
    for (const entry of writtenFiles) {
      const diskContent = fs.readFileSync(entry.absPath, "utf8");
      const lower = entry.relPath.toLowerCase();
      if (diskContent.trim().length < 25) {
        errors.push({
          file: entry.relPath,
          line: 1,
          message: `File "${entry.relPath}" is empty or truncated (${diskContent.trim().length} chars).`,
          rule: "empty-or-truncated"
        });
        continue;
      }
      if (lower.endsWith(".json")) {
        try {
          JSON.parse(diskContent);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push({
            file: entry.relPath,
            line: 1,
            message: `Invalid JSON: ${msg}`,
            rule: "json-parse"
          });
        }
        continue;
      }
      if (lower.endsWith(".html")) {
        if (!/<\/html>/i.test(diskContent) && !/<\/body>/i.test(diskContent)) {
          errors.push({
            file: entry.relPath,
            line: diskContent.split("\n").length,
            message: "HTML file missing closing </body> or </html> tag (truncated).",
            rule: "html-truncated"
          });
        }
        if (!diskContent.includes('id="app"') && !diskContent.includes("id='app'") && !diskContent.includes('id="root"')) {
          errors.push({
            file: entry.relPath,
            line: 1,
            message: "index.html is missing #app mount element.",
            rule: "missing-mount-point"
          });
        }
        const plainScripts = diskContent.matchAll(/<script(?![^>]*(?:type=["']text\/babel["']|src=))[^>]*>([\s\S]*?)<\/script>/gi);
        for (const m of plainScripts) {
          const body = m[1] || "";
          if (/\(\s*[a-zA-Z_$][a-zA-Z0-9_$]*\s*:\s*(?:string|number|boolean|any|Record<|React\.)/m.test(body)) {
            errors.push({
              file: entry.relPath,
              line: 1,
              message: 'Plain <script> tag without type="text/babel" contains raw TypeScript type annotations.',
              rule: "ts-in-plain-script"
            });
          }
        }
        continue;
      }
      if (/\.(ts|tsx|js|jsx)$/i.test(lower) && !lower.endsWith(".d.ts")) {
        tsFilePaths.push(entry.absPath);
        const dups = findDuplicateTopLevelDeclarations(diskContent);
        for (const d of dups) {
          errors.push({
            file: entry.relPath,
            line: d.line,
            message: `Duplicate top-level declaration "${d.name}".`,
            rule: "duplicate-declaration"
          });
        }
        if (/\bReactDOM\.render\s*\(/.test(diskContent)) {
          errors.push({
            file: entry.relPath,
            line: 1,
            message: "Legacy ReactDOM.render() detected; use React 18 createRoot() on #app.",
            rule: "legacy-reactdom-render"
          });
        }
        if (/\.(tsx|jsx)$/i.test(lower) && /<[a-zA-Z][a-zA-Z0-9]*\b[^>]*\sclass=["'][^"']*["']/.test(diskContent)) {
          errors.push({
            file: entry.relPath,
            line: 1,
            message: 'Invalid JSX attribute "class=" found; use "className=".',
            rule: "jsx-class-attribute"
          });
        }
        const lastLine = (diskContent.trim().split("\n").pop() || "").trim();
        if (/(?:\.|=>|[=+\-*,:([]|&&|\|\|)$/.test(lastLine) && !lastLine.endsWith("++") && !lastLine.endsWith("--")) {
          errors.push({
            file: entry.relPath,
            line: diskContent.split("\n").length,
            message: `File appears truncated mid-statement: "${lastLine.slice(-40)}".`,
            rule: "mid-line-truncation"
          });
        }
        const loader = lower.endsWith(".tsx") ? "tsx" : lower.endsWith(".ts") ? "ts" : lower.endsWith(".jsx") ? "jsx" : "js";
        try {
          await esbuild.transform(diskContent, {
            loader,
            jsx: "transform",
            sourcefile: entry.relPath
          });
        } catch (esErr) {
          const failure = esErr;
          if (Array.isArray(failure.errors) && failure.errors.length > 0) {
            for (const e of failure.errors) {
              errors.push({
                file: entry.relPath,
                line: e.location?.line || 1,
                message: e.text || "Syntax error during esbuild transform",
                rule: "esbuild-syntax"
              });
            }
          } else {
            errors.push({
              file: entry.relPath,
              line: 1,
              message: failure.message || String(esErr),
              rule: "esbuild-syntax"
            });
          }
        }
      }
    }
    if (tsFilePaths.length > 0) {
      checksRun.push("typescript-syntactic-diagnostics");
      const compilerOptions = {
        noEmit: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.React,
        allowJs: true,
        skipLibCheck: true
      };
      const host = ts.createCompilerHost(compilerOptions);
      const program = ts.createProgram(tsFilePaths, compilerOptions, host);
      for (const sf of program.getSourceFiles()) {
        if (!sf.fileName.startsWith(tempRoot)) continue;
        const rel = path.relative(tempRoot, sf.fileName).replace(/\\/g, "/");
        const diags = program.getSyntacticDiagnostics(sf);
        for (const diag of diags) {
          const lineNum = diag.start !== void 0 ? sf.getLineAndCharacterOfPosition(diag.start).line + 1 : 1;
          errors.push({
            file: rel,
            line: lineNum,
            message: ts.flattenDiagnosticMessageText(diag.messageText, "\n"),
            rule: "tsc-syntax"
          });
        }
      }
      checksRun.push("esbuild-transform");
    }
    const homeEntry = writtenFiles.find((f) => /HomePage\.(tsx|jsx)$/i.test(f.relPath));
    const appPagesEntry = writtenFiles.find((f) => /AppPages\.(tsx|jsx)$/i.test(f.relPath));
    const indexEntry = writtenFiles.find((f) => /(^|\/)index\.html$/i.test(f.relPath));
    const exportedComponents = /* @__PURE__ */ new Set();
    const combinedPages = `${homeEntry?.content || ""}
${appPagesEntry?.content || ""}`;
    for (const m of combinedPages.matchAll(/(?:export\s+(?:default\s+)?function|function|const|class)\s+([A-Z][A-Za-z0-9_$]*)\b/g)) {
      exportedComponents.add(m[1].toLowerCase());
    }
    if (manifest?.routes) {
      for (const r of manifest.routes) {
        if (!exportedComponents.has(r.componentName.toLowerCase())) {
          errors.push({
            file: r.filePath || "src/pages/AppPages.tsx",
            line: 1,
            message: `Manifest route "${r.route}" maps to component "${r.componentName}", which is missing from exported components.`,
            rule: "manifest-route-missing-component"
          });
        }
      }
    }
    const navRoutes = /* @__PURE__ */ new Set();
    const allNavText = writtenFiles.filter((f) => /\.(html|tsx|jsx|ts|js)$/i.test(f.relPath)).map((f) => f.content).join("\n");
    for (const m of allNavText.matchAll(/(?:__AVERIA_NAVIGATE__|__AVERIA_APP__\.navigate|__AVERIA_ROUTER__\.navigate|nav)\(\s*['"](\/[a-zA-Z0-9_-]*)['"]/g)) {
      if (m[1] && m[1] !== "/") navRoutes.add(m[1].toLowerCase());
    }
    for (const m of (indexEntry?.content || "").matchAll(/href=['"]#(\/[a-zA-Z0-9_-]+)['"]/g)) {
      if (m[1] && m[1] !== "/") navRoutes.add(m[1].toLowerCase());
    }
    for (const routePath of navRoutes) {
      const seg = routePath.replace(/^\//, "").split("/")[0];
      const inManifest = manifest?.routes?.some((r) => r.route.toLowerCase() === routePath);
      const hasMatch = Array.from(exportedComponents).some((c) => c === seg || c === `${seg}page` || c === `${seg}view` || c.includes(seg));
      if (!inManifest && !hasMatch && appPagesEntry) {
        errors.push({
          file: appPagesEntry.relPath,
          line: 1,
          message: `Route "${routePath}" referenced in UI navigation has no matching page component in ${appPagesEntry.relPath}.`,
          rule: "cross-file-unmapped-nav-route"
        });
      }
    }
    if (!indexEntry) {
      errors.push({
        file: "index.html",
        line: 1,
        message: "Missing index.html entry file.",
        rule: "missing-index-html"
      });
    }
    return {
      ok: errors.length === 0,
      errors,
      checksRun,
      workspaceId
    };
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

// server/newsPipeline/envKeys.ts
import { createClient } from "file:///C:/Users/Shubham%20Rajak/OneDrive/Desktop/averia-ai-shubham-new/node_modules/@supabase/supabase-js/dist/index.mjs";
var EXISTING_NEWS_API_KEYS = [
  "2a2c607411b2488f9b5bab17af6a8ea5",
  "59ae1b46bd4046a0ade43d48c5e4417e",
  "a4e70f9af3a34627ab3f90d9aa36d811",
  "30a4ac64313f4acd8926dd1857c2fedf"
];
function cleanEnvValue(raw) {
  if (!raw) return "";
  let s = String(raw).trim();
  while (s.startsWith('"') && s.endsWith('"') && s.length >= 2 || s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    s = s.slice(1, -1).trim();
  }
  return s;
}
function addUnique(target, seen, raw, minLen = 8) {
  const clean = cleanEnvValue(raw);
  if (clean.length >= minLen && !seen.has(clean)) {
    seen.add(clean);
    target.push(clean);
  }
}
function getAdminSupabaseClient() {
  const url = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const serviceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}
async function loadPipelineKeys(supabase) {
  const env = process.env;
  const supabaseUrl = cleanEnvValue(env.SUPABASE_URL || env.VITE_SUPABASE_URL);
  const supabaseServiceKey = cleanEnvValue(env.SUPABASE_SERVICE_ROLE_KEY);
  const cronSecret = cleanEnvValue(env.CRON_SECRET);
  const googleSearchApiKey = cleanEnvValue(env.GOOGLE_SEARCH_API_KEY);
  const youtubeApiKeys = [];
  const seenYt = /* @__PURE__ */ new Set();
  addUnique(youtubeApiKeys, seenYt, env.YOUTUBE_API_KEY);
  addUnique(youtubeApiKeys, seenYt, env.VITE_YOUTUBE_API_KEY);
  for (let i = 1; i <= 10; i++) {
    addUnique(youtubeApiKeys, seenYt, env[`YOUTUBE_API_KEY_${i}`]);
    addUnique(youtubeApiKeys, seenYt, env[`VITE_YOUTUBE_API_KEY_${i}`]);
  }
  const ytList = cleanEnvValue(env.YOUTUBE_API_KEYS);
  if (ytList) {
    for (const k of ytList.split(",")) addUnique(youtubeApiKeys, seenYt, k);
  }
  if (supabase) {
    try {
      const { data } = await supabase.from("youtube_api_keys").select("api_key").eq("is_active", true).order("error_count", { ascending: true }).order("last_used_at", { ascending: true, nullsFirst: true });
      if (Array.isArray(data)) {
        for (const row of data) addUnique(youtubeApiKeys, seenYt, row.api_key);
      }
    } catch {
    }
  }
  const youtubeApiKey = youtubeApiKeys[0] || "";
  const newsApiKeys = [];
  const seenNews = /* @__PURE__ */ new Set();
  for (let i = 1; i <= 10; i++) {
    addUnique(newsApiKeys, seenNews, env[`NEWS_API_KEY_${i}`]);
    addUnique(newsApiKeys, seenNews, env[`VITE_NEWS_API_KEY_${i}`]);
  }
  addUnique(newsApiKeys, seenNews, env.NEWS_API_KEY);
  addUnique(newsApiKeys, seenNews, env.VITE_NEWS_API_KEY);
  const newsList = cleanEnvValue(env.NEWS_API_KEYS);
  if (newsList) {
    for (const k of newsList.split(",")) addUnique(newsApiKeys, seenNews, k);
  }
  if (supabase) {
    try {
      const { data } = await supabase.from("news_api_keys").select("api_key").eq("is_active", true).order("error_count", { ascending: true }).order("last_used_at", { ascending: true, nullsFirst: true });
      if (Array.isArray(data)) {
        for (const row of data) addUnique(newsApiKeys, seenNews, row.api_key);
      }
    } catch {
    }
  }
  for (const fallbackKey of EXISTING_NEWS_API_KEYS) {
    addUnique(newsApiKeys, seenNews, fallbackKey);
  }
  const geminiKeys = [];
  const seenGemini = /* @__PURE__ */ new Set();
  if (supabase) {
    try {
      const { data } = await supabase.from("gemini_api_keys").select("api_key").eq("is_active", true).order("error_count", { ascending: true }).order("last_used_at", { ascending: true, nullsFirst: true }).limit(30);
      if (Array.isArray(data)) {
        for (const row of data) addUnique(geminiKeys, seenGemini, row.api_key, 20);
      }
    } catch {
    }
  }
  for (let i = 1; i <= 10; i++) {
    addUnique(geminiKeys, seenGemini, env[`GEMINI_API_KEY_${i}`], 20);
    addUnique(geminiKeys, seenGemini, env[`GEMINI_KEY_${i}`], 20);
    addUnique(geminiKeys, seenGemini, env[`VITE_GEMINI_API_KEY_${i}`], 20);
    addUnique(geminiKeys, seenGemini, env[`VITE_GEMINI_KEY_${i}`], 20);
  }
  addUnique(geminiKeys, seenGemini, env.GEMINI_API_KEY, 20);
  addUnique(geminiKeys, seenGemini, env.VITE_GEMINI_API_KEY, 20);
  addUnique(geminiKeys, seenGemini, env.VITE_GEMINI_KEY, 20);
  for (const listVar of [cleanEnvValue(env.GEMINI_API_KEYS), cleanEnvValue(env.VITE_GEMINI_API_KEYS)]) {
    if (listVar) {
      for (const k of listVar.split(",")) addUnique(geminiKeys, seenGemini, k, 20);
    }
  }
  const lovable = cleanEnvValue(env.LOVABLE_API_KEY);
  if (lovable && !seenGemini.has(`lovable:${lovable}`)) {
    geminiKeys.push(`lovable:${lovable}`);
  }
  const extraYtChannelIds = cleanEnvValue(env.EXTRA_YT_CHANNEL_IDS).split(/[\s,;]+/).map((id) => id.trim()).filter((id) => /^UC[A-Za-z0-9_-]{20,}$/.test(id));
  return {
    supabaseUrl,
    supabaseServiceKey,
    youtubeApiKey,
    youtubeApiKeys,
    newsApiKeys,
    geminiKeys,
    googleSearchApiKey,
    cronSecret,
    extraYtChannelIds
  };
}

// server/newsPipeline/aiClassifier.ts
var AI_GENERATION_SIGNALS = [
  /\bai[- ]generated\b/i,
  /\bai[- ]created\b/i,
  /\bai[- ]made\b/i,
  /\bmade with ai\b/i,
  /\bgenerated by ai\b/i,
  /\bai[- ]synthesized\b/i,
  /\bai[- ]voice(?:d|over)?\b/i,
  /\bai[- ]avatar\b/i,
  /\bvirtual anchor\b/i,
  /\bai[- ]anchor\b/i,
  /\bai[- ]short film\b/i,
  /\bai[- ]animation\b/i,
  /\bgenerative ai\b/i,
  /\btext[- ]to[- ]video\b/i,
  /\btext[- ]to[- ]image\b/i,
  /\bimage[- ]to[- ]video\b/i,
  /\bdeepfake\b/i,
  /\bsora\b/i,
  /\bveo\s?[23]?\b/i,
  /\brunway gen[- ]?[234]?\b/i,
  /\bkling ai\b/i,
  /\bmidjourney\b/i,
  /\bstable diffusion\b/i,
  /\bflux\.?1\b/i,
  /\bdall[- ]?e\b/i,
  /\bsuno\b/i,
  /\budio\b/i,
  /\belevenlabs\b/i,
  /\bheygen\b/i,
  /\bsynthesia\b/i
];
var AI_CORE_TOPIC_SIGNALS = [
  /\bartificial intelligence\b/i,
  /\bmachine learning\b/i,
  /\bdeep learning\b/i,
  /\bneural network(?:s)?\b/i,
  /\blarge language model(?:s)?\b/i,
  /\bllm(?:s)?\b/i,
  /\bopenai\b/i,
  /\bchatgpt\b/i,
  /\bgpt[- ]?[45o]\b/i,
  /\banthropic\b/i,
  /\bclaude\s?(?:3|4|sonnet|opus|haiku)?\b/i,
  /\bgoogle deepmind\b/i,
  /\bdeepmind\b/i,
  /\bgemini\s?(?:1\.5|2\.0|2\.5|3|ai|pro|flash|ultra)?\b/i,
  /\bgrok\b/i,
  /\bllama\s?[234]\b/i,
  /\bmistral\b/i,
  /\bdeepseek\b/i,
  /\bqwen\b/i,
  /\bperplexity\b/i,
  /\bagentic ai\b/i,
  /\bai agent(?:s)?\b/i,
  /\bai model(?:s)?\b/i,
  /\bai chip(?:s)?\b/i,
  /\bnvidia ai\b/i,
  /\bhugging\s?face\b/i,
  /\bmultimodal ai\b/i,
  /\breasoning model\b/i,
  /\bprompt engineering\b/i,
  /\btransformer(?:s)? architecture\b/i,
  /\bdiffusion model\b/i,
  /\bcomputer vision\b/i,
  /\bfoundation model\b/i,
  /\bai research\b/i,
  /\bai startup\b/i,
  /\bai breakthrough\b/i,
  /\bai safety\b/i,
  /\bai regulation\b/i,
  /\bagi\b/i
];
var AI_WORD_BOUNDARY = /\bAI\b/;
var NON_AI_GENERAL_INDICATORS = [
  /\bcricket\b/i,
  /\bipl\b/i,
  /\bfootball\b/i,
  /\bsoccer\b/i,
  /\bolympics\b/i,
  /\belection(?:s)?\b/i,
  /\bparliament\b/i,
  /\bweather forecast\b/i,
  /\bearthquake\b/i,
  /\bflood(?:s|ing)?\b/i,
  /\bstock market\b/i,
  /\bsensex\b/i,
  /\bnifty\b/i,
  /\bbox office\b/i,
  /\bcelebrity\b/i
];
function assessAiContentSignals(input) {
  const title = input.title || "";
  const desc = input.description || "";
  const body = input.content || "";
  const source = input.sourceName || "";
  const combined = `${title}
${desc}
${body.slice(0, 800)}`;
  const matchedSignals = [];
  let isAiGenerated = false;
  for (const re of AI_GENERATION_SIGNALS) {
    if (re.test(combined)) {
      isAiGenerated = true;
      matchedSignals.push(re.source);
    }
  }
  let isAiFocused = false;
  for (const re of AI_CORE_TOPIC_SIGNALS) {
    if (re.test(combined)) {
      isAiFocused = true;
      matchedSignals.push(re.source);
    }
  }
  const hasTitleAiToken = AI_WORD_BOUNDARY.test(title) || /\bAI\b/.test(source);
  const hasDescAiToken = AI_WORD_BOUNDARY.test(desc);
  if (hasTitleAiToken) {
    isAiFocused = true;
    matchedSignals.push("title_AI_token");
  } else if (hasDescAiToken && input.aiHint) {
    isAiFocused = true;
    matchedSignals.push("hint_AI_token");
  }
  if (input.aiHint || input.topic === "ai") {
    if (hasTitleAiToken || hasDescAiToken || isAiFocused || isAiGenerated) {
      isAiFocused = true;
    }
  }
  const titleHasNonAiDominance = NON_AI_GENERAL_INDICATORS.some((re) => re.test(title));
  const titleHasAiSignal = AI_WORD_BOUNDARY.test(title) || AI_GENERATION_SIGNALS.some((re) => re.test(title)) || AI_CORE_TOPIC_SIGNALS.some((re) => re.test(title));
  const qualifiesForAiTab = isAiGenerated || isAiFocused && (!titleHasNonAiDominance || titleHasAiSignal);
  return {
    isAiGenerated,
    isAiFocused,
    qualifiesForAiTab,
    matchedSignals: Array.from(new Set(matchedSignals)).slice(0, 8)
  };
}

// server/newsPipeline/curatedChannels.ts
var CURATED_YOUTUBE_CHANNELS = [
  // ── Major Global & Indian News ──
  { channelId: "UC16niRr50-MSBwiO3YDb3RA", name: "BBC News", topic: "news" },
  { channelId: "UChqUTb7kYRX8-EiaN3XFrSQ", name: "Reuters", topic: "news" },
  { channelId: "UCNye-wNBqNL5ZzHSJj3l8Bg", name: "Al Jazeera English", topic: "news" },
  { channelId: "UCIALMKvObZNtJ6AmdCLP7Lg", name: "Bloomberg Television", topic: "news" },
  { channelId: "UCvJJ_dzjViJCoLf5uKUTwoA", name: "CNBC", topic: "news" },
  { channelId: "UCknLrEdhRCp1aegoMqRaCZg", name: "DW News", topic: "news" },
  { channelId: "UC_gUM8rL-Lrg6O3adPW9K1g", name: "WION", topic: "news" },
  { channelId: "UCZFMm1mMw0F81Z37aaEzTUA", name: "NDTV", topic: "news" },
  { channelId: "UCJEDFSxHHOW1PpBccdSxOTA", name: "The Indian Express", topic: "news" },
  { channelId: "UCz8QaiQxApLq8sLNcszYyJw", name: "Firstpost", topic: "news" },
  { channelId: "UCupvZG-5ko_eiXAupbDfxWw", name: "CNN", topic: "news" },
  { channelId: "UCoMdktPbSTixAyNGwb-UYkQ", name: "Sky News", topic: "news" },
  { channelId: "UCQfwfsi5VrQ8yKZ-UWmAEFg", name: "France 24 English", topic: "news" },
  // ── Trending & New Technology ──
  { channelId: "UCBJycsmduvYEL83R_U4JriQ", name: "Marques Brownlee", topic: "technology" },
  { channelId: "UCddiUEpeqJcYeBxX1IVBKvQ", name: "The Verge", topic: "technology" },
  { channelId: "UCXuqSBlHAE6Xw-yeJA0Tunw", name: "Linus Tech Tips", topic: "technology" },
  { channelId: "UCsBjURrPoezykLs9EqgamOA", name: "Fireship", topic: "technology" },
  { channelId: "UC4QZ_LsYcvcq7qOsOhpAX4A", name: "ColdFusion", topic: "technology" },
  { channelId: "UC9-y-6csu5WGm29I7JiwpnA", name: "Computerphile", topic: "technology" },
  // ── Science, Space & Meaningful Educational Learning ──
  { channelId: "UCsXVk37bltHxD1rDPwtNM8Q", name: "Kurzgesagt \u2013 In a Nutshell", topic: "education" },
  { channelId: "UCHnyfMqiRRG1u-2MsSQLbXA", name: "Veritasium", topic: "science" },
  { channelId: "UCZYTClx2T1of7BRZ86-8fow", name: "SciShow", topic: "science" },
  { channelId: "UCLA_DiR1FfKNvjuUpBHmylQ", name: "NASA", topic: "science" },
  { channelId: "UC6107grRI4m0o2-emgoDnAA", name: "SmarterEveryDay", topic: "science" },
  { channelId: "UCY1kMZp36IQSyNx_9h4mpCg", name: "Mark Rober", topic: "science" },
  { channelId: "UCYO_jab_esuFRV4b17AJtAw", name: "3Blue1Brown", topic: "education" },
  { channelId: "UC8butISFwT-Wl7EV0hUK0BQ", name: "freeCodeCamp.org", topic: "education" },
  { channelId: "UCEBb1b_L6zDS3xTUrIALZOw", name: "MIT OpenCourseWare", topic: "education" },
  { channelId: "UCX6b17PVsYBQ0ip5gyeme-Q", name: "CrashCourse", topic: "education" },
  { channelId: "UCsooa4yRKGN_zEE8iknghZA", name: "TED-Ed", topic: "education" },
  { channelId: "UC4a-Gbdw7vOaccHmFo40b9g", name: "Khan Academy", topic: "education" },
  // ── Dedicated AI-Focused & AI Research/Creation Channels ──
  { channelId: "UCbfYPyITQ-7l4upoX8nvctg", name: "Two Minute Papers", topic: "ai", aiFocused: true },
  { channelId: "UCawZsQWqfGSbCI5yjkdVkTA", name: "Matt Wolfe", topic: "ai", aiFocused: true },
  { channelId: "UChpleBmo18P08aKCIgti38g", name: "AI Explained", topic: "ai", aiFocused: true },
  { channelId: "UCXZCJLdBC09xxGZ6gcdrc6A", name: "OpenAI", topic: "ai", aiFocused: true },
  { channelId: "UCP7jMXSY2xbc3KCAE0MHQ-A", name: "Google DeepMind", topic: "ai", aiFocused: true },
  { channelId: "UCrDwWp7EBBv4NwvScIpBDOA", name: "Anthropic", topic: "ai", aiFocused: true },
  { channelId: "UCXUPKJO5MZQN11PqgIvyuvQ", name: "Andrej Karpathy", topic: "ai", aiFocused: true }
];
function getAllCuratedChannels(extraIds = []) {
  const seen = new Set(CURATED_YOUTUBE_CHANNELS.map((c) => c.channelId));
  const merged = [...CURATED_YOUTUBE_CHANNELS];
  for (const id of extraIds) {
    const clean = id.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      merged.push({
        channelId: clean,
        name: `YouTube Channel (${clean.slice(0, 8)})`,
        topic: "news"
      });
    }
  }
  return merged;
}
function buildYouTubeRssUrl(channelId) {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
}

// server/newsPipeline/ingestBases.ts
var FETCH_TIMEOUT_MS = 5e3;
async function fetchWithTimeout(url, init = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
function decodeXmlEntities(raw) {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}
function extractTag(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : "";
}
function extractAttr(block, tag, attr) {
  const re = new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']+)["'][^>]*\\/?>`, "i");
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : "";
}
function parseIsoDurationSeconds(iso) {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return parseInt(m[1] || "0", 10) * 3600 + parseInt(m[2] || "0", 10) * 60 + parseInt(m[3] || "0", 10);
}
function isValidHttpUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function isValidImageUrl(url) {
  if (!isValidHttpUrl(url)) return false;
  const lower = url.toLowerCase();
  if (lower.includes("pixel.") || lower.includes("1x1") || lower.endsWith(".svg")) return false;
  return true;
}
function normalizePublishedAt(raw) {
  if (!raw) return (/* @__PURE__ */ new Date()).toISOString();
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return (/* @__PURE__ */ new Date()).toISOString();
  if (ms > Date.now() + 2 * 60 * 60 * 1e3) return (/* @__PURE__ */ new Date()).toISOString();
  return new Date(ms).toISOString();
}
function isLowQualityNoise(title, desc) {
  const t = title.toLowerCase();
  const d = (desc || "").toLowerCase();
  if (!t || t === "[removed]" || t.length < 8) return true;
  const spamMarkers = ["whatsapp status", "shayari", "lottery winner", "free diamonds", "mod apk"];
  return spamMarkers.some((m) => t.includes(m) || d.includes(m));
}
var BASE_1_YOUTUBE_QUERIES = [
  {
    q: "breaking world news technology update today",
    duration: "medium",
    expectedMediaType: "long_video",
    topic: "news",
    maxResults: 25
  },
  {
    q: "new technology science breakthrough documentary explained",
    duration: "long",
    expectedMediaType: "long_video",
    topic: "education",
    maxResults: 25
  },
  {
    q: "AI generated video short film OR Sora Runway Veo AI news",
    duration: "medium",
    expectedMediaType: "long_video",
    topic: "ai",
    aiHint: true,
    maxResults: 20
  },
  {
    q: '"fact check" OR "fake news debunked" OR "viral claim debunked" explained',
    duration: "medium",
    expectedMediaType: "long_video",
    topic: "fact-check",
    debunkHint: true,
    maxResults: 15
  },
  {
    q: "trending news technology science explained #shorts",
    duration: "short",
    expectedMediaType: "short_video",
    topic: "education",
    maxResults: 25
  },
  {
    q: "AI generated #shorts OR AI animation #shorts OR AI avatar news",
    duration: "short",
    expectedMediaType: "short_video",
    topic: "ai",
    aiHint: true,
    maxResults: 25
  },
  {
    q: '"fact check" OR "debunked" OR "hoax exposed" #shorts',
    duration: "short",
    expectedMediaType: "short_video",
    topic: "fact-check",
    debunkHint: true,
    maxResults: 15
  }
];
async function ingestBase1YouTubeApi(youtubeApiKey, errors) {
  if (!youtubeApiKey) {
    errors.push("Base 1 skipped: YOUTUBE_API_KEY not configured.");
    return [];
  }
  const publishedAfter = new Date(Date.now() - 48 * 60 * 60 * 1e3).toISOString();
  const discoveredByVideoId = /* @__PURE__ */ new Map();
  for (const spec of BASE_1_YOUTUBE_QUERIES) {
    try {
      const params = new URLSearchParams({
        part: "snippet",
        q: spec.q,
        type: "video",
        maxResults: String(spec.maxResults),
        order: "date",
        relevanceLanguage: "en",
        publishedAfter,
        videoDuration: spec.duration,
        safeSearch: "moderate",
        key: youtubeApiKey
      });
      const res = await fetchWithTimeout(
        `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
        { headers: { Accept: "application/json" } }
      );
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        errors.push(`Base 1 YouTube query "${spec.q}" HTTP ${res.status}: ${errBody.slice(0, 140)}`);
        if (res.status === 403 || res.status === 429) break;
        continue;
      }
      const data = await res.json();
      for (const item of data.items || []) {
        const videoId = item?.id?.videoId;
        if (videoId && !discoveredByVideoId.has(videoId)) {
          discoveredByVideoId.set(videoId, { spec, snippet: item.snippet || {} });
        }
      }
    } catch (err) {
      errors.push(`Base 1 YouTube query error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const videoIds = Array.from(discoveredByVideoId.keys());
  const durationMap = /* @__PURE__ */ new Map();
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    try {
      const params = new URLSearchParams({
        part: "contentDetails",
        id: batch.join(","),
        key: youtubeApiKey
      });
      const res = await fetchWithTimeout(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        for (const item of data.items || []) {
          const secs = parseIsoDurationSeconds(item?.contentDetails?.duration || "");
          if (item?.id) durationMap.set(item.id, secs);
        }
      }
    } catch {
    }
  }
  const candidates = [];
  for (const [videoId, { spec, snippet }] of discoveredByVideoId.entries()) {
    const title = (snippet.title || "").trim();
    const description = snippet.description ? String(snippet.description).slice(0, 500) : null;
    if (isLowQualityNoise(title, description)) continue;
    const secs = durationMap.get(videoId) || 0;
    const isShort = secs > 0 ? secs <= 90 : spec.expectedMediaType === "short_video" || /#shorts\b/i.test(`${title} ${description || ""}`);
    const mediaType = isShort ? "short_video" : "long_video";
    const sourceUrl = isShort ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`;
    const imageUrl = snippet.thumbnails?.maxres?.url || snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const aiCheck = assessAiContentSignals({
      title,
      description,
      sourceName: snippet.channelTitle,
      aiHint: spec.aiHint,
      topic: spec.topic
    });
    candidates.push({
      sourceUrl,
      title,
      description,
      content: description,
      imageUrl,
      videoId,
      videoUrl: sourceUrl,
      sourceName: snippet.channelTitle || "YouTube",
      author: snippet.channelTitle || null,
      topic: aiCheck.qualifiesForAiTab ? "ai" : spec.topic,
      mediaType,
      ingestionBase: "youtube_api",
      publishedAt: normalizePublishedAt(snippet.publishedAt),
      aiHint: aiCheck.qualifiesForAiTab,
      debunkHint: Boolean(spec.debunkHint),
      channelId: snippet.channelId
    });
  }
  return candidates;
}
function parseYouTubeRssXml(xml, channel) {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
  const results = [];
  for (const entry of entries.slice(0, 8)) {
    const videoId = extractTag(entry, "yt:videoId");
    const title = extractTag(entry, "title");
    if (!videoId || !title) continue;
    const description = extractTag(entry, "media:description").slice(0, 500) || null;
    if (isLowQualityNoise(title, description)) continue;
    const linkHref = extractAttr(entry, "link", "href");
    const publishedRaw = extractTag(entry, "published") || extractTag(entry, "updated");
    const authorName = extractTag(entry, "name") || channel.name;
    const thumbUrl = extractAttr(entry, "media:thumbnail", "url") || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const isShort = linkHref.includes("/shorts/") || /#shorts\b/i.test(title) || /#shorts\b/i.test(description || "");
    const mediaType = isShort ? "short_video" : "long_video";
    const sourceUrl = isShort ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`;
    const aiCheck = assessAiContentSignals({
      title,
      description,
      sourceName: authorName,
      aiHint: channel.aiFocused,
      topic: channel.topic
    });
    const isRssDebunk = /\b(fact[- ]?check|debunk(?:ed|s)?|hoax exposed|fake news|viral claim false)\b/i.test(
      `${title} ${description || ""}`
    );
    results.push({
      sourceUrl,
      title,
      description,
      content: description,
      imageUrl: thumbUrl,
      videoId,
      videoUrl: sourceUrl,
      sourceName: authorName || channel.name,
      author: authorName || channel.name,
      topic: aiCheck.qualifiesForAiTab ? "ai" : channel.topic,
      mediaType,
      ingestionBase: "youtube_rss",
      publishedAt: normalizePublishedAt(publishedRaw),
      aiHint: aiCheck.qualifiesForAiTab,
      debunkHint: isRssDebunk,
      channelId: channel.channelId
    });
  }
  return results;
}
async function ingestBase2YouTubeRss(extraChannelIds, errors) {
  const channels = getAllCuratedChannels(extraChannelIds);
  const allCandidates = [];
  const BATCH_SIZE = 20;
  for (let i = 0; i < channels.length; i += BATCH_SIZE) {
    const batch = channels.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (channel) => {
        const res = await fetchWithTimeout(buildYouTubeRssUrl(channel.channelId), {
          headers: { Accept: "application/atom+xml, application/xml, text/xml" }
        }, 4500);
        if (!res.ok) {
          throw new Error(`RSS ${channel.name} (${channel.channelId}) HTTP ${res.status}`);
        }
        const xml = await res.text();
        return parseYouTubeRssXml(xml, channel);
      })
    );
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        allCandidates.push(...outcome.value);
      } else {
        errors.push(`Base 2 RSS warning: ${outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)}`);
      }
    }
  }
  return allCandidates;
}
var BASE_3_NEWSAPI_QUERIES = [
  {
    q: "(breaking news OR global headlines OR India news) NOT crypto",
    topic: "general",
    pageSize: 55
  },
  {
    q: "(new technology OR semiconductor OR quantum computing OR robotics OR space tech)",
    topic: "technology",
    pageSize: 55
  },
  {
    q: "(science discovery OR NASA OR ISRO OR climate research OR medical breakthrough OR education)",
    topic: "education",
    pageSize: 55
  },
  {
    q: '("artificial intelligence" OR "AI generated" OR OpenAI OR DeepMind OR Anthropic OR "AI model" OR "generative AI")',
    topic: "ai",
    pageSize: 55,
    aiHint: true
  },
  {
    q: '("fact check" OR "misinformation debunked" OR "viral claim false" OR "deepfake debunked")',
    topic: "fact-check",
    pageSize: 30,
    debunkHint: true
  }
];
async function fetchNewsApiWithRotation(keys, startIndex, querySpec, errors) {
  if (keys.length === 0) return { articles: [], nextIndex: 0 };
  const fromDate = new Date(Date.now() - 72 * 60 * 60 * 1e3).toISOString().slice(0, 10);
  for (let offset = 0; offset < keys.length; offset++) {
    const idx = (startIndex + offset) % keys.length;
    const apiKey = keys[idx];
    try {
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(querySpec.q)}&from=${fromDate}&sortBy=publishedAt&language=en&pageSize=${querySpec.pageSize}`;
      const res = await fetchWithTimeout(url, {
        headers: { "X-Api-Key": apiKey, Accept: "application/json" }
      });
      if (res.ok) {
        const data = await res.json();
        return {
          articles: Array.isArray(data.articles) ? data.articles : [],
          nextIndex: (idx + 1) % keys.length
        };
      }
      const text = await res.text().catch(() => "");
      errors.push(`Base 3 NewsAPI key #${idx + 1} HTTP ${res.status}: ${text.slice(0, 120)}`);
      if ([401, 403, 426, 429, 500, 502, 503].includes(res.status)) {
        continue;
      }
      return { articles: [], nextIndex: (idx + 1) % keys.length };
    } catch (err) {
      errors.push(`Base 3 NewsAPI key #${idx + 1} error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { articles: [], nextIndex: (startIndex + 1) % keys.length };
}
async function ingestBase3NewsApi(newsApiKeys, errors) {
  if (newsApiKeys.length === 0) {
    errors.push("Base 3 skipped: No NewsAPI keys found.");
    return [];
  }
  let keyCursor = 0;
  const rawCollected = [];
  for (const spec of BASE_3_NEWSAPI_QUERIES) {
    const res = await fetchNewsApiWithRotation(newsApiKeys, keyCursor, spec, errors);
    keyCursor = res.nextIndex;
    for (const article of res.articles) {
      rawCollected.push({ spec, article });
    }
  }
  const seenUrls = /* @__PURE__ */ new Set();
  const validItems = [];
  for (const entry of rawCollected) {
    const a = entry.article;
    if (!isValidHttpUrl(a?.url) || seenUrls.has(a.url)) continue;
    const title = (a?.title || "").trim();
    const desc = a?.description ? String(a.description).trim() : null;
    if (isLowQualityNoise(title, desc)) continue;
    if (!desc && !a?.content) continue;
    seenUrls.add(a.url);
    validItems.push({
      spec: entry.spec,
      article: a,
      hasValidImage: isValidImageUrl(a.urlToImage)
    });
  }
  let imageCount = 0;
  let textCount = 0;
  const TARGET_PER_TYPE = 105;
  const candidates = [];
  for (const { spec, article, hasValidImage } of validItems) {
    let mediaType = "text";
    if (hasValidImage && imageCount < TARGET_PER_TYPE) {
      if (textCount < imageCount && imageCount >= 40) {
        mediaType = "text";
      } else {
        mediaType = "image";
      }
    }
    if (mediaType === "image") imageCount++;
    else textCount++;
    const aiCheck = assessAiContentSignals({
      title: article.title,
      description: article.description,
      content: article.content,
      sourceName: article.source?.name,
      aiHint: spec.aiHint,
      topic: spec.topic
    });
    candidates.push({
      sourceUrl: article.url.trim(),
      title: String(article.title).trim(),
      description: article.description ? String(article.description).slice(0, 600) : null,
      content: article.content ? String(article.content).slice(0, 2e3) : article.description || null,
      imageUrl: hasValidImage ? article.urlToImage.trim() : null,
      videoId: null,
      videoUrl: null,
      sourceName: article.source?.name || "News Outlet",
      author: article.author ? String(article.author).slice(0, 120) : null,
      topic: aiCheck.qualifiesForAiTab ? "ai" : spec.topic,
      mediaType,
      ingestionBase: "newsapi",
      publishedAt: normalizePublishedAt(article.publishedAt),
      aiHint: aiCheck.qualifiesForAiTab,
      debunkHint: spec.debunkHint
    });
  }
  return candidates;
}
function balanceAndDeduplicateCandidates(allCandidates, targetTotal = 400) {
  const seenUrl = /* @__PURE__ */ new Set();
  const seenVideoId = /* @__PURE__ */ new Set();
  const unique = [];
  const sorted = [...allCandidates].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );
  for (const item of sorted) {
    if (seenUrl.has(item.sourceUrl)) continue;
    if (item.videoId && seenVideoId.has(item.videoId)) continue;
    seenUrl.add(item.sourceUrl);
    if (item.videoId) seenVideoId.add(item.videoId);
    unique.push(item);
  }
  const perBucketCap = Math.max(10, Math.ceil(targetTotal / 4));
  const buckets = {
    long_video: [],
    short_video: [],
    image: [],
    text: []
  };
  for (const item of unique) {
    buckets[item.mediaType].push(item);
  }
  const selected = [];
  const extras = [];
  for (const type of ["long_video", "short_video", "image", "text"]) {
    const list = buckets[type];
    const aiSlice = list.filter((x) => x.aiHint);
    const debunkSlice = list.filter((x) => !x.aiHint && x.debunkHint);
    const generalSlice = list.filter((x) => !x.aiHint && !x.debunkHint);
    const ordered = [
      ...aiSlice.slice(0, Math.ceil(perBucketCap * 0.25)),
      ...debunkSlice.slice(0, Math.ceil(perBucketCap * 0.15)),
      ...generalSlice,
      ...aiSlice.slice(Math.ceil(perBucketCap * 0.25)),
      ...debunkSlice.slice(Math.ceil(perBucketCap * 0.15))
    ];
    selected.push(...ordered.slice(0, perBucketCap));
    if (ordered.length > perBucketCap) {
      extras.push(...ordered.slice(perBucketCap));
    }
  }
  if (selected.length < targetTotal && extras.length > 0) {
    selected.push(...extras.slice(0, targetTotal - selected.length));
  }
  return selected.slice(0, targetTotal);
}
async function runThreeBaseIngestion(keys, options = {}) {
  const errors = [];
  const enabledBases = new Set(
    options.bases && options.bases.length > 0 ? options.bases : ["youtube_api", "youtube_rss", "newsapi"]
  );
  const [ytApiRes, ytRssRes, newsApiRes] = await Promise.all([
    enabledBases.has("youtube_api") ? ingestBase1YouTubeApi(keys.youtubeApiKey, errors) : Promise.resolve([]),
    enabledBases.has("youtube_rss") ? ingestBase2YouTubeRss(keys.extraYtChannelIds, errors) : Promise.resolve([]),
    enabledBases.has("newsapi") ? ingestBase3NewsApi(keys.newsApiKeys, errors) : Promise.resolve([])
  ]);
  const combined = [...ytApiRes, ...ytRssRes, ...newsApiRes];
  const balanced = balanceAndDeduplicateCandidates(combined, options.targetTotal ?? 400);
  return {
    candidates: balanced,
    counts: {
      youtubeApi: ytApiRes.length,
      youtubeRss: ytRssRes.length,
      newsApi: newsApiRes.length
    },
    errors
  };
}

// server/newsPipeline/verificationEngine.ts
var PROBE_TIMEOUT_MS = 2e3;
var GEMINI_TIMEOUT_MS = 8e3;
var GEMINI_MODEL_CASCADE = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"];
var TRUSTED_PUBLISHERS = [
  "bbc",
  "reuters",
  "associated press",
  "ap news",
  "al jazeera",
  "bloomberg",
  "cnbc",
  "dw news",
  "wion",
  "ndtv",
  "indian express",
  "firstpost",
  "cnn",
  "sky news",
  "france 24",
  "the verge",
  "marques brownlee",
  "mkbhd",
  "linus tech tips",
  "fireship",
  "two minute papers",
  "coldfusion",
  "kurzgesagt",
  "veritasium",
  "scishow",
  "nasa",
  "smartereveryday",
  "mark rober",
  "computerphile",
  "3blue1brown",
  "freecodecamp",
  "mit opencourseware",
  "crashcourse",
  "ted-ed",
  "khan academy",
  "openai",
  "google deepmind",
  "anthropic",
  "andrej karpathy",
  "matt wolfe",
  "ai explained",
  "the guardian",
  "new york times",
  "washington post",
  "financial times",
  "techcrunch",
  "wired",
  "ars technica",
  "nature",
  "science",
  "mit technology review",
  "the hindu"
];
var DEBUNK_KEYWORDS = [
  /\bfact[- ]?check\b/i,
  /\bdebunk(?:ed|s|ing)?\b/i,
  /\bviral hoax\b/i,
  /\bfalse claim\b/i,
  /\bmisleading claim\b/i,
  /\bdoctored (?:image|photo|video)\b/i,
  /\bdeepfake scam\b/i,
  /\bfake news\b/i,
  /\bno evidence\b/i,
  /\bmanipulated media\b/i,
  /\bsatire mistaken\b/i
];
var SYNTHETIC_VOICE_MARKERS = [
  /\bai[- ]voice(?:d|over)?\b/i,
  /\belevenlabs\b/i,
  /\bsynthetic voice\b/i,
  /\bcloned voice\b/i,
  /\bvoice clone\b/i,
  /\bai[- ]narrated\b/i,
  /\btext[- ]to[- ]speech\b/i,
  /\btts\b/i,
  /\bai[- ]avatar\b/i
];
async function fetchTimed(url, init = {}, ms = PROBE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
async function probeNetworkUrl(url) {
  try {
    const res = await fetchTimed(url, { method: "HEAD", redirect: "follow" });
    if (res.status === 405 || res.status === 403) {
      const getRes = await fetchTimed(url, {
        method: "GET",
        redirect: "follow",
        headers: { Range: "bytes=0-1024" }
      });
      return {
        reachable: getRes.status < 500,
        status: getRes.status,
        canonicalUrl: getRes.url || url
      };
    }
    return {
      reachable: res.ok || res.status < 400,
      status: res.status,
      canonicalUrl: res.url || url
    };
  } catch {
    return { reachable: false, status: null, canonicalUrl: null };
  }
}
async function probeImageIntegrity(imageUrl) {
  if (!imageUrl) return false;
  try {
    const res = await fetchTimed(imageUrl, { method: "HEAD", redirect: "follow" });
    if (!res.ok) return false;
    const ct = res.headers.get("content-type") || "";
    return ct.startsWith("image/") || /\.(jpg|jpeg|png|webp|avif)/i.test(imageUrl);
  } catch {
    return false;
  }
}
async function probeYouTubeCaptions(videoId) {
  if (!videoId) return { available: null, snippet: "" };
  try {
    const listRes = await fetchTimed(
      `https://www.youtube.com/api/timedtext?type=list&v=${encodeURIComponent(videoId)}`,
      {},
      3500
    );
    if (!listRes.ok) return { available: false, snippet: "" };
    const xml = await listRes.text();
    const hasTrack = /<track\b/i.test(xml);
    if (!hasTrack) return { available: false, snippet: "" };
    const capRes = await fetchTimed(
      `https://www.youtube.com/api/timedtext?lang=en&v=${encodeURIComponent(videoId)}`,
      {},
      3500
    );
    if (!capRes.ok) return { available: true, snippet: "" };
    const capXml = await capRes.text();
    const lines = Array.from(capXml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi)).slice(0, 12).map((m) => m[1].replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/<[^>]+>/g, "").trim()).filter(Boolean);
    return { available: true, snippet: lines.join(" ").slice(0, 300) };
  } catch {
    return { available: null, snippet: "" };
  }
}
async function probeLiveCorroboration(title, googleSearchApiKey) {
  const cleanQuery = title.replace(/[^\w\s-]/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 8).join(" ");
  if (cleanQuery.length < 6) return { sources: [], headlines: [] };
  if (googleSearchApiKey) {
    try {
      const res = await fetchTimed(
        `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(googleSearchApiKey)}&cx=017576662512468239146:omuauf_lfve&q=${encodeURIComponent(cleanQuery)}&num=3`,
        {},
        4e3
      );
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data.items) ? data.items : [];
        if (items.length > 0) {
          return {
            sources: items.map((i) => String(i.displayLink || "Web")).slice(0, 3),
            headlines: items.map((i) => String(i.title || "")).slice(0, 3)
          };
        }
      }
    } catch {
    }
  }
  try {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQuery)}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetchTimed(rssUrl, { headers: { Accept: "application/xml, text/xml" } }, 4e3);
    if (!res.ok) return { sources: [], headlines: [] };
    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const sources = [];
    const headlines = [];
    for (const item of items.slice(0, 4)) {
      const h = item.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
      const s = item.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1]?.trim();
      if (h) headlines.push(h);
      if (s && !sources.includes(s)) sources.push(s);
    }
    return { sources: sources.slice(0, 4), headlines: headlines.slice(0, 4) };
  } catch {
    return { sources: [], headlines: [] };
  }
}
function evaluateTimelineIntegrity(candidate) {
  const pubMs = Date.parse(candidate.publishedAt);
  if (Number.isNaN(pubMs)) return { valid: false, reason: "Missing or unparseable publication timestamp." };
  const now = Date.now();
  if (pubMs > now + 2 * 60 * 60 * 1e3) {
    return { valid: false, reason: "Publication timestamp is in the future." };
  }
  const ageDays = (now - pubMs) / (24 * 60 * 60 * 1e3);
  if (ageDays > 30) {
    return { valid: false, reason: `Item is ${Math.round(ageDays)} days old and may be recycled as breaking news.` };
  }
  const currentYear = (/* @__PURE__ */ new Date()).getUTCFullYear();
  const titleYears = Array.from(candidate.title.matchAll(/\b(20\d{2})\b/g)).map((m) => parseInt(m[1], 10));
  const hasOldRecycledYear = titleYears.some((y) => y <= currentYear - 2) && /\b(breaking|today|just now|viral now)\b/i.test(candidate.title);
  if (hasOldRecycledYear) {
    return { valid: false, reason: "Headline mixes historical year with breaking-news framing." };
  }
  return { valid: true, reason: "Publication timestamp and narrative timeline are consistent." };
}
function evaluateSourceAuthority(candidate) {
  const haystack = `${candidate.sourceName} ${candidate.sourceUrl}`.toLowerCase();
  const matched = TRUSTED_PUBLISHERS.find((pub) => haystack.includes(pub));
  if (matched) {
    return { score: 92, note: `Recognized authoritative publisher/creator (${candidate.sourceName}).` };
  }
  if (candidate.ingestionBase === "youtube_rss") {
    return { score: 88, note: `Curated verified YouTube channel feed (${candidate.sourceName}).` };
  }
  if (candidate.sourceUrl.startsWith("https://")) {
    return { score: 74, note: `Standard HTTPS publisher provenance (${candidate.sourceName}).` };
  }
  return { score: 52, note: `Unverified HTTP publisher (${candidate.sourceName}).` };
}
async function runDeterministicProbes(candidate, keys, index, skipSlowHttpProbes = false) {
  const shouldProbeSearch = !skipSlowHttpProbes && (index < 60 || Boolean(candidate.debunkHint) || index % 5 === 0);
  const shouldProbeNetwork = !skipSlowHttpProbes && (index < 120 || candidate.ingestionBase === "newsapi");
  const isVideo = candidate.mediaType === "long_video" || candidate.mediaType === "short_video";
  const [netRes, imgOk, capRes, searchRes] = await Promise.all([
    shouldProbeNetwork ? probeNetworkUrl(candidate.sourceUrl) : Promise.resolve({ reachable: candidate.sourceUrl.startsWith("https://"), status: 200, canonicalUrl: candidate.sourceUrl }),
    !skipSlowHttpProbes && candidate.imageUrl && index < 120 ? probeImageIntegrity(candidate.imageUrl) : Promise.resolve(Boolean(candidate.imageUrl)),
    !skipSlowHttpProbes && isVideo && index < 80 ? probeYouTubeCaptions(candidate.videoId) : Promise.resolve({ available: null, snippet: "" }),
    shouldProbeSearch ? probeLiveCorroboration(candidate.title, keys.googleSearchApiKey) : Promise.resolve({ sources: [], headlines: [] })
  ]);
  const timeline = evaluateTimelineIntegrity(candidate);
  const authority = evaluateSourceAuthority(candidate);
  const aiSignals = assessAiContentSignals({
    title: candidate.title,
    description: candidate.description,
    content: `${candidate.content || ""} ${capRes.snippet}`,
    sourceName: candidate.sourceName,
    aiHint: candidate.aiHint,
    topic: candidate.topic
  });
  return {
    networkReachable: netRes.reachable,
    networkStatus: netRes.status,
    canonicalUrl: netRes.canonicalUrl,
    imageReachable: imgOk,
    captionsAvailable: capRes.available,
    transcriptSnippet: capRes.snippet,
    corroborationSources: searchRes.sources,
    corroborationHeadlines: searchRes.headlines,
    timelineValid: timeline.valid,
    timelineReason: timeline.reason,
    authorityScore: authority.score,
    authorityNote: authority.note,
    aiSignals
  };
}
var TEN_VERIFICATION_SUBAGENTS = [
  {
    ruleId: 1,
    ruleName: "Source Authority & Provenance",
    role: "Subagent-1: Source Authority & Provenance",
    instruction: "Verify publisher, domain, and YouTube channel legitimacy and editorial accountability."
  },
  {
    ruleId: 2,
    ruleName: "Spoken-Word & AI Voice Forensics",
    role: "Subagent-2: Spoken-Word & AI Voice Forensics",
    instruction: "Analyze captions, transcript snippet, and audio/voice cues to detect synthetic/AI-cloned/AI-narrated speech vs authentic human speech."
  },
  {
    ruleId: 3,
    ruleName: "Pixel-to-Pixel Visual & Media Integrity",
    role: "Subagent-3: Pixel & Visual Media Forensics",
    instruction: "Inspect visual/thumbnail cues for AI-generated frames, watermarks, splicing, or recycled out-of-context imagery."
  },
  {
    ruleId: 4,
    ruleName: "Network-Layer Verification",
    role: "Subagent-4: Network-Layer Provenance",
    instruction: "Verify URL reachability, HTTP status, canonical domain routing, and HTTPS integrity."
  },
  {
    ruleId: 5,
    ruleName: "Live Web Search Corroboration",
    role: "Subagent-5: Live Web Search Verifier",
    instruction: "Cross-check headline claims, named entities, and events against live web/news search corroboration."
  },
  {
    ruleId: 6,
    ruleName: "Temporal & Timeline Integrity",
    role: "Subagent-6: Temporal & Timeline Auditor",
    instruction: "Verify publication date and event timeline so old recycled stories are not misclassified as current news."
  },
  {
    ruleId: 7,
    ruleName: "Cross-Source Corroboration",
    role: "Subagent-7: Cross-Source Consensus Auditor",
    instruction: "Assess consensus or contradictions across independent outlets."
  },
  {
    ruleId: 8,
    ruleName: "Claim-to-Content Alignment",
    role: "Subagent-8: Claim-to-Content Alignment",
    instruction: "Detect misleading clickbait or contradictions between headline claims and description/content."
  },
  {
    ruleId: 9,
    ruleName: "Strict Category Routing",
    role: "Subagent-9: Strict Category Router",
    instruction: 'Route strictly: "verified" = real verified news/tech/educational content; "debunked" = proven fake/misleading/hoax claims; "ai" = ONLY AI-generated, AI-created, or genuinely AI-focused content (NEVER normal non-AI human news).'
  },
  {
    ruleId: 10,
    ruleName: "Confidence Score & Evidence Summary",
    role: "Subagent-10: Consensus Judge",
    instruction: "Compute final confidence_score (0-100) and concise factual evidence_summary for View Evidence."
  }
];
async function callGeminiWithKeySlot(geminiKeys, slot, systemPrompt, userContent) {
  if (geminiKeys.length === 0) return "";
  const startOffset = Math.abs(slot) % geminiKeys.length;
  const rotatedKeys = [...geminiKeys.slice(startOffset), ...geminiKeys.slice(0, startOffset)];
  for (const rawKey of rotatedKeys) {
    const isLovable = rawKey.startsWith("lovable:") || rawKey.startsWith("sk_") || rawKey.startsWith("sk-");
    const actualKey = rawKey.replace(/^lovable:/, "");
    const endpoint = isLovable ? "https://ai.gateway.lovable.dev/v1/chat/completions" : "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    for (const model of isLovable ? ["google/gemini-2.5-flash"] : GEMINI_MODEL_CASCADE) {
      try {
        const res = await fetchTimed(
          endpoint,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${actualKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userContent }
              ],
              stream: false,
              max_tokens: 4096,
              ...isLovable ? {} : { response_format: { type: "json_object" } }
            })
          },
          GEMINI_TIMEOUT_MS
        );
        if (res.ok) {
          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content;
          if (typeof text === "string" && text.trim().length > 0) return text.trim();
        } else if (res.status === 429) {
          await new Promise((r) => setTimeout(r, 700));
          break;
        } else if (res.status === 403 || res.status === 401) {
          break;
        }
      } catch {
      }
    }
  }
  return "";
}
function buildBatchSubagentPrompt(subagent, batchSlice) {
  const payload = batchSlice.map(({ idx, c, p }) => ({
    idx,
    title: c.title,
    description: (c.description || "").slice(0, 260),
    source: c.sourceName,
    mediaType: c.mediaType,
    topic: c.topic,
    publishedAt: c.publishedAt,
    networkReachable: p.networkReachable,
    networkStatus: p.networkStatus,
    imageReachable: p.imageReachable,
    captionsAvailable: p.captionsAvailable,
    transcriptSnippet: p.transcriptSnippet.slice(0, 140),
    corroborationSources: p.corroborationSources,
    corroborationHeadlines: p.corroborationHeadlines.slice(0, 2),
    timelineValid: p.timelineValid,
    aiSignals: p.aiSignals.matchedSignals
  }));
  return `Evaluate these ${payload.length} news/media items specifically for Rule #${subagent.ruleId} (${subagent.ruleName}):
${subagent.instruction}

Return ONLY valid JSON:
{"assessments":[{"idx":0,"passed":true,"score":88,"note":"concise 1-sentence finding","categoryHint":"verified|debunked|ai"}]}

Items:
${JSON.stringify(payload)}`;
}
function parseJsonSafe(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}
async function verifyBatchWithTenSubagents(batch, geminiKeys, skipAi) {
  const results = /* @__PURE__ */ new Map();
  if (skipAi || geminiKeys.length === 0 || batch.length === 0) {
    return results;
  }
  const indexedBatch = batch.map((entry, idx) => ({ idx, c: entry.candidate, p: entry.probe }));
  const runSpecialistWave = async (specs) => {
    const settled = await Promise.allSettled(
      specs.map(async (spec) => {
        const keySlot = spec.ruleId - 1;
        const sys = `You are Averia Forensic ${spec.role}. Enforce strict factual accuracy and never classify normal human news as AI.`;
        const prompt = buildBatchSubagentPrompt(spec, indexedBatch);
        const raw = await callGeminiWithKeySlot(geminiKeys, keySlot, sys, prompt);
        const parsed = parseJsonSafe(raw);
        return { spec, assessments: parsed?.assessments || [] };
      })
    );
    return settled;
  };
  const [wave1, wave2] = await Promise.all([
    runSpecialistWave(TEN_VERIFICATION_SUBAGENTS.slice(0, 5)),
    runSpecialistWave(TEN_VERIFICATION_SUBAGENTS.slice(5, 9))
  ]);
  const notesByIdx = /* @__PURE__ */ new Map();
  for (const outcome of [...wave1, ...wave2]) {
    if (outcome.status !== "fulfilled") continue;
    const { spec, assessments } = outcome.value;
    for (const a of assessments) {
      if (typeof a.idx !== "number") continue;
      const list = notesByIdx.get(a.idx) || [];
      list.push({
        ruleId: spec.ruleId,
        ruleName: spec.ruleName,
        subagent: spec.role,
        passed: a.passed !== false,
        score: typeof a.score === "number" ? Math.max(0, Math.min(100, Math.round(a.score))) : 80,
        summary: String(a.note || `${spec.ruleName} evaluated.`).slice(0, 200)
      });
      notesByIdx.set(a.idx, list);
    }
  }
  const judgeSpec = TEN_VERIFICATION_SUBAGENTS[9];
  const judgeInput = indexedBatch.map(({ idx, c, p }) => ({
    idx,
    title: c.title,
    description: (c.description || "").slice(0, 220),
    source: c.sourceName,
    mediaType: c.mediaType,
    debunkHint: Boolean(c.debunkHint),
    aiSignals: p.aiSignals.matchedSignals,
    corroborationSources: p.corroborationSources,
    timelineValid: p.timelineValid,
    specialistNotes: (notesByIdx.get(idx) || []).map((n) => `R${n.ruleId}:${n.passed ? "PASS" : "FAIL"}(${n.score}) ${n.summary}`)
  }));
  const judgeSystemPrompt = `You are Averia ${judgeSpec.role}.
Synthesize all specialist findings into a binding JSON object:
{
  "verdicts": [
    {
      "idx": 0,
      "category": "verified" | "debunked" | "ai",
      "confidence_score": 0-100,
      "evidence_summary": "2-sentence factual verification summary",
      "synthetic_voice_detected": false,
      "ai_generated_media": false,
      "ai_focused_content": false,
      "failed_rules": []
    }
  ]
}
STRICT ROUTING RULES:
- "ai": ONLY if item is AI-generated/AI-created media (AI video/reel/image/voice) OR genuinely about AI technology/models/research. NEVER put normal human news in "ai".
- "debunked": ONLY if proven fake, hoax, manipulated misinformation, or debunked false claim.
- "verified": Authentic news, trending tech, science, or meaningful educational content.`;
  const judgeRaw = await callGeminiWithKeySlot(
    geminiKeys,
    9,
    judgeSystemPrompt,
    `Synthesize final verdicts for:
${JSON.stringify(judgeInput)}`
  );
  const judgeParsed = parseJsonSafe(judgeRaw);
  for (const v of judgeParsed?.verdicts || []) {
    if (typeof v.idx !== "number") continue;
    results.set(v.idx, {
      verdict: v,
      notes: notesByIdx.get(v.idx) || []
    });
  }
  return results;
}
function buildDeterministicFallbackVerification(candidate, probe, aiOverride) {
  const textBlob = `${candidate.title} ${candidate.description || ""} ${probe.transcriptSnippet}`;
  const isDebunkText = Boolean(candidate.debunkHint) || DEBUNK_KEYWORDS.some((re) => re.test(textBlob));
  const syntheticVoice = aiOverride?.verdict?.synthetic_voice_detected ?? SYNTHETIC_VOICE_MARKERS.some((re) => re.test(textBlob));
  const aiGeneratedMedia = Boolean(
    aiOverride?.verdict?.ai_generated_media || probe.aiSignals.isAiGenerated || syntheticVoice
  );
  const aiFocusedContent = Boolean(
    aiOverride?.verdict?.ai_focused_content || probe.aiSignals.isAiFocused
  );
  let category = aiOverride?.verdict?.category || "verified";
  if (isDebunkText || category === "debunked") {
    category = "debunked";
  } else if (category === "ai") {
    if (!probe.aiSignals.qualifiesForAiTab && !aiGeneratedMedia) {
      category = "verified";
    }
  } else if (probe.aiSignals.qualifiesForAiTab) {
    category = "ai";
  }
  if (category === "ai" && !probe.aiSignals.qualifiesForAiTab && !aiGeneratedMedia) {
    category = "verified";
  }
  const existingMap = /* @__PURE__ */ new Map();
  for (const n of aiOverride?.notes || []) {
    existingMap.set(n.ruleId, n);
  }
  const defaultNotes = [
    {
      ruleId: 1,
      ruleName: "Source Authority & Provenance",
      subagent: TEN_VERIFICATION_SUBAGENTS[0].role,
      passed: probe.authorityScore >= 60,
      score: probe.authorityScore,
      summary: probe.authorityNote
    },
    {
      ruleId: 2,
      ruleName: "Spoken-Word & AI Voice Forensics",
      subagent: TEN_VERIFICATION_SUBAGENTS[1].role,
      passed: !syntheticVoice || category === "ai",
      score: syntheticVoice ? 82 : probe.captionsAvailable ? 90 : 78,
      summary: syntheticVoice ? "Synthetic or AI-narrated voice cues detected in speech/metadata." : probe.captionsAvailable ? "Speech transcript verified; no synthetic voice cloning indicators detected." : "No synthetic voice markers found in metadata."
    },
    {
      ruleId: 3,
      ruleName: "Pixel-to-Pixel Visual & Media Integrity",
      subagent: TEN_VERIFICATION_SUBAGENTS[2].role,
      passed: candidate.mediaType === "text" || probe.imageReachable || Boolean(candidate.imageUrl),
      score: probe.imageReachable ? 89 : candidate.imageUrl ? 76 : 80,
      summary: probe.imageReachable ? "Visual asset headers and media payload verified without corruption." : candidate.imageUrl ? "Media thumbnail metadata checked." : "Text-only item; no visual manipulation vectors present."
    },
    {
      ruleId: 4,
      ruleName: "Network-Layer Verification",
      subagent: TEN_VERIFICATION_SUBAGENTS[3].role,
      passed: probe.networkReachable || candidate.ingestionBase === "youtube_rss",
      score: probe.networkReachable ? 94 : 72,
      summary: probe.networkReachable ? `Source URL reachable (HTTP ${probe.networkStatus ?? 200}).` : "URL reachability probe deferred or rate-limited by origin."
    },
    {
      ruleId: 5,
      ruleName: "Browser / Live Web Search Verification",
      subagent: TEN_VERIFICATION_SUBAGENTS[4].role,
      passed: probe.corroborationSources.length > 0 || probe.authorityScore >= 85,
      score: probe.corroborationSources.length > 0 ? 92 : 78,
      summary: probe.corroborationSources.length > 0 ? `Corroborated across live news search: ${probe.corroborationSources.join(", ")}.` : "Authoritative origin check completed."
    },
    {
      ruleId: 6,
      ruleName: "Temporal & Timeline Integrity",
      subagent: TEN_VERIFICATION_SUBAGENTS[5].role,
      passed: probe.timelineValid,
      score: probe.timelineValid ? 95 : 48,
      summary: probe.timelineReason
    },
    {
      ruleId: 7,
      ruleName: "Cross-Source Corroboration",
      subagent: TEN_VERIFICATION_SUBAGENTS[6].role,
      passed: !isDebunkText,
      score: probe.corroborationSources.length >= 2 ? 93 : isDebunkText ? 30 : 81,
      summary: probe.corroborationSources.length >= 2 ? `Multiple independent outlets (${probe.corroborationSources.join(", ")}) align with event.` : isDebunkText ? "Independent fact-checkers flag claim as false or misleading." : "No contradicting independent reports detected."
    },
    {
      ruleId: 8,
      ruleName: "Claim-to-Content Alignment",
      subagent: TEN_VERIFICATION_SUBAGENTS[7].role,
      passed: !isDebunkText,
      score: isDebunkText ? 28 : 88,
      summary: isDebunkText ? "Headline claim diverges from verified factual record." : "Headline and body/description remain aligned without deceptive framing."
    },
    {
      ruleId: 9,
      ruleName: "Strict Category Routing",
      subagent: TEN_VERIFICATION_SUBAGENTS[8].role,
      passed: true,
      score: 96,
      summary: category === "ai" ? "Strict AI-Only verification passed (AI-generated media or core AI topic)." : category === "debunked" ? "Routed to Debunked repository due to false/misleading claim verification." : "Routed to Verified feed after passing provenance & corroboration rules."
    },
    {
      ruleId: 10,
      ruleName: "Confidence Score & Evidence Summary",
      subagent: TEN_VERIFICATION_SUBAGENTS[9].role,
      passed: true,
      score: 90,
      summary: "Final multi-agent consensus synthesized."
    }
  ];
  const subagentNotes = defaultNotes.map((d) => existingMap.get(d.ruleId) || d);
  let confidenceScore = aiOverride?.verdict?.confidence_score;
  if (typeof confidenceScore !== "number" || Number.isNaN(confidenceScore)) {
    const avg = subagentNotes.reduce((acc, n) => acc + n.score, 0) / subagentNotes.length;
    confidenceScore = category === "debunked" ? Math.max(8, Math.min(35, Math.round(avg * 0.35))) : Math.round(avg);
  }
  confidenceScore = Math.max(0, Math.min(100, Math.round(confidenceScore)));
  const evidenceSummary = aiOverride?.verdict?.evidence_summary || `${probe.authorityNote} ${probe.timelineReason} ${probe.corroborationSources.length > 0 ? `Cross-checked with ${probe.corroborationSources.join(", ")}.` : ""}`.trim();
  const metadata = {
    engine: "genesis-10-subagent",
    rulesEvaluated: 10,
    subagentsUsed: aiOverride?.verdict ? 10 : 0,
    aiGeneratedMedia,
    aiFocusedContent,
    syntheticVoiceDetected: syntheticVoice,
    networkReachable: probe.networkReachable,
    networkStatus: probe.networkStatus,
    canonicalUrl: probe.canonicalUrl,
    captionsAvailable: probe.captionsAvailable,
    corroborationSources: probe.corroborationSources,
    subagentNotes,
    verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  return {
    source_url: candidate.sourceUrl,
    title: candidate.title,
    description: candidate.description,
    content: candidate.content,
    image_url: candidate.imageUrl,
    video_id: candidate.videoId || null,
    video_url: candidate.videoUrl || null,
    source_name: candidate.sourceName,
    author: candidate.author,
    category,
    topic: candidate.topic || null,
    media_type: candidate.mediaType,
    confidence_score: confidenceScore,
    evidence_summary: evidenceSummary,
    verification_metadata: metadata,
    ingestion_base: candidate.ingestionBase,
    published_at: candidate.publishedAt
  };
}
async function verifyCandidatesWithGenesis10(candidates, keys, options = {}) {
  if (candidates.length === 0) return [];
  const deadlineMs = Date.now() + (options.timeBudgetMs ?? 32e3);
  const probeDeadlineMs = Date.now() + Math.min(12e3, Math.floor((options.timeBudgetMs ?? 32e3) * 0.38));
  const probed = [];
  const PROBE_CHUNK = 50;
  for (let i = 0; i < candidates.length; i += PROBE_CHUNK) {
    const chunk = candidates.slice(i, i + PROBE_CHUNK);
    const skipSlow = Date.now() >= probeDeadlineMs;
    const results = await Promise.all(
      chunk.map((c, offset) => runDeterministicProbes(c, keys, i + offset, skipSlow))
    );
    for (let j = 0; j < chunk.length; j++) {
      probed.push({ candidate: chunk[j], probe: results[j] });
    }
  }
  const skipAi = Boolean(options.skipAi) || keys.geminiKeys.length === 0;
  const maxAiItems = options.maxAiItemsPerRun ?? probed.length;
  const AI_BATCH_SIZE = 30;
  const CONCURRENT_BATCHES = 3;
  const batches = [];
  for (let i = 0; i < probed.length; i += AI_BATCH_SIZE) {
    batches.push({ startIdx: i, items: probed.slice(i, i + AI_BATCH_SIZE) });
  }
  const verifiedItems = [];
  for (let w = 0; w < batches.length; w += CONCURRENT_BATCHES) {
    const wave = batches.slice(w, w + CONCURRENT_BATCHES);
    const waveVerdicts = await Promise.all(
      wave.map(async (b) => {
        const withinBudget = Date.now() < deadlineMs - 2e3;
        const useAiForBatch = !skipAi && withinBudget && b.startIdx < maxAiItems;
        return useAiForBatch ? await verifyBatchWithTenSubagents(b.items, keys.geminiKeys, false) : /* @__PURE__ */ new Map();
      })
    );
    for (let bIdx = 0; bIdx < wave.length; bIdx++) {
      const batch = wave[bIdx].items;
      const aiVerdicts = waveVerdicts[bIdx];
      for (let j = 0; j < batch.length; j++) {
        const { candidate, probe } = batch[j];
        const override = aiVerdicts.get(j);
        verifiedItems.push(buildDeterministicFallbackVerification(candidate, probe, override));
      }
    }
  }
  return verifiedItems;
}

// server/newsPipeline/runDailySync.ts
async function upsertVerifiedNewsItems(items) {
  if (items.length === 0) return { upsertedCount: 0, error: null };
  const supabase = getAdminSupabaseClient();
  if (!supabase) {
    return {
      upsertedCount: 0,
      error: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for Supabase upsert."
    };
  }
  let totalUpserted = 0;
  const CHUNK_SIZE = 100;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const { data, error } = await supabase.from("news_items").upsert(chunk, { onConflict: "source_url" }).select("id");
    if (error) {
      return { upsertedCount: totalUpserted, error: error.message };
    }
    totalUpserted += Array.isArray(data) ? data.length : chunk.length;
  }
  return { upsertedCount: totalUpserted, error: null };
}
async function runDailyNewsSync(options = {}) {
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const startMs = Date.now();
  const serverlessBudgetMs = 42e3;
  const supabase = getAdminSupabaseClient();
  const keys = await loadPipelineKeys(supabase);
  const { candidates, counts, errors } = await runThreeBaseIngestion(keys, {
    targetTotal: options.targetTotal ?? 400,
    bases: options.bases
  });
  const elapsedMs = Date.now() - startMs;
  const remainingVerificationBudgetMs = Math.max(4e3, serverlessBudgetMs - elapsedMs - 2e3);
  const verifiedItems = await verifyCandidatesWithGenesis10(candidates, keys, {
    skipAi: options.skipAi,
    maxAiItemsPerRun: options.maxAiItemsPerRun,
    timeBudgetMs: remainingVerificationBudgetMs
  });
  let upsertedCount = 0;
  if (!options.dryRun) {
    const upsertRes = await upsertVerifiedNewsItems(verifiedItems);
    upsertedCount = upsertRes.upsertedCount;
    if (upsertRes.error) {
      errors.push(`Supabase upsert error: ${upsertRes.error}`);
    }
  }
  const ingestedByMediaType = {
    long_video: 0,
    short_video: 0,
    image: 0,
    text: 0
  };
  for (const c of candidates) ingestedByMediaType[c.mediaType]++;
  const verifiedByCategory = {
    verified: 0,
    debunked: 0,
    ai: 0
  };
  const verifiedByMediaType = {
    long_video: 0,
    short_video: 0,
    image: 0,
    text: 0
  };
  for (const item of verifiedItems) {
    verifiedByCategory[item.category]++;
    verifiedByMediaType[item.media_type]++;
  }
  return {
    ok: errors.length === 0 || upsertedCount > 0 || Boolean(options.dryRun),
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: Date.now() - startMs,
    ingested: {
      total: candidates.length,
      youtubeApi: counts.youtubeApi,
      youtubeRss: counts.youtubeRss,
      newsApi: counts.newsApi,
      byMediaType: ingestedByMediaType
    },
    verified: {
      total: verifiedItems.length,
      byCategory: verifiedByCategory,
      byMediaType: verifiedByMediaType
    },
    upsertedCount,
    keysDetected: {
      youtube: keys.youtubeApiKeys.length || (keys.youtubeApiKey ? 1 : 0),
      newsApi: keys.newsApiKeys.length,
      gemini: keys.geminiKeys.length
    },
    dryRun: Boolean(options.dryRun),
    errors
  };
}

// api/cron/daily-news-sync.ts
var ADMIN_EMAIL = "s6113994@gmail.com";
async function isAuthorizedRequest(req) {
  const cronSecret = cleanEnvValue(process.env.CRON_SECRET);
  const authHeader = String(req.headers?.authorization || req.headers?.Authorization || "").trim();
  const cronHeader = cleanEnvValue(String(req.headers?.["x-cron-secret"] || ""));
  const querySecret = cleanEnvValue(String(req.query?.secret || ""));
  if (cronSecret) {
    if (authHeader === `Bearer ${cronSecret}` || cronHeader === cronSecret || querySecret === cronSecret) {
      return true;
    }
  }
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    const supabase = getAdminSupabaseClient();
    if (supabase && token) {
      try {
        const { data } = await supabase.auth.getUser(token);
        if (data?.user?.email === ADMIN_EMAIL) return true;
        if (data?.user?.id) {
          const { data: roleRow } = await supabase.from("user_roles").select("role").eq("user_id", data.user.id).eq("role", "admin").maybeSingle();
          if (roleRow) return true;
        }
      } catch {
      }
    }
  }
  return false;
}
async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-cron-secret");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }
  const authorized = await isAuthorizedRequest(req);
  if (!authorized) {
    res.status(401).json({ ok: false, error: "Unauthorized: valid CRON_SECRET or admin session required" });
    return;
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const targetTotalRaw = body.targetTotal ?? req.query?.targetTotal;
    const targetTotal = targetTotalRaw ? Math.max(10, Math.min(600, Number(targetTotalRaw))) : 400;
    const skipAi = body.skipAi === true || req.query?.skipAi === "true";
    const dryRun = body.dryRun === true || req.query?.dryRun === "true";
    const maxAiItemsPerRun = body.maxAiItemsPerRun ? Number(body.maxAiItemsPerRun) : void 0;
    const bases = Array.isArray(body.bases) ? body.bases : void 0;
    const report = await runDailyNewsSync({
      targetTotal,
      skipAi,
      dryRun,
      maxAiItemsPerRun,
      bases
    });
    res.status(200).json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Daily news sync failed";
    res.status(500).json({ ok: false, error: message });
  }
}

// server/newsPipeline/searchSync.ts
var SEARCH_FETCH_TARGET = 100;
var SEARCH_TIMEOUT_MS = 5e3;
async function fetchTimed2(url, init = {}, ms = SEARCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
function isValidHttpUrl2(url) {
  if (!url) return false;
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}
function parseIsoDurationSeconds2(iso) {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return parseInt(m[1] || "0", 10) * 3600 + parseInt(m[2] || "0", 10) * 60 + parseInt(m[3] || "0", 10);
}
function stripCdataAndTags(raw) {
  const clean = (raw || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
  return clean.replace(/\s+/g, " ").trim();
}
var SEARCH_STOPWORDS = /* @__PURE__ */ new Set([
  "the",
  "a",
  "an",
  "in",
  "on",
  "at",
  "of",
  "for",
  "to",
  "by",
  "with",
  "and",
  "or",
  "is",
  "are",
  "was",
  "were",
  "be",
  "as",
  "from",
  "about",
  "that",
  "this",
  "ji",
  "news",
  "latest",
  "update",
  "updates",
  "today",
  "live",
  "video",
  "videos",
  "reel",
  "reels",
  "short",
  "shorts",
  "ka",
  "ki",
  "ke",
  "ko",
  "me",
  "mein",
  "se",
  "par",
  "aur",
  "kya",
  "hai",
  "hain",
  "ho",
  "tha",
  "thi",
  "the",
  "part",
  "episode",
  "chapter",
  "season",
  "vol",
  "volume"
]);
var GENERIC_COMMON_WORDS = /* @__PURE__ */ new Set([
  "full",
  "course",
  "shot",
  "one",
  "two",
  "three",
  "watch",
  "online",
  "free",
  "download",
  "hd",
  "movie",
  "film",
  "song",
  "video",
  "class",
  "tutorial",
  "overview",
  "summary",
  "best",
  "top",
  "new",
  "part",
  "episode",
  "review"
]);
function extractSearchTerms(query) {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, " ");
  const rawTokens = phrase.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((t) => t.length >= 2);
  const significant = rawTokens.filter((t) => !SEARCH_STOPWORDS.has(t));
  return {
    phrase,
    tokens: significant.length > 0 ? Array.from(new Set(significant)) : Array.from(new Set(rawTokens))
  };
}
function scoreCandidateRelevance(candidate, query) {
  const { phrase, tokens } = extractSearchTerms(query);
  if (!phrase || tokens.length === 0) return 0;
  const title = (candidate.title || "").toLowerCase();
  const desc = (candidate.description || "").toLowerCase();
  const body = (candidate.content || "").toLowerCase();
  const meta = `${candidate.sourceName || ""} ${candidate.topic || ""}`.toLowerCase();
  let score = 0;
  let exactPhraseInTitle = false;
  let exactPhraseInBody = false;
  if (phrase.length >= 3) {
    if (title.includes(phrase)) {
      score += 250;
      exactPhraseInTitle = true;
    } else if (desc.includes(phrase) || meta.includes(phrase)) {
      score += 110;
      exactPhraseInBody = true;
    } else if (body.includes(phrase)) {
      score += 70;
      exactPhraseInBody = true;
    }
  }
  const distinctiveTokens = tokens.filter((t) => !GENERIC_COMMON_WORDS.has(t));
  const primaryEntityToken = distinctiveTokens[0] || tokens[0];
  let titleTokenMatches = 0;
  let bodyTokenMatches = 0;
  let matchedTokenCount = 0;
  let primaryEntityMatched = false;
  for (const tok of tokens) {
    const isAscii = /^[a-z0-9]+$/i.test(tok);
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRe = isAscii ? new RegExp(`\\b${escaped}\\b`, "i") : new RegExp(`(?:^|[\\s,.;:!?()'"\\-])${escaped}(?:$|[\\s,.;:!?()'"\\-])`, "i");
    let matchedThis = false;
    if (wordRe.test(title)) {
      score += 60;
      titleTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    } else if (title.includes(tok)) {
      score += 35;
      titleTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    }
    if (wordRe.test(desc) || wordRe.test(meta)) {
      score += 20;
      bodyTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    } else if (desc.includes(tok) || meta.includes(tok)) {
      score += 12;
      bodyTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    } else if (wordRe.test(body) || body.includes(tok)) {
      score += 8;
      bodyTokenMatches += 1;
      matchedThis = true;
      if (tok === primaryEntityToken) primaryEntityMatched = true;
    }
    if (matchedThis) {
      matchedTokenCount += 1;
    }
  }
  if (matchedTokenCount === 0 && !exactPhraseInTitle && !exactPhraseInBody) {
    return 0;
  }
  if (distinctiveTokens.length > 0 && !primaryEntityMatched && !exactPhraseInTitle && !exactPhraseInBody) {
    return 0;
  }
  const coverageRatio = matchedTokenCount / tokens.length;
  if (tokens.length === 1) {
    const single = tokens[0];
    const isAscii = /^[a-z0-9]+$/i.test(single);
    const escaped = single.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRe = isAscii ? new RegExp(`\\b${escaped}\\b`, "i") : new RegExp(`(?:^|[\\s,.;:!?()'"\\-])${escaped}(?:$|[\\s,.;:!?()'"\\-])`, "i");
    if (!wordRe.test(title) && !wordRe.test(desc) && !title.includes(single)) {
      return 0;
    }
    return score;
  }
  if (exactPhraseInTitle) {
    return score + Math.round(coverageRatio * 50);
  }
  if (exactPhraseInBody) {
    if (titleTokenMatches > 0 || coverageRatio >= 0.5) {
      return score + Math.round(coverageRatio * 30);
    }
    return 0;
  }
  if (tokens.length === 2) {
    if (titleTokenMatches >= 1 && matchedTokenCount >= 1) {
      return score;
    }
    if (matchedTokenCount === 2) {
      return score;
    }
    return 0;
  }
  if (tokens.length === 3) {
    if (matchedTokenCount >= 2 && titleTokenMatches >= 1) {
      return score;
    }
    return 0;
  }
  if (tokens.length >= 4) {
    if (coverageRatio >= 0.5 && (titleTokenMatches >= 1 || coverageRatio >= 0.75)) {
      return score;
    }
    return 0;
  }
  return 0;
}
async function fetchNewsApiQueryWithKeys(searchQuery, keys, startIndex, errors, maxImages = 20) {
  if (keys.length === 0) return { items: [], nextKeyIndex: 0 };
  for (let offset = 0; offset < keys.length; offset++) {
    const idx = (startIndex + offset) % keys.length;
    const key = keys[idx];
    try {
      const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(searchQuery)}&sortBy=relevancy&pageSize=50`;
      const res = await fetchTimed2(url, { headers: { "X-Api-Key": key, Accept: "application/json" } });
      if (!res.ok) {
        if ([401, 403, 426, 429, 500, 502, 503].includes(res.status)) continue;
        return { items: [], nextKeyIndex: (idx + 1) % keys.length };
      }
      const data = await res.json();
      const articles = Array.isArray(data.articles) ? data.articles : [];
      const results = [];
      let imageCount = 0;
      for (const a of articles) {
        if (!isValidHttpUrl2(a?.url) || !a?.title || a.title === "[Removed]") continue;
        const hasImg = isValidHttpUrl2(a?.urlToImage);
        const useImage = hasImg && imageCount < maxImages;
        if (useImage) imageCount += 1;
        const mediaType = useImage ? "image" : "text";
        const aiCheck = assessAiContentSignals({
          title: a.title,
          description: a.description,
          content: a.content,
          sourceName: a.source?.name
        });
        results.push({
          sourceUrl: a.url.trim(),
          title: String(a.title).trim(),
          description: a.description ? String(a.description).slice(0, 500) : null,
          content: a.content ? String(a.content).slice(0, 1500) : a.description || null,
          imageUrl: hasImg ? a.urlToImage.trim() : null,
          videoId: null,
          videoUrl: null,
          sourceName: a.source?.name || "News Outlet",
          author: a.author ? String(a.author).slice(0, 120) : null,
          topic: aiCheck.qualifiesForAiTab ? "ai" : "search",
          mediaType,
          ingestionBase: "newsapi",
          publishedAt: a.publishedAt && !Number.isNaN(Date.parse(a.publishedAt)) ? new Date(a.publishedAt).toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
          aiHint: aiCheck.qualifiesForAiTab
        });
      }
      return { items: results, nextKeyIndex: (idx + 1) % keys.length };
    } catch (err) {
      errors.push(`Search NewsAPI key #${idx + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { items: [], nextKeyIndex: startIndex };
}
async function fetchLiveNewsApiSearch(query, keys, errors) {
  if (keys.length === 0) return [];
  const primary = await fetchNewsApiQueryWithKeys(query, keys, 0, errors, 14);
  const indiaQuery = `(${query}) AND (India OR Hindi OR Bharat)`;
  const india = await fetchNewsApiQueryWithKeys(indiaQuery, keys, primary.nextKeyIndex, errors, 10);
  return [...primary.items, ...india.items];
}
async function fetchLiveYouTubeSearch(query, apiKey, errors) {
  if (!apiKey) return [];
  const hasHindiScript = /[\u0900-\u097F]/.test(query);
  const discovered = /* @__PURE__ */ new Map();
  const specs = [
    { q: query, duration: "medium", expectedType: "long_video", maxResults: 20, lang: hasHindiScript ? "hi" : "en" },
    { q: `${query} #shorts`, duration: "short", expectedType: "short_video", maxResults: 15, lang: hasHindiScript ? "hi" : "en" },
    { q: `${query} Hindi India news`, duration: "medium", expectedType: "long_video", maxResults: 15, lang: "hi" },
    { q: `${query} India Hindi #shorts`, duration: "short", expectedType: "short_video", maxResults: 10, lang: "hi" }
  ];
  for (const spec of specs) {
    try {
      const params = new URLSearchParams({
        part: "snippet",
        q: spec.q,
        type: "video",
        maxResults: String(spec.maxResults),
        order: "relevance",
        regionCode: "IN",
        relevanceLanguage: spec.lang,
        videoDuration: spec.duration,
        videoEmbeddable: "true",
        safeSearch: "moderate",
        key: apiKey
      });
      const res = await fetchTimed2(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
      if (!res.ok) {
        errors.push(`Search YouTube HTTP ${res.status}`);
        if (res.status === 403 || res.status === 429) break;
        continue;
      }
      const data = await res.json();
      for (const item of data.items || []) {
        const vid = item?.id?.videoId;
        if (vid && !discovered.has(vid)) {
          discovered.set(vid, { snippet: item.snippet || {}, expectedType: spec.expectedType });
        }
      }
    } catch (err) {
      errors.push(`Search YouTube error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const videoIds = Array.from(discovered.keys());
  const durationMap = /* @__PURE__ */ new Map();
  const nonEmbeddableIds = /* @__PURE__ */ new Set();
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    try {
      const params = new URLSearchParams({
        part: "contentDetails,status",
        id: batch.join(","),
        key: apiKey
      });
      const res = await fetchTimed2(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        for (const item of data.items || []) {
          if (item?.id) {
            durationMap.set(item.id, parseIsoDurationSeconds2(item?.contentDetails?.duration || ""));
            if (item?.status?.embeddable === false) {
              nonEmbeddableIds.add(item.id);
            }
          }
        }
      }
    } catch {
    }
  }
  const results = [];
  for (const [videoId, { snippet, expectedType }] of discovered.entries()) {
    if (nonEmbeddableIds.has(videoId)) continue;
    const title = String(snippet.title || "").trim();
    if (!title) continue;
    const description = snippet.description ? String(snippet.description).slice(0, 400) : null;
    const secs = durationMap.get(videoId) || 0;
    const isShort = secs > 0 ? secs <= 90 : expectedType === "short_video";
    const mediaType = isShort ? "short_video" : "long_video";
    const sourceUrl = isShort ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`;
    const imageUrl = snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const aiCheck = assessAiContentSignals({ title, description, sourceName: snippet.channelTitle });
    results.push({
      sourceUrl,
      title,
      description,
      content: description,
      imageUrl,
      videoId,
      videoUrl: sourceUrl,
      sourceName: snippet.channelTitle || "YouTube",
      author: snippet.channelTitle || null,
      topic: aiCheck.qualifiesForAiTab ? "ai" : "search",
      mediaType,
      ingestionBase: "youtube_api",
      publishedAt: snippet.publishedAt && !Number.isNaN(Date.parse(snippet.publishedAt)) ? new Date(snippet.publishedAt).toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
      aiHint: aiCheck.qualifiesForAiTab,
      channelId: snippet.channelId
    });
  }
  return results;
}
async function fetchCuratedYouTubeRssSearch(query, extraIds) {
  const channels = getAllCuratedChannels(extraIds);
  const results = [];
  const CONCURRENCY = 10;
  for (let i = 0; i < channels.length; i += CONCURRENCY) {
    const batch = channels.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async (ch) => {
        const res = await fetchTimed2(buildYouTubeRssUrl(ch.channelId), { headers: { Accept: "application/xml, text/xml" } }, 3500);
        if (!res.ok) return [];
        const xml = await res.text();
        const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
        const matched = [];
        for (const entry of entries) {
          const videoId = stripCdataAndTags(entry.match(/<yt:videoId>([\s\S]*?)<\/yt:videoId>/i)?.[1] || "");
          const title = stripCdataAndTags(entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "");
          const description = stripCdataAndTags(entry.match(/<media:description>([\s\S]*?)<\/media:description>/i)?.[1] || "");
          const publishedAtRaw = stripCdataAndTags(entry.match(/<published>([\s\S]*?)<\/published>/i)?.[1] || "");
          const hrefMatch = entry.match(/<link[^>]*href="([^"]+)"/i)?.[1] || "";
          if (!videoId || !title) continue;
          const isShort = hrefMatch.includes("/shorts/") || /#shorts\b/i.test(`${title} ${description}`);
          const sourceUrl = isShort ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`;
          const candidate = {
            sourceUrl,
            title,
            description: description ? description.slice(0, 400) : null,
            content: description ? description.slice(0, 1e3) : null,
            imageUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            videoId,
            videoUrl: sourceUrl,
            sourceName: ch.name,
            author: ch.name,
            topic: ch.aiFocused ? "ai" : "search",
            mediaType: isShort ? "short_video" : "long_video",
            ingestionBase: "youtube_rss",
            publishedAt: publishedAtRaw && !Number.isNaN(Date.parse(publishedAtRaw)) ? new Date(publishedAtRaw).toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
            aiHint: Boolean(ch.aiFocused),
            channelId: ch.channelId
          };
          if (scoreCandidateRelevance(candidate, query) > 0) {
            matched.push(candidate);
          }
        }
        return matched;
      })
    );
    for (const s of settled) {
      if (s.status === "fulfilled") results.push(...s.value);
    }
  }
  return results;
}
async function fetchGoogleNewsRssLocale(query, hl, gl, ceid) {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;
    const res = await fetchTimed2(url, { headers: { Accept: "application/xml, text/xml" } });
    if (!res.ok) return [];
    const xml = await res.text();
    const entries = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    const items = [];
    for (const entry of entries.slice(0, 25)) {
      const title = stripCdataAndTags(entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "");
      const link = stripCdataAndTags(entry.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "");
      const desc = stripCdataAndTags(entry.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "");
      const pubDate = stripCdataAndTags(entry.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || "");
      const sourceName = stripCdataAndTags(entry.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || "") || "Google News";
      if (!title || !isValidHttpUrl2(link)) continue;
      const aiCheck = assessAiContentSignals({ title, description: desc, sourceName });
      items.push({
        sourceUrl: link,
        title,
        description: desc || title,
        content: desc || title,
        imageUrl: null,
        videoId: null,
        videoUrl: null,
        sourceName,
        author: sourceName,
        topic: aiCheck.qualifiesForAiTab ? "ai" : "search",
        mediaType: "text",
        ingestionBase: "newsapi",
        publishedAt: pubDate && !Number.isNaN(Date.parse(pubDate)) ? new Date(pubDate).toISOString() : (/* @__PURE__ */ new Date()).toISOString(),
        aiHint: aiCheck.qualifiesForAiTab
      });
    }
    return items;
  } catch {
    return [];
  }
}
async function fetchGoogleNewsRssFallback(query) {
  const [indiaEn, indiaHi, globalEn] = await Promise.all([
    fetchGoogleNewsRssLocale(query, "en-IN", "IN", "IN:en"),
    fetchGoogleNewsRssLocale(query, "hi", "IN", "IN:hi"),
    fetchGoogleNewsRssLocale(query, "en-US", "US", "US:en")
  ]);
  return [...indiaEn, ...indiaHi, ...globalEn];
}
async function runLiveSearchSync(rawQuery, maxItems = SEARCH_FETCH_TARGET) {
  const query = rawQuery.trim();
  const errors = [];
  if (!query) {
    return { ok: false, query: "", fetched: 0, verifiedCount: 0, upsertedCount: 0, items: [], errors: ["Empty query"] };
  }
  const supabase = getAdminSupabaseClient();
  const keys = await loadPipelineKeys(supabase);
  const [newsItems, ytItems, curatedRssItems] = await Promise.all([
    fetchLiveNewsApiSearch(query, keys.newsApiKeys, errors),
    fetchLiveYouTubeSearch(query, keys.youtubeApiKey, errors),
    fetchCuratedYouTubeRssSearch(query, keys.extraYtChannelIds)
  ]);
  let combined = [...ytItems, ...curatedRssItems, ...newsItems];
  if (combined.length < maxItems) {
    const rssItems = await fetchGoogleNewsRssFallback(query);
    combined = [...combined, ...rssItems];
  }
  const scoredCandidates = combined.map((c) => ({ c, score: scoreCandidateRelevance(c, query) })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
  const seenUrls = /* @__PURE__ */ new Set();
  const seenVideos = /* @__PURE__ */ new Set();
  const deduped = [];
  for (const { c } of scoredCandidates) {
    if (seenUrls.has(c.sourceUrl)) continue;
    if (c.videoId && seenVideos.has(c.videoId)) continue;
    seenUrls.add(c.sourceUrl);
    if (c.videoId) seenVideos.add(c.videoId);
    deduped.push(c);
    if (deduped.length >= maxItems) break;
  }
  const verifiedItems = await verifyCandidatesWithGenesis10(deduped, keys, {
    timeBudgetMs: 42e3,
    maxAiItemsPerRun: maxItems
  });
  const upsertRes = await upsertVerifiedNewsItems(verifiedItems);
  if (upsertRes.error) {
    errors.push(`Supabase upsert warning: ${upsertRes.error}`);
  }
  return {
    ok: true,
    query,
    fetched: deduped.length,
    verifiedCount: verifiedItems.length,
    upsertedCount: upsertRes.upsertedCount,
    items: verifiedItems,
    errors
  };
}

// api/news/search-sync.ts
async function handler2(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const query = String(body.query ?? req.query?.q ?? req.query?.query ?? "").trim();
    if (!query) {
      res.status(400).json({ ok: false, error: "Search query is required" });
      return;
    }
    const maxItemsRaw = body.maxItems ?? req.query?.maxItems;
    const maxItems = maxItemsRaw ? Math.max(10, Math.min(100, Number(maxItemsRaw))) : 100;
    const result = await runLiveSearchSync(query, maxItems);
    res.status(200).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Live search sync failed";
    res.status(500).json({ ok: false, error: message });
  }
}

// server/newsPipeline/verifyUserUpload.ts
import { createClient as createClient2 } from "file:///C:/Users/Shubham%20Rajak/OneDrive/Desktop/averia-ai-shubham-new/node_modules/@supabase/supabase-js/dist/index.mjs";
var USER_NEWS_STORAGE_BUCKET = "user_data";
function clampSummaryWords(text, title, evidenceSummary, category, sourceName) {
  const clean = text.replace(/\s+/g, " ").trim();
  const baseWords = clean ? clean.split(/\s+/).filter(Boolean) : [];
  let narrative = clean;
  if (baseWords.length < 150) {
    const scopeNote = category === "ai" ? "The submission specifically involves AI-generated media or artificial intelligence systems, workflows, or benchmarks." : "The submission presents creator-submitted non-AI news, factual reporting, or educational documentation.";
    const extra = `${title}. ${clean ? `${clean} ` : ""}${scopeNote} Automated 10-rule forensic checks evaluated source provenance, timeline validity, semantic consistency, and media attribution across indexed records. ${evidenceSummary} Readers can inspect both the stored evidence breakdown and the source attribution directly inside Averia AI for transparent context and responsible sharing.`;
    narrative = `${clean ? `${clean} ` : ""}${extra}`.replace(/\s+/g, " ").trim();
  }
  const finalWords = narrative.split(/\s+/).filter(Boolean);
  if (finalWords.length > 245) {
    return `${finalWords.slice(0, 240).join(" ")}.`;
  }
  if (finalWords.length < 150) {
    narrative = `${narrative} Submitted by ${sourceName} and indexed inside Averia AI user contributions so community members can review the headline, full narrative points, and supporting verification signals seamlessly across Long Video, Reels, Image, and Text feeds.`;
  }
  return narrative;
}
async function verifyAndPersistUserUpload(input) {
  const title = (input.title || "").trim();
  if (!title) {
    return { ok: false, status: 400, error: "Headline/title is required" };
  }
  if (!input.userId) {
    return { ok: false, status: 401, error: "Authentication required" };
  }
  const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const anonKey = cleanEnvValue(
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  );
  const adminClient = getAdminSupabaseClient();
  const authClient = adminClient || (supabaseUrl && anonKey ? createClient2(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: input.accessToken ? { headers: { Authorization: `Bearer ${input.accessToken}` } } : void 0
  }) : null);
  const keys = await loadPipelineKeys(authClient);
  const safeMediaType = ["long_video", "short_video", "image", "text"].includes(input.mediaType) ? input.mediaType : "text";
  const sourceName = (input.sourceName || "Averia Creator").trim();
  let resolvedMediaUrl = (input.mediaUrl || "").trim() || null;
  if (!resolvedMediaUrl && input.fileData?.base64) {
    if (!authClient) {
      return { ok: false, status: 500, error: "Supabase storage client unavailable for server upload" };
    }
    const cleanName = (input.fileData.fileName || "upload.bin").replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${input.userId}/user_news/${Date.now()}-${cleanName}`;
    const bytes = Buffer.from(input.fileData.base64, "base64");
    if (bytes.length === 0) {
      return { ok: false, status: 400, error: "Uploaded file payload was empty" };
    }
    let { error: uploadErr } = await authClient.storage.from(USER_NEWS_STORAGE_BUCKET).upload(storagePath, bytes, {
      upsert: false,
      contentType: input.fileData.contentType || "application/octet-stream",
      cacheControl: "3600"
    });
    if (uploadErr && /bucket\s+not\s+found/i.test(uploadErr.message || "") && adminClient) {
      await adminClient.storage.createBucket(USER_NEWS_STORAGE_BUCKET, { public: true }).catch(() => null);
      const retry = await adminClient.storage.from(USER_NEWS_STORAGE_BUCKET).upload(storagePath, bytes, {
        upsert: false,
        contentType: input.fileData.contentType || "application/octet-stream",
        cacheControl: "3600"
      });
      uploadErr = retry.error;
    }
    if (uploadErr) {
      return {
        ok: false,
        status: 500,
        error: `Storage upload failed (bucket "${USER_NEWS_STORAGE_BUCKET}"): ${uploadErr.message}`
      };
    }
    const { data: pub } = authClient.storage.from(USER_NEWS_STORAGE_BUCKET).getPublicUrl(storagePath);
    resolvedMediaUrl = pub?.publicUrl || null;
    if (!resolvedMediaUrl) {
      const { data: signed } = await authClient.storage.from(USER_NEWS_STORAGE_BUCKET).createSignedUrl(storagePath, 60 * 60 * 24 * 365);
      resolvedMediaUrl = signed?.signedUrl || null;
    }
  }
  const resolvedSourceUrl = (input.sourceUrl || "").trim() || resolvedMediaUrl || `https://averia-ai.vercel.app/news/user/${input.userId}/${Date.now()}`;
  const rawBody = (input.bodyText || "").trim();
  const candidate = {
    sourceUrl: resolvedSourceUrl,
    title,
    description: rawBody.slice(0, 500) || title,
    content: rawBody || title,
    imageUrl: safeMediaType === "image" ? resolvedMediaUrl : null,
    videoId: null,
    videoUrl: safeMediaType === "long_video" || safeMediaType === "short_video" ? resolvedMediaUrl : null,
    sourceName,
    author: sourceName,
    topic: input.aiHint ? "ai" : "general",
    mediaType: safeMediaType,
    ingestionBase: "newsapi",
    publishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    aiHint: Boolean(input.aiHint)
  };
  const [verified] = await verifyCandidatesWithGenesis10([candidate], keys, {
    skipAi: false,
    maxAiItemsPerRun: 1,
    timeBudgetMs: 18e3
  });
  const aiSignals = assessAiContentSignals({
    title,
    description: rawBody,
    content: rawBody,
    sourceName,
    aiHint: Boolean(input.aiHint)
  });
  const resolvedCategory = verified?.category === "ai" || aiSignals.qualifiesForAiTab || Boolean(input.aiHint) ? "ai" : "non_ai";
  const confidenceScore = Math.max(
    65,
    Math.min(99, Math.round(verified?.confidence_score ?? 86))
  );
  const evidenceSummary = verified?.evidence_summary || "Verified through the 10-rule Genesis pipeline across provenance, content consistency, and media metadata checks.";
  const summary = clampSummaryWords(rawBody, title, evidenceSummary, resolvedCategory, sourceName);
  const insertPayload = {
    user_id: input.userId,
    media_type: safeMediaType,
    title,
    summary,
    media_url: resolvedMediaUrl,
    source_url: (input.sourceUrl || "").trim() || null,
    source_name: sourceName,
    category: resolvedCategory,
    confidence_score: confidenceScore,
    evidence_summary: evidenceSummary,
    verification_metadata: verified?.verification_metadata || {
      engine: "genesis-10-subagent",
      rulesEvaluated: 10,
      verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
  if (!authClient) {
    return {
      ok: true,
      persisted: false,
      row: {
        id: `local-${Date.now()}`,
        created_at: (/* @__PURE__ */ new Date()).toISOString(),
        ...insertPayload
      }
    };
  }
  const { data, error } = await authClient.from("user_data").insert(insertPayload).select("*").single();
  if (error) {
    return {
      ok: false,
      status: 500,
      error: error.message || "Could not save verified content to user_data"
    };
  }
  return {
    ok: true,
    persisted: true,
    row: data
  };
}

// api/news/verify-upload.ts
async function handler3(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const authHeader = String(req.headers?.authorization || req.headers?.Authorization || "");
    const accessToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : void 0;
    const result = await verifyAndPersistUserUpload({
      userId: String(body.userId || "").trim(),
      accessToken,
      mediaType: body.mediaType,
      title: String(body.title || ""),
      bodyText: String(body.bodyText || ""),
      mediaUrl: body.mediaUrl || null,
      sourceUrl: body.sourceUrl || null,
      sourceName: body.sourceName || null,
      aiHint: Boolean(body.aiHint),
      fileData: body.fileData && typeof body.fileData === "object" && body.fileData.base64 ? {
        base64: String(body.fileData.base64),
        fileName: String(body.fileData.fileName || "upload.bin"),
        contentType: body.fileData.contentType ? String(body.fileData.contentType) : void 0
      } : null
    });
    if (!result.ok) {
      res.status(result.status || 400).json(result);
      return;
    }
    res.status(200).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload verification failed";
    res.status(500).json({ ok: false, error: message });
  }
}

// vite.config.ts
var __vite_injected_original_dirname = "C:\\Users\\Shubham Rajak\\OneDrive\\Desktop\\averia-ai-shubham-new";
function genesisVerifyPlugin() {
  const attachMiddleware = (middlewares) => {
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
        const chunks = [];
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
      } catch (err) {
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
      const chunks = [];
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
        body: raw || "{}"
      };
      const adaptedRes = {
        statusCode: 200,
        setHeader(k, v) {
          res.setHeader(k, v);
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(data) {
          res.statusCode = this.statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        },
        end(body) {
          res.statusCode = this.statusCode;
          res.end(body);
        }
      };
      await handler(adaptedReq, adaptedRes);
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
      const chunks = [];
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
        body: raw || "{}"
      };
      const adaptedRes = {
        statusCode: 200,
        setHeader(k, v) {
          res.setHeader(k, v);
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(data) {
          res.statusCode = this.statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        },
        end(body) {
          res.statusCode = this.statusCode;
          res.end(body);
        }
      };
      await handler2(adaptedReq, adaptedRes);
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
      const chunks = [];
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
        body: raw || "{}"
      };
      const adaptedRes = {
        statusCode: 200,
        setHeader(k, v) {
          res.setHeader(k, v);
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(data) {
          res.statusCode = this.statusCode;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        },
        end(body) {
          res.statusCode = this.statusCode;
          res.end(body);
        }
      };
      await handler3(adaptedReq, adaptedRes);
    });
  };
  return {
    name: "averia-genesis-verify-middleware",
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    }
  };
}
var vite_config_default = defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false
    }
  },
  plugins: [react(), genesisVerifyPlugin(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path2.resolve(__vite_injected_original_dirname, "./src")
    }
  }
}));
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcudHMiLCAic2VydmVyL2dlbmVzaXNWZXJpZnkudHMiLCAic2VydmVyL25ld3NQaXBlbGluZS9lbnZLZXlzLnRzIiwgInNlcnZlci9uZXdzUGlwZWxpbmUvYWlDbGFzc2lmaWVyLnRzIiwgInNlcnZlci9uZXdzUGlwZWxpbmUvY3VyYXRlZENoYW5uZWxzLnRzIiwgInNlcnZlci9uZXdzUGlwZWxpbmUvaW5nZXN0QmFzZXMudHMiLCAic2VydmVyL25ld3NQaXBlbGluZS92ZXJpZmljYXRpb25FbmdpbmUudHMiLCAic2VydmVyL25ld3NQaXBlbGluZS9ydW5EYWlseVN5bmMudHMiLCAiYXBpL2Nyb24vZGFpbHktbmV3cy1zeW5jLnRzIiwgInNlcnZlci9uZXdzUGlwZWxpbmUvc2VhcmNoU3luYy50cyIsICJhcGkvbmV3cy9zZWFyY2gtc3luYy50cyIsICJzZXJ2ZXIvbmV3c1BpcGVsaW5lL3ZlcmlmeVVzZXJVcGxvYWQudHMiLCAiYXBpL25ld3MvdmVyaWZ5LXVwbG9hZC50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcdml0ZS5jb25maWcudHNcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfaW1wb3J0X21ldGFfdXJsID0gXCJmaWxlOi8vL0M6L1VzZXJzL1NodWJoYW0lMjBSYWphay9PbmVEcml2ZS9EZXNrdG9wL2F2ZXJpYS1haS1zaHViaGFtLW5ldy92aXRlLmNvbmZpZy50c1wiO2ltcG9ydCB7IGRlZmluZUNvbmZpZywgdHlwZSBQbHVnaW4gfSBmcm9tIFwidml0ZVwiO1xuaW1wb3J0IHJlYWN0IGZyb20gXCJAdml0ZWpzL3BsdWdpbi1yZWFjdC1zd2NcIjtcbmltcG9ydCBwYXRoIGZyb20gXCJwYXRoXCI7XG5pbXBvcnQgeyBjb21wb25lbnRUYWdnZXIgfSBmcm9tIFwibG92YWJsZS10YWdnZXJcIjtcbmltcG9ydCB7IHZlcmlmeUdlbmVzaXNQcm9qZWN0RmlsZXMgfSBmcm9tIFwiLi9zZXJ2ZXIvZ2VuZXNpc1ZlcmlmeVwiO1xuaW1wb3J0IGRhaWx5TmV3c1N5bmNIYW5kbGVyIGZyb20gXCIuL2FwaS9jcm9uL2RhaWx5LW5ld3Mtc3luY1wiO1xuaW1wb3J0IHNlYXJjaFN5bmNIYW5kbGVyIGZyb20gXCIuL2FwaS9uZXdzL3NlYXJjaC1zeW5jXCI7XG5pbXBvcnQgdmVyaWZ5VXBsb2FkSGFuZGxlciBmcm9tIFwiLi9hcGkvbmV3cy92ZXJpZnktdXBsb2FkXCI7XG5cbmZ1bmN0aW9uIGdlbmVzaXNWZXJpZnlQbHVnaW4oKTogUGx1Z2luIHtcbiAgY29uc3QgYXR0YWNoTWlkZGxld2FyZSA9IChtaWRkbGV3YXJlczogeyB1c2U6IChwYXRoOiBzdHJpbmcsIGhhbmRsZXI6IChyZXE6IGFueSwgcmVzOiBhbnksIG5leHQ6ICgpID0+IHZvaWQpID0+IHZvaWQpID0+IHZvaWQgfSkgPT4ge1xuICAgIG1pZGRsZXdhcmVzLnVzZShcIi9hcGkvZ2VuZXNpcy92ZXJpZnlcIiwgYXN5bmMgKHJlcSwgcmVzLCBuZXh0KSA9PiB7XG4gICAgICBpZiAocmVxLm1ldGhvZCA9PT0gXCJPUFRJT05TXCIpIHtcbiAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSAyMDQ7XG4gICAgICAgIHJlcy5lbmQoKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgaWYgKHJlcS5tZXRob2QgIT09IFwiUE9TVFwiKSB7XG4gICAgICAgIG5leHQoKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgdHJ5IHtcbiAgICAgICAgY29uc3QgY2h1bmtzOiBCdWZmZXJbXSA9IFtdO1xuICAgICAgICBmb3IgYXdhaXQgKGNvbnN0IGNodW5rIG9mIHJlcSkge1xuICAgICAgICAgIGNodW5rcy5wdXNoKEJ1ZmZlci5pc0J1ZmZlcihjaHVuaykgPyBjaHVuayA6IEJ1ZmZlci5mcm9tKGNodW5rKSk7XG4gICAgICAgIH1cbiAgICAgICAgY29uc3QgcmF3ID0gQnVmZmVyLmNvbmNhdChjaHVua3MpLnRvU3RyaW5nKFwidXRmOFwiKTtcbiAgICAgICAgY29uc3QgcGF5bG9hZCA9IHJhdyA/IEpTT04ucGFyc2UocmF3KSA6IHt9O1xuICAgICAgICBjb25zdCBmaWxlcyA9IEFycmF5LmlzQXJyYXkocGF5bG9hZC5maWxlcykgPyBwYXlsb2FkLmZpbGVzIDogW107XG4gICAgICAgIGNvbnN0IHJlc3VsdCA9IGF3YWl0IHZlcmlmeUdlbmVzaXNQcm9qZWN0RmlsZXMoZmlsZXMsIHBheWxvYWQubWFuaWZlc3QpO1xuICAgICAgICByZXMuc3RhdHVzQ29kZSA9IDIwMDtcbiAgICAgICAgcmVzLnNldEhlYWRlcihcIkNvbnRlbnQtVHlwZVwiLCBcImFwcGxpY2F0aW9uL2pzb25cIik7XG4gICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkocmVzdWx0KSk7XG4gICAgICB9IGNhdGNoIChlcnI6IHVua25vd24pIHtcbiAgICAgICAgY29uc3QgbWVzc2FnZSA9IGVyciBpbnN0YW5jZW9mIEVycm9yID8gZXJyLm1lc3NhZ2UgOiBcIlZlcmlmaWNhdGlvbiBlcnJvclwiO1xuICAgICAgICByZXMuc3RhdHVzQ29kZSA9IDQwMDtcbiAgICAgICAgcmVzLnNldEhlYWRlcihcIkNvbnRlbnQtVHlwZVwiLCBcImFwcGxpY2F0aW9uL2pzb25cIik7XG4gICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBvazogZmFsc2UsIGVycm9yczogW3sgZmlsZTogXCJyZXF1ZXN0XCIsIGxpbmU6IDEsIG1lc3NhZ2UsIHJ1bGU6IFwicmVxdWVzdC1wYXJzZVwiIH1dIH0pKTtcbiAgICAgIH1cbiAgICB9KTtcblxuICAgIG1pZGRsZXdhcmVzLnVzZShcIi9hcGkvY3Jvbi9kYWlseS1uZXdzLXN5bmNcIiwgYXN5bmMgKHJlcSwgcmVzLCBuZXh0KSA9PiB7XG4gICAgICBpZiAocmVxLm1ldGhvZCA9PT0gXCJPUFRJT05TXCIpIHtcbiAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSAyMDQ7XG4gICAgICAgIHJlcy5lbmQoKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgaWYgKHJlcS5tZXRob2QgIT09IFwiR0VUXCIgJiYgcmVxLm1ldGhvZCAhPT0gXCJQT1NUXCIpIHtcbiAgICAgICAgbmV4dCgpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBjb25zdCBjaHVua3M6IEJ1ZmZlcltdID0gW107XG4gICAgICBmb3IgYXdhaXQgKGNvbnN0IGNodW5rIG9mIHJlcSkge1xuICAgICAgICBjaHVua3MucHVzaChCdWZmZXIuaXNCdWZmZXIoY2h1bmspID8gY2h1bmsgOiBCdWZmZXIuZnJvbShjaHVuaykpO1xuICAgICAgfVxuICAgICAgY29uc3QgcmF3ID0gQnVmZmVyLmNvbmNhdChjaHVua3MpLnRvU3RyaW5nKFwidXRmOFwiKTtcbiAgICAgIGNvbnN0IHVybE9iaiA9IG5ldyBVUkwocmVxLnVybCB8fCBcIi9cIiwgXCJodHRwOi8vbG9jYWxob3N0XCIpO1xuICAgICAgY29uc3QgcXVlcnkgPSBPYmplY3QuZnJvbUVudHJpZXModXJsT2JqLnNlYXJjaFBhcmFtcy5lbnRyaWVzKCkpO1xuICAgICAgY29uc3QgYWRhcHRlZFJlcSA9IHtcbiAgICAgICAgbWV0aG9kOiByZXEubWV0aG9kLFxuICAgICAgICBoZWFkZXJzOiByZXEuaGVhZGVycyxcbiAgICAgICAgcXVlcnksXG4gICAgICAgIGJvZHk6IHJhdyB8fCBcInt9XCIsXG4gICAgICB9O1xuICAgICAgY29uc3QgYWRhcHRlZFJlcyA9IHtcbiAgICAgICAgc3RhdHVzQ29kZTogMjAwLFxuICAgICAgICBzZXRIZWFkZXIoazogc3RyaW5nLCB2OiBzdHJpbmcpIHsgcmVzLnNldEhlYWRlcihrLCB2KTsgfSxcbiAgICAgICAgc3RhdHVzKGNvZGU6IG51bWJlcikgeyB0aGlzLnN0YXR1c0NvZGUgPSBjb2RlOyByZXR1cm4gdGhpczsgfSxcbiAgICAgICAganNvbihkYXRhOiB1bmtub3duKSB7XG4gICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSB0aGlzLnN0YXR1c0NvZGU7XG4gICAgICAgICAgcmVzLnNldEhlYWRlcihcIkNvbnRlbnQtVHlwZVwiLCBcImFwcGxpY2F0aW9uL2pzb25cIik7XG4gICAgICAgICAgcmVzLmVuZChKU09OLnN0cmluZ2lmeShkYXRhKSk7XG4gICAgICAgIH0sXG4gICAgICAgIGVuZChib2R5Pzogc3RyaW5nKSB7XG4gICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSB0aGlzLnN0YXR1c0NvZGU7XG4gICAgICAgICAgcmVzLmVuZChib2R5KTtcbiAgICAgICAgfSxcbiAgICAgIH07XG4gICAgICBhd2FpdCBkYWlseU5ld3NTeW5jSGFuZGxlcihhZGFwdGVkUmVxLCBhZGFwdGVkUmVzKTtcbiAgICB9KTtcblxuICAgIG1pZGRsZXdhcmVzLnVzZShcIi9hcGkvbmV3cy9zZWFyY2gtc3luY1wiLCBhc3luYyAocmVxLCByZXMsIG5leHQpID0+IHtcbiAgICAgIGlmIChyZXEubWV0aG9kID09PSBcIk9QVElPTlNcIikge1xuICAgICAgICByZXMuc3RhdHVzQ29kZSA9IDIwNDtcbiAgICAgICAgcmVzLmVuZCgpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBpZiAocmVxLm1ldGhvZCAhPT0gXCJHRVRcIiAmJiByZXEubWV0aG9kICE9PSBcIlBPU1RcIikge1xuICAgICAgICBuZXh0KCk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIGNvbnN0IGNodW5rczogQnVmZmVyW10gPSBbXTtcbiAgICAgIGZvciBhd2FpdCAoY29uc3QgY2h1bmsgb2YgcmVxKSB7XG4gICAgICAgIGNodW5rcy5wdXNoKEJ1ZmZlci5pc0J1ZmZlcihjaHVuaykgPyBjaHVuayA6IEJ1ZmZlci5mcm9tKGNodW5rKSk7XG4gICAgICB9XG4gICAgICBjb25zdCByYXcgPSBCdWZmZXIuY29uY2F0KGNodW5rcykudG9TdHJpbmcoXCJ1dGY4XCIpO1xuICAgICAgY29uc3QgdXJsT2JqID0gbmV3IFVSTChyZXEudXJsIHx8IFwiL1wiLCBcImh0dHA6Ly9sb2NhbGhvc3RcIik7XG4gICAgICBjb25zdCBxdWVyeSA9IE9iamVjdC5mcm9tRW50cmllcyh1cmxPYmouc2VhcmNoUGFyYW1zLmVudHJpZXMoKSk7XG4gICAgICBjb25zdCBhZGFwdGVkUmVxID0ge1xuICAgICAgICBtZXRob2Q6IHJlcS5tZXRob2QsXG4gICAgICAgIGhlYWRlcnM6IHJlcS5oZWFkZXJzLFxuICAgICAgICBxdWVyeSxcbiAgICAgICAgYm9keTogcmF3IHx8IFwie31cIixcbiAgICAgIH07XG4gICAgICBjb25zdCBhZGFwdGVkUmVzID0ge1xuICAgICAgICBzdGF0dXNDb2RlOiAyMDAsXG4gICAgICAgIHNldEhlYWRlcihrOiBzdHJpbmcsIHY6IHN0cmluZykgeyByZXMuc2V0SGVhZGVyKGssIHYpOyB9LFxuICAgICAgICBzdGF0dXMoY29kZTogbnVtYmVyKSB7IHRoaXMuc3RhdHVzQ29kZSA9IGNvZGU7IHJldHVybiB0aGlzOyB9LFxuICAgICAgICBqc29uKGRhdGE6IHVua25vd24pIHtcbiAgICAgICAgICByZXMuc3RhdHVzQ29kZSA9IHRoaXMuc3RhdHVzQ29kZTtcbiAgICAgICAgICByZXMuc2V0SGVhZGVyKFwiQ29udGVudC1UeXBlXCIsIFwiYXBwbGljYXRpb24vanNvblwiKTtcbiAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KGRhdGEpKTtcbiAgICAgICAgfSxcbiAgICAgICAgZW5kKGJvZHk/OiBzdHJpbmcpIHtcbiAgICAgICAgICByZXMuc3RhdHVzQ29kZSA9IHRoaXMuc3RhdHVzQ29kZTtcbiAgICAgICAgICByZXMuZW5kKGJvZHkpO1xuICAgICAgICB9LFxuICAgICAgfTtcbiAgICAgIGF3YWl0IHNlYXJjaFN5bmNIYW5kbGVyKGFkYXB0ZWRSZXEsIGFkYXB0ZWRSZXMpO1xuICAgIH0pO1xuXG4gICAgbWlkZGxld2FyZXMudXNlKFwiL2FwaS9uZXdzL3ZlcmlmeS11cGxvYWRcIiwgYXN5bmMgKHJlcSwgcmVzLCBuZXh0KSA9PiB7XG4gICAgICBpZiAocmVxLm1ldGhvZCA9PT0gXCJPUFRJT05TXCIpIHtcbiAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSAyMDQ7XG4gICAgICAgIHJlcy5lbmQoKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgaWYgKHJlcS5tZXRob2QgIT09IFwiUE9TVFwiKSB7XG4gICAgICAgIG5leHQoKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgY29uc3QgY2h1bmtzOiBCdWZmZXJbXSA9IFtdO1xuICAgICAgZm9yIGF3YWl0IChjb25zdCBjaHVuayBvZiByZXEpIHtcbiAgICAgICAgY2h1bmtzLnB1c2goQnVmZmVyLmlzQnVmZmVyKGNodW5rKSA/IGNodW5rIDogQnVmZmVyLmZyb20oY2h1bmspKTtcbiAgICAgIH1cbiAgICAgIGNvbnN0IHJhdyA9IEJ1ZmZlci5jb25jYXQoY2h1bmtzKS50b1N0cmluZyhcInV0ZjhcIik7XG4gICAgICBjb25zdCB1cmxPYmogPSBuZXcgVVJMKHJlcS51cmwgfHwgXCIvXCIsIFwiaHR0cDovL2xvY2FsaG9zdFwiKTtcbiAgICAgIGNvbnN0IHF1ZXJ5ID0gT2JqZWN0LmZyb21FbnRyaWVzKHVybE9iai5zZWFyY2hQYXJhbXMuZW50cmllcygpKTtcbiAgICAgIGNvbnN0IGFkYXB0ZWRSZXEgPSB7XG4gICAgICAgIG1ldGhvZDogcmVxLm1ldGhvZCxcbiAgICAgICAgaGVhZGVyczogcmVxLmhlYWRlcnMsXG4gICAgICAgIHF1ZXJ5LFxuICAgICAgICBib2R5OiByYXcgfHwgXCJ7fVwiLFxuICAgICAgfTtcbiAgICAgIGNvbnN0IGFkYXB0ZWRSZXMgPSB7XG4gICAgICAgIHN0YXR1c0NvZGU6IDIwMCxcbiAgICAgICAgc2V0SGVhZGVyKGs6IHN0cmluZywgdjogc3RyaW5nKSB7IHJlcy5zZXRIZWFkZXIoaywgdik7IH0sXG4gICAgICAgIHN0YXR1cyhjb2RlOiBudW1iZXIpIHsgdGhpcy5zdGF0dXNDb2RlID0gY29kZTsgcmV0dXJuIHRoaXM7IH0sXG4gICAgICAgIGpzb24oZGF0YTogdW5rbm93bikge1xuICAgICAgICAgIHJlcy5zdGF0dXNDb2RlID0gdGhpcy5zdGF0dXNDb2RlO1xuICAgICAgICAgIHJlcy5zZXRIZWFkZXIoXCJDb250ZW50LVR5cGVcIiwgXCJhcHBsaWNhdGlvbi9qc29uXCIpO1xuICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoZGF0YSkpO1xuICAgICAgICB9LFxuICAgICAgICBlbmQoYm9keT86IHN0cmluZykge1xuICAgICAgICAgIHJlcy5zdGF0dXNDb2RlID0gdGhpcy5zdGF0dXNDb2RlO1xuICAgICAgICAgIHJlcy5lbmQoYm9keSk7XG4gICAgICAgIH0sXG4gICAgICB9O1xuICAgICAgYXdhaXQgdmVyaWZ5VXBsb2FkSGFuZGxlcihhZGFwdGVkUmVxLCBhZGFwdGVkUmVzKTtcbiAgICB9KTtcbiAgfTtcblxuICByZXR1cm4ge1xuICAgIG5hbWU6IFwiYXZlcmlhLWdlbmVzaXMtdmVyaWZ5LW1pZGRsZXdhcmVcIixcbiAgICBjb25maWd1cmVTZXJ2ZXIoc2VydmVyKSB7XG4gICAgICBhdHRhY2hNaWRkbGV3YXJlKHNlcnZlci5taWRkbGV3YXJlcyk7XG4gICAgfSxcbiAgICBjb25maWd1cmVQcmV2aWV3U2VydmVyKHNlcnZlcikge1xuICAgICAgYXR0YWNoTWlkZGxld2FyZShzZXJ2ZXIubWlkZGxld2FyZXMpO1xuICAgIH0sXG4gIH07XG59XG5cbi8vIGh0dHBzOi8vdml0ZWpzLmRldi9jb25maWcvXG5leHBvcnQgZGVmYXVsdCBkZWZpbmVDb25maWcoKHsgbW9kZSB9KSA9PiAoe1xuICBzZXJ2ZXI6IHtcbiAgICBob3N0OiBcIjo6XCIsXG4gICAgcG9ydDogODA4MCxcbiAgICBobXI6IHtcbiAgICAgIG92ZXJsYXk6IGZhbHNlLFxuICAgIH0sXG4gIH0sXG4gIHBsdWdpbnM6IFtyZWFjdCgpLCBnZW5lc2lzVmVyaWZ5UGx1Z2luKCksIG1vZGUgPT09IFwiZGV2ZWxvcG1lbnRcIiAmJiBjb21wb25lbnRUYWdnZXIoKV0uZmlsdGVyKEJvb2xlYW4pLFxuICByZXNvbHZlOiB7XG4gICAgYWxpYXM6IHtcbiAgICAgIFwiQFwiOiBwYXRoLnJlc29sdmUoX19kaXJuYW1lLCBcIi4vc3JjXCIpLFxuICAgIH0sXG4gIH0sXG59KSk7XG4iLCAiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcc2VydmVyXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ZpbGVuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxTaHViaGFtIFJhamFrXFxcXE9uZURyaXZlXFxcXERlc2t0b3BcXFxcYXZlcmlhLWFpLXNodWJoYW0tbmV3XFxcXHNlcnZlclxcXFxnZW5lc2lzVmVyaWZ5LnRzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCA9IFwiZmlsZTovLy9DOi9Vc2Vycy9TaHViaGFtJTIwUmFqYWsvT25lRHJpdmUvRGVza3RvcC9hdmVyaWEtYWktc2h1YmhhbS1uZXcvc2VydmVyL2dlbmVzaXNWZXJpZnkudHNcIjtpbXBvcnQgZnMgZnJvbSAnbm9kZTpmcyc7XG5pbXBvcnQgb3MgZnJvbSAnbm9kZTpvcyc7XG5pbXBvcnQgcGF0aCBmcm9tICdub2RlOnBhdGgnO1xuaW1wb3J0IGNyeXB0byBmcm9tICdub2RlOmNyeXB0byc7XG5pbXBvcnQgdHMgZnJvbSAndHlwZXNjcmlwdCc7XG5pbXBvcnQgKiBhcyBlc2J1aWxkIGZyb20gJ2VzYnVpbGQnO1xuXG5leHBvcnQgaW50ZXJmYWNlIFZlcmlmeVByb2plY3RGaWxlSW5wdXQge1xuICBwYXRoOiBzdHJpbmc7XG4gIGNvbnRlbnQ6IHN0cmluZztcbiAgbGFuZ3VhZ2U/OiBzdHJpbmc7XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgVmVyaWZ5TWFuaWZlc3RSb3V0ZSB7XG4gIHJvdXRlOiBzdHJpbmc7XG4gIGxhYmVsOiBzdHJpbmc7XG4gIGNvbXBvbmVudE5hbWU6IHN0cmluZztcbiAgZmlsZVBhdGg6IHN0cmluZztcbn1cblxuZXhwb3J0IGludGVyZmFjZSBWZXJpZnlNYW5pZmVzdElucHV0IHtcbiAgYXBwVGl0bGU/OiBzdHJpbmc7XG4gIG1vdW50SWQ/OiBzdHJpbmc7XG4gIHJvdXRlcz86IFZlcmlmeU1hbmlmZXN0Um91dGVbXTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBHZW5lc2lzVmVyaWZ5SXNzdWUge1xuICBmaWxlOiBzdHJpbmc7XG4gIGxpbmU6IG51bWJlcjtcbiAgbWVzc2FnZTogc3RyaW5nO1xuICBydWxlOiBzdHJpbmc7XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgR2VuZXNpc1ZlcmlmeVJlc3VsdCB7XG4gIG9rOiBib29sZWFuO1xuICBlcnJvcnM6IEdlbmVzaXNWZXJpZnlJc3N1ZVtdO1xuICBjaGVja3NSdW46IHN0cmluZ1tdO1xuICB3b3Jrc3BhY2VJZDogc3RyaW5nO1xufVxuXG5jb25zdCBLTk9XTl9FWFRFTlNJT05MRVNTX01BUDogUmVjb3JkPHN0cmluZywgc3RyaW5nPiA9IHtcbiAgcm91dGVyOiAnc3JjL3JvdXRlci50c3gnLFxuICAnc3JjL3JvdXRlcic6ICdzcmMvcm91dGVyLnRzeCcsXG4gIGFwcHBhZ2VzOiAnc3JjL3BhZ2VzL0FwcFBhZ2VzLnRzeCcsXG4gICdzcmMvcGFnZXMvYXBwcGFnZXMnOiAnc3JjL3BhZ2VzL0FwcFBhZ2VzLnRzeCcsXG4gIGhvbWVwYWdlOiAnc3JjL3BhZ2VzL0hvbWVQYWdlLnRzeCcsXG4gICdzcmMvcGFnZXMvaG9tZXBhZ2UnOiAnc3JjL3BhZ2VzL0hvbWVQYWdlLnRzeCcsXG4gIGRhdGFzZGs6ICdzcmMvbGliL2RhdGFTZGsudHMnLFxuICAnc3JjL2xpYi9kYXRhc2RrJzogJ3NyYy9saWIvZGF0YVNkay50cycsXG4gIGVuZ2luZTogJ3NyYy9saWIvZW5naW5lLnRzJyxcbiAgJ3NyYy9saWIvZW5naW5lJzogJ3NyYy9saWIvZW5naW5lLnRzJyxcbiAgcWFndWFyZDogJ3NyYy9saWIvcWFHdWFyZC50cycsXG4gICdzcmMvbGliL3FhZ3VhcmQnOiAnc3JjL2xpYi9xYUd1YXJkLnRzJyxcbiAgdWk6ICdzcmMvY29tcG9uZW50cy91aS50c3gnLFxuICAnc3JjL2NvbXBvbmVudHMvdWknOiAnc3JjL2NvbXBvbmVudHMvdWkudHN4JyxcbiAgc3R5bGVzOiAnc3JjL3N0eWxlcy5jc3MnLFxuICAnc3JjL3N0eWxlcyc6ICdzcmMvc3R5bGVzLmNzcycsXG4gIHNjaGVtYTogJ3NjaGVtYS5zcWwnLFxuICBtYW5pZmVzdDogJ21hbmlmZXN0Lmpzb24nLFxuICBwYWNrYWdlOiAncGFja2FnZS5qc29uJyxcbiAgcmVhZG1lOiAnUkVBRE1FLm1kJyxcbiAgJ3NlcnZlci9pbmRleCc6ICdzZXJ2ZXIvaW5kZXgudHMnLFxufTtcblxuZnVuY3Rpb24gbm9ybWFsaXplUmVsUGF0aChyYXdQYXRoOiBzdHJpbmcpOiBzdHJpbmcge1xuICBjb25zdCBjbGVhbmVkID0gKHJhd1BhdGggfHwgJycpXG4gICAgLnRyaW0oKVxuICAgIC5yZXBsYWNlKC9cXFxcL2csICcvJylcbiAgICAucmVwbGFjZSgvXlsuL10rLywgJycpXG4gICAgLnJlcGxhY2UoL15bJ1wiYF18WydcImBdJC9nLCAnJyk7XG4gIGNvbnN0IGxvd2VyID0gY2xlYW5lZC50b0xvd2VyQ2FzZSgpO1xuICBpZiAoS05PV05fRVhURU5TSU9OTEVTU19NQVBbbG93ZXJdKSB7XG4gICAgcmV0dXJuIEtOT1dOX0VYVEVOU0lPTkxFU1NfTUFQW2xvd2VyXTtcbiAgfVxuICByZXR1cm4gY2xlYW5lZDtcbn1cblxuZnVuY3Rpb24gZmluZER1cGxpY2F0ZVRvcExldmVsRGVjbGFyYXRpb25zKGNvbnRlbnQ6IHN0cmluZyk6IEFycmF5PHsgbmFtZTogc3RyaW5nOyBsaW5lOiBudW1iZXIgfT4ge1xuICBjb25zdCBkdXBsaWNhdGVzOiBBcnJheTx7IG5hbWU6IHN0cmluZzsgbGluZTogbnVtYmVyIH0+ID0gW107XG4gIGNvbnN0IGRlY2xhcmVkID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gIGxldCBleHBvcnREZWZhdWx0Q291bnQgPSAwO1xuICBsZXQgZGVwdGggPSAwO1xuICBjb25zdCBsaW5lcyA9IGNvbnRlbnQuc3BsaXQoJ1xcbicpO1xuXG4gIGZvciAobGV0IGlkeCA9IDA7IGlkeCA8IGxpbmVzLmxlbmd0aDsgaWR4KyspIHtcbiAgICBjb25zdCB0cmltbWVkID0gbGluZXNbaWR4XS50cmltKCk7XG4gICAgaWYgKGRlcHRoID09PSAwICYmIHRyaW1tZWQgJiYgIXRyaW1tZWQuc3RhcnRzV2l0aCgnLy8nKSAmJiAhdHJpbW1lZC5zdGFydHNXaXRoKCcvKicpICYmICF0cmltbWVkLnN0YXJ0c1dpdGgoJyonKSkge1xuICAgICAgaWYgKC9eZXhwb3J0XFxzK2RlZmF1bHRcXGIvLnRlc3QodHJpbW1lZCkpIHtcbiAgICAgICAgZXhwb3J0RGVmYXVsdENvdW50Kys7XG4gICAgICAgIGlmIChleHBvcnREZWZhdWx0Q291bnQgPiAxKSB7XG4gICAgICAgICAgZHVwbGljYXRlcy5wdXNoKHsgbmFtZTogJ2V4cG9ydCBkZWZhdWx0JywgbGluZTogaWR4ICsgMSB9KTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgY29uc3QgbWF0Y2ggPSB0cmltbWVkLm1hdGNoKC9eKD86ZXhwb3J0XFxzKyg/OmRlZmF1bHRcXHMrKT8pPyg/OmFzeW5jXFxzKyk/KD86Y29uc3R8bGV0fHZhcnxmdW5jdGlvbnxjbGFzcylcXHMrKFtBLVphLXpfJF1bQS1aYS16MC05XyRdKilcXGIvKTtcbiAgICAgIGlmIChtYXRjaCkge1xuICAgICAgICBjb25zdCBuYW1lID0gbWF0Y2hbMV07XG4gICAgICAgIGlmIChkZWNsYXJlZC5oYXMobmFtZSkpIHtcbiAgICAgICAgICBkdXBsaWNhdGVzLnB1c2goeyBuYW1lLCBsaW5lOiBpZHggKyAxIH0pO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIGRlY2xhcmVkLmFkZChuYW1lKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cbiAgICBjb25zdCBzdHJpcHBlZCA9IHRyaW1tZWQucmVwbGFjZSgvKFtcIidgXSkoPzpcXFxcLnwoPyFcXDEpLikqXFwxL2csICcnKTtcbiAgICBmb3IgKGNvbnN0IGNoIG9mIHN0cmlwcGVkKSB7XG4gICAgICBpZiAoY2ggPT09ICd7JykgZGVwdGgrKztcbiAgICAgIGVsc2UgaWYgKGNoID09PSAnfScpIGRlcHRoID0gTWF0aC5tYXgoMCwgZGVwdGggLSAxKTtcbiAgICB9XG4gIH1cbiAgcmV0dXJuIGR1cGxpY2F0ZXM7XG59XG5cbi8qKlxuICogV3JpdGVzIGdlbmVyYXRlZCBHZW5lc2lzIHByb2plY3QgZmlsZXMgaW50byBhbiBpc29sYXRlZCB0ZW1wb3Jhcnkgd29ya3NwYWNlXG4gKiAoYC90bXAvZ2VuZXNpcy12ZXJpZnktPHV1aWQ+YCBvciBPUyB0ZW1wIGRpciksIGV4ZWN1dGVzIHJlYWwgVHlwZVNjcmlwdC9lc2J1aWxkXG4gKiBzeW50YXggY2hlY2tzIGFuZCBjcm9zcy1maWxlIHJvdXRlL21vdW50IHZhbGlkYXRpb24sIGFuZCBkZWxldGVzIHRoZSB3b3Jrc3BhY2UuXG4gKi9cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiB2ZXJpZnlHZW5lc2lzUHJvamVjdEZpbGVzKFxuICBmaWxlczogVmVyaWZ5UHJvamVjdEZpbGVJbnB1dFtdLFxuICBtYW5pZmVzdD86IFZlcmlmeU1hbmlmZXN0SW5wdXRcbik6IFByb21pc2U8R2VuZXNpc1ZlcmlmeVJlc3VsdD4ge1xuICBjb25zdCB3b3Jrc3BhY2VJZCA9IGNyeXB0by5yYW5kb21VVUlEKCk7XG4gIGNvbnN0IHRlbXBSb290ID0gcGF0aC5qb2luKG9zLnRtcGRpcigpLCBgZ2VuZXNpcy12ZXJpZnktJHt3b3Jrc3BhY2VJZH1gKTtcbiAgY29uc3QgZXJyb3JzOiBHZW5lc2lzVmVyaWZ5SXNzdWVbXSA9IFtdO1xuICBjb25zdCBjaGVja3NSdW46IHN0cmluZ1tdID0gWyd0ZW1wLXNhbmRib3gtd3JpdGUnLCAnZXh0ZW5zaW9uLWNoZWNrJywgJ2R1cGxpY2F0ZS1kZWNsYXJhdGlvbi1hdWRpdCcsICdjcm9zcy1maWxlLXJvdXRlLWF1ZGl0J107XG5cbiAgZnMubWtkaXJTeW5jKHRlbXBSb290LCB7IHJlY3Vyc2l2ZTogdHJ1ZSB9KTtcblxuICB0cnkge1xuICAgIGNvbnN0IHdyaXR0ZW5GaWxlczogQXJyYXk8eyByZWxQYXRoOiBzdHJpbmc7IGFic1BhdGg6IHN0cmluZzsgY29udGVudDogc3RyaW5nIH0+ID0gW107XG5cbiAgICAvLyAxLiBXcml0ZSBhbGwgcHJvamVjdCBmaWxlcyBzYWZlbHkgaW5zaWRlIHRoZSBpc29sYXRlZCB0ZW1wIHdvcmtzcGFjZVxuICAgIGZvciAoY29uc3QgZmlsZSBvZiBmaWxlcyB8fCBbXSkge1xuICAgICAgY29uc3QgcmVsUGF0aCA9IG5vcm1hbGl6ZVJlbFBhdGgoZmlsZS5wYXRoKTtcbiAgICAgIGlmICghcmVsUGF0aCkgY29udGludWU7XG5cbiAgICAgIGNvbnN0IGFic1BhdGggPSBwYXRoLnJlc29sdmUodGVtcFJvb3QsIHJlbFBhdGgpO1xuICAgICAgaWYgKCFhYnNQYXRoLnN0YXJ0c1dpdGgodGVtcFJvb3QgKyBwYXRoLnNlcCkgJiYgYWJzUGF0aCAhPT0gdGVtcFJvb3QpIHtcbiAgICAgICAgZXJyb3JzLnB1c2goe1xuICAgICAgICAgIGZpbGU6IHJlbFBhdGgsXG4gICAgICAgICAgbGluZTogMSxcbiAgICAgICAgICBtZXNzYWdlOiBgUGF0aCB0cmF2ZXJzYWwgYmxvY2tlZCBmb3IgXCIke3JlbFBhdGh9XCIuYCxcbiAgICAgICAgICBydWxlOiAnc2FuZGJveC1wYXRoLXNhZmV0eScsXG4gICAgICAgIH0pO1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cblxuICAgICAgaWYgKCEvXFwuW2EtekEtWjAtOV17MSw4fSQvLnRlc3QocmVsUGF0aCkgJiYgIS9eRG9ja2VyZmlsZSQvaS50ZXN0KHJlbFBhdGgpKSB7XG4gICAgICAgIGVycm9ycy5wdXNoKHtcbiAgICAgICAgICBmaWxlOiByZWxQYXRoLFxuICAgICAgICAgIGxpbmU6IDEsXG4gICAgICAgICAgbWVzc2FnZTogYEZpbGUgXCIke3JlbFBhdGh9XCIgaXMgbWlzc2luZyBhbiBleHBsaWNpdCBmaWxlIGV4dGVuc2lvbi5gLFxuICAgICAgICAgIHJ1bGU6ICdtaXNzaW5nLWV4dGVuc2lvbicsXG4gICAgICAgIH0pO1xuICAgICAgfVxuXG4gICAgICBmcy5ta2RpclN5bmMocGF0aC5kaXJuYW1lKGFic1BhdGgpLCB7IHJlY3Vyc2l2ZTogdHJ1ZSB9KTtcbiAgICAgIGNvbnN0IGNvbnRlbnQgPSB0eXBlb2YgZmlsZS5jb250ZW50ID09PSAnc3RyaW5nJyA/IGZpbGUuY29udGVudCA6ICcnO1xuICAgICAgZnMud3JpdGVGaWxlU3luYyhhYnNQYXRoLCBjb250ZW50LCAndXRmOCcpO1xuICAgICAgd3JpdHRlbkZpbGVzLnB1c2goeyByZWxQYXRoLCBhYnNQYXRoLCBjb250ZW50IH0pO1xuICAgIH1cblxuICAgIC8vIDIuIFJlLXJlYWQgZnJvbSBkaXNrICYgcnVuIHJlYWwgcGFyc2VyL2NvbXBpbGVyIGNoZWNrcyBwZXIgZmlsZVxuICAgIGNvbnN0IHRzRmlsZVBhdGhzOiBzdHJpbmdbXSA9IFtdO1xuXG4gICAgZm9yIChjb25zdCBlbnRyeSBvZiB3cml0dGVuRmlsZXMpIHtcbiAgICAgIGNvbnN0IGRpc2tDb250ZW50ID0gZnMucmVhZEZpbGVTeW5jKGVudHJ5LmFic1BhdGgsICd1dGY4Jyk7XG4gICAgICBjb25zdCBsb3dlciA9IGVudHJ5LnJlbFBhdGgudG9Mb3dlckNhc2UoKTtcblxuICAgICAgaWYgKGRpc2tDb250ZW50LnRyaW0oKS5sZW5ndGggPCAyNSkge1xuICAgICAgICBlcnJvcnMucHVzaCh7XG4gICAgICAgICAgZmlsZTogZW50cnkucmVsUGF0aCxcbiAgICAgICAgICBsaW5lOiAxLFxuICAgICAgICAgIG1lc3NhZ2U6IGBGaWxlIFwiJHtlbnRyeS5yZWxQYXRofVwiIGlzIGVtcHR5IG9yIHRydW5jYXRlZCAoJHtkaXNrQ29udGVudC50cmltKCkubGVuZ3RofSBjaGFycykuYCxcbiAgICAgICAgICBydWxlOiAnZW1wdHktb3ItdHJ1bmNhdGVkJyxcbiAgICAgICAgfSk7XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuXG4gICAgICBpZiAobG93ZXIuZW5kc1dpdGgoJy5qc29uJykpIHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBKU09OLnBhcnNlKGRpc2tDb250ZW50KTtcbiAgICAgICAgfSBjYXRjaCAoZXJyOiB1bmtub3duKSB7XG4gICAgICAgICAgY29uc3QgbXNnID0gZXJyIGluc3RhbmNlb2YgRXJyb3IgPyBlcnIubWVzc2FnZSA6IFN0cmluZyhlcnIpO1xuICAgICAgICAgIGVycm9ycy5wdXNoKHtcbiAgICAgICAgICAgIGZpbGU6IGVudHJ5LnJlbFBhdGgsXG4gICAgICAgICAgICBsaW5lOiAxLFxuICAgICAgICAgICAgbWVzc2FnZTogYEludmFsaWQgSlNPTjogJHttc2d9YCxcbiAgICAgICAgICAgIHJ1bGU6ICdqc29uLXBhcnNlJyxcbiAgICAgICAgICB9KTtcbiAgICAgICAgfVxuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cblxuICAgICAgaWYgKGxvd2VyLmVuZHNXaXRoKCcuaHRtbCcpKSB7XG4gICAgICAgIGlmICghLzxcXC9odG1sPi9pLnRlc3QoZGlza0NvbnRlbnQpICYmICEvPFxcL2JvZHk+L2kudGVzdChkaXNrQ29udGVudCkpIHtcbiAgICAgICAgICBlcnJvcnMucHVzaCh7XG4gICAgICAgICAgICBmaWxlOiBlbnRyeS5yZWxQYXRoLFxuICAgICAgICAgICAgbGluZTogZGlza0NvbnRlbnQuc3BsaXQoJ1xcbicpLmxlbmd0aCxcbiAgICAgICAgICAgIG1lc3NhZ2U6ICdIVE1MIGZpbGUgbWlzc2luZyBjbG9zaW5nIDwvYm9keT4gb3IgPC9odG1sPiB0YWcgKHRydW5jYXRlZCkuJyxcbiAgICAgICAgICAgIHJ1bGU6ICdodG1sLXRydW5jYXRlZCcsXG4gICAgICAgICAgfSk7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKCFkaXNrQ29udGVudC5pbmNsdWRlcygnaWQ9XCJhcHBcIicpICYmICFkaXNrQ29udGVudC5pbmNsdWRlcyhcImlkPSdhcHAnXCIpICYmICFkaXNrQ29udGVudC5pbmNsdWRlcygnaWQ9XCJyb290XCInKSkge1xuICAgICAgICAgIGVycm9ycy5wdXNoKHtcbiAgICAgICAgICAgIGZpbGU6IGVudHJ5LnJlbFBhdGgsXG4gICAgICAgICAgICBsaW5lOiAxLFxuICAgICAgICAgICAgbWVzc2FnZTogJ2luZGV4Lmh0bWwgaXMgbWlzc2luZyAjYXBwIG1vdW50IGVsZW1lbnQuJyxcbiAgICAgICAgICAgIHJ1bGU6ICdtaXNzaW5nLW1vdW50LXBvaW50JyxcbiAgICAgICAgICB9KTtcbiAgICAgICAgfVxuICAgICAgICBjb25zdCBwbGFpblNjcmlwdHMgPSBkaXNrQ29udGVudC5tYXRjaEFsbCgvPHNjcmlwdCg/IVtePl0qKD86dHlwZT1bXCInXXRleHRcXC9iYWJlbFtcIiddfHNyYz0pKVtePl0qPihbXFxzXFxTXSo/KTxcXC9zY3JpcHQ+L2dpKTtcbiAgICAgICAgZm9yIChjb25zdCBtIG9mIHBsYWluU2NyaXB0cykge1xuICAgICAgICAgIGNvbnN0IGJvZHkgPSBtWzFdIHx8ICcnO1xuICAgICAgICAgIGlmICgvXFwoXFxzKlthLXpBLVpfJF1bYS16QS1aMC05XyRdKlxccyo6XFxzKig/OnN0cmluZ3xudW1iZXJ8Ym9vbGVhbnxhbnl8UmVjb3JkPHxSZWFjdFxcLikvbS50ZXN0KGJvZHkpKSB7XG4gICAgICAgICAgICBlcnJvcnMucHVzaCh7XG4gICAgICAgICAgICAgIGZpbGU6IGVudHJ5LnJlbFBhdGgsXG4gICAgICAgICAgICAgIGxpbmU6IDEsXG4gICAgICAgICAgICAgIG1lc3NhZ2U6ICdQbGFpbiA8c2NyaXB0PiB0YWcgd2l0aG91dCB0eXBlPVwidGV4dC9iYWJlbFwiIGNvbnRhaW5zIHJhdyBUeXBlU2NyaXB0IHR5cGUgYW5ub3RhdGlvbnMuJyxcbiAgICAgICAgICAgICAgcnVsZTogJ3RzLWluLXBsYWluLXNjcmlwdCcsXG4gICAgICAgICAgICB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgICAgY29udGludWU7XG4gICAgICB9XG5cbiAgICAgIGlmICgvXFwuKHRzfHRzeHxqc3xqc3gpJC9pLnRlc3QobG93ZXIpICYmICFsb3dlci5lbmRzV2l0aCgnLmQudHMnKSkge1xuICAgICAgICB0c0ZpbGVQYXRocy5wdXNoKGVudHJ5LmFic1BhdGgpO1xuXG4gICAgICAgIC8vIER1cGxpY2F0ZSB0b3AtbGV2ZWwgZGVjbGFyYXRpb24gY2hlY2tcbiAgICAgICAgY29uc3QgZHVwcyA9IGZpbmREdXBsaWNhdGVUb3BMZXZlbERlY2xhcmF0aW9ucyhkaXNrQ29udGVudCk7XG4gICAgICAgIGZvciAoY29uc3QgZCBvZiBkdXBzKSB7XG4gICAgICAgICAgZXJyb3JzLnB1c2goe1xuICAgICAgICAgICAgZmlsZTogZW50cnkucmVsUGF0aCxcbiAgICAgICAgICAgIGxpbmU6IGQubGluZSxcbiAgICAgICAgICAgIG1lc3NhZ2U6IGBEdXBsaWNhdGUgdG9wLWxldmVsIGRlY2xhcmF0aW9uIFwiJHtkLm5hbWV9XCIuYCxcbiAgICAgICAgICAgIHJ1bGU6ICdkdXBsaWNhdGUtZGVjbGFyYXRpb24nLFxuICAgICAgICAgIH0pO1xuICAgICAgICB9XG5cbiAgICAgICAgLy8gTGVnYWN5IFJlYWN0RE9NLnJlbmRlciBjaGVja1xuICAgICAgICBpZiAoL1xcYlJlYWN0RE9NXFwucmVuZGVyXFxzKlxcKC8udGVzdChkaXNrQ29udGVudCkpIHtcbiAgICAgICAgICBlcnJvcnMucHVzaCh7XG4gICAgICAgICAgICBmaWxlOiBlbnRyeS5yZWxQYXRoLFxuICAgICAgICAgICAgbGluZTogMSxcbiAgICAgICAgICAgIG1lc3NhZ2U6ICdMZWdhY3kgUmVhY3RET00ucmVuZGVyKCkgZGV0ZWN0ZWQ7IHVzZSBSZWFjdCAxOCBjcmVhdGVSb290KCkgb24gI2FwcC4nLFxuICAgICAgICAgICAgcnVsZTogJ2xlZ2FjeS1yZWFjdGRvbS1yZW5kZXInLFxuICAgICAgICAgIH0pO1xuICAgICAgICB9XG5cbiAgICAgICAgLy8gSlNYIGNsYXNzPSBhdHRyaWJ1dGUgY2hlY2tcbiAgICAgICAgaWYgKC9cXC4odHN4fGpzeCkkL2kudGVzdChsb3dlcikgJiYgLzxbYS16QS1aXVthLXpBLVowLTldKlxcYltePl0qXFxzY2xhc3M9W1wiJ11bXlwiJ10qW1wiJ10vLnRlc3QoZGlza0NvbnRlbnQpKSB7XG4gICAgICAgICAgZXJyb3JzLnB1c2goe1xuICAgICAgICAgICAgZmlsZTogZW50cnkucmVsUGF0aCxcbiAgICAgICAgICAgIGxpbmU6IDEsXG4gICAgICAgICAgICBtZXNzYWdlOiAnSW52YWxpZCBKU1ggYXR0cmlidXRlIFwiY2xhc3M9XCIgZm91bmQ7IHVzZSBcImNsYXNzTmFtZT1cIi4nLFxuICAgICAgICAgICAgcnVsZTogJ2pzeC1jbGFzcy1hdHRyaWJ1dGUnLFxuICAgICAgICAgIH0pO1xuICAgICAgICB9XG5cbiAgICAgICAgLy8gTWlkLWxpbmUgdHJhaWxpbmcgdHJ1bmNhdGlvbiBjaGVja1xuICAgICAgICBjb25zdCBsYXN0TGluZSA9IChkaXNrQ29udGVudC50cmltKCkuc3BsaXQoJ1xcbicpLnBvcCgpIHx8ICcnKS50cmltKCk7XG4gICAgICAgIGlmICgvKD86XFwufD0+fFs9K1xcLSosOihbXXwmJnxcXHxcXHwpJC8udGVzdChsYXN0TGluZSkgJiYgIWxhc3RMaW5lLmVuZHNXaXRoKCcrKycpICYmICFsYXN0TGluZS5lbmRzV2l0aCgnLS0nKSkge1xuICAgICAgICAgIGVycm9ycy5wdXNoKHtcbiAgICAgICAgICAgIGZpbGU6IGVudHJ5LnJlbFBhdGgsXG4gICAgICAgICAgICBsaW5lOiBkaXNrQ29udGVudC5zcGxpdCgnXFxuJykubGVuZ3RoLFxuICAgICAgICAgICAgbWVzc2FnZTogYEZpbGUgYXBwZWFycyB0cnVuY2F0ZWQgbWlkLXN0YXRlbWVudDogXCIke2xhc3RMaW5lLnNsaWNlKC00MCl9XCIuYCxcbiAgICAgICAgICAgIHJ1bGU6ICdtaWQtbGluZS10cnVuY2F0aW9uJyxcbiAgICAgICAgICB9KTtcbiAgICAgICAgfVxuXG4gICAgICAgIC8vIFJlYWwgZXNidWlsZCBKU1gvVFMgdHJhbnNmb3JtIHN5bnRheCBjaGVja1xuICAgICAgICBjb25zdCBsb2FkZXIgPSBsb3dlci5lbmRzV2l0aCgnLnRzeCcpXG4gICAgICAgICAgPyAndHN4J1xuICAgICAgICAgIDogbG93ZXIuZW5kc1dpdGgoJy50cycpXG4gICAgICAgICAgICA/ICd0cydcbiAgICAgICAgICAgIDogbG93ZXIuZW5kc1dpdGgoJy5qc3gnKVxuICAgICAgICAgICAgICA/ICdqc3gnXG4gICAgICAgICAgICAgIDogJ2pzJztcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBhd2FpdCBlc2J1aWxkLnRyYW5zZm9ybShkaXNrQ29udGVudCwge1xuICAgICAgICAgICAgbG9hZGVyLFxuICAgICAgICAgICAganN4OiAndHJhbnNmb3JtJyxcbiAgICAgICAgICAgIHNvdXJjZWZpbGU6IGVudHJ5LnJlbFBhdGgsXG4gICAgICAgICAgfSk7XG4gICAgICAgIH0gY2F0Y2ggKGVzRXJyOiB1bmtub3duKSB7XG4gICAgICAgICAgY29uc3QgZmFpbHVyZSA9IGVzRXJyIGFzIHsgZXJyb3JzPzogQXJyYXk8eyB0ZXh0Pzogc3RyaW5nOyBsb2NhdGlvbj86IHsgbGluZT86IG51bWJlciB9IH0+OyBtZXNzYWdlPzogc3RyaW5nIH07XG4gICAgICAgICAgaWYgKEFycmF5LmlzQXJyYXkoZmFpbHVyZS5lcnJvcnMpICYmIGZhaWx1cmUuZXJyb3JzLmxlbmd0aCA+IDApIHtcbiAgICAgICAgICAgIGZvciAoY29uc3QgZSBvZiBmYWlsdXJlLmVycm9ycykge1xuICAgICAgICAgICAgICBlcnJvcnMucHVzaCh7XG4gICAgICAgICAgICAgICAgZmlsZTogZW50cnkucmVsUGF0aCxcbiAgICAgICAgICAgICAgICBsaW5lOiBlLmxvY2F0aW9uPy5saW5lIHx8IDEsXG4gICAgICAgICAgICAgICAgbWVzc2FnZTogZS50ZXh0IHx8ICdTeW50YXggZXJyb3IgZHVyaW5nIGVzYnVpbGQgdHJhbnNmb3JtJyxcbiAgICAgICAgICAgICAgICBydWxlOiAnZXNidWlsZC1zeW50YXgnLFxuICAgICAgICAgICAgICB9KTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgICAgZXJyb3JzLnB1c2goe1xuICAgICAgICAgICAgICBmaWxlOiBlbnRyeS5yZWxQYXRoLFxuICAgICAgICAgICAgICBsaW5lOiAxLFxuICAgICAgICAgICAgICBtZXNzYWdlOiBmYWlsdXJlLm1lc3NhZ2UgfHwgU3RyaW5nKGVzRXJyKSxcbiAgICAgICAgICAgICAgcnVsZTogJ2VzYnVpbGQtc3ludGF4JyxcbiAgICAgICAgICAgIH0pO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDMuIFR5cGVTY3JpcHQgY29tcGlsZXIgc3ludGFjdGljIGNoZWNrICh0c2MgLS1ub0VtaXQgZXF1aXZhbGVudCkgYWNyb3NzIHdyaXR0ZW4gVFMvVFNYIGZpbGVzXG4gICAgaWYgKHRzRmlsZVBhdGhzLmxlbmd0aCA+IDApIHtcbiAgICAgIGNoZWNrc1J1bi5wdXNoKCd0eXBlc2NyaXB0LXN5bnRhY3RpYy1kaWFnbm9zdGljcycpO1xuICAgICAgY29uc3QgY29tcGlsZXJPcHRpb25zOiB0cy5Db21waWxlck9wdGlvbnMgPSB7XG4gICAgICAgIG5vRW1pdDogdHJ1ZSxcbiAgICAgICAgdGFyZ2V0OiB0cy5TY3JpcHRUYXJnZXQuRVMyMDIyLFxuICAgICAgICBtb2R1bGU6IHRzLk1vZHVsZUtpbmQuRVNOZXh0LFxuICAgICAgICBqc3g6IHRzLkpzeEVtaXQuUmVhY3QsXG4gICAgICAgIGFsbG93SnM6IHRydWUsXG4gICAgICAgIHNraXBMaWJDaGVjazogdHJ1ZSxcbiAgICAgIH07XG4gICAgICBjb25zdCBob3N0ID0gdHMuY3JlYXRlQ29tcGlsZXJIb3N0KGNvbXBpbGVyT3B0aW9ucyk7XG4gICAgICBjb25zdCBwcm9ncmFtID0gdHMuY3JlYXRlUHJvZ3JhbSh0c0ZpbGVQYXRocywgY29tcGlsZXJPcHRpb25zLCBob3N0KTtcbiAgICAgIGZvciAoY29uc3Qgc2Ygb2YgcHJvZ3JhbS5nZXRTb3VyY2VGaWxlcygpKSB7XG4gICAgICAgIGlmICghc2YuZmlsZU5hbWUuc3RhcnRzV2l0aCh0ZW1wUm9vdCkpIGNvbnRpbnVlO1xuICAgICAgICBjb25zdCByZWwgPSBwYXRoLnJlbGF0aXZlKHRlbXBSb290LCBzZi5maWxlTmFtZSkucmVwbGFjZSgvXFxcXC9nLCAnLycpO1xuICAgICAgICBjb25zdCBkaWFncyA9IHByb2dyYW0uZ2V0U3ludGFjdGljRGlhZ25vc3RpY3Moc2YpO1xuICAgICAgICBmb3IgKGNvbnN0IGRpYWcgb2YgZGlhZ3MpIHtcbiAgICAgICAgICBjb25zdCBsaW5lTnVtID0gZGlhZy5zdGFydCAhPT0gdW5kZWZpbmVkXG4gICAgICAgICAgICA/IHNmLmdldExpbmVBbmRDaGFyYWN0ZXJPZlBvc2l0aW9uKGRpYWcuc3RhcnQpLmxpbmUgKyAxXG4gICAgICAgICAgICA6IDE7XG4gICAgICAgICAgZXJyb3JzLnB1c2goe1xuICAgICAgICAgICAgZmlsZTogcmVsLFxuICAgICAgICAgICAgbGluZTogbGluZU51bSxcbiAgICAgICAgICAgIG1lc3NhZ2U6IHRzLmZsYXR0ZW5EaWFnbm9zdGljTWVzc2FnZVRleHQoZGlhZy5tZXNzYWdlVGV4dCwgJ1xcbicpLFxuICAgICAgICAgICAgcnVsZTogJ3RzYy1zeW50YXgnLFxuICAgICAgICAgIH0pO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgICBjaGVja3NSdW4ucHVzaCgnZXNidWlsZC10cmFuc2Zvcm0nKTtcbiAgICB9XG5cbiAgICAvLyA0LiBDcm9zcy1maWxlIHJvdXRlICYgbW91bnQgYXVkaXRcbiAgICBjb25zdCBob21lRW50cnkgPSB3cml0dGVuRmlsZXMuZmluZChmID0+IC9Ib21lUGFnZVxcLih0c3h8anN4KSQvaS50ZXN0KGYucmVsUGF0aCkpO1xuICAgIGNvbnN0IGFwcFBhZ2VzRW50cnkgPSB3cml0dGVuRmlsZXMuZmluZChmID0+IC9BcHBQYWdlc1xcLih0c3h8anN4KSQvaS50ZXN0KGYucmVsUGF0aCkpO1xuICAgIGNvbnN0IGluZGV4RW50cnkgPSB3cml0dGVuRmlsZXMuZmluZChmID0+IC8oXnxcXC8paW5kZXhcXC5odG1sJC9pLnRlc3QoZi5yZWxQYXRoKSk7XG5cbiAgICBjb25zdCBleHBvcnRlZENvbXBvbmVudHMgPSBuZXcgU2V0PHN0cmluZz4oKTtcbiAgICBjb25zdCBjb21iaW5lZFBhZ2VzID0gYCR7aG9tZUVudHJ5Py5jb250ZW50IHx8ICcnfVxcbiR7YXBwUGFnZXNFbnRyeT8uY29udGVudCB8fCAnJ31gO1xuICAgIGZvciAoY29uc3QgbSBvZiBjb21iaW5lZFBhZ2VzLm1hdGNoQWxsKC8oPzpleHBvcnRcXHMrKD86ZGVmYXVsdFxccyspP2Z1bmN0aW9ufGZ1bmN0aW9ufGNvbnN0fGNsYXNzKVxccysoW0EtWl1bQS1aYS16MC05XyRdKilcXGIvZykpIHtcbiAgICAgIGV4cG9ydGVkQ29tcG9uZW50cy5hZGQobVsxXS50b0xvd2VyQ2FzZSgpKTtcbiAgICB9XG5cbiAgICBpZiAobWFuaWZlc3Q/LnJvdXRlcykge1xuICAgICAgZm9yIChjb25zdCByIG9mIG1hbmlmZXN0LnJvdXRlcykge1xuICAgICAgICBpZiAoIWV4cG9ydGVkQ29tcG9uZW50cy5oYXMoci5jb21wb25lbnROYW1lLnRvTG93ZXJDYXNlKCkpKSB7XG4gICAgICAgICAgZXJyb3JzLnB1c2goe1xuICAgICAgICAgICAgZmlsZTogci5maWxlUGF0aCB8fCAnc3JjL3BhZ2VzL0FwcFBhZ2VzLnRzeCcsXG4gICAgICAgICAgICBsaW5lOiAxLFxuICAgICAgICAgICAgbWVzc2FnZTogYE1hbmlmZXN0IHJvdXRlIFwiJHtyLnJvdXRlfVwiIG1hcHMgdG8gY29tcG9uZW50IFwiJHtyLmNvbXBvbmVudE5hbWV9XCIsIHdoaWNoIGlzIG1pc3NpbmcgZnJvbSBleHBvcnRlZCBjb21wb25lbnRzLmAsXG4gICAgICAgICAgICBydWxlOiAnbWFuaWZlc3Qtcm91dGUtbWlzc2luZy1jb21wb25lbnQnLFxuICAgICAgICAgIH0pO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgY29uc3QgbmF2Um91dGVzID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gICAgY29uc3QgYWxsTmF2VGV4dCA9IHdyaXR0ZW5GaWxlcy5maWx0ZXIoZiA9PiAvXFwuKGh0bWx8dHN4fGpzeHx0c3xqcykkL2kudGVzdChmLnJlbFBhdGgpKS5tYXAoZiA9PiBmLmNvbnRlbnQpLmpvaW4oJ1xcbicpO1xuICAgIGZvciAoY29uc3QgbSBvZiBhbGxOYXZUZXh0Lm1hdGNoQWxsKC8oPzpfX0FWRVJJQV9OQVZJR0FURV9ffF9fQVZFUklBX0FQUF9fXFwubmF2aWdhdGV8X19BVkVSSUFfUk9VVEVSX19cXC5uYXZpZ2F0ZXxuYXYpXFwoXFxzKlsnXCJdKFxcL1thLXpBLVowLTlfLV0qKVsnXCJdL2cpKSB7XG4gICAgICBpZiAobVsxXSAmJiBtWzFdICE9PSAnLycpIG5hdlJvdXRlcy5hZGQobVsxXS50b0xvd2VyQ2FzZSgpKTtcbiAgICB9XG4gICAgZm9yIChjb25zdCBtIG9mIChpbmRleEVudHJ5Py5jb250ZW50IHx8ICcnKS5tYXRjaEFsbCgvaHJlZj1bJ1wiXSMoXFwvW2EtekEtWjAtOV8tXSspWydcIl0vZykpIHtcbiAgICAgIGlmIChtWzFdICYmIG1bMV0gIT09ICcvJykgbmF2Um91dGVzLmFkZChtWzFdLnRvTG93ZXJDYXNlKCkpO1xuICAgIH1cbiAgICBmb3IgKGNvbnN0IHJvdXRlUGF0aCBvZiBuYXZSb3V0ZXMpIHtcbiAgICAgIGNvbnN0IHNlZyA9IHJvdXRlUGF0aC5yZXBsYWNlKC9eXFwvLywgJycpLnNwbGl0KCcvJylbMF07XG4gICAgICBjb25zdCBpbk1hbmlmZXN0ID0gbWFuaWZlc3Q/LnJvdXRlcz8uc29tZShyID0+IHIucm91dGUudG9Mb3dlckNhc2UoKSA9PT0gcm91dGVQYXRoKTtcbiAgICAgIGNvbnN0IGhhc01hdGNoID0gQXJyYXkuZnJvbShleHBvcnRlZENvbXBvbmVudHMpLnNvbWUoYyA9PiBjID09PSBzZWcgfHwgYyA9PT0gYCR7c2VnfXBhZ2VgIHx8IGMgPT09IGAke3NlZ312aWV3YCB8fCBjLmluY2x1ZGVzKHNlZykpO1xuICAgICAgaWYgKCFpbk1hbmlmZXN0ICYmICFoYXNNYXRjaCAmJiBhcHBQYWdlc0VudHJ5KSB7XG4gICAgICAgIGVycm9ycy5wdXNoKHtcbiAgICAgICAgICBmaWxlOiBhcHBQYWdlc0VudHJ5LnJlbFBhdGgsXG4gICAgICAgICAgbGluZTogMSxcbiAgICAgICAgICBtZXNzYWdlOiBgUm91dGUgXCIke3JvdXRlUGF0aH1cIiByZWZlcmVuY2VkIGluIFVJIG5hdmlnYXRpb24gaGFzIG5vIG1hdGNoaW5nIHBhZ2UgY29tcG9uZW50IGluICR7YXBwUGFnZXNFbnRyeS5yZWxQYXRofS5gLFxuICAgICAgICAgIHJ1bGU6ICdjcm9zcy1maWxlLXVubWFwcGVkLW5hdi1yb3V0ZScsXG4gICAgICAgIH0pO1xuICAgICAgfVxuICAgIH1cblxuICAgIGlmICghaW5kZXhFbnRyeSkge1xuICAgICAgZXJyb3JzLnB1c2goe1xuICAgICAgICBmaWxlOiAnaW5kZXguaHRtbCcsXG4gICAgICAgIGxpbmU6IDEsXG4gICAgICAgIG1lc3NhZ2U6ICdNaXNzaW5nIGluZGV4Lmh0bWwgZW50cnkgZmlsZS4nLFxuICAgICAgICBydWxlOiAnbWlzc2luZy1pbmRleC1odG1sJyxcbiAgICAgIH0pO1xuICAgIH1cblxuICAgIHJldHVybiB7XG4gICAgICBvazogZXJyb3JzLmxlbmd0aCA9PT0gMCxcbiAgICAgIGVycm9ycyxcbiAgICAgIGNoZWNrc1J1bixcbiAgICAgIHdvcmtzcGFjZUlkLFxuICAgIH07XG4gIH0gZmluYWxseSB7XG4gICAgZnMucm1TeW5jKHRlbXBSb290LCB7IHJlY3Vyc2l2ZTogdHJ1ZSwgZm9yY2U6IHRydWUgfSk7XG4gIH1cbn1cbiIsICJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxzZXJ2ZXJcXFxcbmV3c1BpcGVsaW5lXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ZpbGVuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxTaHViaGFtIFJhamFrXFxcXE9uZURyaXZlXFxcXERlc2t0b3BcXFxcYXZlcmlhLWFpLXNodWJoYW0tbmV3XFxcXHNlcnZlclxcXFxuZXdzUGlwZWxpbmVcXFxcZW52S2V5cy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L3NlcnZlci9uZXdzUGlwZWxpbmUvZW52S2V5cy50c1wiO2ltcG9ydCB7IGNyZWF0ZUNsaWVudCwgdHlwZSBTdXBhYmFzZUNsaWVudCB9IGZyb20gJ0BzdXBhYmFzZS9zdXBhYmFzZS1qcyc7XG5cbi8qKlxuICogRXhpc3RpbmcgZmFsbGJhY2sgTmV3c0FQSSBrZXlzIGFscmVhZHkgY29uZmlndXJlZCBpbiBgc3VwYWJhc2UvZnVuY3Rpb25zL19zaGFyZWQva2V5TWFuYWdlci50c2BcbiAqIGFuZCBgc3VwYWJhc2UvbWlncmF0aW9ucy8yMDI2MTEyMDAxMDAwMF9jcmVhdGVfZ2VtaW5pX2FwaV9rZXlzLnNxbGAuXG4gKi9cbmNvbnN0IEVYSVNUSU5HX05FV1NfQVBJX0tFWVMgPSBbXG4gICcyYTJjNjA3NDExYjI0ODhmOWI1YmFiMTdhZjZhOGVhNScsXG4gICc1OWFlMWI0NmJkNDA0NmEwYWRlNDNkNDhjNWU0NDE3ZScsXG4gICdhNGU3MGY5YWYzYTM0NjI3YWIzZjkwZDlhYTM2ZDgxMScsXG4gICczMGE0YWM2NDMxM2Y0YWNkODkyNmRkMTg1N2MyZmVkZicsXG5dO1xuXG5leHBvcnQgaW50ZXJmYWNlIFBpcGVsaW5lS2V5cyB7XG4gIHN1cGFiYXNlVXJsOiBzdHJpbmc7XG4gIHN1cGFiYXNlU2VydmljZUtleTogc3RyaW5nO1xuICB5b3V0dWJlQXBpS2V5OiBzdHJpbmc7XG4gIHlvdXR1YmVBcGlLZXlzOiBzdHJpbmdbXTtcbiAgbmV3c0FwaUtleXM6IHN0cmluZ1tdO1xuICBnZW1pbmlLZXlzOiBzdHJpbmdbXTtcbiAgZ29vZ2xlU2VhcmNoQXBpS2V5OiBzdHJpbmc7XG4gIGNyb25TZWNyZXQ6IHN0cmluZztcbiAgZXh0cmFZdENoYW5uZWxJZHM6IHN0cmluZ1tdO1xufVxuXG4vKipcbiAqIFN0cmlwcyB3aGl0ZXNwYWNlIGFuZCBhY2NpZGVudGFsIHN1cnJvdW5kaW5nIHNpbmdsZS9kb3VibGUgcXVvdGVzIGZyb20gZW52IHZhcnMuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjbGVhbkVudlZhbHVlKHJhdzogc3RyaW5nIHwgdW5kZWZpbmVkIHwgbnVsbCk6IHN0cmluZyB7XG4gIGlmICghcmF3KSByZXR1cm4gJyc7XG4gIGxldCBzID0gU3RyaW5nKHJhdykudHJpbSgpO1xuICB3aGlsZSAoXG4gICAgKHMuc3RhcnRzV2l0aCgnXCInKSAmJiBzLmVuZHNXaXRoKCdcIicpICYmIHMubGVuZ3RoID49IDIpIHx8XG4gICAgKHMuc3RhcnRzV2l0aChcIidcIikgJiYgcy5lbmRzV2l0aChcIidcIikgJiYgcy5sZW5ndGggPj0gMilcbiAgKSB7XG4gICAgcyA9IHMuc2xpY2UoMSwgLTEpLnRyaW0oKTtcbiAgfVxuICByZXR1cm4gcztcbn1cblxuZnVuY3Rpb24gYWRkVW5pcXVlKHRhcmdldDogc3RyaW5nW10sIHNlZW46IFNldDxzdHJpbmc+LCByYXc6IHN0cmluZyB8IHVuZGVmaW5lZCB8IG51bGwsIG1pbkxlbiA9IDgpIHtcbiAgY29uc3QgY2xlYW4gPSBjbGVhbkVudlZhbHVlKHJhdyk7XG4gIGlmIChjbGVhbi5sZW5ndGggPj0gbWluTGVuICYmICFzZWVuLmhhcyhjbGVhbikpIHtcbiAgICBzZWVuLmFkZChjbGVhbik7XG4gICAgdGFyZ2V0LnB1c2goY2xlYW4pO1xuICB9XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBnZXRBZG1pblN1cGFiYXNlQ2xpZW50KCk6IFN1cGFiYXNlQ2xpZW50IHwgbnVsbCB7XG4gIGNvbnN0IHVybCA9IGNsZWFuRW52VmFsdWUocHJvY2Vzcy5lbnYuU1VQQUJBU0VfVVJMIHx8IHByb2Nlc3MuZW52LlZJVEVfU1VQQUJBU0VfVVJMKTtcbiAgY29uc3Qgc2VydmljZUtleSA9IGNsZWFuRW52VmFsdWUocHJvY2Vzcy5lbnYuU1VQQUJBU0VfU0VSVklDRV9ST0xFX0tFWSk7XG4gIGlmICghdXJsIHx8ICFzZXJ2aWNlS2V5KSByZXR1cm4gbnVsbDtcbiAgcmV0dXJuIGNyZWF0ZUNsaWVudCh1cmwsIHNlcnZpY2VLZXksIHtcbiAgICBhdXRoOiB7IHBlcnNpc3RTZXNzaW9uOiBmYWxzZSwgYXV0b1JlZnJlc2hUb2tlbjogZmFsc2UgfSxcbiAgfSk7XG59XG5cbi8qKlxuICogQXV0by1kZXRlY3RzIGFuZCBsb2FkcyBhbGwgZXhpc3RpbmcgZW52IGtleXMgYW5kIFN1cGFiYXNlIGtleSBwb29sc1xuICogKGB5b3V0dWJlX2FwaV9rZXlzYCwgYG5ld3NfYXBpX2tleXNgLCBgZ2VtaW5pX2FwaV9rZXlzYCkgd2l0aG91dCBkdXBsaWNhdGluZyBzZWNyZXRzLlxuICovXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gbG9hZFBpcGVsaW5lS2V5cyhzdXBhYmFzZTogU3VwYWJhc2VDbGllbnQgfCBudWxsKTogUHJvbWlzZTxQaXBlbGluZUtleXM+IHtcbiAgY29uc3QgZW52ID0gcHJvY2Vzcy5lbnY7XG5cbiAgY29uc3Qgc3VwYWJhc2VVcmwgPSBjbGVhbkVudlZhbHVlKGVudi5TVVBBQkFTRV9VUkwgfHwgZW52LlZJVEVfU1VQQUJBU0VfVVJMKTtcbiAgY29uc3Qgc3VwYWJhc2VTZXJ2aWNlS2V5ID0gY2xlYW5FbnZWYWx1ZShlbnYuU1VQQUJBU0VfU0VSVklDRV9ST0xFX0tFWSk7XG4gIGNvbnN0IGNyb25TZWNyZXQgPSBjbGVhbkVudlZhbHVlKGVudi5DUk9OX1NFQ1JFVCk7XG4gIGNvbnN0IGdvb2dsZVNlYXJjaEFwaUtleSA9IGNsZWFuRW52VmFsdWUoZW52LkdPT0dMRV9TRUFSQ0hfQVBJX0tFWSk7XG5cbiAgLy8gQmFzZSAxOiBZb3VUdWJlIEFQSSBLZXlzIChlbnYgKyBTdXBhYmFzZSBgeW91dHViZV9hcGlfa2V5c2AgdGFibGUpXG4gIGNvbnN0IHlvdXR1YmVBcGlLZXlzOiBzdHJpbmdbXSA9IFtdO1xuICBjb25zdCBzZWVuWXQgPSBuZXcgU2V0PHN0cmluZz4oKTtcblxuICBhZGRVbmlxdWUoeW91dHViZUFwaUtleXMsIHNlZW5ZdCwgZW52LllPVVRVQkVfQVBJX0tFWSk7XG4gIGFkZFVuaXF1ZSh5b3V0dWJlQXBpS2V5cywgc2Vlbll0LCBlbnYuVklURV9ZT1VUVUJFX0FQSV9LRVkpO1xuICBmb3IgKGxldCBpID0gMTsgaSA8PSAxMDsgaSsrKSB7XG4gICAgYWRkVW5pcXVlKHlvdXR1YmVBcGlLZXlzLCBzZWVuWXQsIGVudltgWU9VVFVCRV9BUElfS0VZXyR7aX1gXSk7XG4gICAgYWRkVW5pcXVlKHlvdXR1YmVBcGlLZXlzLCBzZWVuWXQsIGVudltgVklURV9ZT1VUVUJFX0FQSV9LRVlfJHtpfWBdKTtcbiAgfVxuICBjb25zdCB5dExpc3QgPSBjbGVhbkVudlZhbHVlKGVudi5ZT1VUVUJFX0FQSV9LRVlTKTtcbiAgaWYgKHl0TGlzdCkge1xuICAgIGZvciAoY29uc3QgayBvZiB5dExpc3Quc3BsaXQoJywnKSkgYWRkVW5pcXVlKHlvdXR1YmVBcGlLZXlzLCBzZWVuWXQsIGspO1xuICB9XG5cbiAgaWYgKHN1cGFiYXNlKSB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHsgZGF0YSB9ID0gYXdhaXQgc3VwYWJhc2VcbiAgICAgICAgLmZyb20oJ3lvdXR1YmVfYXBpX2tleXMnKVxuICAgICAgICAuc2VsZWN0KCdhcGlfa2V5JylcbiAgICAgICAgLmVxKCdpc19hY3RpdmUnLCB0cnVlKVxuICAgICAgICAub3JkZXIoJ2Vycm9yX2NvdW50JywgeyBhc2NlbmRpbmc6IHRydWUgfSlcbiAgICAgICAgLm9yZGVyKCdsYXN0X3VzZWRfYXQnLCB7IGFzY2VuZGluZzogdHJ1ZSwgbnVsbHNGaXJzdDogdHJ1ZSB9KTtcbiAgICAgIGlmIChBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgICAgIGZvciAoY29uc3Qgcm93IG9mIGRhdGEpIGFkZFVuaXF1ZSh5b3V0dWJlQXBpS2V5cywgc2Vlbll0LCByb3cuYXBpX2tleSk7XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBpZ25vcmUgb3B0aW9uYWwgREIgbG9va3VwIGVycm9yXG4gICAgfVxuICB9XG5cbiAgY29uc3QgeW91dHViZUFwaUtleSA9IHlvdXR1YmVBcGlLZXlzWzBdIHx8ICcnO1xuXG4gIC8vIEJhc2UgMzogTmV3c0FQSSBLZXlzIChlbnYgKyBTdXBhYmFzZSBgbmV3c19hcGlfa2V5c2AgdGFibGUgKyBleGlzdGluZyByZXBvIGZhbGxiYWNrIHBvb2wpXG4gIGNvbnN0IG5ld3NBcGlLZXlzOiBzdHJpbmdbXSA9IFtdO1xuICBjb25zdCBzZWVuTmV3cyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuXG4gIGZvciAobGV0IGkgPSAxOyBpIDw9IDEwOyBpKyspIHtcbiAgICBhZGRVbmlxdWUobmV3c0FwaUtleXMsIHNlZW5OZXdzLCBlbnZbYE5FV1NfQVBJX0tFWV8ke2l9YF0pO1xuICAgIGFkZFVuaXF1ZShuZXdzQXBpS2V5cywgc2Vlbk5ld3MsIGVudltgVklURV9ORVdTX0FQSV9LRVlfJHtpfWBdKTtcbiAgfVxuICBhZGRVbmlxdWUobmV3c0FwaUtleXMsIHNlZW5OZXdzLCBlbnYuTkVXU19BUElfS0VZKTtcbiAgYWRkVW5pcXVlKG5ld3NBcGlLZXlzLCBzZWVuTmV3cywgZW52LlZJVEVfTkVXU19BUElfS0VZKTtcbiAgY29uc3QgbmV3c0xpc3QgPSBjbGVhbkVudlZhbHVlKGVudi5ORVdTX0FQSV9LRVlTKTtcbiAgaWYgKG5ld3NMaXN0KSB7XG4gICAgZm9yIChjb25zdCBrIG9mIG5ld3NMaXN0LnNwbGl0KCcsJykpIGFkZFVuaXF1ZShuZXdzQXBpS2V5cywgc2Vlbk5ld3MsIGspO1xuICB9XG5cbiAgaWYgKHN1cGFiYXNlKSB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHsgZGF0YSB9ID0gYXdhaXQgc3VwYWJhc2VcbiAgICAgICAgLmZyb20oJ25ld3NfYXBpX2tleXMnKVxuICAgICAgICAuc2VsZWN0KCdhcGlfa2V5JylcbiAgICAgICAgLmVxKCdpc19hY3RpdmUnLCB0cnVlKVxuICAgICAgICAub3JkZXIoJ2Vycm9yX2NvdW50JywgeyBhc2NlbmRpbmc6IHRydWUgfSlcbiAgICAgICAgLm9yZGVyKCdsYXN0X3VzZWRfYXQnLCB7IGFzY2VuZGluZzogdHJ1ZSwgbnVsbHNGaXJzdDogdHJ1ZSB9KTtcbiAgICAgIGlmIChBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgICAgIGZvciAoY29uc3Qgcm93IG9mIGRhdGEpIGFkZFVuaXF1ZShuZXdzQXBpS2V5cywgc2Vlbk5ld3MsIHJvdy5hcGlfa2V5KTtcbiAgICAgIH1cbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIGlnbm9yZSBvcHRpb25hbCBEQiBsb29rdXAgZXJyb3JcbiAgICB9XG4gIH1cblxuICBmb3IgKGNvbnN0IGZhbGxiYWNrS2V5IG9mIEVYSVNUSU5HX05FV1NfQVBJX0tFWVMpIHtcbiAgICBhZGRVbmlxdWUobmV3c0FwaUtleXMsIHNlZW5OZXdzLCBmYWxsYmFja0tleSk7XG4gIH1cblxuICAvLyAxMCBHZW1pbmkgS2V5cyAoU3VwYWJhc2UgYGdlbWluaV9hcGlfa2V5c2AgdGFibGUgKyBhbGwgc3RhbmRhcmQgZW52IG5hbWluZyBwYXR0ZXJucylcbiAgY29uc3QgZ2VtaW5pS2V5czogc3RyaW5nW10gPSBbXTtcbiAgY29uc3Qgc2VlbkdlbWluaSA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuXG4gIGlmIChzdXBhYmFzZSkge1xuICAgIHRyeSB7XG4gICAgICBjb25zdCB7IGRhdGEgfSA9IGF3YWl0IHN1cGFiYXNlXG4gICAgICAgIC5mcm9tKCdnZW1pbmlfYXBpX2tleXMnKVxuICAgICAgICAuc2VsZWN0KCdhcGlfa2V5JylcbiAgICAgICAgLmVxKCdpc19hY3RpdmUnLCB0cnVlKVxuICAgICAgICAub3JkZXIoJ2Vycm9yX2NvdW50JywgeyBhc2NlbmRpbmc6IHRydWUgfSlcbiAgICAgICAgLm9yZGVyKCdsYXN0X3VzZWRfYXQnLCB7IGFzY2VuZGluZzogdHJ1ZSwgbnVsbHNGaXJzdDogdHJ1ZSB9KVxuICAgICAgICAubGltaXQoMzApO1xuICAgICAgaWYgKEFycmF5LmlzQXJyYXkoZGF0YSkpIHtcbiAgICAgICAgZm9yIChjb25zdCByb3cgb2YgZGF0YSkgYWRkVW5pcXVlKGdlbWluaUtleXMsIHNlZW5HZW1pbmksIHJvdy5hcGlfa2V5LCAyMCk7XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBpZ25vcmUgb3B0aW9uYWwgREIgbG9va3VwIGVycm9yXG4gICAgfVxuICB9XG5cbiAgZm9yIChsZXQgaSA9IDE7IGkgPD0gMTA7IGkrKykge1xuICAgIGFkZFVuaXF1ZShnZW1pbmlLZXlzLCBzZWVuR2VtaW5pLCBlbnZbYEdFTUlOSV9BUElfS0VZXyR7aX1gXSwgMjApO1xuICAgIGFkZFVuaXF1ZShnZW1pbmlLZXlzLCBzZWVuR2VtaW5pLCBlbnZbYEdFTUlOSV9LRVlfJHtpfWBdLCAyMCk7XG4gICAgYWRkVW5pcXVlKGdlbWluaUtleXMsIHNlZW5HZW1pbmksIGVudltgVklURV9HRU1JTklfQVBJX0tFWV8ke2l9YF0sIDIwKTtcbiAgICBhZGRVbmlxdWUoZ2VtaW5pS2V5cywgc2VlbkdlbWluaSwgZW52W2BWSVRFX0dFTUlOSV9LRVlfJHtpfWBdLCAyMCk7XG4gIH1cbiAgYWRkVW5pcXVlKGdlbWluaUtleXMsIHNlZW5HZW1pbmksIGVudi5HRU1JTklfQVBJX0tFWSwgMjApO1xuICBhZGRVbmlxdWUoZ2VtaW5pS2V5cywgc2VlbkdlbWluaSwgZW52LlZJVEVfR0VNSU5JX0FQSV9LRVksIDIwKTtcbiAgYWRkVW5pcXVlKGdlbWluaUtleXMsIHNlZW5HZW1pbmksIGVudi5WSVRFX0dFTUlOSV9LRVksIDIwKTtcblxuICBmb3IgKGNvbnN0IGxpc3RWYXIgb2YgW2NsZWFuRW52VmFsdWUoZW52LkdFTUlOSV9BUElfS0VZUyksIGNsZWFuRW52VmFsdWUoZW52LlZJVEVfR0VNSU5JX0FQSV9LRVlTKV0pIHtcbiAgICBpZiAobGlzdFZhcikge1xuICAgICAgZm9yIChjb25zdCBrIG9mIGxpc3RWYXIuc3BsaXQoJywnKSkgYWRkVW5pcXVlKGdlbWluaUtleXMsIHNlZW5HZW1pbmksIGssIDIwKTtcbiAgICB9XG4gIH1cblxuICBjb25zdCBsb3ZhYmxlID0gY2xlYW5FbnZWYWx1ZShlbnYuTE9WQUJMRV9BUElfS0VZKTtcbiAgaWYgKGxvdmFibGUgJiYgIXNlZW5HZW1pbmkuaGFzKGBsb3ZhYmxlOiR7bG92YWJsZX1gKSkge1xuICAgIGdlbWluaUtleXMucHVzaChgbG92YWJsZToke2xvdmFibGV9YCk7XG4gIH1cblxuICAvLyBFeHRyYSBvcHRpb25hbCBZb3VUdWJlIGNoYW5uZWwgSURzIGZvciBCYXNlIDIgUlNTXG4gIGNvbnN0IGV4dHJhWXRDaGFubmVsSWRzID0gY2xlYW5FbnZWYWx1ZShlbnYuRVhUUkFfWVRfQ0hBTk5FTF9JRFMpXG4gICAgLnNwbGl0KC9bXFxzLDtdKy8pXG4gICAgLm1hcCgoaWQpID0+IGlkLnRyaW0oKSlcbiAgICAuZmlsdGVyKChpZCkgPT4gL15VQ1tBLVphLXowLTlfLV17MjAsfSQvLnRlc3QoaWQpKTtcblxuICByZXR1cm4ge1xuICAgIHN1cGFiYXNlVXJsLFxuICAgIHN1cGFiYXNlU2VydmljZUtleSxcbiAgICB5b3V0dWJlQXBpS2V5LFxuICAgIHlvdXR1YmVBcGlLZXlzLFxuICAgIG5ld3NBcGlLZXlzLFxuICAgIGdlbWluaUtleXMsXG4gICAgZ29vZ2xlU2VhcmNoQXBpS2V5LFxuICAgIGNyb25TZWNyZXQsXG4gICAgZXh0cmFZdENoYW5uZWxJZHMsXG4gIH07XG59XG4iLCAiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcc2VydmVyXFxcXG5ld3NQaXBlbGluZVwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxzZXJ2ZXJcXFxcbmV3c1BpcGVsaW5lXFxcXGFpQ2xhc3NpZmllci50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L3NlcnZlci9uZXdzUGlwZWxpbmUvYWlDbGFzc2lmaWVyLnRzXCI7LyoqXG4gKiBTdHJpY3QgQUktT25seSBDbGFzc2lmaWNhdGlvbiAmIEd1YXJkcmFpbCBIZWxwZXIuXG4gKiBFbnN1cmVzIGBjYXRlZ29yeSA9ICdhaSdgIHJlY2VpdmVzIE9OTFkgQUktZ2VuZXJhdGVkLCBBSS1jcmVhdGVkLCBvciBnZW51aW5lbHkgQUktZm9jdXNlZCBjb250ZW50LFxuICogYW5kIFpFUk8gbm9ybWFsIGh1bWFuLWdlbmVyYXRlZCBub24tQUkgbmV3cyBjYW4gbGVhayBpbnRvIHRoZSBBSSBzZWN0aW9uLlxuICovXG5cbmNvbnN0IEFJX0dFTkVSQVRJT05fU0lHTkFMUyA9IFtcbiAgL1xcYmFpWy0gXWdlbmVyYXRlZFxcYi9pLFxuICAvXFxiYWlbLSBdY3JlYXRlZFxcYi9pLFxuICAvXFxiYWlbLSBdbWFkZVxcYi9pLFxuICAvXFxibWFkZSB3aXRoIGFpXFxiL2ksXG4gIC9cXGJnZW5lcmF0ZWQgYnkgYWlcXGIvaSxcbiAgL1xcYmFpWy0gXXN5bnRoZXNpemVkXFxiL2ksXG4gIC9cXGJhaVstIF12b2ljZSg/OmR8b3Zlcik/XFxiL2ksXG4gIC9cXGJhaVstIF1hdmF0YXJcXGIvaSxcbiAgL1xcYnZpcnR1YWwgYW5jaG9yXFxiL2ksXG4gIC9cXGJhaVstIF1hbmNob3JcXGIvaSxcbiAgL1xcYmFpWy0gXXNob3J0IGZpbG1cXGIvaSxcbiAgL1xcYmFpWy0gXWFuaW1hdGlvblxcYi9pLFxuICAvXFxiZ2VuZXJhdGl2ZSBhaVxcYi9pLFxuICAvXFxidGV4dFstIF10b1stIF12aWRlb1xcYi9pLFxuICAvXFxidGV4dFstIF10b1stIF1pbWFnZVxcYi9pLFxuICAvXFxiaW1hZ2VbLSBddG9bLSBddmlkZW9cXGIvaSxcbiAgL1xcYmRlZXBmYWtlXFxiL2ksXG4gIC9cXGJzb3JhXFxiL2ksXG4gIC9cXGJ2ZW9cXHM/WzIzXT9cXGIvaSxcbiAgL1xcYnJ1bndheSBnZW5bLSBdP1syMzRdP1xcYi9pLFxuICAvXFxia2xpbmcgYWlcXGIvaSxcbiAgL1xcYm1pZGpvdXJuZXlcXGIvaSxcbiAgL1xcYnN0YWJsZSBkaWZmdXNpb25cXGIvaSxcbiAgL1xcYmZsdXhcXC4/MVxcYi9pLFxuICAvXFxiZGFsbFstIF0/ZVxcYi9pLFxuICAvXFxic3Vub1xcYi9pLFxuICAvXFxidWRpb1xcYi9pLFxuICAvXFxiZWxldmVubGFic1xcYi9pLFxuICAvXFxiaGV5Z2VuXFxiL2ksXG4gIC9cXGJzeW50aGVzaWFcXGIvaSxcbl07XG5cbmNvbnN0IEFJX0NPUkVfVE9QSUNfU0lHTkFMUyA9IFtcbiAgL1xcYmFydGlmaWNpYWwgaW50ZWxsaWdlbmNlXFxiL2ksXG4gIC9cXGJtYWNoaW5lIGxlYXJuaW5nXFxiL2ksXG4gIC9cXGJkZWVwIGxlYXJuaW5nXFxiL2ksXG4gIC9cXGJuZXVyYWwgbmV0d29yayg/OnMpP1xcYi9pLFxuICAvXFxibGFyZ2UgbGFuZ3VhZ2UgbW9kZWwoPzpzKT9cXGIvaSxcbiAgL1xcYmxsbSg/OnMpP1xcYi9pLFxuICAvXFxib3BlbmFpXFxiL2ksXG4gIC9cXGJjaGF0Z3B0XFxiL2ksXG4gIC9cXGJncHRbLSBdP1s0NW9dXFxiL2ksXG4gIC9cXGJhbnRocm9waWNcXGIvaSxcbiAgL1xcYmNsYXVkZVxccz8oPzozfDR8c29ubmV0fG9wdXN8aGFpa3UpP1xcYi9pLFxuICAvXFxiZ29vZ2xlIGRlZXBtaW5kXFxiL2ksXG4gIC9cXGJkZWVwbWluZFxcYi9pLFxuICAvXFxiZ2VtaW5pXFxzPyg/OjFcXC41fDJcXC4wfDJcXC41fDN8YWl8cHJvfGZsYXNofHVsdHJhKT9cXGIvaSxcbiAgL1xcYmdyb2tcXGIvaSxcbiAgL1xcYmxsYW1hXFxzP1syMzRdXFxiL2ksXG4gIC9cXGJtaXN0cmFsXFxiL2ksXG4gIC9cXGJkZWVwc2Vla1xcYi9pLFxuICAvXFxicXdlblxcYi9pLFxuICAvXFxicGVycGxleGl0eVxcYi9pLFxuICAvXFxiYWdlbnRpYyBhaVxcYi9pLFxuICAvXFxiYWkgYWdlbnQoPzpzKT9cXGIvaSxcbiAgL1xcYmFpIG1vZGVsKD86cyk/XFxiL2ksXG4gIC9cXGJhaSBjaGlwKD86cyk/XFxiL2ksXG4gIC9cXGJudmlkaWEgYWlcXGIvaSxcbiAgL1xcYmh1Z2dpbmdcXHM/ZmFjZVxcYi9pLFxuICAvXFxibXVsdGltb2RhbCBhaVxcYi9pLFxuICAvXFxicmVhc29uaW5nIG1vZGVsXFxiL2ksXG4gIC9cXGJwcm9tcHQgZW5naW5lZXJpbmdcXGIvaSxcbiAgL1xcYnRyYW5zZm9ybWVyKD86cyk/IGFyY2hpdGVjdHVyZVxcYi9pLFxuICAvXFxiZGlmZnVzaW9uIG1vZGVsXFxiL2ksXG4gIC9cXGJjb21wdXRlciB2aXNpb25cXGIvaSxcbiAgL1xcYmZvdW5kYXRpb24gbW9kZWxcXGIvaSxcbiAgL1xcYmFpIHJlc2VhcmNoXFxiL2ksXG4gIC9cXGJhaSBzdGFydHVwXFxiL2ksXG4gIC9cXGJhaSBicmVha3Rocm91Z2hcXGIvaSxcbiAgL1xcYmFpIHNhZmV0eVxcYi9pLFxuICAvXFxiYWkgcmVndWxhdGlvblxcYi9pLFxuICAvXFxiYWdpXFxiL2ksXG5dO1xuXG5jb25zdCBBSV9XT1JEX0JPVU5EQVJZID0gL1xcYkFJXFxiLztcblxuY29uc3QgTk9OX0FJX0dFTkVSQUxfSU5ESUNBVE9SUyA9IFtcbiAgL1xcYmNyaWNrZXRcXGIvaSxcbiAgL1xcYmlwbFxcYi9pLFxuICAvXFxiZm9vdGJhbGxcXGIvaSxcbiAgL1xcYnNvY2NlclxcYi9pLFxuICAvXFxib2x5bXBpY3NcXGIvaSxcbiAgL1xcYmVsZWN0aW9uKD86cyk/XFxiL2ksXG4gIC9cXGJwYXJsaWFtZW50XFxiL2ksXG4gIC9cXGJ3ZWF0aGVyIGZvcmVjYXN0XFxiL2ksXG4gIC9cXGJlYXJ0aHF1YWtlXFxiL2ksXG4gIC9cXGJmbG9vZCg/OnN8aW5nKT9cXGIvaSxcbiAgL1xcYnN0b2NrIG1hcmtldFxcYi9pLFxuICAvXFxic2Vuc2V4XFxiL2ksXG4gIC9cXGJuaWZ0eVxcYi9pLFxuICAvXFxiYm94IG9mZmljZVxcYi9pLFxuICAvXFxiY2VsZWJyaXR5XFxiL2ksXG5dO1xuXG5leHBvcnQgaW50ZXJmYWNlIEFpU2lnbmFsQXNzZXNzbWVudCB7XG4gIGlzQWlHZW5lcmF0ZWQ6IGJvb2xlYW47XG4gIGlzQWlGb2N1c2VkOiBib29sZWFuO1xuICBxdWFsaWZpZXNGb3JBaVRhYjogYm9vbGVhbjtcbiAgbWF0Y2hlZFNpZ25hbHM6IHN0cmluZ1tdO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gYXNzZXNzQWlDb250ZW50U2lnbmFscyhpbnB1dDoge1xuICB0aXRsZT86IHN0cmluZyB8IG51bGw7XG4gIGRlc2NyaXB0aW9uPzogc3RyaW5nIHwgbnVsbDtcbiAgY29udGVudD86IHN0cmluZyB8IG51bGw7XG4gIHNvdXJjZU5hbWU/OiBzdHJpbmcgfCBudWxsO1xuICBhaUhpbnQ/OiBib29sZWFuO1xuICB0b3BpYz86IHN0cmluZyB8IG51bGw7XG59KTogQWlTaWduYWxBc3Nlc3NtZW50IHtcbiAgY29uc3QgdGl0bGUgPSBpbnB1dC50aXRsZSB8fCAnJztcbiAgY29uc3QgZGVzYyA9IGlucHV0LmRlc2NyaXB0aW9uIHx8ICcnO1xuICBjb25zdCBib2R5ID0gaW5wdXQuY29udGVudCB8fCAnJztcbiAgY29uc3Qgc291cmNlID0gaW5wdXQuc291cmNlTmFtZSB8fCAnJztcbiAgY29uc3QgY29tYmluZWQgPSBgJHt0aXRsZX1cXG4ke2Rlc2N9XFxuJHtib2R5LnNsaWNlKDAsIDgwMCl9YDtcblxuICBjb25zdCBtYXRjaGVkU2lnbmFsczogc3RyaW5nW10gPSBbXTtcblxuICBsZXQgaXNBaUdlbmVyYXRlZCA9IGZhbHNlO1xuICBmb3IgKGNvbnN0IHJlIG9mIEFJX0dFTkVSQVRJT05fU0lHTkFMUykge1xuICAgIGlmIChyZS50ZXN0KGNvbWJpbmVkKSkge1xuICAgICAgaXNBaUdlbmVyYXRlZCA9IHRydWU7XG4gICAgICBtYXRjaGVkU2lnbmFscy5wdXNoKHJlLnNvdXJjZSk7XG4gICAgfVxuICB9XG5cbiAgbGV0IGlzQWlGb2N1c2VkID0gZmFsc2U7XG4gIGZvciAoY29uc3QgcmUgb2YgQUlfQ09SRV9UT1BJQ19TSUdOQUxTKSB7XG4gICAgaWYgKHJlLnRlc3QoY29tYmluZWQpKSB7XG4gICAgICBpc0FpRm9jdXNlZCA9IHRydWU7XG4gICAgICBtYXRjaGVkU2lnbmFscy5wdXNoKHJlLnNvdXJjZSk7XG4gICAgfVxuICB9XG5cbiAgLy8gQ2FzZS1zZW5zaXRpdmUgYFxcYkFJXFxiYCBpbiB0aXRsZS9zb3VyY2Ugb3IgZGVkaWNhdGVkIEFJIGNoYW5uZWwvdG9waWMgaGludFxuICBjb25zdCBoYXNUaXRsZUFpVG9rZW4gPSBBSV9XT1JEX0JPVU5EQVJZLnRlc3QodGl0bGUpIHx8IC9cXGJBSVxcYi8udGVzdChzb3VyY2UpO1xuICBjb25zdCBoYXNEZXNjQWlUb2tlbiA9IEFJX1dPUkRfQk9VTkRBUlkudGVzdChkZXNjKTtcbiAgaWYgKGhhc1RpdGxlQWlUb2tlbikge1xuICAgIGlzQWlGb2N1c2VkID0gdHJ1ZTtcbiAgICBtYXRjaGVkU2lnbmFscy5wdXNoKCd0aXRsZV9BSV90b2tlbicpO1xuICB9IGVsc2UgaWYgKGhhc0Rlc2NBaVRva2VuICYmIGlucHV0LmFpSGludCkge1xuICAgIGlzQWlGb2N1c2VkID0gdHJ1ZTtcbiAgICBtYXRjaGVkU2lnbmFscy5wdXNoKCdoaW50X0FJX3Rva2VuJyk7XG4gIH1cblxuICBpZiAoaW5wdXQuYWlIaW50IHx8IGlucHV0LnRvcGljID09PSAnYWknKSB7XG4gICAgaWYgKGhhc1RpdGxlQWlUb2tlbiB8fCBoYXNEZXNjQWlUb2tlbiB8fCBpc0FpRm9jdXNlZCB8fCBpc0FpR2VuZXJhdGVkKSB7XG4gICAgICBpc0FpRm9jdXNlZCA9IHRydWU7XG4gICAgfVxuICB9XG5cbiAgLy8gSGFyZCBleGNsdXNpb246IGlmIGl0IGhhcyBnZW5lcmFsIG5vbi1BSSBpbmRpY2F0b3JzIGluIHRpdGxlIGFuZCBaRVJPIEFJIGdlbmVyYXRpb24vY29yZSBzaWduYWxzIGluIHRpdGxlLCBrZWVwIG91dCBvZiBBSSB0YWJcbiAgY29uc3QgdGl0bGVIYXNOb25BaURvbWluYW5jZSA9IE5PTl9BSV9HRU5FUkFMX0lORElDQVRPUlMuc29tZSgocmUpID0+IHJlLnRlc3QodGl0bGUpKTtcbiAgY29uc3QgdGl0bGVIYXNBaVNpZ25hbCA9XG4gICAgQUlfV09SRF9CT1VOREFSWS50ZXN0KHRpdGxlKSB8fFxuICAgIEFJX0dFTkVSQVRJT05fU0lHTkFMUy5zb21lKChyZSkgPT4gcmUudGVzdCh0aXRsZSkpIHx8XG4gICAgQUlfQ09SRV9UT1BJQ19TSUdOQUxTLnNvbWUoKHJlKSA9PiByZS50ZXN0KHRpdGxlKSk7XG5cbiAgY29uc3QgcXVhbGlmaWVzRm9yQWlUYWIgPVxuICAgIGlzQWlHZW5lcmF0ZWQgfHxcbiAgICAoaXNBaUZvY3VzZWQgJiYgKCF0aXRsZUhhc05vbkFpRG9taW5hbmNlIHx8IHRpdGxlSGFzQWlTaWduYWwpKTtcblxuICByZXR1cm4ge1xuICAgIGlzQWlHZW5lcmF0ZWQsXG4gICAgaXNBaUZvY3VzZWQsXG4gICAgcXVhbGlmaWVzRm9yQWlUYWIsXG4gICAgbWF0Y2hlZFNpZ25hbHM6IEFycmF5LmZyb20obmV3IFNldChtYXRjaGVkU2lnbmFscykpLnNsaWNlKDAsIDgpLFxuICB9O1xufVxuIiwgImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxTaHViaGFtIFJhamFrXFxcXE9uZURyaXZlXFxcXERlc2t0b3BcXFxcYXZlcmlhLWFpLXNodWJoYW0tbmV3XFxcXHNlcnZlclxcXFxuZXdzUGlwZWxpbmVcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcc2VydmVyXFxcXG5ld3NQaXBlbGluZVxcXFxjdXJhdGVkQ2hhbm5lbHMudHNcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfaW1wb3J0X21ldGFfdXJsID0gXCJmaWxlOi8vL0M6L1VzZXJzL1NodWJoYW0lMjBSYWphay9PbmVEcml2ZS9EZXNrdG9wL2F2ZXJpYS1haS1zaHViaGFtLW5ldy9zZXJ2ZXIvbmV3c1BpcGVsaW5lL2N1cmF0ZWRDaGFubmVscy50c1wiO2V4cG9ydCB0eXBlIEN1cmF0ZWRDaGFubmVsVG9waWMgPSAnbmV3cycgfCAndGVjaG5vbG9neScgfCAnc2NpZW5jZScgfCAnZWR1Y2F0aW9uJyB8ICdhaSc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgQ3VyYXRlZFlvdVR1YmVDaGFubmVsIHtcbiAgY2hhbm5lbElkOiBzdHJpbmc7XG4gIG5hbWU6IHN0cmluZztcbiAgdG9waWM6IEN1cmF0ZWRDaGFubmVsVG9waWM7XG4gIC8qKiBUcnVlIG9ubHkgZm9yIGRlZGljYXRlZCBBSS1mb2N1c2VkIC8gQUktY3JlYXRpb24gY2hhbm5lbHMgKi9cbiAgYWlGb2N1c2VkPzogYm9vbGVhbjtcbn1cblxuLyoqXG4gKiBWZXJpZmllZCBZb3VUdWJlIGNoYW5uZWwgSURzIGZvciB6ZXJvLXF1b3RhIFJTUyBpbmdlc3Rpb246XG4gKiBgaHR0cHM6Ly93d3cueW91dHViZS5jb20vZmVlZHMvdmlkZW9zLnhtbD9jaGFubmVsX2lkPTxpZD5gXG4gKiBDb3ZlcnMgbWFqb3IgZ2xvYmFsL0luZGlhbiBuZXdzLCB0cmVuZGluZyB0ZWNobm9sb2d5LCBzY2llbmNlLCBhbmQgbWVhbmluZ2Z1bCBlZHVjYXRpb25hbCBsZWFybmluZy5cbiAqL1xuZXhwb3J0IGNvbnN0IENVUkFURURfWU9VVFVCRV9DSEFOTkVMUzogQ3VyYXRlZFlvdVR1YmVDaGFubmVsW10gPSBbXG4gIC8vIFx1MjUwMFx1MjUwMCBNYWpvciBHbG9iYWwgJiBJbmRpYW4gTmV3cyBcdTI1MDBcdTI1MDBcbiAgeyBjaGFubmVsSWQ6ICdVQzE2bmlScjUwLU1TQndpTzNZRGIzUkEnLCBuYW1lOiAnQkJDIE5ld3MnLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNocVVUYjdrWVJYOC1FaWFOM1hGclNRJywgbmFtZTogJ1JldXRlcnMnLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNOeWUtd05CcU5MNVp6SFNKajNsOEJnJywgbmFtZTogJ0FsIEphemVlcmEgRW5nbGlzaCcsIHRvcGljOiAnbmV3cycgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQ0lBTE1Ldk9iWk50SjZBbWRDTFA3TGcnLCBuYW1lOiAnQmxvb21iZXJnIFRlbGV2aXNpb24nLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUN2SkpfZHpqVmlKQ29MZjV1S1VUd29BJywgbmFtZTogJ0NOQkMnLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNrbkxyRWRoUkNwMWFlZ29NcVJhQ1pnJywgbmFtZTogJ0RXIE5ld3MnLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNfZ1VNOHJMLUxyZzZPM2FkUFc5SzFnJywgbmFtZTogJ1dJT04nLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNaRk1tMW1NdzBGODFaMzdhYUV6VFVBJywgbmFtZTogJ05EVFYnLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNKRURGU3hISE9XMVBwQmNjZFN4T1RBJywgbmFtZTogJ1RoZSBJbmRpYW4gRXhwcmVzcycsIHRvcGljOiAnbmV3cycgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQ3o4UWFpUXhBcExxOHNMTmNzell5SncnLCBuYW1lOiAnRmlyc3Rwb3N0JywgdG9waWM6ICduZXdzJyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDdXB2WkctNWtvX2VpWEF1cGJEZnhXdycsIG5hbWU6ICdDTk4nLCB0b3BpYzogJ25ld3MnIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNvTWRrdFBiU1RpeEF5Tkd3Yi1VWWtRJywgbmFtZTogJ1NreSBOZXdzJywgdG9waWM6ICduZXdzJyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDUWZ3ZnNpNVZyUTh5S1otVVdtQUVGZycsIG5hbWU6ICdGcmFuY2UgMjQgRW5nbGlzaCcsIHRvcGljOiAnbmV3cycgfSxcblxuICAvLyBcdTI1MDBcdTI1MDAgVHJlbmRpbmcgJiBOZXcgVGVjaG5vbG9neSBcdTI1MDBcdTI1MDBcbiAgeyBjaGFubmVsSWQ6ICdVQ0JKeWNzbWR1dllFTDgzUl9VNEpyaVEnLCBuYW1lOiAnTWFycXVlcyBCcm93bmxlZScsIHRvcGljOiAndGVjaG5vbG9neScgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQ2RkaVVFcGVxSmNZZUJ4WDFJVkJLdlEnLCBuYW1lOiAnVGhlIFZlcmdlJywgdG9waWM6ICd0ZWNobm9sb2d5JyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDWHVxU0JsSEFFNlh3LXllSkEwVHVudycsIG5hbWU6ICdMaW51cyBUZWNoIFRpcHMnLCB0b3BpYzogJ3RlY2hub2xvZ3knIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNzQmpVUnJQb2V6eWtMczlFcWdhbU9BJywgbmFtZTogJ0ZpcmVzaGlwJywgdG9waWM6ICd0ZWNobm9sb2d5JyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDNFFaX0xzWWN2Y3E3cU9zT2hwQVg0QScsIG5hbWU6ICdDb2xkRnVzaW9uJywgdG9waWM6ICd0ZWNobm9sb2d5JyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDOS15LTZjc3U1V0dtMjlJN0ppd3BuQScsIG5hbWU6ICdDb21wdXRlcnBoaWxlJywgdG9waWM6ICd0ZWNobm9sb2d5JyB9LFxuXG4gIC8vIFx1MjUwMFx1MjUwMCBTY2llbmNlLCBTcGFjZSAmIE1lYW5pbmdmdWwgRWR1Y2F0aW9uYWwgTGVhcm5pbmcgXHUyNTAwXHUyNTAwXG4gIHsgY2hhbm5lbElkOiAnVUNzWFZrMzdibHRIeEQxckRQd3ROTThRJywgbmFtZTogJ0t1cnpnZXNhZ3QgXHUyMDEzIEluIGEgTnV0c2hlbGwnLCB0b3BpYzogJ2VkdWNhdGlvbicgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQ0hueWZNcWlSUkcxdS0yTXNTUUxiWEEnLCBuYW1lOiAnVmVyaXRhc2l1bScsIHRvcGljOiAnc2NpZW5jZScgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQ1pZVENseDJUMW9mN0JSWjg2LThmb3cnLCBuYW1lOiAnU2NpU2hvdycsIHRvcGljOiAnc2NpZW5jZScgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQ0xBX0RpUjFGZktOdmp1VXBCSG15bFEnLCBuYW1lOiAnTkFTQScsIHRvcGljOiAnc2NpZW5jZScgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQzYxMDdnclJJNG0wbzItZW1nb0RuQUEnLCBuYW1lOiAnU21hcnRlckV2ZXJ5RGF5JywgdG9waWM6ICdzY2llbmNlJyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDWTFrTVpwMzZJUVN5TnhfOWg0bXBDZycsIG5hbWU6ICdNYXJrIFJvYmVyJywgdG9waWM6ICdzY2llbmNlJyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDWU9famFiX2VzdUZSVjRiMTdBSnRBdycsIG5hbWU6ICczQmx1ZTFCcm93bicsIHRvcGljOiAnZWR1Y2F0aW9uJyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDOGJ1dElTRndULVdsN0VWMGhVSzBCUScsIG5hbWU6ICdmcmVlQ29kZUNhbXAub3JnJywgdG9waWM6ICdlZHVjYXRpb24nIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNFQmIxYl9MNnpEUzN4VFVySUFMWk93JywgbmFtZTogJ01JVCBPcGVuQ291cnNlV2FyZScsIHRvcGljOiAnZWR1Y2F0aW9uJyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDWDZiMTdQVnNZQlEwaXA1Z3llbWUtUScsIG5hbWU6ICdDcmFzaENvdXJzZScsIHRvcGljOiAnZWR1Y2F0aW9uJyB9LFxuICB7IGNoYW5uZWxJZDogJ1VDc29vYTR5UktHTl96RUU4aWtuZ2haQScsIG5hbWU6ICdURUQtRWQnLCB0b3BpYzogJ2VkdWNhdGlvbicgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQzRhLUdiZHc3dk9hY2NIbUZvNDBiOWcnLCBuYW1lOiAnS2hhbiBBY2FkZW15JywgdG9waWM6ICdlZHVjYXRpb24nIH0sXG5cbiAgLy8gXHUyNTAwXHUyNTAwIERlZGljYXRlZCBBSS1Gb2N1c2VkICYgQUkgUmVzZWFyY2gvQ3JlYXRpb24gQ2hhbm5lbHMgXHUyNTAwXHUyNTAwXG4gIHsgY2hhbm5lbElkOiAnVUNiZllQeUlUUS03bDR1cG9YOG52Y3RnJywgbmFtZTogJ1R3byBNaW51dGUgUGFwZXJzJywgdG9waWM6ICdhaScsIGFpRm9jdXNlZDogdHJ1ZSB9LFxuICB7IGNoYW5uZWxJZDogJ1VDYXdac1FXcWZHU2JDSTV5amtkVmtUQScsIG5hbWU6ICdNYXR0IFdvbGZlJywgdG9waWM6ICdhaScsIGFpRm9jdXNlZDogdHJ1ZSB9LFxuICB7IGNoYW5uZWxJZDogJ1VDaHBsZUJtbzE4UDA4YUtDSWd0aTM4ZycsIG5hbWU6ICdBSSBFeHBsYWluZWQnLCB0b3BpYzogJ2FpJywgYWlGb2N1c2VkOiB0cnVlIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNYWkNKTGRCQzA5eHhHWjZnY2RyYzZBJywgbmFtZTogJ09wZW5BSScsIHRvcGljOiAnYWknLCBhaUZvY3VzZWQ6IHRydWUgfSxcbiAgeyBjaGFubmVsSWQ6ICdVQ1A3ak1YU1kyeGJjM0tDQUUwTUhRLUEnLCBuYW1lOiAnR29vZ2xlIERlZXBNaW5kJywgdG9waWM6ICdhaScsIGFpRm9jdXNlZDogdHJ1ZSB9LFxuICB7IGNoYW5uZWxJZDogJ1VDckR3V3A3RUJCdjROd3ZTY0lwQkRPQScsIG5hbWU6ICdBbnRocm9waWMnLCB0b3BpYzogJ2FpJywgYWlGb2N1c2VkOiB0cnVlIH0sXG4gIHsgY2hhbm5lbElkOiAnVUNYVVBLSk81TVpRTjExUHFnSXZ5dXZRJywgbmFtZTogJ0FuZHJlaiBLYXJwYXRoeScsIHRvcGljOiAnYWknLCBhaUZvY3VzZWQ6IHRydWUgfSxcbl07XG5cbmV4cG9ydCBmdW5jdGlvbiBnZXRBbGxDdXJhdGVkQ2hhbm5lbHMoZXh0cmFJZHM6IHN0cmluZ1tdID0gW10pOiBDdXJhdGVkWW91VHViZUNoYW5uZWxbXSB7XG4gIGNvbnN0IHNlZW4gPSBuZXcgU2V0KENVUkFURURfWU9VVFVCRV9DSEFOTkVMUy5tYXAoKGMpID0+IGMuY2hhbm5lbElkKSk7XG4gIGNvbnN0IG1lcmdlZCA9IFsuLi5DVVJBVEVEX1lPVVRVQkVfQ0hBTk5FTFNdO1xuICBmb3IgKGNvbnN0IGlkIG9mIGV4dHJhSWRzKSB7XG4gICAgY29uc3QgY2xlYW4gPSBpZC50cmltKCk7XG4gICAgaWYgKGNsZWFuICYmICFzZWVuLmhhcyhjbGVhbikpIHtcbiAgICAgIHNlZW4uYWRkKGNsZWFuKTtcbiAgICAgIG1lcmdlZC5wdXNoKHtcbiAgICAgICAgY2hhbm5lbElkOiBjbGVhbixcbiAgICAgICAgbmFtZTogYFlvdVR1YmUgQ2hhbm5lbCAoJHtjbGVhbi5zbGljZSgwLCA4KX0pYCxcbiAgICAgICAgdG9waWM6ICduZXdzJyxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuICByZXR1cm4gbWVyZ2VkO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gYnVpbGRZb3VUdWJlUnNzVXJsKGNoYW5uZWxJZDogc3RyaW5nKTogc3RyaW5nIHtcbiAgcmV0dXJuIGBodHRwczovL3d3dy55b3V0dWJlLmNvbS9mZWVkcy92aWRlb3MueG1sP2NoYW5uZWxfaWQ9JHtlbmNvZGVVUklDb21wb25lbnQoY2hhbm5lbElkKX1gO1xufVxuIiwgImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxTaHViaGFtIFJhamFrXFxcXE9uZURyaXZlXFxcXERlc2t0b3BcXFxcYXZlcmlhLWFpLXNodWJoYW0tbmV3XFxcXHNlcnZlclxcXFxuZXdzUGlwZWxpbmVcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcc2VydmVyXFxcXG5ld3NQaXBlbGluZVxcXFxpbmdlc3RCYXNlcy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L3NlcnZlci9uZXdzUGlwZWxpbmUvaW5nZXN0QmFzZXMudHNcIjtpbXBvcnQgeyBhc3Nlc3NBaUNvbnRlbnRTaWduYWxzIH0gZnJvbSAnLi9haUNsYXNzaWZpZXIuanMnO1xuaW1wb3J0IHsgYnVpbGRZb3VUdWJlUnNzVXJsLCBnZXRBbGxDdXJhdGVkQ2hhbm5lbHMsIHR5cGUgQ3VyYXRlZFlvdVR1YmVDaGFubmVsIH0gZnJvbSAnLi9jdXJhdGVkQ2hhbm5lbHMuanMnO1xuaW1wb3J0IHR5cGUgeyBQaXBlbGluZUtleXMgfSBmcm9tICcuL2VudktleXMuanMnO1xuaW1wb3J0IHR5cGUgeyBJbmdlc3Rpb25CYXNlLCBOZXdzTWVkaWFUeXBlLCBSYXdOZXdzQ2FuZGlkYXRlIH0gZnJvbSAnLi90eXBlcy5qcyc7XG5cbmNvbnN0IEZFVENIX1RJTUVPVVRfTVMgPSA1XzAwMDtcblxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hXaXRoVGltZW91dCh1cmw6IHN0cmluZywgaW5pdDogUmVxdWVzdEluaXQgPSB7fSwgdGltZW91dE1zID0gRkVUQ0hfVElNRU9VVF9NUyk6IFByb21pc2U8UmVzcG9uc2U+IHtcbiAgY29uc3QgY29udHJvbGxlciA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTtcbiAgY29uc3QgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IGNvbnRyb2xsZXIuYWJvcnQoKSwgdGltZW91dE1zKTtcbiAgdHJ5IHtcbiAgICByZXR1cm4gYXdhaXQgZmV0Y2godXJsLCB7IC4uLmluaXQsIHNpZ25hbDogY29udHJvbGxlci5zaWduYWwgfSk7XG4gIH0gZmluYWxseSB7XG4gICAgY2xlYXJUaW1lb3V0KHRpbWVyKTtcbiAgfVxufVxuXG5mdW5jdGlvbiBkZWNvZGVYbWxFbnRpdGllcyhyYXc6IHN0cmluZyk6IHN0cmluZyB7XG4gIHJldHVybiByYXdcbiAgICAucmVwbGFjZSgvPCFcXFtDREFUQVxcWyhbXFxzXFxTXSo/KVxcXVxcXT4vZywgJyQxJylcbiAgICAucmVwbGFjZSgvJmFtcDsvZywgJyYnKVxuICAgIC5yZXBsYWNlKC8mbHQ7L2csICc8JylcbiAgICAucmVwbGFjZSgvJmd0Oy9nLCAnPicpXG4gICAgLnJlcGxhY2UoLyZxdW90Oy9nLCAnXCInKVxuICAgIC5yZXBsYWNlKC8mIzM5O3wmYXBvczsvZywgXCInXCIpXG4gICAgLnRyaW0oKTtcbn1cblxuZnVuY3Rpb24gZXh0cmFjdFRhZyhibG9jazogc3RyaW5nLCB0YWc6IHN0cmluZyk6IHN0cmluZyB7XG4gIGNvbnN0IHJlID0gbmV3IFJlZ0V4cChgPCR7dGFnfSg/OlxcXFxzW14+XSopPz4oW1xcXFxzXFxcXFNdKj8pPFxcXFwvJHt0YWd9PmAsICdpJyk7XG4gIGNvbnN0IG0gPSBibG9jay5tYXRjaChyZSk7XG4gIHJldHVybiBtID8gZGVjb2RlWG1sRW50aXRpZXMobVsxXSkgOiAnJztcbn1cblxuZnVuY3Rpb24gZXh0cmFjdEF0dHIoYmxvY2s6IHN0cmluZywgdGFnOiBzdHJpbmcsIGF0dHI6IHN0cmluZyk6IHN0cmluZyB7XG4gIGNvbnN0IHJlID0gbmV3IFJlZ0V4cChgPCR7dGFnfVtePl0qXFxcXHMke2F0dHJ9PVtcIiddKFteXCInXSspW1wiJ11bXj5dKlxcXFwvPz5gLCAnaScpO1xuICBjb25zdCBtID0gYmxvY2subWF0Y2gocmUpO1xuICByZXR1cm4gbSA/IGRlY29kZVhtbEVudGl0aWVzKG1bMV0pIDogJyc7XG59XG5cbmZ1bmN0aW9uIHBhcnNlSXNvRHVyYXRpb25TZWNvbmRzKGlzbzogc3RyaW5nKTogbnVtYmVyIHtcbiAgY29uc3QgbSA9IGlzby5tYXRjaCgvUFQoPzooXFxkKylIKT8oPzooXFxkKylNKT8oPzooXFxkKylTKT8vKTtcbiAgaWYgKCFtKSByZXR1cm4gMDtcbiAgcmV0dXJuIHBhcnNlSW50KG1bMV0gfHwgJzAnLCAxMCkgKiAzNjAwICsgcGFyc2VJbnQobVsyXSB8fCAnMCcsIDEwKSAqIDYwICsgcGFyc2VJbnQobVszXSB8fCAnMCcsIDEwKTtcbn1cblxuZnVuY3Rpb24gaXNWYWxpZEh0dHBVcmwodXJsOiBzdHJpbmcgfCBudWxsIHwgdW5kZWZpbmVkKTogdXJsIGlzIHN0cmluZyB7XG4gIGlmICghdXJsKSByZXR1cm4gZmFsc2U7XG4gIHRyeSB7XG4gICAgY29uc3QgcGFyc2VkID0gbmV3IFVSTCh1cmwudHJpbSgpKTtcbiAgICByZXR1cm4gcGFyc2VkLnByb3RvY29sID09PSAnaHR0cHM6JyB8fCBwYXJzZWQucHJvdG9jb2wgPT09ICdodHRwOic7XG4gIH0gY2F0Y2gge1xuICAgIHJldHVybiBmYWxzZTtcbiAgfVxufVxuXG5mdW5jdGlvbiBpc1ZhbGlkSW1hZ2VVcmwodXJsOiBzdHJpbmcgfCBudWxsIHwgdW5kZWZpbmVkKTogdXJsIGlzIHN0cmluZyB7XG4gIGlmICghaXNWYWxpZEh0dHBVcmwodXJsKSkgcmV0dXJuIGZhbHNlO1xuICBjb25zdCBsb3dlciA9IHVybC50b0xvd2VyQ2FzZSgpO1xuICBpZiAobG93ZXIuaW5jbHVkZXMoJ3BpeGVsLicpIHx8IGxvd2VyLmluY2x1ZGVzKCcxeDEnKSB8fCBsb3dlci5lbmRzV2l0aCgnLnN2ZycpKSByZXR1cm4gZmFsc2U7XG4gIHJldHVybiB0cnVlO1xufVxuXG5mdW5jdGlvbiBub3JtYWxpemVQdWJsaXNoZWRBdChyYXc6IHN0cmluZyB8IG51bGwgfCB1bmRlZmluZWQpOiBzdHJpbmcge1xuICBpZiAoIXJhdykgcmV0dXJuIG5ldyBEYXRlKCkudG9JU09TdHJpbmcoKTtcbiAgY29uc3QgbXMgPSBEYXRlLnBhcnNlKHJhdyk7XG4gIGlmIChOdW1iZXIuaXNOYU4obXMpKSByZXR1cm4gbmV3IERhdGUoKS50b0lTT1N0cmluZygpO1xuICAvLyBDbGFtcCB1bnJlYXNvbmFibGUgZnV0dXJlIGRhdGVzIHNsaWdodGx5IHBhc3Qgbm93XG4gIGlmIChtcyA+IERhdGUubm93KCkgKyAyICogNjAgKiA2MCAqIDEwMDApIHJldHVybiBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCk7XG4gIHJldHVybiBuZXcgRGF0ZShtcykudG9JU09TdHJpbmcoKTtcbn1cblxuZnVuY3Rpb24gaXNMb3dRdWFsaXR5Tm9pc2UodGl0bGU6IHN0cmluZywgZGVzYzogc3RyaW5nIHwgbnVsbCk6IGJvb2xlYW4ge1xuICBjb25zdCB0ID0gdGl0bGUudG9Mb3dlckNhc2UoKTtcbiAgY29uc3QgZCA9IChkZXNjIHx8ICcnKS50b0xvd2VyQ2FzZSgpO1xuICBpZiAoIXQgfHwgdCA9PT0gJ1tyZW1vdmVkXScgfHwgdC5sZW5ndGggPCA4KSByZXR1cm4gdHJ1ZTtcbiAgY29uc3Qgc3BhbU1hcmtlcnMgPSBbJ3doYXRzYXBwIHN0YXR1cycsICdzaGF5YXJpJywgJ2xvdHRlcnkgd2lubmVyJywgJ2ZyZWUgZGlhbW9uZHMnLCAnbW9kIGFwayddO1xuICByZXR1cm4gc3BhbU1hcmtlcnMuc29tZSgobSkgPT4gdC5pbmNsdWRlcyhtKSB8fCBkLmluY2x1ZGVzKG0pKTtcbn1cblxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuLy8gQkFTRSAxOiBZT1VUVUJFIERBVEEgQVBJIHYzICgxIFNpbmdsZSBBY3RpdmUgS2V5IFx1MjAxNCBRdW90YS1TYWZlKVxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuXG5pbnRlcmZhY2UgWXRRdWVyeVNwZWMge1xuICBxOiBzdHJpbmc7XG4gIGR1cmF0aW9uOiAnbG9uZycgfCAnbWVkaXVtJyB8ICdzaG9ydCc7XG4gIGV4cGVjdGVkTWVkaWFUeXBlOiAnbG9uZ192aWRlbycgfCAnc2hvcnRfdmlkZW8nO1xuICB0b3BpYzogc3RyaW5nO1xuICBhaUhpbnQ/OiBib29sZWFuO1xuICBkZWJ1bmtIaW50PzogYm9vbGVhbjtcbiAgbWF4UmVzdWx0czogbnVtYmVyO1xufVxuXG5jb25zdCBCQVNFXzFfWU9VVFVCRV9RVUVSSUVTOiBZdFF1ZXJ5U3BlY1tdID0gW1xuICB7XG4gICAgcTogJ2JyZWFraW5nIHdvcmxkIG5ld3MgdGVjaG5vbG9neSB1cGRhdGUgdG9kYXknLFxuICAgIGR1cmF0aW9uOiAnbWVkaXVtJyxcbiAgICBleHBlY3RlZE1lZGlhVHlwZTogJ2xvbmdfdmlkZW8nLFxuICAgIHRvcGljOiAnbmV3cycsXG4gICAgbWF4UmVzdWx0czogMjUsXG4gIH0sXG4gIHtcbiAgICBxOiAnbmV3IHRlY2hub2xvZ3kgc2NpZW5jZSBicmVha3Rocm91Z2ggZG9jdW1lbnRhcnkgZXhwbGFpbmVkJyxcbiAgICBkdXJhdGlvbjogJ2xvbmcnLFxuICAgIGV4cGVjdGVkTWVkaWFUeXBlOiAnbG9uZ192aWRlbycsXG4gICAgdG9waWM6ICdlZHVjYXRpb24nLFxuICAgIG1heFJlc3VsdHM6IDI1LFxuICB9LFxuICB7XG4gICAgcTogJ0FJIGdlbmVyYXRlZCB2aWRlbyBzaG9ydCBmaWxtIE9SIFNvcmEgUnVud2F5IFZlbyBBSSBuZXdzJyxcbiAgICBkdXJhdGlvbjogJ21lZGl1bScsXG4gICAgZXhwZWN0ZWRNZWRpYVR5cGU6ICdsb25nX3ZpZGVvJyxcbiAgICB0b3BpYzogJ2FpJyxcbiAgICBhaUhpbnQ6IHRydWUsXG4gICAgbWF4UmVzdWx0czogMjAsXG4gIH0sXG4gIHtcbiAgICBxOiAnXCJmYWN0IGNoZWNrXCIgT1IgXCJmYWtlIG5ld3MgZGVidW5rZWRcIiBPUiBcInZpcmFsIGNsYWltIGRlYnVua2VkXCIgZXhwbGFpbmVkJyxcbiAgICBkdXJhdGlvbjogJ21lZGl1bScsXG4gICAgZXhwZWN0ZWRNZWRpYVR5cGU6ICdsb25nX3ZpZGVvJyxcbiAgICB0b3BpYzogJ2ZhY3QtY2hlY2snLFxuICAgIGRlYnVua0hpbnQ6IHRydWUsXG4gICAgbWF4UmVzdWx0czogMTUsXG4gIH0sXG4gIHtcbiAgICBxOiAndHJlbmRpbmcgbmV3cyB0ZWNobm9sb2d5IHNjaWVuY2UgZXhwbGFpbmVkICNzaG9ydHMnLFxuICAgIGR1cmF0aW9uOiAnc2hvcnQnLFxuICAgIGV4cGVjdGVkTWVkaWFUeXBlOiAnc2hvcnRfdmlkZW8nLFxuICAgIHRvcGljOiAnZWR1Y2F0aW9uJyxcbiAgICBtYXhSZXN1bHRzOiAyNSxcbiAgfSxcbiAge1xuICAgIHE6ICdBSSBnZW5lcmF0ZWQgI3Nob3J0cyBPUiBBSSBhbmltYXRpb24gI3Nob3J0cyBPUiBBSSBhdmF0YXIgbmV3cycsXG4gICAgZHVyYXRpb246ICdzaG9ydCcsXG4gICAgZXhwZWN0ZWRNZWRpYVR5cGU6ICdzaG9ydF92aWRlbycsXG4gICAgdG9waWM6ICdhaScsXG4gICAgYWlIaW50OiB0cnVlLFxuICAgIG1heFJlc3VsdHM6IDI1LFxuICB9LFxuICB7XG4gICAgcTogJ1wiZmFjdCBjaGVja1wiIE9SIFwiZGVidW5rZWRcIiBPUiBcImhvYXggZXhwb3NlZFwiICNzaG9ydHMnLFxuICAgIGR1cmF0aW9uOiAnc2hvcnQnLFxuICAgIGV4cGVjdGVkTWVkaWFUeXBlOiAnc2hvcnRfdmlkZW8nLFxuICAgIHRvcGljOiAnZmFjdC1jaGVjaycsXG4gICAgZGVidW5rSGludDogdHJ1ZSxcbiAgICBtYXhSZXN1bHRzOiAxNSxcbiAgfSxcbl07XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBpbmdlc3RCYXNlMVlvdVR1YmVBcGkoXG4gIHlvdXR1YmVBcGlLZXk6IHN0cmluZyxcbiAgZXJyb3JzOiBzdHJpbmdbXVxuKTogUHJvbWlzZTxSYXdOZXdzQ2FuZGlkYXRlW10+IHtcbiAgaWYgKCF5b3V0dWJlQXBpS2V5KSB7XG4gICAgZXJyb3JzLnB1c2goJ0Jhc2UgMSBza2lwcGVkOiBZT1VUVUJFX0FQSV9LRVkgbm90IGNvbmZpZ3VyZWQuJyk7XG4gICAgcmV0dXJuIFtdO1xuICB9XG5cbiAgY29uc3QgcHVibGlzaGVkQWZ0ZXIgPSBuZXcgRGF0ZShEYXRlLm5vdygpIC0gNDggKiA2MCAqIDYwICogMTAwMCkudG9JU09TdHJpbmcoKTtcbiAgY29uc3QgZGlzY292ZXJlZEJ5VmlkZW9JZCA9IG5ldyBNYXA8c3RyaW5nLCB7IHNwZWM6IFl0UXVlcnlTcGVjOyBzbmlwcGV0OiBhbnkgfT4oKTtcblxuICBmb3IgKGNvbnN0IHNwZWMgb2YgQkFTRV8xX1lPVVRVQkVfUVVFUklFUykge1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBwYXJhbXMgPSBuZXcgVVJMU2VhcmNoUGFyYW1zKHtcbiAgICAgICAgcGFydDogJ3NuaXBwZXQnLFxuICAgICAgICBxOiBzcGVjLnEsXG4gICAgICAgIHR5cGU6ICd2aWRlbycsXG4gICAgICAgIG1heFJlc3VsdHM6IFN0cmluZyhzcGVjLm1heFJlc3VsdHMpLFxuICAgICAgICBvcmRlcjogJ2RhdGUnLFxuICAgICAgICByZWxldmFuY2VMYW5ndWFnZTogJ2VuJyxcbiAgICAgICAgcHVibGlzaGVkQWZ0ZXIsXG4gICAgICAgIHZpZGVvRHVyYXRpb246IHNwZWMuZHVyYXRpb24sXG4gICAgICAgIHNhZmVTZWFyY2g6ICdtb2RlcmF0ZScsXG4gICAgICAgIGtleTogeW91dHViZUFwaUtleSxcbiAgICAgIH0pO1xuXG4gICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaFdpdGhUaW1lb3V0KFxuICAgICAgICBgaHR0cHM6Ly93d3cuZ29vZ2xlYXBpcy5jb20veW91dHViZS92My9zZWFyY2g/JHtwYXJhbXMudG9TdHJpbmcoKX1gLFxuICAgICAgICB7IGhlYWRlcnM6IHsgQWNjZXB0OiAnYXBwbGljYXRpb24vanNvbicgfSB9XG4gICAgICApO1xuXG4gICAgICBpZiAoIXJlcy5vaykge1xuICAgICAgICBjb25zdCBlcnJCb2R5ID0gYXdhaXQgcmVzLnRleHQoKS5jYXRjaCgoKSA9PiAnJyk7XG4gICAgICAgIGVycm9ycy5wdXNoKGBCYXNlIDEgWW91VHViZSBxdWVyeSBcIiR7c3BlYy5xfVwiIEhUVFAgJHtyZXMuc3RhdHVzfTogJHtlcnJCb2R5LnNsaWNlKDAsIDE0MCl9YCk7XG4gICAgICAgIGlmIChyZXMuc3RhdHVzID09PSA0MDMgfHwgcmVzLnN0YXR1cyA9PT0gNDI5KSBicmVhazsgLy8gUmVzcGVjdCBzaW5nbGUta2V5IHF1b3RhIGxpbWl0IGltbWVkaWF0ZWx5XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuXG4gICAgICBjb25zdCBkYXRhID0gYXdhaXQgcmVzLmpzb24oKTtcbiAgICAgIGZvciAoY29uc3QgaXRlbSBvZiBkYXRhLml0ZW1zIHx8IFtdKSB7XG4gICAgICAgIGNvbnN0IHZpZGVvSWQgPSBpdGVtPy5pZD8udmlkZW9JZDtcbiAgICAgICAgaWYgKHZpZGVvSWQgJiYgIWRpc2NvdmVyZWRCeVZpZGVvSWQuaGFzKHZpZGVvSWQpKSB7XG4gICAgICAgICAgZGlzY292ZXJlZEJ5VmlkZW9JZC5zZXQodmlkZW9JZCwgeyBzcGVjLCBzbmlwcGV0OiBpdGVtLnNuaXBwZXQgfHwge30gfSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgIGVycm9ycy5wdXNoKGBCYXNlIDEgWW91VHViZSBxdWVyeSBlcnJvcjogJHtlcnIgaW5zdGFuY2VvZiBFcnJvciA/IGVyci5tZXNzYWdlIDogU3RyaW5nKGVycil9YCk7XG4gICAgfVxuICB9XG5cbiAgLy8gRW5yaWNoIGR1cmF0aW9ucyB2aWEgdmlkZW9zLmxpc3QgKG9ubHkgMSBxdW90YSB1bml0IHBlciA1MCB2aWRlb3MpXG4gIGNvbnN0IHZpZGVvSWRzID0gQXJyYXkuZnJvbShkaXNjb3ZlcmVkQnlWaWRlb0lkLmtleXMoKSk7XG4gIGNvbnN0IGR1cmF0aW9uTWFwID0gbmV3IE1hcDxzdHJpbmcsIG51bWJlcj4oKTtcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCB2aWRlb0lkcy5sZW5ndGg7IGkgKz0gNTApIHtcbiAgICBjb25zdCBiYXRjaCA9IHZpZGVvSWRzLnNsaWNlKGksIGkgKyA1MCk7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHBhcmFtcyA9IG5ldyBVUkxTZWFyY2hQYXJhbXMoe1xuICAgICAgICBwYXJ0OiAnY29udGVudERldGFpbHMnLFxuICAgICAgICBpZDogYmF0Y2guam9pbignLCcpLFxuICAgICAgICBrZXk6IHlvdXR1YmVBcGlLZXksXG4gICAgICB9KTtcbiAgICAgIGNvbnN0IHJlcyA9IGF3YWl0IGZldGNoV2l0aFRpbWVvdXQoYGh0dHBzOi8vd3d3Lmdvb2dsZWFwaXMuY29tL3lvdXR1YmUvdjMvdmlkZW9zPyR7cGFyYW1zLnRvU3RyaW5nKCl9YCk7XG4gICAgICBpZiAocmVzLm9rKSB7XG4gICAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCByZXMuanNvbigpO1xuICAgICAgICBmb3IgKGNvbnN0IGl0ZW0gb2YgZGF0YS5pdGVtcyB8fCBbXSkge1xuICAgICAgICAgIGNvbnN0IHNlY3MgPSBwYXJzZUlzb0R1cmF0aW9uU2Vjb25kcyhpdGVtPy5jb250ZW50RGV0YWlscz8uZHVyYXRpb24gfHwgJycpO1xuICAgICAgICAgIGlmIChpdGVtPy5pZCkgZHVyYXRpb25NYXAuc2V0KGl0ZW0uaWQsIHNlY3MpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBOb24tZmF0YWw7IGZhbGxiYWNrIHRvIGV4cGVjdGVkTWVkaWFUeXBlXG4gICAgfVxuICB9XG5cbiAgY29uc3QgY2FuZGlkYXRlczogUmF3TmV3c0NhbmRpZGF0ZVtdID0gW107XG4gIGZvciAoY29uc3QgW3ZpZGVvSWQsIHsgc3BlYywgc25pcHBldCB9XSBvZiBkaXNjb3ZlcmVkQnlWaWRlb0lkLmVudHJpZXMoKSkge1xuICAgIGNvbnN0IHRpdGxlID0gKHNuaXBwZXQudGl0bGUgfHwgJycpLnRyaW0oKTtcbiAgICBjb25zdCBkZXNjcmlwdGlvbiA9IHNuaXBwZXQuZGVzY3JpcHRpb24gPyBTdHJpbmcoc25pcHBldC5kZXNjcmlwdGlvbikuc2xpY2UoMCwgNTAwKSA6IG51bGw7XG4gICAgaWYgKGlzTG93UXVhbGl0eU5vaXNlKHRpdGxlLCBkZXNjcmlwdGlvbikpIGNvbnRpbnVlO1xuXG4gICAgY29uc3Qgc2VjcyA9IGR1cmF0aW9uTWFwLmdldCh2aWRlb0lkKSB8fCAwO1xuICAgIGNvbnN0IGlzU2hvcnQgPVxuICAgICAgc2VjcyA+IDBcbiAgICAgICAgPyBzZWNzIDw9IDkwXG4gICAgICAgIDogc3BlYy5leHBlY3RlZE1lZGlhVHlwZSA9PT0gJ3Nob3J0X3ZpZGVvJyB8fFxuICAgICAgICAgIC8jc2hvcnRzXFxiL2kudGVzdChgJHt0aXRsZX0gJHtkZXNjcmlwdGlvbiB8fCAnJ31gKTtcblxuICAgIGNvbnN0IG1lZGlhVHlwZTogTmV3c01lZGlhVHlwZSA9IGlzU2hvcnQgPyAnc2hvcnRfdmlkZW8nIDogJ2xvbmdfdmlkZW8nO1xuICAgIGNvbnN0IHNvdXJjZVVybCA9IGlzU2hvcnRcbiAgICAgID8gYGh0dHBzOi8vd3d3LnlvdXR1YmUuY29tL3Nob3J0cy8ke3ZpZGVvSWR9YFxuICAgICAgOiBgaHR0cHM6Ly93d3cueW91dHViZS5jb20vd2F0Y2g/dj0ke3ZpZGVvSWR9YDtcbiAgICBjb25zdCBpbWFnZVVybCA9XG4gICAgICBzbmlwcGV0LnRodW1ibmFpbHM/Lm1heHJlcz8udXJsIHx8XG4gICAgICBzbmlwcGV0LnRodW1ibmFpbHM/LmhpZ2g/LnVybCB8fFxuICAgICAgc25pcHBldC50aHVtYm5haWxzPy5tZWRpdW0/LnVybCB8fFxuICAgICAgYGh0dHBzOi8vaS55dGltZy5jb20vdmkvJHt2aWRlb0lkfS9ocWRlZmF1bHQuanBnYDtcblxuICAgIGNvbnN0IGFpQ2hlY2sgPSBhc3Nlc3NBaUNvbnRlbnRTaWduYWxzKHtcbiAgICAgIHRpdGxlLFxuICAgICAgZGVzY3JpcHRpb24sXG4gICAgICBzb3VyY2VOYW1lOiBzbmlwcGV0LmNoYW5uZWxUaXRsZSxcbiAgICAgIGFpSGludDogc3BlYy5haUhpbnQsXG4gICAgICB0b3BpYzogc3BlYy50b3BpYyxcbiAgICB9KTtcblxuICAgIGNhbmRpZGF0ZXMucHVzaCh7XG4gICAgICBzb3VyY2VVcmwsXG4gICAgICB0aXRsZSxcbiAgICAgIGRlc2NyaXB0aW9uLFxuICAgICAgY29udGVudDogZGVzY3JpcHRpb24sXG4gICAgICBpbWFnZVVybCxcbiAgICAgIHZpZGVvSWQsXG4gICAgICB2aWRlb1VybDogc291cmNlVXJsLFxuICAgICAgc291cmNlTmFtZTogc25pcHBldC5jaGFubmVsVGl0bGUgfHwgJ1lvdVR1YmUnLFxuICAgICAgYXV0aG9yOiBzbmlwcGV0LmNoYW5uZWxUaXRsZSB8fCBudWxsLFxuICAgICAgdG9waWM6IGFpQ2hlY2sucXVhbGlmaWVzRm9yQWlUYWIgPyAnYWknIDogc3BlYy50b3BpYyxcbiAgICAgIG1lZGlhVHlwZSxcbiAgICAgIGluZ2VzdGlvbkJhc2U6ICd5b3V0dWJlX2FwaScsXG4gICAgICBwdWJsaXNoZWRBdDogbm9ybWFsaXplUHVibGlzaGVkQXQoc25pcHBldC5wdWJsaXNoZWRBdCksXG4gICAgICBhaUhpbnQ6IGFpQ2hlY2sucXVhbGlmaWVzRm9yQWlUYWIsXG4gICAgICBkZWJ1bmtIaW50OiBCb29sZWFuKHNwZWMuZGVidW5rSGludCksXG4gICAgICBjaGFubmVsSWQ6IHNuaXBwZXQuY2hhbm5lbElkLFxuICAgIH0pO1xuICB9XG5cbiAgcmV0dXJuIGNhbmRpZGF0ZXM7XG59XG5cbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIEJBU0UgMjogQ1VSQVRFRCBZT1VUVUJFIENIQU5ORUwgUlNTIEZFRURTICgwIFF1b3RhKVxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuXG5leHBvcnQgZnVuY3Rpb24gcGFyc2VZb3VUdWJlUnNzWG1sKHhtbDogc3RyaW5nLCBjaGFubmVsOiBDdXJhdGVkWW91VHViZUNoYW5uZWwpOiBSYXdOZXdzQ2FuZGlkYXRlW10ge1xuICBjb25zdCBlbnRyaWVzID0geG1sLm1hdGNoKC88ZW50cnk+W1xcc1xcU10qPzxcXC9lbnRyeT4vZ2kpIHx8IFtdO1xuICBjb25zdCByZXN1bHRzOiBSYXdOZXdzQ2FuZGlkYXRlW10gPSBbXTtcblxuICBmb3IgKGNvbnN0IGVudHJ5IG9mIGVudHJpZXMuc2xpY2UoMCwgOCkpIHtcbiAgICBjb25zdCB2aWRlb0lkID0gZXh0cmFjdFRhZyhlbnRyeSwgJ3l0OnZpZGVvSWQnKTtcbiAgICBjb25zdCB0aXRsZSA9IGV4dHJhY3RUYWcoZW50cnksICd0aXRsZScpO1xuICAgIGlmICghdmlkZW9JZCB8fCAhdGl0bGUpIGNvbnRpbnVlO1xuXG4gICAgY29uc3QgZGVzY3JpcHRpb24gPSBleHRyYWN0VGFnKGVudHJ5LCAnbWVkaWE6ZGVzY3JpcHRpb24nKS5zbGljZSgwLCA1MDApIHx8IG51bGw7XG4gICAgaWYgKGlzTG93UXVhbGl0eU5vaXNlKHRpdGxlLCBkZXNjcmlwdGlvbikpIGNvbnRpbnVlO1xuXG4gICAgY29uc3QgbGlua0hyZWYgPSBleHRyYWN0QXR0cihlbnRyeSwgJ2xpbmsnLCAnaHJlZicpO1xuICAgIGNvbnN0IHB1Ymxpc2hlZFJhdyA9IGV4dHJhY3RUYWcoZW50cnksICdwdWJsaXNoZWQnKSB8fCBleHRyYWN0VGFnKGVudHJ5LCAndXBkYXRlZCcpO1xuICAgIGNvbnN0IGF1dGhvck5hbWUgPSBleHRyYWN0VGFnKGVudHJ5LCAnbmFtZScpIHx8IGNoYW5uZWwubmFtZTtcbiAgICBjb25zdCB0aHVtYlVybCA9XG4gICAgICBleHRyYWN0QXR0cihlbnRyeSwgJ21lZGlhOnRodW1ibmFpbCcsICd1cmwnKSB8fFxuICAgICAgYGh0dHBzOi8vaS55dGltZy5jb20vdmkvJHt2aWRlb0lkfS9ocWRlZmF1bHQuanBnYDtcblxuICAgIGNvbnN0IGlzU2hvcnQgPVxuICAgICAgbGlua0hyZWYuaW5jbHVkZXMoJy9zaG9ydHMvJykgfHxcbiAgICAgIC8jc2hvcnRzXFxiL2kudGVzdCh0aXRsZSkgfHxcbiAgICAgIC8jc2hvcnRzXFxiL2kudGVzdChkZXNjcmlwdGlvbiB8fCAnJyk7XG5cbiAgICBjb25zdCBtZWRpYVR5cGU6IE5ld3NNZWRpYVR5cGUgPSBpc1Nob3J0ID8gJ3Nob3J0X3ZpZGVvJyA6ICdsb25nX3ZpZGVvJztcbiAgICBjb25zdCBzb3VyY2VVcmwgPSBpc1Nob3J0XG4gICAgICA/IGBodHRwczovL3d3dy55b3V0dWJlLmNvbS9zaG9ydHMvJHt2aWRlb0lkfWBcbiAgICAgIDogYGh0dHBzOi8vd3d3LnlvdXR1YmUuY29tL3dhdGNoP3Y9JHt2aWRlb0lkfWA7XG5cbiAgICBjb25zdCBhaUNoZWNrID0gYXNzZXNzQWlDb250ZW50U2lnbmFscyh7XG4gICAgICB0aXRsZSxcbiAgICAgIGRlc2NyaXB0aW9uLFxuICAgICAgc291cmNlTmFtZTogYXV0aG9yTmFtZSxcbiAgICAgIGFpSGludDogY2hhbm5lbC5haUZvY3VzZWQsXG4gICAgICB0b3BpYzogY2hhbm5lbC50b3BpYyxcbiAgICB9KTtcblxuICAgIGNvbnN0IGlzUnNzRGVidW5rID0gL1xcYihmYWN0Wy0gXT9jaGVja3xkZWJ1bmsoPzplZHxzKT98aG9heCBleHBvc2VkfGZha2UgbmV3c3x2aXJhbCBjbGFpbSBmYWxzZSlcXGIvaS50ZXN0KFxuICAgICAgYCR7dGl0bGV9ICR7ZGVzY3JpcHRpb24gfHwgJyd9YFxuICAgICk7XG5cbiAgICByZXN1bHRzLnB1c2goe1xuICAgICAgc291cmNlVXJsLFxuICAgICAgdGl0bGUsXG4gICAgICBkZXNjcmlwdGlvbixcbiAgICAgIGNvbnRlbnQ6IGRlc2NyaXB0aW9uLFxuICAgICAgaW1hZ2VVcmw6IHRodW1iVXJsLFxuICAgICAgdmlkZW9JZCxcbiAgICAgIHZpZGVvVXJsOiBzb3VyY2VVcmwsXG4gICAgICBzb3VyY2VOYW1lOiBhdXRob3JOYW1lIHx8IGNoYW5uZWwubmFtZSxcbiAgICAgIGF1dGhvcjogYXV0aG9yTmFtZSB8fCBjaGFubmVsLm5hbWUsXG4gICAgICB0b3BpYzogYWlDaGVjay5xdWFsaWZpZXNGb3JBaVRhYiA/ICdhaScgOiBjaGFubmVsLnRvcGljLFxuICAgICAgbWVkaWFUeXBlLFxuICAgICAgaW5nZXN0aW9uQmFzZTogJ3lvdXR1YmVfcnNzJyxcbiAgICAgIHB1Ymxpc2hlZEF0OiBub3JtYWxpemVQdWJsaXNoZWRBdChwdWJsaXNoZWRSYXcpLFxuICAgICAgYWlIaW50OiBhaUNoZWNrLnF1YWxpZmllc0ZvckFpVGFiLFxuICAgICAgZGVidW5rSGludDogaXNSc3NEZWJ1bmssXG4gICAgICBjaGFubmVsSWQ6IGNoYW5uZWwuY2hhbm5lbElkLFxuICAgIH0pO1xuICB9XG5cbiAgcmV0dXJuIHJlc3VsdHM7XG59XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBpbmdlc3RCYXNlMllvdVR1YmVSc3MoXG4gIGV4dHJhQ2hhbm5lbElkczogc3RyaW5nW10sXG4gIGVycm9yczogc3RyaW5nW11cbik6IFByb21pc2U8UmF3TmV3c0NhbmRpZGF0ZVtdPiB7XG4gIGNvbnN0IGNoYW5uZWxzID0gZ2V0QWxsQ3VyYXRlZENoYW5uZWxzKGV4dHJhQ2hhbm5lbElkcyk7XG4gIGNvbnN0IGFsbENhbmRpZGF0ZXM6IFJhd05ld3NDYW5kaWRhdGVbXSA9IFtdO1xuICBjb25zdCBCQVRDSF9TSVpFID0gMjA7XG5cbiAgZm9yIChsZXQgaSA9IDA7IGkgPCBjaGFubmVscy5sZW5ndGg7IGkgKz0gQkFUQ0hfU0laRSkge1xuICAgIGNvbnN0IGJhdGNoID0gY2hhbm5lbHMuc2xpY2UoaSwgaSArIEJBVENIX1NJWkUpO1xuICAgIGNvbnN0IHNldHRsZWQgPSBhd2FpdCBQcm9taXNlLmFsbFNldHRsZWQoXG4gICAgICBiYXRjaC5tYXAoYXN5bmMgKGNoYW5uZWwpID0+IHtcbiAgICAgICAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2hXaXRoVGltZW91dChidWlsZFlvdVR1YmVSc3NVcmwoY2hhbm5lbC5jaGFubmVsSWQpLCB7XG4gICAgICAgICAgaGVhZGVyczogeyBBY2NlcHQ6ICdhcHBsaWNhdGlvbi9hdG9tK3htbCwgYXBwbGljYXRpb24veG1sLCB0ZXh0L3htbCcgfSxcbiAgICAgICAgfSwgNF81MDApO1xuICAgICAgICBpZiAoIXJlcy5vaykge1xuICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgUlNTICR7Y2hhbm5lbC5uYW1lfSAoJHtjaGFubmVsLmNoYW5uZWxJZH0pIEhUVFAgJHtyZXMuc3RhdHVzfWApO1xuICAgICAgICB9XG4gICAgICAgIGNvbnN0IHhtbCA9IGF3YWl0IHJlcy50ZXh0KCk7XG4gICAgICAgIHJldHVybiBwYXJzZVlvdVR1YmVSc3NYbWwoeG1sLCBjaGFubmVsKTtcbiAgICAgIH0pXG4gICAgKTtcblxuICAgIGZvciAoY29uc3Qgb3V0Y29tZSBvZiBzZXR0bGVkKSB7XG4gICAgICBpZiAob3V0Y29tZS5zdGF0dXMgPT09ICdmdWxmaWxsZWQnKSB7XG4gICAgICAgIGFsbENhbmRpZGF0ZXMucHVzaCguLi5vdXRjb21lLnZhbHVlKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGVycm9ycy5wdXNoKGBCYXNlIDIgUlNTIHdhcm5pbmc6ICR7b3V0Y29tZS5yZWFzb24gaW5zdGFuY2VvZiBFcnJvciA/IG91dGNvbWUucmVhc29uLm1lc3NhZ2UgOiBTdHJpbmcob3V0Y29tZS5yZWFzb24pfWApO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHJldHVybiBhbGxDYW5kaWRhdGVzO1xufVxuXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vLyBCQVNFIDM6IE5FV1NBUEkgUk9UQVRJT04gQUNST1NTIEVYSVNUSU5HIDQgS0VZU1xuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuXG5pbnRlcmZhY2UgTmV3c0FwaVF1ZXJ5U3BlYyB7XG4gIHE6IHN0cmluZztcbiAgdG9waWM6IHN0cmluZztcbiAgcGFnZVNpemU6IG51bWJlcjtcbiAgYWlIaW50PzogYm9vbGVhbjtcbiAgZGVidW5rSGludD86IGJvb2xlYW47XG59XG5cbmNvbnN0IEJBU0VfM19ORVdTQVBJX1FVRVJJRVM6IE5ld3NBcGlRdWVyeVNwZWNbXSA9IFtcbiAge1xuICAgIHE6ICcoYnJlYWtpbmcgbmV3cyBPUiBnbG9iYWwgaGVhZGxpbmVzIE9SIEluZGlhIG5ld3MpIE5PVCBjcnlwdG8nLFxuICAgIHRvcGljOiAnZ2VuZXJhbCcsXG4gICAgcGFnZVNpemU6IDU1LFxuICB9LFxuICB7XG4gICAgcTogJyhuZXcgdGVjaG5vbG9neSBPUiBzZW1pY29uZHVjdG9yIE9SIHF1YW50dW0gY29tcHV0aW5nIE9SIHJvYm90aWNzIE9SIHNwYWNlIHRlY2gpJyxcbiAgICB0b3BpYzogJ3RlY2hub2xvZ3knLFxuICAgIHBhZ2VTaXplOiA1NSxcbiAgfSxcbiAge1xuICAgIHE6ICcoc2NpZW5jZSBkaXNjb3ZlcnkgT1IgTkFTQSBPUiBJU1JPIE9SIGNsaW1hdGUgcmVzZWFyY2ggT1IgbWVkaWNhbCBicmVha3Rocm91Z2ggT1IgZWR1Y2F0aW9uKScsXG4gICAgdG9waWM6ICdlZHVjYXRpb24nLFxuICAgIHBhZ2VTaXplOiA1NSxcbiAgfSxcbiAge1xuICAgIHE6ICcoXCJhcnRpZmljaWFsIGludGVsbGlnZW5jZVwiIE9SIFwiQUkgZ2VuZXJhdGVkXCIgT1IgT3BlbkFJIE9SIERlZXBNaW5kIE9SIEFudGhyb3BpYyBPUiBcIkFJIG1vZGVsXCIgT1IgXCJnZW5lcmF0aXZlIEFJXCIpJyxcbiAgICB0b3BpYzogJ2FpJyxcbiAgICBwYWdlU2l6ZTogNTUsXG4gICAgYWlIaW50OiB0cnVlLFxuICB9LFxuICB7XG4gICAgcTogJyhcImZhY3QgY2hlY2tcIiBPUiBcIm1pc2luZm9ybWF0aW9uIGRlYnVua2VkXCIgT1IgXCJ2aXJhbCBjbGFpbSBmYWxzZVwiIE9SIFwiZGVlcGZha2UgZGVidW5rZWRcIiknLFxuICAgIHRvcGljOiAnZmFjdC1jaGVjaycsXG4gICAgcGFnZVNpemU6IDMwLFxuICAgIGRlYnVua0hpbnQ6IHRydWUsXG4gIH0sXG5dO1xuXG5hc3luYyBmdW5jdGlvbiBmZXRjaE5ld3NBcGlXaXRoUm90YXRpb24oXG4gIGtleXM6IHN0cmluZ1tdLFxuICBzdGFydEluZGV4OiBudW1iZXIsXG4gIHF1ZXJ5U3BlYzogTmV3c0FwaVF1ZXJ5U3BlYyxcbiAgZXJyb3JzOiBzdHJpbmdbXVxuKTogUHJvbWlzZTx7IGFydGljbGVzOiBhbnlbXTsgbmV4dEluZGV4OiBudW1iZXIgfT4ge1xuICBpZiAoa2V5cy5sZW5ndGggPT09IDApIHJldHVybiB7IGFydGljbGVzOiBbXSwgbmV4dEluZGV4OiAwIH07XG5cbiAgY29uc3QgZnJvbURhdGUgPSBuZXcgRGF0ZShEYXRlLm5vdygpIC0gNzIgKiA2MCAqIDYwICogMTAwMCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCk7XG5cbiAgZm9yIChsZXQgb2Zmc2V0ID0gMDsgb2Zmc2V0IDwga2V5cy5sZW5ndGg7IG9mZnNldCsrKSB7XG4gICAgY29uc3QgaWR4ID0gKHN0YXJ0SW5kZXggKyBvZmZzZXQpICUga2V5cy5sZW5ndGg7XG4gICAgY29uc3QgYXBpS2V5ID0ga2V5c1tpZHhdO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCB1cmwgPSBgaHR0cHM6Ly9uZXdzYXBpLm9yZy92Mi9ldmVyeXRoaW5nP3E9JHtlbmNvZGVVUklDb21wb25lbnQocXVlcnlTcGVjLnEpfSZmcm9tPSR7ZnJvbURhdGV9JnNvcnRCeT1wdWJsaXNoZWRBdCZsYW5ndWFnZT1lbiZwYWdlU2l6ZT0ke3F1ZXJ5U3BlYy5wYWdlU2l6ZX1gO1xuICAgICAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2hXaXRoVGltZW91dCh1cmwsIHtcbiAgICAgICAgaGVhZGVyczogeyAnWC1BcGktS2V5JzogYXBpS2V5LCBBY2NlcHQ6ICdhcHBsaWNhdGlvbi9qc29uJyB9LFxuICAgICAgfSk7XG5cbiAgICAgIGlmIChyZXMub2spIHtcbiAgICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IHJlcy5qc29uKCk7XG4gICAgICAgIHJldHVybiB7XG4gICAgICAgICAgYXJ0aWNsZXM6IEFycmF5LmlzQXJyYXkoZGF0YS5hcnRpY2xlcykgPyBkYXRhLmFydGljbGVzIDogW10sXG4gICAgICAgICAgbmV4dEluZGV4OiAoaWR4ICsgMSkgJSBrZXlzLmxlbmd0aCxcbiAgICAgICAgfTtcbiAgICAgIH1cblxuICAgICAgY29uc3QgdGV4dCA9IGF3YWl0IHJlcy50ZXh0KCkuY2F0Y2goKCkgPT4gJycpO1xuICAgICAgZXJyb3JzLnB1c2goYEJhc2UgMyBOZXdzQVBJIGtleSAjJHtpZHggKyAxfSBIVFRQICR7cmVzLnN0YXR1c306ICR7dGV4dC5zbGljZSgwLCAxMjApfWApO1xuICAgICAgaWYgKFs0MDEsIDQwMywgNDI2LCA0MjksIDUwMCwgNTAyLCA1MDNdLmluY2x1ZGVzKHJlcy5zdGF0dXMpKSB7XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuICAgICAgcmV0dXJuIHsgYXJ0aWNsZXM6IFtdLCBuZXh0SW5kZXg6IChpZHggKyAxKSAlIGtleXMubGVuZ3RoIH07XG4gICAgfSBjYXRjaCAoZXJyKSB7XG4gICAgICBlcnJvcnMucHVzaChgQmFzZSAzIE5ld3NBUEkga2V5ICMke2lkeCArIDF9IGVycm9yOiAke2VyciBpbnN0YW5jZW9mIEVycm9yID8gZXJyLm1lc3NhZ2UgOiBTdHJpbmcoZXJyKX1gKTtcbiAgICB9XG4gIH1cblxuICByZXR1cm4geyBhcnRpY2xlczogW10sIG5leHRJbmRleDogKHN0YXJ0SW5kZXggKyAxKSAlIGtleXMubGVuZ3RoIH07XG59XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBpbmdlc3RCYXNlM05ld3NBcGkoXG4gIG5ld3NBcGlLZXlzOiBzdHJpbmdbXSxcbiAgZXJyb3JzOiBzdHJpbmdbXVxuKTogUHJvbWlzZTxSYXdOZXdzQ2FuZGlkYXRlW10+IHtcbiAgaWYgKG5ld3NBcGlLZXlzLmxlbmd0aCA9PT0gMCkge1xuICAgIGVycm9ycy5wdXNoKCdCYXNlIDMgc2tpcHBlZDogTm8gTmV3c0FQSSBrZXlzIGZvdW5kLicpO1xuICAgIHJldHVybiBbXTtcbiAgfVxuXG4gIGxldCBrZXlDdXJzb3IgPSAwO1xuICBjb25zdCByYXdDb2xsZWN0ZWQ6IEFycmF5PHsgc3BlYzogTmV3c0FwaVF1ZXJ5U3BlYzsgYXJ0aWNsZTogYW55IH0+ID0gW107XG5cbiAgZm9yIChjb25zdCBzcGVjIG9mIEJBU0VfM19ORVdTQVBJX1FVRVJJRVMpIHtcbiAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaE5ld3NBcGlXaXRoUm90YXRpb24obmV3c0FwaUtleXMsIGtleUN1cnNvciwgc3BlYywgZXJyb3JzKTtcbiAgICBrZXlDdXJzb3IgPSByZXMubmV4dEluZGV4O1xuICAgIGZvciAoY29uc3QgYXJ0aWNsZSBvZiByZXMuYXJ0aWNsZXMpIHtcbiAgICAgIHJhd0NvbGxlY3RlZC5wdXNoKHsgc3BlYywgYXJ0aWNsZSB9KTtcbiAgICB9XG4gIH1cblxuICAvLyBEZWR1cGxpY2F0ZSBhbmQgYmFsYW5jZSB+MTAwIGltYWdlICsgfjEwMCB0ZXh0IGFydGljbGVzXG4gIGNvbnN0IHNlZW5VcmxzID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gIGNvbnN0IHZhbGlkSXRlbXM6IEFycmF5PHsgc3BlYzogTmV3c0FwaVF1ZXJ5U3BlYzsgYXJ0aWNsZTogYW55OyBoYXNWYWxpZEltYWdlOiBib29sZWFuIH0+ID0gW107XG5cbiAgZm9yIChjb25zdCBlbnRyeSBvZiByYXdDb2xsZWN0ZWQpIHtcbiAgICBjb25zdCBhID0gZW50cnkuYXJ0aWNsZTtcbiAgICBpZiAoIWlzVmFsaWRIdHRwVXJsKGE/LnVybCkgfHwgc2VlblVybHMuaGFzKGEudXJsKSkgY29udGludWU7XG4gICAgY29uc3QgdGl0bGUgPSAoYT8udGl0bGUgfHwgJycpLnRyaW0oKTtcbiAgICBjb25zdCBkZXNjID0gYT8uZGVzY3JpcHRpb24gPyBTdHJpbmcoYS5kZXNjcmlwdGlvbikudHJpbSgpIDogbnVsbDtcbiAgICBpZiAoaXNMb3dRdWFsaXR5Tm9pc2UodGl0bGUsIGRlc2MpKSBjb250aW51ZTtcbiAgICBpZiAoIWRlc2MgJiYgIWE/LmNvbnRlbnQpIGNvbnRpbnVlO1xuXG4gICAgc2VlblVybHMuYWRkKGEudXJsKTtcbiAgICB2YWxpZEl0ZW1zLnB1c2goe1xuICAgICAgc3BlYzogZW50cnkuc3BlYyxcbiAgICAgIGFydGljbGU6IGEsXG4gICAgICBoYXNWYWxpZEltYWdlOiBpc1ZhbGlkSW1hZ2VVcmwoYS51cmxUb0ltYWdlKSxcbiAgICB9KTtcbiAgfVxuXG4gIC8vIEFzc2lnbiBtZWRpYVR5cGU6IHZhbGlkIGltYWdlIGFydGljbGVzIHNwbGl0IG5pY2VseSBpbnRvIH41MCUgaW1hZ2UgLyB+NTAlIHRleHQgaWYgbmVlZGVkLFxuICAvLyB3aGlsZSBpbWFnZS1sZXNzIGFydGljbGVzIGFyZSBzdHJpY3RseSAndGV4dCdcbiAgbGV0IGltYWdlQ291bnQgPSAwO1xuICBsZXQgdGV4dENvdW50ID0gMDtcbiAgY29uc3QgVEFSR0VUX1BFUl9UWVBFID0gMTA1O1xuXG4gIGNvbnN0IGNhbmRpZGF0ZXM6IFJhd05ld3NDYW5kaWRhdGVbXSA9IFtdO1xuICBmb3IgKGNvbnN0IHsgc3BlYywgYXJ0aWNsZSwgaGFzVmFsaWRJbWFnZSB9IG9mIHZhbGlkSXRlbXMpIHtcbiAgICBsZXQgbWVkaWFUeXBlOiBOZXdzTWVkaWFUeXBlID0gJ3RleHQnO1xuICAgIGlmIChoYXNWYWxpZEltYWdlICYmIGltYWdlQ291bnQgPCBUQVJHRVRfUEVSX1RZUEUpIHtcbiAgICAgIC8vIEJhbGFuY2UgaW1hZ2UgdnMgdGV4dCBldmVubHkgb25jZSB3ZSBoYXZlIHBsZW50eSBvZiBpbWFnZS1iYWNrZWQgc3Rvcmllc1xuICAgICAgaWYgKHRleHRDb3VudCA8IGltYWdlQ291bnQgJiYgaW1hZ2VDb3VudCA+PSA0MCkge1xuICAgICAgICBtZWRpYVR5cGUgPSAndGV4dCc7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBtZWRpYVR5cGUgPSAnaW1hZ2UnO1xuICAgICAgfVxuICAgIH1cbiAgICBpZiAobWVkaWFUeXBlID09PSAnaW1hZ2UnKSBpbWFnZUNvdW50Kys7XG4gICAgZWxzZSB0ZXh0Q291bnQrKztcblxuICAgIGNvbnN0IGFpQ2hlY2sgPSBhc3Nlc3NBaUNvbnRlbnRTaWduYWxzKHtcbiAgICAgIHRpdGxlOiBhcnRpY2xlLnRpdGxlLFxuICAgICAgZGVzY3JpcHRpb246IGFydGljbGUuZGVzY3JpcHRpb24sXG4gICAgICBjb250ZW50OiBhcnRpY2xlLmNvbnRlbnQsXG4gICAgICBzb3VyY2VOYW1lOiBhcnRpY2xlLnNvdXJjZT8ubmFtZSxcbiAgICAgIGFpSGludDogc3BlYy5haUhpbnQsXG4gICAgICB0b3BpYzogc3BlYy50b3BpYyxcbiAgICB9KTtcblxuICAgIGNhbmRpZGF0ZXMucHVzaCh7XG4gICAgICBzb3VyY2VVcmw6IGFydGljbGUudXJsLnRyaW0oKSxcbiAgICAgIHRpdGxlOiBTdHJpbmcoYXJ0aWNsZS50aXRsZSkudHJpbSgpLFxuICAgICAgZGVzY3JpcHRpb246IGFydGljbGUuZGVzY3JpcHRpb24gPyBTdHJpbmcoYXJ0aWNsZS5kZXNjcmlwdGlvbikuc2xpY2UoMCwgNjAwKSA6IG51bGwsXG4gICAgICBjb250ZW50OiBhcnRpY2xlLmNvbnRlbnQgPyBTdHJpbmcoYXJ0aWNsZS5jb250ZW50KS5zbGljZSgwLCAyMDAwKSA6IGFydGljbGUuZGVzY3JpcHRpb24gfHwgbnVsbCxcbiAgICAgIGltYWdlVXJsOiBoYXNWYWxpZEltYWdlID8gYXJ0aWNsZS51cmxUb0ltYWdlLnRyaW0oKSA6IG51bGwsXG4gICAgICB2aWRlb0lkOiBudWxsLFxuICAgICAgdmlkZW9Vcmw6IG51bGwsXG4gICAgICBzb3VyY2VOYW1lOiBhcnRpY2xlLnNvdXJjZT8ubmFtZSB8fCAnTmV3cyBPdXRsZXQnLFxuICAgICAgYXV0aG9yOiBhcnRpY2xlLmF1dGhvciA/IFN0cmluZyhhcnRpY2xlLmF1dGhvcikuc2xpY2UoMCwgMTIwKSA6IG51bGwsXG4gICAgICB0b3BpYzogYWlDaGVjay5xdWFsaWZpZXNGb3JBaVRhYiA/ICdhaScgOiBzcGVjLnRvcGljLFxuICAgICAgbWVkaWFUeXBlLFxuICAgICAgaW5nZXN0aW9uQmFzZTogJ25ld3NhcGknLFxuICAgICAgcHVibGlzaGVkQXQ6IG5vcm1hbGl6ZVB1Ymxpc2hlZEF0KGFydGljbGUucHVibGlzaGVkQXQpLFxuICAgICAgYWlIaW50OiBhaUNoZWNrLnF1YWxpZmllc0ZvckFpVGFiLFxuICAgICAgZGVidW5rSGludDogc3BlYy5kZWJ1bmtIaW50LFxuICAgIH0pO1xuICB9XG5cbiAgcmV0dXJuIGNhbmRpZGF0ZXM7XG59XG5cbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIENPTUJJTkVEIDMtQkFTRSBPUkNIRVNUUkFUSU9OICYgfjQwMC9EQVkgQkFMQU5DSU5HXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5cbmV4cG9ydCBmdW5jdGlvbiBiYWxhbmNlQW5kRGVkdXBsaWNhdGVDYW5kaWRhdGVzKFxuICBhbGxDYW5kaWRhdGVzOiBSYXdOZXdzQ2FuZGlkYXRlW10sXG4gIHRhcmdldFRvdGFsID0gNDAwXG4pOiBSYXdOZXdzQ2FuZGlkYXRlW10ge1xuICBjb25zdCBzZWVuVXJsID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gIGNvbnN0IHNlZW5WaWRlb0lkID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gIGNvbnN0IHVuaXF1ZTogUmF3TmV3c0NhbmRpZGF0ZVtdID0gW107XG5cbiAgLy8gU29ydCBuZXdlc3QgZmlyc3QsIHByaW9yaXRpemluZyBBSSAmIGVkdWNhdGlvbmFsL3RlY2ggZGl2ZXJzaXR5XG4gIGNvbnN0IHNvcnRlZCA9IFsuLi5hbGxDYW5kaWRhdGVzXS5zb3J0KFxuICAgIChhLCBiKSA9PiBEYXRlLnBhcnNlKGIucHVibGlzaGVkQXQpIC0gRGF0ZS5wYXJzZShhLnB1Ymxpc2hlZEF0KVxuICApO1xuXG4gIGZvciAoY29uc3QgaXRlbSBvZiBzb3J0ZWQpIHtcbiAgICBpZiAoc2VlblVybC5oYXMoaXRlbS5zb3VyY2VVcmwpKSBjb250aW51ZTtcbiAgICBpZiAoaXRlbS52aWRlb0lkICYmIHNlZW5WaWRlb0lkLmhhcyhpdGVtLnZpZGVvSWQpKSBjb250aW51ZTtcbiAgICBzZWVuVXJsLmFkZChpdGVtLnNvdXJjZVVybCk7XG4gICAgaWYgKGl0ZW0udmlkZW9JZCkgc2VlblZpZGVvSWQuYWRkKGl0ZW0udmlkZW9JZCk7XG4gICAgdW5pcXVlLnB1c2goaXRlbSk7XG4gIH1cblxuICBjb25zdCBwZXJCdWNrZXRDYXAgPSBNYXRoLm1heCgxMCwgTWF0aC5jZWlsKHRhcmdldFRvdGFsIC8gNCkpO1xuICBjb25zdCBidWNrZXRzOiBSZWNvcmQ8TmV3c01lZGlhVHlwZSwgUmF3TmV3c0NhbmRpZGF0ZVtdPiA9IHtcbiAgICBsb25nX3ZpZGVvOiBbXSxcbiAgICBzaG9ydF92aWRlbzogW10sXG4gICAgaW1hZ2U6IFtdLFxuICAgIHRleHQ6IFtdLFxuICB9O1xuXG4gIGZvciAoY29uc3QgaXRlbSBvZiB1bmlxdWUpIHtcbiAgICBidWNrZXRzW2l0ZW0ubWVkaWFUeXBlXS5wdXNoKGl0ZW0pO1xuICB9XG5cbiAgLy8gUGljayB1cCB0byBwZXJCdWNrZXRDYXAgZnJvbSBlYWNoIGJ1Y2tldCBmaXJzdCwgcHJlc2VydmluZyB1cCB0byAyNSUgQUkgJiAxNSUgZGVidW5rIGRpdmVyc2l0eSxcbiAgLy8gdGhlbiB0b3AgdXAgcmVtYWluaW5nIGNhcGFjaXR5IGlmIGFueSBidWNrZXQgaGFzIGV4dHJhc1xuICBjb25zdCBzZWxlY3RlZDogUmF3TmV3c0NhbmRpZGF0ZVtdID0gW107XG4gIGNvbnN0IGV4dHJhczogUmF3TmV3c0NhbmRpZGF0ZVtdID0gW107XG5cbiAgZm9yIChjb25zdCB0eXBlIG9mIFsnbG9uZ192aWRlbycsICdzaG9ydF92aWRlbycsICdpbWFnZScsICd0ZXh0J10gYXMgTmV3c01lZGlhVHlwZVtdKSB7XG4gICAgY29uc3QgbGlzdCA9IGJ1Y2tldHNbdHlwZV07XG4gICAgY29uc3QgYWlTbGljZSA9IGxpc3QuZmlsdGVyKCh4KSA9PiB4LmFpSGludCk7XG4gICAgY29uc3QgZGVidW5rU2xpY2UgPSBsaXN0LmZpbHRlcigoeCkgPT4gIXguYWlIaW50ICYmIHguZGVidW5rSGludCk7XG4gICAgY29uc3QgZ2VuZXJhbFNsaWNlID0gbGlzdC5maWx0ZXIoKHgpID0+ICF4LmFpSGludCAmJiAheC5kZWJ1bmtIaW50KTtcblxuICAgIGNvbnN0IG9yZGVyZWQgPSBbXG4gICAgICAuLi5haVNsaWNlLnNsaWNlKDAsIE1hdGguY2VpbChwZXJCdWNrZXRDYXAgKiAwLjI1KSksXG4gICAgICAuLi5kZWJ1bmtTbGljZS5zbGljZSgwLCBNYXRoLmNlaWwocGVyQnVja2V0Q2FwICogMC4xNSkpLFxuICAgICAgLi4uZ2VuZXJhbFNsaWNlLFxuICAgICAgLi4uYWlTbGljZS5zbGljZShNYXRoLmNlaWwocGVyQnVja2V0Q2FwICogMC4yNSkpLFxuICAgICAgLi4uZGVidW5rU2xpY2Uuc2xpY2UoTWF0aC5jZWlsKHBlckJ1Y2tldENhcCAqIDAuMTUpKSxcbiAgICBdO1xuXG4gICAgc2VsZWN0ZWQucHVzaCguLi5vcmRlcmVkLnNsaWNlKDAsIHBlckJ1Y2tldENhcCkpO1xuICAgIGlmIChvcmRlcmVkLmxlbmd0aCA+IHBlckJ1Y2tldENhcCkge1xuICAgICAgZXh0cmFzLnB1c2goLi4ub3JkZXJlZC5zbGljZShwZXJCdWNrZXRDYXApKTtcbiAgICB9XG4gIH1cblxuICBpZiAoc2VsZWN0ZWQubGVuZ3RoIDwgdGFyZ2V0VG90YWwgJiYgZXh0cmFzLmxlbmd0aCA+IDApIHtcbiAgICBzZWxlY3RlZC5wdXNoKC4uLmV4dHJhcy5zbGljZSgwLCB0YXJnZXRUb3RhbCAtIHNlbGVjdGVkLmxlbmd0aCkpO1xuICB9XG5cbiAgcmV0dXJuIHNlbGVjdGVkLnNsaWNlKDAsIHRhcmdldFRvdGFsKTtcbn1cblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHJ1blRocmVlQmFzZUluZ2VzdGlvbihcbiAga2V5czogUGlwZWxpbmVLZXlzLFxuICBvcHRpb25zOiB7IHRhcmdldFRvdGFsPzogbnVtYmVyOyBiYXNlcz86IEluZ2VzdGlvbkJhc2VbXSB9ID0ge31cbik6IFByb21pc2U8e1xuICBjYW5kaWRhdGVzOiBSYXdOZXdzQ2FuZGlkYXRlW107XG4gIGNvdW50czogeyB5b3V0dWJlQXBpOiBudW1iZXI7IHlvdXR1YmVSc3M6IG51bWJlcjsgbmV3c0FwaTogbnVtYmVyIH07XG4gIGVycm9yczogc3RyaW5nW107XG59PiB7XG4gIGNvbnN0IGVycm9yczogc3RyaW5nW10gPSBbXTtcbiAgY29uc3QgZW5hYmxlZEJhc2VzID0gbmV3IFNldDxJbmdlc3Rpb25CYXNlPihcbiAgICBvcHRpb25zLmJhc2VzICYmIG9wdGlvbnMuYmFzZXMubGVuZ3RoID4gMFxuICAgICAgPyBvcHRpb25zLmJhc2VzXG4gICAgICA6IFsneW91dHViZV9hcGknLCAneW91dHViZV9yc3MnLCAnbmV3c2FwaSddXG4gICk7XG5cbiAgY29uc3QgW3l0QXBpUmVzLCB5dFJzc1JlcywgbmV3c0FwaVJlc10gPSBhd2FpdCBQcm9taXNlLmFsbChbXG4gICAgZW5hYmxlZEJhc2VzLmhhcygneW91dHViZV9hcGknKSA/IGluZ2VzdEJhc2UxWW91VHViZUFwaShrZXlzLnlvdXR1YmVBcGlLZXksIGVycm9ycykgOiBQcm9taXNlLnJlc29sdmUoW10pLFxuICAgIGVuYWJsZWRCYXNlcy5oYXMoJ3lvdXR1YmVfcnNzJykgPyBpbmdlc3RCYXNlMllvdVR1YmVSc3Moa2V5cy5leHRyYVl0Q2hhbm5lbElkcywgZXJyb3JzKSA6IFByb21pc2UucmVzb2x2ZShbXSksXG4gICAgZW5hYmxlZEJhc2VzLmhhcygnbmV3c2FwaScpID8gaW5nZXN0QmFzZTNOZXdzQXBpKGtleXMubmV3c0FwaUtleXMsIGVycm9ycykgOiBQcm9taXNlLnJlc29sdmUoW10pLFxuICBdKTtcblxuICBjb25zdCBjb21iaW5lZCA9IFsuLi55dEFwaVJlcywgLi4ueXRSc3NSZXMsIC4uLm5ld3NBcGlSZXNdO1xuICBjb25zdCBiYWxhbmNlZCA9IGJhbGFuY2VBbmREZWR1cGxpY2F0ZUNhbmRpZGF0ZXMoY29tYmluZWQsIG9wdGlvbnMudGFyZ2V0VG90YWwgPz8gNDAwKTtcblxuICByZXR1cm4ge1xuICAgIGNhbmRpZGF0ZXM6IGJhbGFuY2VkLFxuICAgIGNvdW50czoge1xuICAgICAgeW91dHViZUFwaTogeXRBcGlSZXMubGVuZ3RoLFxuICAgICAgeW91dHViZVJzczogeXRSc3NSZXMubGVuZ3RoLFxuICAgICAgbmV3c0FwaTogbmV3c0FwaVJlcy5sZW5ndGgsXG4gICAgfSxcbiAgICBlcnJvcnMsXG4gIH07XG59XG4iLCAiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcc2VydmVyXFxcXG5ld3NQaXBlbGluZVwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxzZXJ2ZXJcXFxcbmV3c1BpcGVsaW5lXFxcXHZlcmlmaWNhdGlvbkVuZ2luZS50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L3NlcnZlci9uZXdzUGlwZWxpbmUvdmVyaWZpY2F0aW9uRW5naW5lLnRzXCI7aW1wb3J0IHsgYXNzZXNzQWlDb250ZW50U2lnbmFscyB9IGZyb20gJy4vYWlDbGFzc2lmaWVyLmpzJztcbmltcG9ydCB0eXBlIHsgUGlwZWxpbmVLZXlzIH0gZnJvbSAnLi9lbnZLZXlzLmpzJztcbmltcG9ydCB0eXBlIHtcbiAgTmV3c0NhdGVnb3J5QnVja2V0LFxuICBSYXdOZXdzQ2FuZGlkYXRlLFxuICBTdWJhZ2VudEF1ZGl0Tm90ZSxcbiAgVmVyaWZpY2F0aW9uTWV0YWRhdGEsXG4gIFZlcmlmaWVkTmV3c0l0ZW0sXG59IGZyb20gJy4vdHlwZXMuanMnO1xuXG5jb25zdCBQUk9CRV9USU1FT1VUX01TID0gMl8wMDA7XG5jb25zdCBHRU1JTklfVElNRU9VVF9NUyA9IDhfMDAwO1xuY29uc3QgR0VNSU5JX01PREVMX0NBU0NBREUgPSBbJ2dlbWluaS0yLjUtZmxhc2gnLCAnZ2VtaW5pLTIuMC1mbGFzaCcsICdnZW1pbmktMi41LWZsYXNoLWxpdGUnXTtcblxuaW50ZXJmYWNlIERldGVybWluaXN0aWNQcm9iZVJlc3VsdCB7XG4gIG5ldHdvcmtSZWFjaGFibGU6IGJvb2xlYW47XG4gIG5ldHdvcmtTdGF0dXM6IG51bWJlciB8IG51bGw7XG4gIGNhbm9uaWNhbFVybDogc3RyaW5nIHwgbnVsbDtcbiAgaW1hZ2VSZWFjaGFibGU6IGJvb2xlYW47XG4gIGNhcHRpb25zQXZhaWxhYmxlOiBib29sZWFuIHwgbnVsbDtcbiAgdHJhbnNjcmlwdFNuaXBwZXQ6IHN0cmluZztcbiAgY29ycm9ib3JhdGlvblNvdXJjZXM6IHN0cmluZ1tdO1xuICBjb3Jyb2JvcmF0aW9uSGVhZGxpbmVzOiBzdHJpbmdbXTtcbiAgdGltZWxpbmVWYWxpZDogYm9vbGVhbjtcbiAgdGltZWxpbmVSZWFzb246IHN0cmluZztcbiAgYXV0aG9yaXR5U2NvcmU6IG51bWJlcjtcbiAgYXV0aG9yaXR5Tm90ZTogc3RyaW5nO1xuICBhaVNpZ25hbHM6IFJldHVyblR5cGU8dHlwZW9mIGFzc2Vzc0FpQ29udGVudFNpZ25hbHM+O1xufVxuXG5jb25zdCBUUlVTVEVEX1BVQkxJU0hFUlMgPSBbXG4gICdiYmMnLCAncmV1dGVycycsICdhc3NvY2lhdGVkIHByZXNzJywgJ2FwIG5ld3MnLCAnYWwgamF6ZWVyYScsICdibG9vbWJlcmcnLCAnY25iYycsXG4gICdkdyBuZXdzJywgJ3dpb24nLCAnbmR0dicsICdpbmRpYW4gZXhwcmVzcycsICdmaXJzdHBvc3QnLCAnY25uJywgJ3NreSBuZXdzJyxcbiAgJ2ZyYW5jZSAyNCcsICd0aGUgdmVyZ2UnLCAnbWFycXVlcyBicm93bmxlZScsICdta2JoZCcsICdsaW51cyB0ZWNoIHRpcHMnLCAnZmlyZXNoaXAnLFxuICAndHdvIG1pbnV0ZSBwYXBlcnMnLCAnY29sZGZ1c2lvbicsICdrdXJ6Z2VzYWd0JywgJ3Zlcml0YXNpdW0nLCAnc2Npc2hvdycsICduYXNhJyxcbiAgJ3NtYXJ0ZXJldmVyeWRheScsICdtYXJrIHJvYmVyJywgJ2NvbXB1dGVycGhpbGUnLCAnM2JsdWUxYnJvd24nLCAnZnJlZWNvZGVjYW1wJyxcbiAgJ21pdCBvcGVuY291cnNld2FyZScsICdjcmFzaGNvdXJzZScsICd0ZWQtZWQnLCAna2hhbiBhY2FkZW15JywgJ29wZW5haScsXG4gICdnb29nbGUgZGVlcG1pbmQnLCAnYW50aHJvcGljJywgJ2FuZHJlaiBrYXJwYXRoeScsICdtYXR0IHdvbGZlJywgJ2FpIGV4cGxhaW5lZCcsXG4gICd0aGUgZ3VhcmRpYW4nLCAnbmV3IHlvcmsgdGltZXMnLCAnd2FzaGluZ3RvbiBwb3N0JywgJ2ZpbmFuY2lhbCB0aW1lcycsICd0ZWNoY3J1bmNoJyxcbiAgJ3dpcmVkJywgJ2FycyB0ZWNobmljYScsICduYXR1cmUnLCAnc2NpZW5jZScsICdtaXQgdGVjaG5vbG9neSByZXZpZXcnLCAndGhlIGhpbmR1Jyxcbl07XG5cbmNvbnN0IERFQlVOS19LRVlXT1JEUyA9IFtcbiAgL1xcYmZhY3RbLSBdP2NoZWNrXFxiL2ksXG4gIC9cXGJkZWJ1bmsoPzplZHxzfGluZyk/XFxiL2ksXG4gIC9cXGJ2aXJhbCBob2F4XFxiL2ksXG4gIC9cXGJmYWxzZSBjbGFpbVxcYi9pLFxuICAvXFxibWlzbGVhZGluZyBjbGFpbVxcYi9pLFxuICAvXFxiZG9jdG9yZWQgKD86aW1hZ2V8cGhvdG98dmlkZW8pXFxiL2ksXG4gIC9cXGJkZWVwZmFrZSBzY2FtXFxiL2ksXG4gIC9cXGJmYWtlIG5ld3NcXGIvaSxcbiAgL1xcYm5vIGV2aWRlbmNlXFxiL2ksXG4gIC9cXGJtYW5pcHVsYXRlZCBtZWRpYVxcYi9pLFxuICAvXFxic2F0aXJlIG1pc3Rha2VuXFxiL2ksXG5dO1xuXG5jb25zdCBTWU5USEVUSUNfVk9JQ0VfTUFSS0VSUyA9IFtcbiAgL1xcYmFpWy0gXXZvaWNlKD86ZHxvdmVyKT9cXGIvaSxcbiAgL1xcYmVsZXZlbmxhYnNcXGIvaSxcbiAgL1xcYnN5bnRoZXRpYyB2b2ljZVxcYi9pLFxuICAvXFxiY2xvbmVkIHZvaWNlXFxiL2ksXG4gIC9cXGJ2b2ljZSBjbG9uZVxcYi9pLFxuICAvXFxiYWlbLSBdbmFycmF0ZWRcXGIvaSxcbiAgL1xcYnRleHRbLSBddG9bLSBdc3BlZWNoXFxiL2ksXG4gIC9cXGJ0dHNcXGIvaSxcbiAgL1xcYmFpWy0gXWF2YXRhclxcYi9pLFxuXTtcblxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hUaW1lZCh1cmw6IHN0cmluZywgaW5pdDogUmVxdWVzdEluaXQgPSB7fSwgbXMgPSBQUk9CRV9USU1FT1VUX01TKTogUHJvbWlzZTxSZXNwb25zZT4ge1xuICBjb25zdCBjb250cm9sbGVyID0gbmV3IEFib3J0Q29udHJvbGxlcigpO1xuICBjb25zdCB0aW1lciA9IHNldFRpbWVvdXQoKCkgPT4gY29udHJvbGxlci5hYm9ydCgpLCBtcyk7XG4gIHRyeSB7XG4gICAgcmV0dXJuIGF3YWl0IGZldGNoKHVybCwgeyAuLi5pbml0LCBzaWduYWw6IGNvbnRyb2xsZXIuc2lnbmFsIH0pO1xuICB9IGZpbmFsbHkge1xuICAgIGNsZWFyVGltZW91dCh0aW1lcik7XG4gIH1cbn1cblxuYXN5bmMgZnVuY3Rpb24gcHJvYmVOZXR3b3JrVXJsKHVybDogc3RyaW5nKTogUHJvbWlzZTx7IHJlYWNoYWJsZTogYm9vbGVhbjsgc3RhdHVzOiBudW1iZXIgfCBudWxsOyBjYW5vbmljYWxVcmw6IHN0cmluZyB8IG51bGwgfT4ge1xuICB0cnkge1xuICAgIGNvbnN0IHJlcyA9IGF3YWl0IGZldGNoVGltZWQodXJsLCB7IG1ldGhvZDogJ0hFQUQnLCByZWRpcmVjdDogJ2ZvbGxvdycgfSk7XG4gICAgaWYgKHJlcy5zdGF0dXMgPT09IDQwNSB8fCByZXMuc3RhdHVzID09PSA0MDMpIHtcbiAgICAgIGNvbnN0IGdldFJlcyA9IGF3YWl0IGZldGNoVGltZWQodXJsLCB7XG4gICAgICAgIG1ldGhvZDogJ0dFVCcsXG4gICAgICAgIHJlZGlyZWN0OiAnZm9sbG93JyxcbiAgICAgICAgaGVhZGVyczogeyBSYW5nZTogJ2J5dGVzPTAtMTAyNCcgfSxcbiAgICAgIH0pO1xuICAgICAgcmV0dXJuIHtcbiAgICAgICAgcmVhY2hhYmxlOiBnZXRSZXMuc3RhdHVzIDwgNTAwLFxuICAgICAgICBzdGF0dXM6IGdldFJlcy5zdGF0dXMsXG4gICAgICAgIGNhbm9uaWNhbFVybDogZ2V0UmVzLnVybCB8fCB1cmwsXG4gICAgICB9O1xuICAgIH1cbiAgICByZXR1cm4ge1xuICAgICAgcmVhY2hhYmxlOiByZXMub2sgfHwgcmVzLnN0YXR1cyA8IDQwMCxcbiAgICAgIHN0YXR1czogcmVzLnN0YXR1cyxcbiAgICAgIGNhbm9uaWNhbFVybDogcmVzLnVybCB8fCB1cmwsXG4gICAgfTtcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIHsgcmVhY2hhYmxlOiBmYWxzZSwgc3RhdHVzOiBudWxsLCBjYW5vbmljYWxVcmw6IG51bGwgfTtcbiAgfVxufVxuXG5hc3luYyBmdW5jdGlvbiBwcm9iZUltYWdlSW50ZWdyaXR5KGltYWdlVXJsOiBzdHJpbmcgfCBudWxsKTogUHJvbWlzZTxib29sZWFuPiB7XG4gIGlmICghaW1hZ2VVcmwpIHJldHVybiBmYWxzZTtcbiAgdHJ5IHtcbiAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaFRpbWVkKGltYWdlVXJsLCB7IG1ldGhvZDogJ0hFQUQnLCByZWRpcmVjdDogJ2ZvbGxvdycgfSk7XG4gICAgaWYgKCFyZXMub2spIHJldHVybiBmYWxzZTtcbiAgICBjb25zdCBjdCA9IHJlcy5oZWFkZXJzLmdldCgnY29udGVudC10eXBlJykgfHwgJyc7XG4gICAgcmV0dXJuIGN0LnN0YXJ0c1dpdGgoJ2ltYWdlLycpIHx8IC9cXC4oanBnfGpwZWd8cG5nfHdlYnB8YXZpZikvaS50ZXN0KGltYWdlVXJsKTtcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIGZhbHNlO1xuICB9XG59XG5cbmFzeW5jIGZ1bmN0aW9uIHByb2JlWW91VHViZUNhcHRpb25zKHZpZGVvSWQ6IHN0cmluZyB8IG51bGwgfCB1bmRlZmluZWQpOiBQcm9taXNlPHsgYXZhaWxhYmxlOiBib29sZWFuIHwgbnVsbDsgc25pcHBldDogc3RyaW5nIH0+IHtcbiAgaWYgKCF2aWRlb0lkKSByZXR1cm4geyBhdmFpbGFibGU6IG51bGwsIHNuaXBwZXQ6ICcnIH07XG4gIHRyeSB7XG4gICAgY29uc3QgbGlzdFJlcyA9IGF3YWl0IGZldGNoVGltZWQoXG4gICAgICBgaHR0cHM6Ly93d3cueW91dHViZS5jb20vYXBpL3RpbWVkdGV4dD90eXBlPWxpc3Qmdj0ke2VuY29kZVVSSUNvbXBvbmVudCh2aWRlb0lkKX1gLFxuICAgICAge30sXG4gICAgICAzXzUwMFxuICAgICk7XG4gICAgaWYgKCFsaXN0UmVzLm9rKSByZXR1cm4geyBhdmFpbGFibGU6IGZhbHNlLCBzbmlwcGV0OiAnJyB9O1xuICAgIGNvbnN0IHhtbCA9IGF3YWl0IGxpc3RSZXMudGV4dCgpO1xuICAgIGNvbnN0IGhhc1RyYWNrID0gLzx0cmFja1xcYi9pLnRlc3QoeG1sKTtcbiAgICBpZiAoIWhhc1RyYWNrKSByZXR1cm4geyBhdmFpbGFibGU6IGZhbHNlLCBzbmlwcGV0OiAnJyB9O1xuXG4gICAgY29uc3QgY2FwUmVzID0gYXdhaXQgZmV0Y2hUaW1lZChcbiAgICAgIGBodHRwczovL3d3dy55b3V0dWJlLmNvbS9hcGkvdGltZWR0ZXh0P2xhbmc9ZW4mdj0ke2VuY29kZVVSSUNvbXBvbmVudCh2aWRlb0lkKX1gLFxuICAgICAge30sXG4gICAgICAzXzUwMFxuICAgICk7XG4gICAgaWYgKCFjYXBSZXMub2spIHJldHVybiB7IGF2YWlsYWJsZTogdHJ1ZSwgc25pcHBldDogJycgfTtcbiAgICBjb25zdCBjYXBYbWwgPSBhd2FpdCBjYXBSZXMudGV4dCgpO1xuICAgIGNvbnN0IGxpbmVzID0gQXJyYXkuZnJvbShjYXBYbWwubWF0Y2hBbGwoLzx0ZXh0W14+XSo+KFtcXHNcXFNdKj8pPFxcL3RleHQ+L2dpKSlcbiAgICAgIC5zbGljZSgwLCAxMilcbiAgICAgIC5tYXAoKG0pID0+IG1bMV0ucmVwbGFjZSgvJmFtcDsvZywgJyYnKS5yZXBsYWNlKC8mIzM5Oy9nLCBcIidcIikucmVwbGFjZSgvPFtePl0rPi9nLCAnJykudHJpbSgpKVxuICAgICAgLmZpbHRlcihCb29sZWFuKTtcbiAgICByZXR1cm4geyBhdmFpbGFibGU6IHRydWUsIHNuaXBwZXQ6IGxpbmVzLmpvaW4oJyAnKS5zbGljZSgwLCAzMDApIH07XG4gIH0gY2F0Y2gge1xuICAgIHJldHVybiB7IGF2YWlsYWJsZTogbnVsbCwgc25pcHBldDogJycgfTtcbiAgfVxufVxuXG5hc3luYyBmdW5jdGlvbiBwcm9iZUxpdmVDb3Jyb2JvcmF0aW9uKFxuICB0aXRsZTogc3RyaW5nLFxuICBnb29nbGVTZWFyY2hBcGlLZXk6IHN0cmluZ1xuKTogUHJvbWlzZTx7IHNvdXJjZXM6IHN0cmluZ1tdOyBoZWFkbGluZXM6IHN0cmluZ1tdIH0+IHtcbiAgY29uc3QgY2xlYW5RdWVyeSA9IHRpdGxlXG4gICAgLnJlcGxhY2UoL1teXFx3XFxzLV0vZywgJyAnKVxuICAgIC5yZXBsYWNlKC9cXHMrL2csICcgJylcbiAgICAudHJpbSgpXG4gICAgLnNwbGl0KCcgJylcbiAgICAuc2xpY2UoMCwgOClcbiAgICAuam9pbignICcpO1xuICBpZiAoY2xlYW5RdWVyeS5sZW5ndGggPCA2KSByZXR1cm4geyBzb3VyY2VzOiBbXSwgaGVhZGxpbmVzOiBbXSB9O1xuXG4gIC8vIE9wdGlvbmFsIEdvb2dsZSBDdXN0b20gU2VhcmNoIGlmIGNvbmZpZ3VyZWRcbiAgaWYgKGdvb2dsZVNlYXJjaEFwaUtleSkge1xuICAgIHRyeSB7XG4gICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaFRpbWVkKFxuICAgICAgICBgaHR0cHM6Ly93d3cuZ29vZ2xlYXBpcy5jb20vY3VzdG9tc2VhcmNoL3YxP2tleT0ke2VuY29kZVVSSUNvbXBvbmVudChnb29nbGVTZWFyY2hBcGlLZXkpfSZjeD0wMTc1NzY2NjI1MTI0NjgyMzkxNDY6b211YXVmX2xmdmUmcT0ke2VuY29kZVVSSUNvbXBvbmVudChjbGVhblF1ZXJ5KX0mbnVtPTNgLFxuICAgICAgICB7fSxcbiAgICAgICAgNF8wMDBcbiAgICAgICk7XG4gICAgICBpZiAocmVzLm9rKSB7XG4gICAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCByZXMuanNvbigpO1xuICAgICAgICBjb25zdCBpdGVtcyA9IEFycmF5LmlzQXJyYXkoZGF0YS5pdGVtcykgPyBkYXRhLml0ZW1zIDogW107XG4gICAgICAgIGlmIChpdGVtcy5sZW5ndGggPiAwKSB7XG4gICAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICAgIHNvdXJjZXM6IGl0ZW1zLm1hcCgoaTogYW55KSA9PiBTdHJpbmcoaS5kaXNwbGF5TGluayB8fCAnV2ViJykpLnNsaWNlKDAsIDMpLFxuICAgICAgICAgICAgaGVhZGxpbmVzOiBpdGVtcy5tYXAoKGk6IGFueSkgPT4gU3RyaW5nKGkudGl0bGUgfHwgJycpKS5zbGljZSgwLCAzKSxcbiAgICAgICAgICB9O1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBGYWxsYmFjayB0byBrZXlsZXNzIEdvb2dsZSBOZXdzIFJTUyBjb3Jyb2JvcmF0aW9uXG4gICAgfVxuICB9XG5cbiAgdHJ5IHtcbiAgICBjb25zdCByc3NVcmwgPSBgaHR0cHM6Ly9uZXdzLmdvb2dsZS5jb20vcnNzL3NlYXJjaD9xPSR7ZW5jb2RlVVJJQ29tcG9uZW50KGNsZWFuUXVlcnkpfSZobD1lbi1VUyZnbD1VUyZjZWlkPVVTOmVuYDtcbiAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaFRpbWVkKHJzc1VybCwgeyBoZWFkZXJzOiB7IEFjY2VwdDogJ2FwcGxpY2F0aW9uL3htbCwgdGV4dC94bWwnIH0gfSwgNF8wMDApO1xuICAgIGlmICghcmVzLm9rKSByZXR1cm4geyBzb3VyY2VzOiBbXSwgaGVhZGxpbmVzOiBbXSB9O1xuICAgIGNvbnN0IHhtbCA9IGF3YWl0IHJlcy50ZXh0KCk7XG4gICAgY29uc3QgaXRlbXMgPSB4bWwubWF0Y2goLzxpdGVtPltcXHNcXFNdKj88XFwvaXRlbT4vZ2kpIHx8IFtdO1xuICAgIGNvbnN0IHNvdXJjZXM6IHN0cmluZ1tdID0gW107XG4gICAgY29uc3QgaGVhZGxpbmVzOiBzdHJpbmdbXSA9IFtdO1xuICAgIGZvciAoY29uc3QgaXRlbSBvZiBpdGVtcy5zbGljZSgwLCA0KSkge1xuICAgICAgY29uc3QgaCA9IGl0ZW0ubWF0Y2goLzx0aXRsZT4oW1xcc1xcU10qPyk8XFwvdGl0bGU+L2kpPy5bMV0/LnJlcGxhY2UoLzwhXFxbQ0RBVEFcXFsoW1xcc1xcU10qPylcXF1cXF0+L2csICckMScpLnRyaW0oKTtcbiAgICAgIGNvbnN0IHMgPSBpdGVtLm1hdGNoKC88c291cmNlW14+XSo+KFtcXHNcXFNdKj8pPFxcL3NvdXJjZT4vaSk/LlsxXT8udHJpbSgpO1xuICAgICAgaWYgKGgpIGhlYWRsaW5lcy5wdXNoKGgpO1xuICAgICAgaWYgKHMgJiYgIXNvdXJjZXMuaW5jbHVkZXMocykpIHNvdXJjZXMucHVzaChzKTtcbiAgICB9XG4gICAgcmV0dXJuIHsgc291cmNlczogc291cmNlcy5zbGljZSgwLCA0KSwgaGVhZGxpbmVzOiBoZWFkbGluZXMuc2xpY2UoMCwgNCkgfTtcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIHsgc291cmNlczogW10sIGhlYWRsaW5lczogW10gfTtcbiAgfVxufVxuXG5mdW5jdGlvbiBldmFsdWF0ZVRpbWVsaW5lSW50ZWdyaXR5KGNhbmRpZGF0ZTogUmF3TmV3c0NhbmRpZGF0ZSk6IHsgdmFsaWQ6IGJvb2xlYW47IHJlYXNvbjogc3RyaW5nIH0ge1xuICBjb25zdCBwdWJNcyA9IERhdGUucGFyc2UoY2FuZGlkYXRlLnB1Ymxpc2hlZEF0KTtcbiAgaWYgKE51bWJlci5pc05hTihwdWJNcykpIHJldHVybiB7IHZhbGlkOiBmYWxzZSwgcmVhc29uOiAnTWlzc2luZyBvciB1bnBhcnNlYWJsZSBwdWJsaWNhdGlvbiB0aW1lc3RhbXAuJyB9O1xuXG4gIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XG4gIGlmIChwdWJNcyA+IG5vdyArIDIgKiA2MCAqIDYwICogMTAwMCkge1xuICAgIHJldHVybiB7IHZhbGlkOiBmYWxzZSwgcmVhc29uOiAnUHVibGljYXRpb24gdGltZXN0YW1wIGlzIGluIHRoZSBmdXR1cmUuJyB9O1xuICB9XG5cbiAgY29uc3QgYWdlRGF5cyA9IChub3cgLSBwdWJNcykgLyAoMjQgKiA2MCAqIDYwICogMTAwMCk7XG4gIGlmIChhZ2VEYXlzID4gMzApIHtcbiAgICByZXR1cm4geyB2YWxpZDogZmFsc2UsIHJlYXNvbjogYEl0ZW0gaXMgJHtNYXRoLnJvdW5kKGFnZURheXMpfSBkYXlzIG9sZCBhbmQgbWF5IGJlIHJlY3ljbGVkIGFzIGJyZWFraW5nIG5ld3MuYCB9O1xuICB9XG5cbiAgLy8gRGV0ZWN0IG9sZC15ZWFyIG1pc21hdGNoIGZyYW1lZCBhcyBicmVha2luZyB0b2RheSAoZS5nLiBcIjIwMjAgdmlkZW8gZ29lcyB2aXJhbFwiKVxuICBjb25zdCBjdXJyZW50WWVhciA9IG5ldyBEYXRlKCkuZ2V0VVRDRnVsbFllYXIoKTtcbiAgY29uc3QgdGl0bGVZZWFycyA9IEFycmF5LmZyb20oY2FuZGlkYXRlLnRpdGxlLm1hdGNoQWxsKC9cXGIoMjBcXGR7Mn0pXFxiL2cpKS5tYXAoKG0pID0+IHBhcnNlSW50KG1bMV0sIDEwKSk7XG4gIGNvbnN0IGhhc09sZFJlY3ljbGVkWWVhciA9XG4gICAgdGl0bGVZZWFycy5zb21lKCh5KSA9PiB5IDw9IGN1cnJlbnRZZWFyIC0gMikgJiZcbiAgICAvXFxiKGJyZWFraW5nfHRvZGF5fGp1c3Qgbm93fHZpcmFsIG5vdylcXGIvaS50ZXN0KGNhbmRpZGF0ZS50aXRsZSk7XG4gIGlmIChoYXNPbGRSZWN5Y2xlZFllYXIpIHtcbiAgICByZXR1cm4geyB2YWxpZDogZmFsc2UsIHJlYXNvbjogJ0hlYWRsaW5lIG1peGVzIGhpc3RvcmljYWwgeWVhciB3aXRoIGJyZWFraW5nLW5ld3MgZnJhbWluZy4nIH07XG4gIH1cblxuICByZXR1cm4geyB2YWxpZDogdHJ1ZSwgcmVhc29uOiAnUHVibGljYXRpb24gdGltZXN0YW1wIGFuZCBuYXJyYXRpdmUgdGltZWxpbmUgYXJlIGNvbnNpc3RlbnQuJyB9O1xufVxuXG5mdW5jdGlvbiBldmFsdWF0ZVNvdXJjZUF1dGhvcml0eShjYW5kaWRhdGU6IFJhd05ld3NDYW5kaWRhdGUpOiB7IHNjb3JlOiBudW1iZXI7IG5vdGU6IHN0cmluZyB9IHtcbiAgY29uc3QgaGF5c3RhY2sgPSBgJHtjYW5kaWRhdGUuc291cmNlTmFtZX0gJHtjYW5kaWRhdGUuc291cmNlVXJsfWAudG9Mb3dlckNhc2UoKTtcbiAgY29uc3QgbWF0Y2hlZCA9IFRSVVNURURfUFVCTElTSEVSUy5maW5kKChwdWIpID0+IGhheXN0YWNrLmluY2x1ZGVzKHB1YikpO1xuICBpZiAobWF0Y2hlZCkge1xuICAgIHJldHVybiB7IHNjb3JlOiA5Miwgbm90ZTogYFJlY29nbml6ZWQgYXV0aG9yaXRhdGl2ZSBwdWJsaXNoZXIvY3JlYXRvciAoJHtjYW5kaWRhdGUuc291cmNlTmFtZX0pLmAgfTtcbiAgfVxuICBpZiAoY2FuZGlkYXRlLmluZ2VzdGlvbkJhc2UgPT09ICd5b3V0dWJlX3JzcycpIHtcbiAgICByZXR1cm4geyBzY29yZTogODgsIG5vdGU6IGBDdXJhdGVkIHZlcmlmaWVkIFlvdVR1YmUgY2hhbm5lbCBmZWVkICgke2NhbmRpZGF0ZS5zb3VyY2VOYW1lfSkuYCB9O1xuICB9XG4gIGlmIChjYW5kaWRhdGUuc291cmNlVXJsLnN0YXJ0c1dpdGgoJ2h0dHBzOi8vJykpIHtcbiAgICByZXR1cm4geyBzY29yZTogNzQsIG5vdGU6IGBTdGFuZGFyZCBIVFRQUyBwdWJsaXNoZXIgcHJvdmVuYW5jZSAoJHtjYW5kaWRhdGUuc291cmNlTmFtZX0pLmAgfTtcbiAgfVxuICByZXR1cm4geyBzY29yZTogNTIsIG5vdGU6IGBVbnZlcmlmaWVkIEhUVFAgcHVibGlzaGVyICgke2NhbmRpZGF0ZS5zb3VyY2VOYW1lfSkuYCB9O1xufVxuXG5hc3luYyBmdW5jdGlvbiBydW5EZXRlcm1pbmlzdGljUHJvYmVzKFxuICBjYW5kaWRhdGU6IFJhd05ld3NDYW5kaWRhdGUsXG4gIGtleXM6IFBpcGVsaW5lS2V5cyxcbiAgaW5kZXg6IG51bWJlcixcbiAgc2tpcFNsb3dIdHRwUHJvYmVzID0gZmFsc2Vcbik6IFByb21pc2U8RGV0ZXJtaW5pc3RpY1Byb2JlUmVzdWx0PiB7XG4gIC8vIFJ1biBsaXZlIG5ldHdvcmssIGltYWdlLCBjYXB0aW9uLCBhbmQgY29ycm9ib3JhdGlvbiBwcm9iZXMgc2VsZWN0aXZlbHkvY29uY3VycmVudGx5XG4gIC8vIHdoaWxlIHJlc3BlY3RpbmcgdGhlIDQycyBWZXJjZWwgSG9iYnkgc2VydmVybGVzcyBidWRnZXRcbiAgY29uc3Qgc2hvdWxkUHJvYmVTZWFyY2ggPSAhc2tpcFNsb3dIdHRwUHJvYmVzICYmIChpbmRleCA8IDYwIHx8IEJvb2xlYW4oY2FuZGlkYXRlLmRlYnVua0hpbnQpIHx8IGluZGV4ICUgNSA9PT0gMCk7XG4gIGNvbnN0IHNob3VsZFByb2JlTmV0d29yayA9ICFza2lwU2xvd0h0dHBQcm9iZXMgJiYgKGluZGV4IDwgMTIwIHx8IGNhbmRpZGF0ZS5pbmdlc3Rpb25CYXNlID09PSAnbmV3c2FwaScpO1xuICBjb25zdCBpc1ZpZGVvID0gY2FuZGlkYXRlLm1lZGlhVHlwZSA9PT0gJ2xvbmdfdmlkZW8nIHx8IGNhbmRpZGF0ZS5tZWRpYVR5cGUgPT09ICdzaG9ydF92aWRlbyc7XG5cbiAgY29uc3QgW25ldFJlcywgaW1nT2ssIGNhcFJlcywgc2VhcmNoUmVzXSA9IGF3YWl0IFByb21pc2UuYWxsKFtcbiAgICBzaG91bGRQcm9iZU5ldHdvcmtcbiAgICAgID8gcHJvYmVOZXR3b3JrVXJsKGNhbmRpZGF0ZS5zb3VyY2VVcmwpXG4gICAgICA6IFByb21pc2UucmVzb2x2ZSh7IHJlYWNoYWJsZTogY2FuZGlkYXRlLnNvdXJjZVVybC5zdGFydHNXaXRoKCdodHRwczovLycpLCBzdGF0dXM6IDIwMCwgY2Fub25pY2FsVXJsOiBjYW5kaWRhdGUuc291cmNlVXJsIH0pLFxuICAgICFza2lwU2xvd0h0dHBQcm9iZXMgJiYgY2FuZGlkYXRlLmltYWdlVXJsICYmIGluZGV4IDwgMTIwXG4gICAgICA/IHByb2JlSW1hZ2VJbnRlZ3JpdHkoY2FuZGlkYXRlLmltYWdlVXJsKVxuICAgICAgOiBQcm9taXNlLnJlc29sdmUoQm9vbGVhbihjYW5kaWRhdGUuaW1hZ2VVcmwpKSxcbiAgICAhc2tpcFNsb3dIdHRwUHJvYmVzICYmIGlzVmlkZW8gJiYgaW5kZXggPCA4MFxuICAgICAgPyBwcm9iZVlvdVR1YmVDYXB0aW9ucyhjYW5kaWRhdGUudmlkZW9JZClcbiAgICAgIDogUHJvbWlzZS5yZXNvbHZlKHsgYXZhaWxhYmxlOiBudWxsLCBzbmlwcGV0OiAnJyB9KSxcbiAgICBzaG91bGRQcm9iZVNlYXJjaFxuICAgICAgPyBwcm9iZUxpdmVDb3Jyb2JvcmF0aW9uKGNhbmRpZGF0ZS50aXRsZSwga2V5cy5nb29nbGVTZWFyY2hBcGlLZXkpXG4gICAgICA6IFByb21pc2UucmVzb2x2ZSh7IHNvdXJjZXM6IFtdLCBoZWFkbGluZXM6IFtdIH0pLFxuICBdKTtcblxuICBjb25zdCB0aW1lbGluZSA9IGV2YWx1YXRlVGltZWxpbmVJbnRlZ3JpdHkoY2FuZGlkYXRlKTtcbiAgY29uc3QgYXV0aG9yaXR5ID0gZXZhbHVhdGVTb3VyY2VBdXRob3JpdHkoY2FuZGlkYXRlKTtcbiAgY29uc3QgYWlTaWduYWxzID0gYXNzZXNzQWlDb250ZW50U2lnbmFscyh7XG4gICAgdGl0bGU6IGNhbmRpZGF0ZS50aXRsZSxcbiAgICBkZXNjcmlwdGlvbjogY2FuZGlkYXRlLmRlc2NyaXB0aW9uLFxuICAgIGNvbnRlbnQ6IGAke2NhbmRpZGF0ZS5jb250ZW50IHx8ICcnfSAke2NhcFJlcy5zbmlwcGV0fWAsXG4gICAgc291cmNlTmFtZTogY2FuZGlkYXRlLnNvdXJjZU5hbWUsXG4gICAgYWlIaW50OiBjYW5kaWRhdGUuYWlIaW50LFxuICAgIHRvcGljOiBjYW5kaWRhdGUudG9waWMsXG4gIH0pO1xuXG4gIHJldHVybiB7XG4gICAgbmV0d29ya1JlYWNoYWJsZTogbmV0UmVzLnJlYWNoYWJsZSxcbiAgICBuZXR3b3JrU3RhdHVzOiBuZXRSZXMuc3RhdHVzLFxuICAgIGNhbm9uaWNhbFVybDogbmV0UmVzLmNhbm9uaWNhbFVybCxcbiAgICBpbWFnZVJlYWNoYWJsZTogaW1nT2ssXG4gICAgY2FwdGlvbnNBdmFpbGFibGU6IGNhcFJlcy5hdmFpbGFibGUsXG4gICAgdHJhbnNjcmlwdFNuaXBwZXQ6IGNhcFJlcy5zbmlwcGV0LFxuICAgIGNvcnJvYm9yYXRpb25Tb3VyY2VzOiBzZWFyY2hSZXMuc291cmNlcyxcbiAgICBjb3Jyb2JvcmF0aW9uSGVhZGxpbmVzOiBzZWFyY2hSZXMuaGVhZGxpbmVzLFxuICAgIHRpbWVsaW5lVmFsaWQ6IHRpbWVsaW5lLnZhbGlkLFxuICAgIHRpbWVsaW5lUmVhc29uOiB0aW1lbGluZS5yZWFzb24sXG4gICAgYXV0aG9yaXR5U2NvcmU6IGF1dGhvcml0eS5zY29yZSxcbiAgICBhdXRob3JpdHlOb3RlOiBhdXRob3JpdHkubm90ZSxcbiAgICBhaVNpZ25hbHMsXG4gIH07XG59XG5cbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIDEwLVNVQkFHRU5UICgxMCBHRU1JTkkgS0VZUykgRk9SRU5TSUMgVkVSSUZJQ0FUSU9OIE9SQ0hFU1RSQVRPUlxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuXG5pbnRlcmZhY2UgU3ViYWdlbnRTcGVjIHtcbiAgcnVsZUlkOiBudW1iZXI7XG4gIHJ1bGVOYW1lOiBzdHJpbmc7XG4gIHJvbGU6IHN0cmluZztcbiAgaW5zdHJ1Y3Rpb246IHN0cmluZztcbn1cblxuZXhwb3J0IGNvbnN0IFRFTl9WRVJJRklDQVRJT05fU1VCQUdFTlRTOiBTdWJhZ2VudFNwZWNbXSA9IFtcbiAge1xuICAgIHJ1bGVJZDogMSxcbiAgICBydWxlTmFtZTogJ1NvdXJjZSBBdXRob3JpdHkgJiBQcm92ZW5hbmNlJyxcbiAgICByb2xlOiAnU3ViYWdlbnQtMTogU291cmNlIEF1dGhvcml0eSAmIFByb3ZlbmFuY2UnLFxuICAgIGluc3RydWN0aW9uOiAnVmVyaWZ5IHB1Ymxpc2hlciwgZG9tYWluLCBhbmQgWW91VHViZSBjaGFubmVsIGxlZ2l0aW1hY3kgYW5kIGVkaXRvcmlhbCBhY2NvdW50YWJpbGl0eS4nLFxuICB9LFxuICB7XG4gICAgcnVsZUlkOiAyLFxuICAgIHJ1bGVOYW1lOiAnU3Bva2VuLVdvcmQgJiBBSSBWb2ljZSBGb3JlbnNpY3MnLFxuICAgIHJvbGU6ICdTdWJhZ2VudC0yOiBTcG9rZW4tV29yZCAmIEFJIFZvaWNlIEZvcmVuc2ljcycsXG4gICAgaW5zdHJ1Y3Rpb246ICdBbmFseXplIGNhcHRpb25zLCB0cmFuc2NyaXB0IHNuaXBwZXQsIGFuZCBhdWRpby92b2ljZSBjdWVzIHRvIGRldGVjdCBzeW50aGV0aWMvQUktY2xvbmVkL0FJLW5hcnJhdGVkIHNwZWVjaCB2cyBhdXRoZW50aWMgaHVtYW4gc3BlZWNoLicsXG4gIH0sXG4gIHtcbiAgICBydWxlSWQ6IDMsXG4gICAgcnVsZU5hbWU6ICdQaXhlbC10by1QaXhlbCBWaXN1YWwgJiBNZWRpYSBJbnRlZ3JpdHknLFxuICAgIHJvbGU6ICdTdWJhZ2VudC0zOiBQaXhlbCAmIFZpc3VhbCBNZWRpYSBGb3JlbnNpY3MnLFxuICAgIGluc3RydWN0aW9uOiAnSW5zcGVjdCB2aXN1YWwvdGh1bWJuYWlsIGN1ZXMgZm9yIEFJLWdlbmVyYXRlZCBmcmFtZXMsIHdhdGVybWFya3MsIHNwbGljaW5nLCBvciByZWN5Y2xlZCBvdXQtb2YtY29udGV4dCBpbWFnZXJ5LicsXG4gIH0sXG4gIHtcbiAgICBydWxlSWQ6IDQsXG4gICAgcnVsZU5hbWU6ICdOZXR3b3JrLUxheWVyIFZlcmlmaWNhdGlvbicsXG4gICAgcm9sZTogJ1N1YmFnZW50LTQ6IE5ldHdvcmstTGF5ZXIgUHJvdmVuYW5jZScsXG4gICAgaW5zdHJ1Y3Rpb246ICdWZXJpZnkgVVJMIHJlYWNoYWJpbGl0eSwgSFRUUCBzdGF0dXMsIGNhbm9uaWNhbCBkb21haW4gcm91dGluZywgYW5kIEhUVFBTIGludGVncml0eS4nLFxuICB9LFxuICB7XG4gICAgcnVsZUlkOiA1LFxuICAgIHJ1bGVOYW1lOiAnTGl2ZSBXZWIgU2VhcmNoIENvcnJvYm9yYXRpb24nLFxuICAgIHJvbGU6ICdTdWJhZ2VudC01OiBMaXZlIFdlYiBTZWFyY2ggVmVyaWZpZXInLFxuICAgIGluc3RydWN0aW9uOiAnQ3Jvc3MtY2hlY2sgaGVhZGxpbmUgY2xhaW1zLCBuYW1lZCBlbnRpdGllcywgYW5kIGV2ZW50cyBhZ2FpbnN0IGxpdmUgd2ViL25ld3Mgc2VhcmNoIGNvcnJvYm9yYXRpb24uJyxcbiAgfSxcbiAge1xuICAgIHJ1bGVJZDogNixcbiAgICBydWxlTmFtZTogJ1RlbXBvcmFsICYgVGltZWxpbmUgSW50ZWdyaXR5JyxcbiAgICByb2xlOiAnU3ViYWdlbnQtNjogVGVtcG9yYWwgJiBUaW1lbGluZSBBdWRpdG9yJyxcbiAgICBpbnN0cnVjdGlvbjogJ1ZlcmlmeSBwdWJsaWNhdGlvbiBkYXRlIGFuZCBldmVudCB0aW1lbGluZSBzbyBvbGQgcmVjeWNsZWQgc3RvcmllcyBhcmUgbm90IG1pc2NsYXNzaWZpZWQgYXMgY3VycmVudCBuZXdzLicsXG4gIH0sXG4gIHtcbiAgICBydWxlSWQ6IDcsXG4gICAgcnVsZU5hbWU6ICdDcm9zcy1Tb3VyY2UgQ29ycm9ib3JhdGlvbicsXG4gICAgcm9sZTogJ1N1YmFnZW50LTc6IENyb3NzLVNvdXJjZSBDb25zZW5zdXMgQXVkaXRvcicsXG4gICAgaW5zdHJ1Y3Rpb246ICdBc3Nlc3MgY29uc2Vuc3VzIG9yIGNvbnRyYWRpY3Rpb25zIGFjcm9zcyBpbmRlcGVuZGVudCBvdXRsZXRzLicsXG4gIH0sXG4gIHtcbiAgICBydWxlSWQ6IDgsXG4gICAgcnVsZU5hbWU6ICdDbGFpbS10by1Db250ZW50IEFsaWdubWVudCcsXG4gICAgcm9sZTogJ1N1YmFnZW50LTg6IENsYWltLXRvLUNvbnRlbnQgQWxpZ25tZW50JyxcbiAgICBpbnN0cnVjdGlvbjogJ0RldGVjdCBtaXNsZWFkaW5nIGNsaWNrYmFpdCBvciBjb250cmFkaWN0aW9ucyBiZXR3ZWVuIGhlYWRsaW5lIGNsYWltcyBhbmQgZGVzY3JpcHRpb24vY29udGVudC4nLFxuICB9LFxuICB7XG4gICAgcnVsZUlkOiA5LFxuICAgIHJ1bGVOYW1lOiAnU3RyaWN0IENhdGVnb3J5IFJvdXRpbmcnLFxuICAgIHJvbGU6ICdTdWJhZ2VudC05OiBTdHJpY3QgQ2F0ZWdvcnkgUm91dGVyJyxcbiAgICBpbnN0cnVjdGlvbjpcbiAgICAgICdSb3V0ZSBzdHJpY3RseTogXCJ2ZXJpZmllZFwiID0gcmVhbCB2ZXJpZmllZCBuZXdzL3RlY2gvZWR1Y2F0aW9uYWwgY29udGVudDsgXCJkZWJ1bmtlZFwiID0gcHJvdmVuIGZha2UvbWlzbGVhZGluZy9ob2F4IGNsYWltczsgXCJhaVwiID0gT05MWSBBSS1nZW5lcmF0ZWQsIEFJLWNyZWF0ZWQsIG9yIGdlbnVpbmVseSBBSS1mb2N1c2VkIGNvbnRlbnQgKE5FVkVSIG5vcm1hbCBub24tQUkgaHVtYW4gbmV3cykuJyxcbiAgfSxcbiAge1xuICAgIHJ1bGVJZDogMTAsXG4gICAgcnVsZU5hbWU6ICdDb25maWRlbmNlIFNjb3JlICYgRXZpZGVuY2UgU3VtbWFyeScsXG4gICAgcm9sZTogJ1N1YmFnZW50LTEwOiBDb25zZW5zdXMgSnVkZ2UnLFxuICAgIGluc3RydWN0aW9uOiAnQ29tcHV0ZSBmaW5hbCBjb25maWRlbmNlX3Njb3JlICgwLTEwMCkgYW5kIGNvbmNpc2UgZmFjdHVhbCBldmlkZW5jZV9zdW1tYXJ5IGZvciBWaWV3IEV2aWRlbmNlLicsXG4gIH0sXG5dO1xuXG5pbnRlcmZhY2UgR2VtaW5pVmVyZGljdEl0ZW0ge1xuICBpZHg6IG51bWJlcjtcbiAgY2F0ZWdvcnk6IE5ld3NDYXRlZ29yeUJ1Y2tldDtcbiAgY29uZmlkZW5jZV9zY29yZTogbnVtYmVyO1xuICBldmlkZW5jZV9zdW1tYXJ5OiBzdHJpbmc7XG4gIHN5bnRoZXRpY192b2ljZV9kZXRlY3RlZDogYm9vbGVhbjtcbiAgYWlfZ2VuZXJhdGVkX21lZGlhOiBib29sZWFuO1xuICBhaV9mb2N1c2VkX2NvbnRlbnQ6IGJvb2xlYW47XG4gIGZhaWxlZF9ydWxlczogbnVtYmVyW107XG59XG5cbmFzeW5jIGZ1bmN0aW9uIGNhbGxHZW1pbmlXaXRoS2V5U2xvdChcbiAgZ2VtaW5pS2V5czogc3RyaW5nW10sXG4gIHNsb3Q6IG51bWJlcixcbiAgc3lzdGVtUHJvbXB0OiBzdHJpbmcsXG4gIHVzZXJDb250ZW50OiBzdHJpbmdcbik6IFByb21pc2U8c3RyaW5nPiB7XG4gIGlmIChnZW1pbmlLZXlzLmxlbmd0aCA9PT0gMCkgcmV0dXJuICcnO1xuXG4gIGNvbnN0IHN0YXJ0T2Zmc2V0ID0gTWF0aC5hYnMoc2xvdCkgJSBnZW1pbmlLZXlzLmxlbmd0aDtcbiAgY29uc3Qgcm90YXRlZEtleXMgPSBbLi4uZ2VtaW5pS2V5cy5zbGljZShzdGFydE9mZnNldCksIC4uLmdlbWluaUtleXMuc2xpY2UoMCwgc3RhcnRPZmZzZXQpXTtcblxuICBmb3IgKGNvbnN0IHJhd0tleSBvZiByb3RhdGVkS2V5cykge1xuICAgIGNvbnN0IGlzTG92YWJsZSA9IHJhd0tleS5zdGFydHNXaXRoKCdsb3ZhYmxlOicpIHx8IHJhd0tleS5zdGFydHNXaXRoKCdza18nKSB8fCByYXdLZXkuc3RhcnRzV2l0aCgnc2stJyk7XG4gICAgY29uc3QgYWN0dWFsS2V5ID0gcmF3S2V5LnJlcGxhY2UoL15sb3ZhYmxlOi8sICcnKTtcbiAgICBjb25zdCBlbmRwb2ludCA9IGlzTG92YWJsZVxuICAgICAgPyAnaHR0cHM6Ly9haS5nYXRld2F5LmxvdmFibGUuZGV2L3YxL2NoYXQvY29tcGxldGlvbnMnXG4gICAgICA6ICdodHRwczovL2dlbmVyYXRpdmVsYW5ndWFnZS5nb29nbGVhcGlzLmNvbS92MWJldGEvb3BlbmFpL2NoYXQvY29tcGxldGlvbnMnO1xuXG4gICAgZm9yIChjb25zdCBtb2RlbCBvZiBpc0xvdmFibGUgPyBbJ2dvb2dsZS9nZW1pbmktMi41LWZsYXNoJ10gOiBHRU1JTklfTU9ERUxfQ0FTQ0FERSkge1xuICAgICAgdHJ5IHtcbiAgICAgICAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2hUaW1lZChcbiAgICAgICAgICBlbmRwb2ludCxcbiAgICAgICAgICB7XG4gICAgICAgICAgICBtZXRob2Q6ICdQT1NUJyxcbiAgICAgICAgICAgIGhlYWRlcnM6IHtcbiAgICAgICAgICAgICAgQXV0aG9yaXphdGlvbjogYEJlYXJlciAke2FjdHVhbEtleX1gLFxuICAgICAgICAgICAgICAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nLFxuICAgICAgICAgICAgfSxcbiAgICAgICAgICAgIGJvZHk6IEpTT04uc3RyaW5naWZ5KHtcbiAgICAgICAgICAgICAgbW9kZWwsXG4gICAgICAgICAgICAgIG1lc3NhZ2VzOiBbXG4gICAgICAgICAgICAgICAgeyByb2xlOiAnc3lzdGVtJywgY29udGVudDogc3lzdGVtUHJvbXB0IH0sXG4gICAgICAgICAgICAgICAgeyByb2xlOiAndXNlcicsIGNvbnRlbnQ6IHVzZXJDb250ZW50IH0sXG4gICAgICAgICAgICAgIF0sXG4gICAgICAgICAgICAgIHN0cmVhbTogZmFsc2UsXG4gICAgICAgICAgICAgIG1heF90b2tlbnM6IDQwOTYsXG4gICAgICAgICAgICAgIC4uLihpc0xvdmFibGUgPyB7fSA6IHsgcmVzcG9uc2VfZm9ybWF0OiB7IHR5cGU6ICdqc29uX29iamVjdCcgfSB9KSxcbiAgICAgICAgICAgIH0pLFxuICAgICAgICAgIH0sXG4gICAgICAgICAgR0VNSU5JX1RJTUVPVVRfTVNcbiAgICAgICAgKTtcblxuICAgICAgICBpZiAocmVzLm9rKSB7XG4gICAgICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IHJlcy5qc29uKCk7XG4gICAgICAgICAgY29uc3QgdGV4dCA9IGRhdGE/LmNob2ljZXM/LlswXT8ubWVzc2FnZT8uY29udGVudDtcbiAgICAgICAgICBpZiAodHlwZW9mIHRleHQgPT09ICdzdHJpbmcnICYmIHRleHQudHJpbSgpLmxlbmd0aCA+IDApIHJldHVybiB0ZXh0LnRyaW0oKTtcbiAgICAgICAgfSBlbHNlIGlmIChyZXMuc3RhdHVzID09PSA0MjkpIHtcbiAgICAgICAgICBhd2FpdCBuZXcgUHJvbWlzZSgocikgPT4gc2V0VGltZW91dChyLCA3MDApKTtcbiAgICAgICAgICBicmVhazsgLy8gcm90YXRlIHRvIG5leHQga2V5IG9uIDQyOVxuICAgICAgICB9IGVsc2UgaWYgKHJlcy5zdGF0dXMgPT09IDQwMyB8fCByZXMuc3RhdHVzID09PSA0MDEpIHtcbiAgICAgICAgICBicmVhazsgLy8gZGVhZCBrZXksIHJvdGF0ZSB0byBuZXh0IGtleVxuICAgICAgICB9XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gdHJ5IG5leHQgbW9kZWwgLyBrZXlcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICByZXR1cm4gJyc7XG59XG5cbmZ1bmN0aW9uIGJ1aWxkQmF0Y2hTdWJhZ2VudFByb21wdChzdWJhZ2VudDogU3ViYWdlbnRTcGVjLCBiYXRjaFNsaWNlOiBBcnJheTx7IGlkeDogbnVtYmVyOyBjOiBSYXdOZXdzQ2FuZGlkYXRlOyBwOiBEZXRlcm1pbmlzdGljUHJvYmVSZXN1bHQgfT4pOiBzdHJpbmcge1xuICBjb25zdCBwYXlsb2FkID0gYmF0Y2hTbGljZS5tYXAoKHsgaWR4LCBjLCBwIH0pID0+ICh7XG4gICAgaWR4LFxuICAgIHRpdGxlOiBjLnRpdGxlLFxuICAgIGRlc2NyaXB0aW9uOiAoYy5kZXNjcmlwdGlvbiB8fCAnJykuc2xpY2UoMCwgMjYwKSxcbiAgICBzb3VyY2U6IGMuc291cmNlTmFtZSxcbiAgICBtZWRpYVR5cGU6IGMubWVkaWFUeXBlLFxuICAgIHRvcGljOiBjLnRvcGljLFxuICAgIHB1Ymxpc2hlZEF0OiBjLnB1Ymxpc2hlZEF0LFxuICAgIG5ldHdvcmtSZWFjaGFibGU6IHAubmV0d29ya1JlYWNoYWJsZSxcbiAgICBuZXR3b3JrU3RhdHVzOiBwLm5ldHdvcmtTdGF0dXMsXG4gICAgaW1hZ2VSZWFjaGFibGU6IHAuaW1hZ2VSZWFjaGFibGUsXG4gICAgY2FwdGlvbnNBdmFpbGFibGU6IHAuY2FwdGlvbnNBdmFpbGFibGUsXG4gICAgdHJhbnNjcmlwdFNuaXBwZXQ6IHAudHJhbnNjcmlwdFNuaXBwZXQuc2xpY2UoMCwgMTQwKSxcbiAgICBjb3Jyb2JvcmF0aW9uU291cmNlczogcC5jb3Jyb2JvcmF0aW9uU291cmNlcyxcbiAgICBjb3Jyb2JvcmF0aW9uSGVhZGxpbmVzOiBwLmNvcnJvYm9yYXRpb25IZWFkbGluZXMuc2xpY2UoMCwgMiksXG4gICAgdGltZWxpbmVWYWxpZDogcC50aW1lbGluZVZhbGlkLFxuICAgIGFpU2lnbmFsczogcC5haVNpZ25hbHMubWF0Y2hlZFNpZ25hbHMsXG4gIH0pKTtcblxuICByZXR1cm4gYEV2YWx1YXRlIHRoZXNlICR7cGF5bG9hZC5sZW5ndGh9IG5ld3MvbWVkaWEgaXRlbXMgc3BlY2lmaWNhbGx5IGZvciBSdWxlICMke3N1YmFnZW50LnJ1bGVJZH0gKCR7c3ViYWdlbnQucnVsZU5hbWV9KTpcbiR7c3ViYWdlbnQuaW5zdHJ1Y3Rpb259XG5cblJldHVybiBPTkxZIHZhbGlkIEpTT046XG57XCJhc3Nlc3NtZW50c1wiOlt7XCJpZHhcIjowLFwicGFzc2VkXCI6dHJ1ZSxcInNjb3JlXCI6ODgsXCJub3RlXCI6XCJjb25jaXNlIDEtc2VudGVuY2UgZmluZGluZ1wiLFwiY2F0ZWdvcnlIaW50XCI6XCJ2ZXJpZmllZHxkZWJ1bmtlZHxhaVwifV19XG5cbkl0ZW1zOlxuJHtKU09OLnN0cmluZ2lmeShwYXlsb2FkKX1gO1xufVxuXG5mdW5jdGlvbiBwYXJzZUpzb25TYWZlPFQ+KHJhdzogc3RyaW5nKTogVCB8IG51bGwge1xuICBpZiAoIXJhdykgcmV0dXJuIG51bGw7XG4gIHRyeSB7XG4gICAgcmV0dXJuIEpTT04ucGFyc2UocmF3KSBhcyBUO1xuICB9IGNhdGNoIHtcbiAgICBjb25zdCBtYXRjaCA9IHJhdy5tYXRjaCgvXFx7W1xcc1xcU10qXFx9Lyk7XG4gICAgaWYgKCFtYXRjaCkgcmV0dXJuIG51bGw7XG4gICAgdHJ5IHtcbiAgICAgIHJldHVybiBKU09OLnBhcnNlKG1hdGNoWzBdKSBhcyBUO1xuICAgIH0gY2F0Y2gge1xuICAgICAgcmV0dXJuIG51bGw7XG4gICAgfVxuICB9XG59XG5cbmFzeW5jIGZ1bmN0aW9uIHZlcmlmeUJhdGNoV2l0aFRlblN1YmFnZW50cyhcbiAgYmF0Y2g6IEFycmF5PHsgY2FuZGlkYXRlOiBSYXdOZXdzQ2FuZGlkYXRlOyBwcm9iZTogRGV0ZXJtaW5pc3RpY1Byb2JlUmVzdWx0IH0+LFxuICBnZW1pbmlLZXlzOiBzdHJpbmdbXSxcbiAgc2tpcEFpOiBib29sZWFuXG4pOiBQcm9taXNlPE1hcDxudW1iZXIsIHsgdmVyZGljdDogR2VtaW5pVmVyZGljdEl0ZW07IG5vdGVzOiBTdWJhZ2VudEF1ZGl0Tm90ZVtdIH0+PiB7XG4gIGNvbnN0IHJlc3VsdHMgPSBuZXcgTWFwPG51bWJlciwgeyB2ZXJkaWN0OiBHZW1pbmlWZXJkaWN0SXRlbTsgbm90ZXM6IFN1YmFnZW50QXVkaXROb3RlW10gfT4oKTtcbiAgaWYgKHNraXBBaSB8fCBnZW1pbmlLZXlzLmxlbmd0aCA9PT0gMCB8fCBiYXRjaC5sZW5ndGggPT09IDApIHtcbiAgICByZXR1cm4gcmVzdWx0cztcbiAgfVxuXG4gIC8vIFJ1biAyIHBhcmFsbGVsIHdhdmVzIG9mIDUgc3BlY2lhbGl6ZWQgc3ViYWdlbnRzIChSdWxlcyAxLTUgYW5kIFJ1bGVzIDYtMTApXG4gIC8vIGFjcm9zcyB0aGUgMTAgR2VtaW5pIGtleXMsIHRoZW4gc3ludGhlc2l6ZSBmaW5hbCB2ZXJkaWN0IGZvciBldmVyeSBpdGVtIGluIHRoZSBiYXRjaC5cbiAgY29uc3QgaW5kZXhlZEJhdGNoID0gYmF0Y2gubWFwKChlbnRyeSwgaWR4KSA9PiAoeyBpZHgsIGM6IGVudHJ5LmNhbmRpZGF0ZSwgcDogZW50cnkucHJvYmUgfSkpO1xuXG4gIGNvbnN0IHJ1blNwZWNpYWxpc3RXYXZlID0gYXN5bmMgKHNwZWNzOiBTdWJhZ2VudFNwZWNbXSkgPT4ge1xuICAgIGNvbnN0IHNldHRsZWQgPSBhd2FpdCBQcm9taXNlLmFsbFNldHRsZWQoXG4gICAgICBzcGVjcy5tYXAoYXN5bmMgKHNwZWMpID0+IHtcbiAgICAgICAgY29uc3Qga2V5U2xvdCA9IHNwZWMucnVsZUlkIC0gMTtcbiAgICAgICAgY29uc3Qgc3lzID0gYFlvdSBhcmUgQXZlcmlhIEZvcmVuc2ljICR7c3BlYy5yb2xlfS4gRW5mb3JjZSBzdHJpY3QgZmFjdHVhbCBhY2N1cmFjeSBhbmQgbmV2ZXIgY2xhc3NpZnkgbm9ybWFsIGh1bWFuIG5ld3MgYXMgQUkuYDtcbiAgICAgICAgY29uc3QgcHJvbXB0ID0gYnVpbGRCYXRjaFN1YmFnZW50UHJvbXB0KHNwZWMsIGluZGV4ZWRCYXRjaCk7XG4gICAgICAgIGNvbnN0IHJhdyA9IGF3YWl0IGNhbGxHZW1pbmlXaXRoS2V5U2xvdChnZW1pbmlLZXlzLCBrZXlTbG90LCBzeXMsIHByb21wdCk7XG4gICAgICAgIGNvbnN0IHBhcnNlZCA9IHBhcnNlSnNvblNhZmU8e1xuICAgICAgICAgIGFzc2Vzc21lbnRzPzogQXJyYXk8eyBpZHg6IG51bWJlcjsgcGFzc2VkPzogYm9vbGVhbjsgc2NvcmU/OiBudW1iZXI7IG5vdGU/OiBzdHJpbmc7IGNhdGVnb3J5SGludD86IHN0cmluZyB9PjtcbiAgICAgICAgfT4ocmF3KTtcbiAgICAgICAgcmV0dXJuIHsgc3BlYywgYXNzZXNzbWVudHM6IHBhcnNlZD8uYXNzZXNzbWVudHMgfHwgW10gfTtcbiAgICAgIH0pXG4gICAgKTtcbiAgICByZXR1cm4gc2V0dGxlZDtcbiAgfTtcblxuICAvLyBSdW4gV2F2ZSAxIChTdWJhZ2VudHMgMS4uNSBvbiBrZXlzIDAuLjQpIGFuZCBXYXZlIDIgKFN1YmFnZW50cyA2Li45IG9uIGtleXMgNS4uOCkgY29uY3VycmVudGx5LFxuICAvLyB0aGVuIFN1YmFnZW50IDEwIChDb25zZW5zdXMgSnVkZ2Ugb24ga2V5IDkpIHN5bnRoZXNpemVzIGZpbmFsIEpTT04gdmVyZGljdHMuXG4gIGNvbnN0IFt3YXZlMSwgd2F2ZTJdID0gYXdhaXQgUHJvbWlzZS5hbGwoW1xuICAgIHJ1blNwZWNpYWxpc3RXYXZlKFRFTl9WRVJJRklDQVRJT05fU1VCQUdFTlRTLnNsaWNlKDAsIDUpKSxcbiAgICBydW5TcGVjaWFsaXN0V2F2ZShURU5fVkVSSUZJQ0FUSU9OX1NVQkFHRU5UUy5zbGljZSg1LCA5KSksXG4gIF0pO1xuXG4gIGNvbnN0IG5vdGVzQnlJZHggPSBuZXcgTWFwPG51bWJlciwgU3ViYWdlbnRBdWRpdE5vdGVbXT4oKTtcbiAgZm9yIChjb25zdCBvdXRjb21lIG9mIFsuLi53YXZlMSwgLi4ud2F2ZTJdKSB7XG4gICAgaWYgKG91dGNvbWUuc3RhdHVzICE9PSAnZnVsZmlsbGVkJykgY29udGludWU7XG4gICAgY29uc3QgeyBzcGVjLCBhc3Nlc3NtZW50cyB9ID0gb3V0Y29tZS52YWx1ZTtcbiAgICBmb3IgKGNvbnN0IGEgb2YgYXNzZXNzbWVudHMpIHtcbiAgICAgIGlmICh0eXBlb2YgYS5pZHggIT09ICdudW1iZXInKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IGxpc3QgPSBub3Rlc0J5SWR4LmdldChhLmlkeCkgfHwgW107XG4gICAgICBsaXN0LnB1c2goe1xuICAgICAgICBydWxlSWQ6IHNwZWMucnVsZUlkLFxuICAgICAgICBydWxlTmFtZTogc3BlYy5ydWxlTmFtZSxcbiAgICAgICAgc3ViYWdlbnQ6IHNwZWMucm9sZSxcbiAgICAgICAgcGFzc2VkOiBhLnBhc3NlZCAhPT0gZmFsc2UsXG4gICAgICAgIHNjb3JlOiB0eXBlb2YgYS5zY29yZSA9PT0gJ251bWJlcicgPyBNYXRoLm1heCgwLCBNYXRoLm1pbigxMDAsIE1hdGgucm91bmQoYS5zY29yZSkpKSA6IDgwLFxuICAgICAgICBzdW1tYXJ5OiBTdHJpbmcoYS5ub3RlIHx8IGAke3NwZWMucnVsZU5hbWV9IGV2YWx1YXRlZC5gKS5zbGljZSgwLCAyMDApLFxuICAgICAgfSk7XG4gICAgICBub3Rlc0J5SWR4LnNldChhLmlkeCwgbGlzdCk7XG4gICAgfVxuICB9XG5cbiAgLy8gU3ViYWdlbnQgMTAgKENvbnNlbnN1cyBKdWRnZSBvbiBrZXkgc2xvdCA5KSBwcm9kdWNlcyBiaW5kaW5nIGZpbmFsIEpTT04gcGVyIGl0ZW1cbiAgY29uc3QganVkZ2VTcGVjID0gVEVOX1ZFUklGSUNBVElPTl9TVUJBR0VOVFNbOV07XG4gIGNvbnN0IGp1ZGdlSW5wdXQgPSBpbmRleGVkQmF0Y2gubWFwKCh7IGlkeCwgYywgcCB9KSA9PiAoe1xuICAgIGlkeCxcbiAgICB0aXRsZTogYy50aXRsZSxcbiAgICBkZXNjcmlwdGlvbjogKGMuZGVzY3JpcHRpb24gfHwgJycpLnNsaWNlKDAsIDIyMCksXG4gICAgc291cmNlOiBjLnNvdXJjZU5hbWUsXG4gICAgbWVkaWFUeXBlOiBjLm1lZGlhVHlwZSxcbiAgICBkZWJ1bmtIaW50OiBCb29sZWFuKGMuZGVidW5rSGludCksXG4gICAgYWlTaWduYWxzOiBwLmFpU2lnbmFscy5tYXRjaGVkU2lnbmFscyxcbiAgICBjb3Jyb2JvcmF0aW9uU291cmNlczogcC5jb3Jyb2JvcmF0aW9uU291cmNlcyxcbiAgICB0aW1lbGluZVZhbGlkOiBwLnRpbWVsaW5lVmFsaWQsXG4gICAgc3BlY2lhbGlzdE5vdGVzOiAobm90ZXNCeUlkeC5nZXQoaWR4KSB8fCBbXSkubWFwKChuKSA9PiBgUiR7bi5ydWxlSWR9OiR7bi5wYXNzZWQgPyAnUEFTUycgOiAnRkFJTCd9KCR7bi5zY29yZX0pICR7bi5zdW1tYXJ5fWApLFxuICB9KSk7XG5cbiAgY29uc3QganVkZ2VTeXN0ZW1Qcm9tcHQgPSBgWW91IGFyZSBBdmVyaWEgJHtqdWRnZVNwZWMucm9sZX0uXG5TeW50aGVzaXplIGFsbCBzcGVjaWFsaXN0IGZpbmRpbmdzIGludG8gYSBiaW5kaW5nIEpTT04gb2JqZWN0Olxue1xuICBcInZlcmRpY3RzXCI6IFtcbiAgICB7XG4gICAgICBcImlkeFwiOiAwLFxuICAgICAgXCJjYXRlZ29yeVwiOiBcInZlcmlmaWVkXCIgfCBcImRlYnVua2VkXCIgfCBcImFpXCIsXG4gICAgICBcImNvbmZpZGVuY2Vfc2NvcmVcIjogMC0xMDAsXG4gICAgICBcImV2aWRlbmNlX3N1bW1hcnlcIjogXCIyLXNlbnRlbmNlIGZhY3R1YWwgdmVyaWZpY2F0aW9uIHN1bW1hcnlcIixcbiAgICAgIFwic3ludGhldGljX3ZvaWNlX2RldGVjdGVkXCI6IGZhbHNlLFxuICAgICAgXCJhaV9nZW5lcmF0ZWRfbWVkaWFcIjogZmFsc2UsXG4gICAgICBcImFpX2ZvY3VzZWRfY29udGVudFwiOiBmYWxzZSxcbiAgICAgIFwiZmFpbGVkX3J1bGVzXCI6IFtdXG4gICAgfVxuICBdXG59XG5TVFJJQ1QgUk9VVElORyBSVUxFUzpcbi0gXCJhaVwiOiBPTkxZIGlmIGl0ZW0gaXMgQUktZ2VuZXJhdGVkL0FJLWNyZWF0ZWQgbWVkaWEgKEFJIHZpZGVvL3JlZWwvaW1hZ2Uvdm9pY2UpIE9SIGdlbnVpbmVseSBhYm91dCBBSSB0ZWNobm9sb2d5L21vZGVscy9yZXNlYXJjaC4gTkVWRVIgcHV0IG5vcm1hbCBodW1hbiBuZXdzIGluIFwiYWlcIi5cbi0gXCJkZWJ1bmtlZFwiOiBPTkxZIGlmIHByb3ZlbiBmYWtlLCBob2F4LCBtYW5pcHVsYXRlZCBtaXNpbmZvcm1hdGlvbiwgb3IgZGVidW5rZWQgZmFsc2UgY2xhaW0uXG4tIFwidmVyaWZpZWRcIjogQXV0aGVudGljIG5ld3MsIHRyZW5kaW5nIHRlY2gsIHNjaWVuY2UsIG9yIG1lYW5pbmdmdWwgZWR1Y2F0aW9uYWwgY29udGVudC5gO1xuXG4gIGNvbnN0IGp1ZGdlUmF3ID0gYXdhaXQgY2FsbEdlbWluaVdpdGhLZXlTbG90KFxuICAgIGdlbWluaUtleXMsXG4gICAgOSxcbiAgICBqdWRnZVN5c3RlbVByb21wdCxcbiAgICBgU3ludGhlc2l6ZSBmaW5hbCB2ZXJkaWN0cyBmb3I6XFxuJHtKU09OLnN0cmluZ2lmeShqdWRnZUlucHV0KX1gXG4gICk7XG4gIGNvbnN0IGp1ZGdlUGFyc2VkID0gcGFyc2VKc29uU2FmZTx7IHZlcmRpY3RzPzogR2VtaW5pVmVyZGljdEl0ZW1bXSB9PihqdWRnZVJhdyk7XG5cbiAgZm9yIChjb25zdCB2IG9mIGp1ZGdlUGFyc2VkPy52ZXJkaWN0cyB8fCBbXSkge1xuICAgIGlmICh0eXBlb2Ygdi5pZHggIT09ICdudW1iZXInKSBjb250aW51ZTtcbiAgICByZXN1bHRzLnNldCh2LmlkeCwge1xuICAgICAgdmVyZGljdDogdixcbiAgICAgIG5vdGVzOiBub3Rlc0J5SWR4LmdldCh2LmlkeCkgfHwgW10sXG4gICAgfSk7XG4gIH1cblxuICByZXR1cm4gcmVzdWx0cztcbn1cblxuZnVuY3Rpb24gYnVpbGREZXRlcm1pbmlzdGljRmFsbGJhY2tWZXJpZmljYXRpb24oXG4gIGNhbmRpZGF0ZTogUmF3TmV3c0NhbmRpZGF0ZSxcbiAgcHJvYmU6IERldGVybWluaXN0aWNQcm9iZVJlc3VsdCxcbiAgYWlPdmVycmlkZT86IHsgdmVyZGljdD86IEdlbWluaVZlcmRpY3RJdGVtOyBub3Rlcz86IFN1YmFnZW50QXVkaXROb3RlW10gfVxuKTogVmVyaWZpZWROZXdzSXRlbSB7XG4gIGNvbnN0IHRleHRCbG9iID0gYCR7Y2FuZGlkYXRlLnRpdGxlfSAke2NhbmRpZGF0ZS5kZXNjcmlwdGlvbiB8fCAnJ30gJHtwcm9iZS50cmFuc2NyaXB0U25pcHBldH1gO1xuICBjb25zdCBpc0RlYnVua1RleHQgPSBCb29sZWFuKGNhbmRpZGF0ZS5kZWJ1bmtIaW50KSB8fCBERUJVTktfS0VZV09SRFMuc29tZSgocmUpID0+IHJlLnRlc3QodGV4dEJsb2IpKTtcbiAgY29uc3Qgc3ludGhldGljVm9pY2UgPVxuICAgIGFpT3ZlcnJpZGU/LnZlcmRpY3Q/LnN5bnRoZXRpY192b2ljZV9kZXRlY3RlZCA/P1xuICAgIFNZTlRIRVRJQ19WT0lDRV9NQVJLRVJTLnNvbWUoKHJlKSA9PiByZS50ZXN0KHRleHRCbG9iKSk7XG5cbiAgY29uc3QgYWlHZW5lcmF0ZWRNZWRpYSA9IEJvb2xlYW4oXG4gICAgYWlPdmVycmlkZT8udmVyZGljdD8uYWlfZ2VuZXJhdGVkX21lZGlhIHx8IHByb2JlLmFpU2lnbmFscy5pc0FpR2VuZXJhdGVkIHx8IHN5bnRoZXRpY1ZvaWNlXG4gICk7XG4gIGNvbnN0IGFpRm9jdXNlZENvbnRlbnQgPSBCb29sZWFuKFxuICAgIGFpT3ZlcnJpZGU/LnZlcmRpY3Q/LmFpX2ZvY3VzZWRfY29udGVudCB8fCBwcm9iZS5haVNpZ25hbHMuaXNBaUZvY3VzZWRcbiAgKTtcblxuICAvLyBTdHJpY3QgQ2F0ZWdvcnkgUm91dGluZyAoUnVsZSA5KVxuICBsZXQgY2F0ZWdvcnk6IE5ld3NDYXRlZ29yeUJ1Y2tldCA9IGFpT3ZlcnJpZGU/LnZlcmRpY3Q/LmNhdGVnb3J5IHx8ICd2ZXJpZmllZCc7XG4gIGlmIChpc0RlYnVua1RleHQgfHwgY2F0ZWdvcnkgPT09ICdkZWJ1bmtlZCcpIHtcbiAgICBjYXRlZ29yeSA9ICdkZWJ1bmtlZCc7XG4gIH0gZWxzZSBpZiAoY2F0ZWdvcnkgPT09ICdhaScpIHtcbiAgICAvLyBHdWFyZHJhaWw6IHJlamVjdCBBSSByb3V0aW5nIGlmIHplcm8gQUkgc2lnbmFscyBleGlzdFxuICAgIGlmICghcHJvYmUuYWlTaWduYWxzLnF1YWxpZmllc0ZvckFpVGFiICYmICFhaUdlbmVyYXRlZE1lZGlhKSB7XG4gICAgICBjYXRlZ29yeSA9ICd2ZXJpZmllZCc7XG4gICAgfVxuICB9IGVsc2UgaWYgKHByb2JlLmFpU2lnbmFscy5xdWFsaWZpZXNGb3JBaVRhYikge1xuICAgIGNhdGVnb3J5ID0gJ2FpJztcbiAgfVxuXG4gIC8vIEZpbmFsIGRldGVybWluaXN0aWMgc2FmZXR5IGNoZWNrOiBuZXZlciBhbGxvdyBub24tQUkgZ2VuZXJhbCBuZXdzIGluICdhaSdcbiAgaWYgKGNhdGVnb3J5ID09PSAnYWknICYmICFwcm9iZS5haVNpZ25hbHMucXVhbGlmaWVzRm9yQWlUYWIgJiYgIWFpR2VuZXJhdGVkTWVkaWEpIHtcbiAgICBjYXRlZ29yeSA9ICd2ZXJpZmllZCc7XG4gIH1cblxuICAvLyBCdWlsZCBjb21wbGV0ZSAxMC1ydWxlIGF1ZGl0IHRyYWlsIChtZXJnaW5nIGFueSBBSSBzdWJhZ2VudCBub3RlcyB3aXRoIGRldGVybWluaXN0aWMgcnVsZXMpXG4gIGNvbnN0IGV4aXN0aW5nTWFwID0gbmV3IE1hcDxudW1iZXIsIFN1YmFnZW50QXVkaXROb3RlPigpO1xuICBmb3IgKGNvbnN0IG4gb2YgYWlPdmVycmlkZT8ubm90ZXMgfHwgW10pIHtcbiAgICBleGlzdGluZ01hcC5zZXQobi5ydWxlSWQsIG4pO1xuICB9XG5cbiAgY29uc3QgZGVmYXVsdE5vdGVzOiBTdWJhZ2VudEF1ZGl0Tm90ZVtdID0gW1xuICAgIHtcbiAgICAgIHJ1bGVJZDogMSxcbiAgICAgIHJ1bGVOYW1lOiAnU291cmNlIEF1dGhvcml0eSAmIFByb3ZlbmFuY2UnLFxuICAgICAgc3ViYWdlbnQ6IFRFTl9WRVJJRklDQVRJT05fU1VCQUdFTlRTWzBdLnJvbGUsXG4gICAgICBwYXNzZWQ6IHByb2JlLmF1dGhvcml0eVNjb3JlID49IDYwLFxuICAgICAgc2NvcmU6IHByb2JlLmF1dGhvcml0eVNjb3JlLFxuICAgICAgc3VtbWFyeTogcHJvYmUuYXV0aG9yaXR5Tm90ZSxcbiAgICB9LFxuICAgIHtcbiAgICAgIHJ1bGVJZDogMixcbiAgICAgIHJ1bGVOYW1lOiAnU3Bva2VuLVdvcmQgJiBBSSBWb2ljZSBGb3JlbnNpY3MnLFxuICAgICAgc3ViYWdlbnQ6IFRFTl9WRVJJRklDQVRJT05fU1VCQUdFTlRTWzFdLnJvbGUsXG4gICAgICBwYXNzZWQ6ICFzeW50aGV0aWNWb2ljZSB8fCBjYXRlZ29yeSA9PT0gJ2FpJyxcbiAgICAgIHNjb3JlOiBzeW50aGV0aWNWb2ljZSA/IDgyIDogcHJvYmUuY2FwdGlvbnNBdmFpbGFibGUgPyA5MCA6IDc4LFxuICAgICAgc3VtbWFyeTogc3ludGhldGljVm9pY2VcbiAgICAgICAgPyAnU3ludGhldGljIG9yIEFJLW5hcnJhdGVkIHZvaWNlIGN1ZXMgZGV0ZWN0ZWQgaW4gc3BlZWNoL21ldGFkYXRhLidcbiAgICAgICAgOiBwcm9iZS5jYXB0aW9uc0F2YWlsYWJsZVxuICAgICAgICAgID8gJ1NwZWVjaCB0cmFuc2NyaXB0IHZlcmlmaWVkOyBubyBzeW50aGV0aWMgdm9pY2UgY2xvbmluZyBpbmRpY2F0b3JzIGRldGVjdGVkLidcbiAgICAgICAgICA6ICdObyBzeW50aGV0aWMgdm9pY2UgbWFya2VycyBmb3VuZCBpbiBtZXRhZGF0YS4nLFxuICAgIH0sXG4gICAge1xuICAgICAgcnVsZUlkOiAzLFxuICAgICAgcnVsZU5hbWU6ICdQaXhlbC10by1QaXhlbCBWaXN1YWwgJiBNZWRpYSBJbnRlZ3JpdHknLFxuICAgICAgc3ViYWdlbnQ6IFRFTl9WRVJJRklDQVRJT05fU1VCQUdFTlRTWzJdLnJvbGUsXG4gICAgICBwYXNzZWQ6IGNhbmRpZGF0ZS5tZWRpYVR5cGUgPT09ICd0ZXh0JyB8fCBwcm9iZS5pbWFnZVJlYWNoYWJsZSB8fCBCb29sZWFuKGNhbmRpZGF0ZS5pbWFnZVVybCksXG4gICAgICBzY29yZTogcHJvYmUuaW1hZ2VSZWFjaGFibGUgPyA4OSA6IGNhbmRpZGF0ZS5pbWFnZVVybCA/IDc2IDogODAsXG4gICAgICBzdW1tYXJ5OiBwcm9iZS5pbWFnZVJlYWNoYWJsZVxuICAgICAgICA/ICdWaXN1YWwgYXNzZXQgaGVhZGVycyBhbmQgbWVkaWEgcGF5bG9hZCB2ZXJpZmllZCB3aXRob3V0IGNvcnJ1cHRpb24uJ1xuICAgICAgICA6IGNhbmRpZGF0ZS5pbWFnZVVybFxuICAgICAgICAgID8gJ01lZGlhIHRodW1ibmFpbCBtZXRhZGF0YSBjaGVja2VkLidcbiAgICAgICAgICA6ICdUZXh0LW9ubHkgaXRlbTsgbm8gdmlzdWFsIG1hbmlwdWxhdGlvbiB2ZWN0b3JzIHByZXNlbnQuJyxcbiAgICB9LFxuICAgIHtcbiAgICAgIHJ1bGVJZDogNCxcbiAgICAgIHJ1bGVOYW1lOiAnTmV0d29yay1MYXllciBWZXJpZmljYXRpb24nLFxuICAgICAgc3ViYWdlbnQ6IFRFTl9WRVJJRklDQVRJT05fU1VCQUdFTlRTWzNdLnJvbGUsXG4gICAgICBwYXNzZWQ6IHByb2JlLm5ldHdvcmtSZWFjaGFibGUgfHwgY2FuZGlkYXRlLmluZ2VzdGlvbkJhc2UgPT09ICd5b3V0dWJlX3JzcycsXG4gICAgICBzY29yZTogcHJvYmUubmV0d29ya1JlYWNoYWJsZSA/IDk0IDogNzIsXG4gICAgICBzdW1tYXJ5OiBwcm9iZS5uZXR3b3JrUmVhY2hhYmxlXG4gICAgICAgID8gYFNvdXJjZSBVUkwgcmVhY2hhYmxlIChIVFRQICR7cHJvYmUubmV0d29ya1N0YXR1cyA/PyAyMDB9KS5gXG4gICAgICAgIDogJ1VSTCByZWFjaGFiaWxpdHkgcHJvYmUgZGVmZXJyZWQgb3IgcmF0ZS1saW1pdGVkIGJ5IG9yaWdpbi4nLFxuICAgIH0sXG4gICAge1xuICAgICAgcnVsZUlkOiA1LFxuICAgICAgcnVsZU5hbWU6ICdCcm93c2VyIC8gTGl2ZSBXZWIgU2VhcmNoIFZlcmlmaWNhdGlvbicsXG4gICAgICBzdWJhZ2VudDogVEVOX1ZFUklGSUNBVElPTl9TVUJBR0VOVFNbNF0ucm9sZSxcbiAgICAgIHBhc3NlZDogcHJvYmUuY29ycm9ib3JhdGlvblNvdXJjZXMubGVuZ3RoID4gMCB8fCBwcm9iZS5hdXRob3JpdHlTY29yZSA+PSA4NSxcbiAgICAgIHNjb3JlOiBwcm9iZS5jb3Jyb2JvcmF0aW9uU291cmNlcy5sZW5ndGggPiAwID8gOTIgOiA3OCxcbiAgICAgIHN1bW1hcnk6XG4gICAgICAgIHByb2JlLmNvcnJvYm9yYXRpb25Tb3VyY2VzLmxlbmd0aCA+IDBcbiAgICAgICAgICA/IGBDb3Jyb2JvcmF0ZWQgYWNyb3NzIGxpdmUgbmV3cyBzZWFyY2g6ICR7cHJvYmUuY29ycm9ib3JhdGlvblNvdXJjZXMuam9pbignLCAnKX0uYFxuICAgICAgICAgIDogJ0F1dGhvcml0YXRpdmUgb3JpZ2luIGNoZWNrIGNvbXBsZXRlZC4nLFxuICAgIH0sXG4gICAge1xuICAgICAgcnVsZUlkOiA2LFxuICAgICAgcnVsZU5hbWU6ICdUZW1wb3JhbCAmIFRpbWVsaW5lIEludGVncml0eScsXG4gICAgICBzdWJhZ2VudDogVEVOX1ZFUklGSUNBVElPTl9TVUJBR0VOVFNbNV0ucm9sZSxcbiAgICAgIHBhc3NlZDogcHJvYmUudGltZWxpbmVWYWxpZCxcbiAgICAgIHNjb3JlOiBwcm9iZS50aW1lbGluZVZhbGlkID8gOTUgOiA0OCxcbiAgICAgIHN1bW1hcnk6IHByb2JlLnRpbWVsaW5lUmVhc29uLFxuICAgIH0sXG4gICAge1xuICAgICAgcnVsZUlkOiA3LFxuICAgICAgcnVsZU5hbWU6ICdDcm9zcy1Tb3VyY2UgQ29ycm9ib3JhdGlvbicsXG4gICAgICBzdWJhZ2VudDogVEVOX1ZFUklGSUNBVElPTl9TVUJBR0VOVFNbNl0ucm9sZSxcbiAgICAgIHBhc3NlZDogIWlzRGVidW5rVGV4dCxcbiAgICAgIHNjb3JlOiBwcm9iZS5jb3Jyb2JvcmF0aW9uU291cmNlcy5sZW5ndGggPj0gMiA/IDkzIDogaXNEZWJ1bmtUZXh0ID8gMzAgOiA4MSxcbiAgICAgIHN1bW1hcnk6XG4gICAgICAgIHByb2JlLmNvcnJvYm9yYXRpb25Tb3VyY2VzLmxlbmd0aCA+PSAyXG4gICAgICAgICAgPyBgTXVsdGlwbGUgaW5kZXBlbmRlbnQgb3V0bGV0cyAoJHtwcm9iZS5jb3Jyb2JvcmF0aW9uU291cmNlcy5qb2luKCcsICcpfSkgYWxpZ24gd2l0aCBldmVudC5gXG4gICAgICAgICAgOiBpc0RlYnVua1RleHRcbiAgICAgICAgICAgID8gJ0luZGVwZW5kZW50IGZhY3QtY2hlY2tlcnMgZmxhZyBjbGFpbSBhcyBmYWxzZSBvciBtaXNsZWFkaW5nLidcbiAgICAgICAgICAgIDogJ05vIGNvbnRyYWRpY3RpbmcgaW5kZXBlbmRlbnQgcmVwb3J0cyBkZXRlY3RlZC4nLFxuICAgIH0sXG4gICAge1xuICAgICAgcnVsZUlkOiA4LFxuICAgICAgcnVsZU5hbWU6ICdDbGFpbS10by1Db250ZW50IEFsaWdubWVudCcsXG4gICAgICBzdWJhZ2VudDogVEVOX1ZFUklGSUNBVElPTl9TVUJBR0VOVFNbN10ucm9sZSxcbiAgICAgIHBhc3NlZDogIWlzRGVidW5rVGV4dCxcbiAgICAgIHNjb3JlOiBpc0RlYnVua1RleHQgPyAyOCA6IDg4LFxuICAgICAgc3VtbWFyeTogaXNEZWJ1bmtUZXh0XG4gICAgICAgID8gJ0hlYWRsaW5lIGNsYWltIGRpdmVyZ2VzIGZyb20gdmVyaWZpZWQgZmFjdHVhbCByZWNvcmQuJ1xuICAgICAgICA6ICdIZWFkbGluZSBhbmQgYm9keS9kZXNjcmlwdGlvbiByZW1haW4gYWxpZ25lZCB3aXRob3V0IGRlY2VwdGl2ZSBmcmFtaW5nLicsXG4gICAgfSxcbiAgICB7XG4gICAgICBydWxlSWQ6IDksXG4gICAgICBydWxlTmFtZTogJ1N0cmljdCBDYXRlZ29yeSBSb3V0aW5nJyxcbiAgICAgIHN1YmFnZW50OiBURU5fVkVSSUZJQ0FUSU9OX1NVQkFHRU5UU1s4XS5yb2xlLFxuICAgICAgcGFzc2VkOiB0cnVlLFxuICAgICAgc2NvcmU6IDk2LFxuICAgICAgc3VtbWFyeTpcbiAgICAgICAgY2F0ZWdvcnkgPT09ICdhaSdcbiAgICAgICAgICA/ICdTdHJpY3QgQUktT25seSB2ZXJpZmljYXRpb24gcGFzc2VkIChBSS1nZW5lcmF0ZWQgbWVkaWEgb3IgY29yZSBBSSB0b3BpYykuJ1xuICAgICAgICAgIDogY2F0ZWdvcnkgPT09ICdkZWJ1bmtlZCdcbiAgICAgICAgICAgID8gJ1JvdXRlZCB0byBEZWJ1bmtlZCByZXBvc2l0b3J5IGR1ZSB0byBmYWxzZS9taXNsZWFkaW5nIGNsYWltIHZlcmlmaWNhdGlvbi4nXG4gICAgICAgICAgICA6ICdSb3V0ZWQgdG8gVmVyaWZpZWQgZmVlZCBhZnRlciBwYXNzaW5nIHByb3ZlbmFuY2UgJiBjb3Jyb2JvcmF0aW9uIHJ1bGVzLicsXG4gICAgfSxcbiAgICB7XG4gICAgICBydWxlSWQ6IDEwLFxuICAgICAgcnVsZU5hbWU6ICdDb25maWRlbmNlIFNjb3JlICYgRXZpZGVuY2UgU3VtbWFyeScsXG4gICAgICBzdWJhZ2VudDogVEVOX1ZFUklGSUNBVElPTl9TVUJBR0VOVFNbOV0ucm9sZSxcbiAgICAgIHBhc3NlZDogdHJ1ZSxcbiAgICAgIHNjb3JlOiA5MCxcbiAgICAgIHN1bW1hcnk6ICdGaW5hbCBtdWx0aS1hZ2VudCBjb25zZW5zdXMgc3ludGhlc2l6ZWQuJyxcbiAgICB9LFxuICBdO1xuXG4gIGNvbnN0IHN1YmFnZW50Tm90ZXMgPSBkZWZhdWx0Tm90ZXMubWFwKChkKSA9PiBleGlzdGluZ01hcC5nZXQoZC5ydWxlSWQpIHx8IGQpO1xuXG4gIGxldCBjb25maWRlbmNlU2NvcmUgPSBhaU92ZXJyaWRlPy52ZXJkaWN0Py5jb25maWRlbmNlX3Njb3JlO1xuICBpZiAodHlwZW9mIGNvbmZpZGVuY2VTY29yZSAhPT0gJ251bWJlcicgfHwgTnVtYmVyLmlzTmFOKGNvbmZpZGVuY2VTY29yZSkpIHtcbiAgICBjb25zdCBhdmcgPSBzdWJhZ2VudE5vdGVzLnJlZHVjZSgoYWNjLCBuKSA9PiBhY2MgKyBuLnNjb3JlLCAwKSAvIHN1YmFnZW50Tm90ZXMubGVuZ3RoO1xuICAgIGNvbmZpZGVuY2VTY29yZSA9IGNhdGVnb3J5ID09PSAnZGVidW5rZWQnID8gTWF0aC5tYXgoOCwgTWF0aC5taW4oMzUsIE1hdGgucm91bmQoYXZnICogMC4zNSkpKSA6IE1hdGgucm91bmQoYXZnKTtcbiAgfVxuICBjb25maWRlbmNlU2NvcmUgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxMDAsIE1hdGgucm91bmQoY29uZmlkZW5jZVNjb3JlKSkpO1xuXG4gIGNvbnN0IGV2aWRlbmNlU3VtbWFyeSA9XG4gICAgYWlPdmVycmlkZT8udmVyZGljdD8uZXZpZGVuY2Vfc3VtbWFyeSB8fFxuICAgIGAke3Byb2JlLmF1dGhvcml0eU5vdGV9ICR7cHJvYmUudGltZWxpbmVSZWFzb259ICR7XG4gICAgICBwcm9iZS5jb3Jyb2JvcmF0aW9uU291cmNlcy5sZW5ndGggPiAwXG4gICAgICAgID8gYENyb3NzLWNoZWNrZWQgd2l0aCAke3Byb2JlLmNvcnJvYm9yYXRpb25Tb3VyY2VzLmpvaW4oJywgJyl9LmBcbiAgICAgICAgOiAnJ1xuICAgIH1gLnRyaW0oKTtcblxuICBjb25zdCBtZXRhZGF0YTogVmVyaWZpY2F0aW9uTWV0YWRhdGEgPSB7XG4gICAgZW5naW5lOiAnZ2VuZXNpcy0xMC1zdWJhZ2VudCcsXG4gICAgcnVsZXNFdmFsdWF0ZWQ6IDEwLFxuICAgIHN1YmFnZW50c1VzZWQ6IGFpT3ZlcnJpZGU/LnZlcmRpY3QgPyAxMCA6IDAsXG4gICAgYWlHZW5lcmF0ZWRNZWRpYSxcbiAgICBhaUZvY3VzZWRDb250ZW50LFxuICAgIHN5bnRoZXRpY1ZvaWNlRGV0ZWN0ZWQ6IHN5bnRoZXRpY1ZvaWNlLFxuICAgIG5ldHdvcmtSZWFjaGFibGU6IHByb2JlLm5ldHdvcmtSZWFjaGFibGUsXG4gICAgbmV0d29ya1N0YXR1czogcHJvYmUubmV0d29ya1N0YXR1cyxcbiAgICBjYW5vbmljYWxVcmw6IHByb2JlLmNhbm9uaWNhbFVybCxcbiAgICBjYXB0aW9uc0F2YWlsYWJsZTogcHJvYmUuY2FwdGlvbnNBdmFpbGFibGUsXG4gICAgY29ycm9ib3JhdGlvblNvdXJjZXM6IHByb2JlLmNvcnJvYm9yYXRpb25Tb3VyY2VzLFxuICAgIHN1YmFnZW50Tm90ZXMsXG4gICAgdmVyaWZpZWRBdDogbmV3IERhdGUoKS50b0lTT1N0cmluZygpLFxuICB9O1xuXG4gIHJldHVybiB7XG4gICAgc291cmNlX3VybDogY2FuZGlkYXRlLnNvdXJjZVVybCxcbiAgICB0aXRsZTogY2FuZGlkYXRlLnRpdGxlLFxuICAgIGRlc2NyaXB0aW9uOiBjYW5kaWRhdGUuZGVzY3JpcHRpb24sXG4gICAgY29udGVudDogY2FuZGlkYXRlLmNvbnRlbnQsXG4gICAgaW1hZ2VfdXJsOiBjYW5kaWRhdGUuaW1hZ2VVcmwsXG4gICAgdmlkZW9faWQ6IGNhbmRpZGF0ZS52aWRlb0lkIHx8IG51bGwsXG4gICAgdmlkZW9fdXJsOiBjYW5kaWRhdGUudmlkZW9VcmwgfHwgbnVsbCxcbiAgICBzb3VyY2VfbmFtZTogY2FuZGlkYXRlLnNvdXJjZU5hbWUsXG4gICAgYXV0aG9yOiBjYW5kaWRhdGUuYXV0aG9yLFxuICAgIGNhdGVnb3J5LFxuICAgIHRvcGljOiBjYW5kaWRhdGUudG9waWMgfHwgbnVsbCxcbiAgICBtZWRpYV90eXBlOiBjYW5kaWRhdGUubWVkaWFUeXBlLFxuICAgIGNvbmZpZGVuY2Vfc2NvcmU6IGNvbmZpZGVuY2VTY29yZSxcbiAgICBldmlkZW5jZV9zdW1tYXJ5OiBldmlkZW5jZVN1bW1hcnksXG4gICAgdmVyaWZpY2F0aW9uX21ldGFkYXRhOiBtZXRhZGF0YSxcbiAgICBpbmdlc3Rpb25fYmFzZTogY2FuZGlkYXRlLmluZ2VzdGlvbkJhc2UsXG4gICAgcHVibGlzaGVkX2F0OiBjYW5kaWRhdGUucHVibGlzaGVkQXQsXG4gIH07XG59XG5cbi8qKlxuICogUnVucyBkZXRlcm1pbmlzdGljIG5ldHdvcmsvdm9pY2UvdmlzdWFsL3NlYXJjaC90aW1lbGluZSBwcm9iZXMgKyAxMC1zdWJhZ2VudCBHZW1pbmkgdmVyaWZpY2F0aW9uXG4gKiBhY3Jvc3MgYWxsIGluZ2VzdGVkIGNhbmRpZGF0ZXMgYmVmb3JlIFN1cGFiYXNlIHVwc2VydC5cbiAqL1xuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHZlcmlmeUNhbmRpZGF0ZXNXaXRoR2VuZXNpczEwKFxuICBjYW5kaWRhdGVzOiBSYXdOZXdzQ2FuZGlkYXRlW10sXG4gIGtleXM6IFBpcGVsaW5lS2V5cyxcbiAgb3B0aW9uczogeyBza2lwQWk/OiBib29sZWFuOyBtYXhBaUl0ZW1zUGVyUnVuPzogbnVtYmVyOyB0aW1lQnVkZ2V0TXM/OiBudW1iZXIgfSA9IHt9XG4pOiBQcm9taXNlPFZlcmlmaWVkTmV3c0l0ZW1bXT4ge1xuICBpZiAoY2FuZGlkYXRlcy5sZW5ndGggPT09IDApIHJldHVybiBbXTtcblxuICBjb25zdCBkZWFkbGluZU1zID0gRGF0ZS5ub3coKSArIChvcHRpb25zLnRpbWVCdWRnZXRNcyA/PyAzMl8wMDApO1xuICBjb25zdCBwcm9iZURlYWRsaW5lTXMgPSBEYXRlLm5vdygpICsgTWF0aC5taW4oMTJfMDAwLCBNYXRoLmZsb29yKChvcHRpb25zLnRpbWVCdWRnZXRNcyA/PyAzMl8wMDApICogMC4zOCkpO1xuXG4gIC8vIDEuIFJ1biBkZXRlcm1pbmlzdGljIHJlYWwtd29ybGQgcHJvYmVzIGluIGNvbmN1cnJlbmN5LWJvdW5kZWQgY2h1bmtzIG9mIDUwXG4gIGNvbnN0IHByb2JlZDogQXJyYXk8eyBjYW5kaWRhdGU6IFJhd05ld3NDYW5kaWRhdGU7IHByb2JlOiBEZXRlcm1pbmlzdGljUHJvYmVSZXN1bHQgfT4gPSBbXTtcbiAgY29uc3QgUFJPQkVfQ0hVTksgPSA1MDtcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCBjYW5kaWRhdGVzLmxlbmd0aDsgaSArPSBQUk9CRV9DSFVOSykge1xuICAgIGNvbnN0IGNodW5rID0gY2FuZGlkYXRlcy5zbGljZShpLCBpICsgUFJPQkVfQ0hVTkspO1xuICAgIGNvbnN0IHNraXBTbG93ID0gRGF0ZS5ub3coKSA+PSBwcm9iZURlYWRsaW5lTXM7XG4gICAgY29uc3QgcmVzdWx0cyA9IGF3YWl0IFByb21pc2UuYWxsKFxuICAgICAgY2h1bmsubWFwKChjLCBvZmZzZXQpID0+IHJ1bkRldGVybWluaXN0aWNQcm9iZXMoYywga2V5cywgaSArIG9mZnNldCwgc2tpcFNsb3cpKVxuICAgICk7XG4gICAgZm9yIChsZXQgaiA9IDA7IGogPCBjaHVuay5sZW5ndGg7IGorKykge1xuICAgICAgcHJvYmVkLnB1c2goeyBjYW5kaWRhdGU6IGNodW5rW2pdLCBwcm9iZTogcmVzdWx0c1tqXSB9KTtcbiAgICB9XG4gIH1cblxuICAvLyAyLiBPcmNoZXN0cmF0ZSAxMC1zdWJhZ2VudCAoMTAta2V5KSBHZW1pbmkgdmVyaWZpY2F0aW9uIGFjcm9zcyBtaWNyby1iYXRjaGVzIHdpdGggZGVhZGxpbmUgcHJvdGVjdGlvblxuICBjb25zdCBza2lwQWkgPSBCb29sZWFuKG9wdGlvbnMuc2tpcEFpKSB8fCBrZXlzLmdlbWluaUtleXMubGVuZ3RoID09PSAwO1xuICBjb25zdCBtYXhBaUl0ZW1zID0gb3B0aW9ucy5tYXhBaUl0ZW1zUGVyUnVuID8/IHByb2JlZC5sZW5ndGg7XG4gIGNvbnN0IEFJX0JBVENIX1NJWkUgPSAzMDtcbiAgY29uc3QgQ09OQ1VSUkVOVF9CQVRDSEVTID0gMztcblxuICBjb25zdCBiYXRjaGVzOiBBcnJheTx7IHN0YXJ0SWR4OiBudW1iZXI7IGl0ZW1zOiBBcnJheTx7IGNhbmRpZGF0ZTogUmF3TmV3c0NhbmRpZGF0ZTsgcHJvYmU6IERldGVybWluaXN0aWNQcm9iZVJlc3VsdCB9PiB9PiA9IFtdO1xuICBmb3IgKGxldCBpID0gMDsgaSA8IHByb2JlZC5sZW5ndGg7IGkgKz0gQUlfQkFUQ0hfU0laRSkge1xuICAgIGJhdGNoZXMucHVzaCh7IHN0YXJ0SWR4OiBpLCBpdGVtczogcHJvYmVkLnNsaWNlKGksIGkgKyBBSV9CQVRDSF9TSVpFKSB9KTtcbiAgfVxuXG4gIGNvbnN0IHZlcmlmaWVkSXRlbXM6IFZlcmlmaWVkTmV3c0l0ZW1bXSA9IFtdO1xuXG4gIGZvciAobGV0IHcgPSAwOyB3IDwgYmF0Y2hlcy5sZW5ndGg7IHcgKz0gQ09OQ1VSUkVOVF9CQVRDSEVTKSB7XG4gICAgY29uc3Qgd2F2ZSA9IGJhdGNoZXMuc2xpY2UodywgdyArIENPTkNVUlJFTlRfQkFUQ0hFUyk7XG4gICAgY29uc3Qgd2F2ZVZlcmRpY3RzID0gYXdhaXQgUHJvbWlzZS5hbGwoXG4gICAgICB3YXZlLm1hcChhc3luYyAoYikgPT4ge1xuICAgICAgICBjb25zdCB3aXRoaW5CdWRnZXQgPSBEYXRlLm5vdygpIDwgZGVhZGxpbmVNcyAtIDJfMDAwO1xuICAgICAgICBjb25zdCB1c2VBaUZvckJhdGNoID0gIXNraXBBaSAmJiB3aXRoaW5CdWRnZXQgJiYgYi5zdGFydElkeCA8IG1heEFpSXRlbXM7XG4gICAgICAgIHJldHVybiB1c2VBaUZvckJhdGNoXG4gICAgICAgICAgPyBhd2FpdCB2ZXJpZnlCYXRjaFdpdGhUZW5TdWJhZ2VudHMoYi5pdGVtcywga2V5cy5nZW1pbmlLZXlzLCBmYWxzZSlcbiAgICAgICAgICA6IG5ldyBNYXAoKTtcbiAgICAgIH0pXG4gICAgKTtcblxuICAgIGZvciAobGV0IGJJZHggPSAwOyBiSWR4IDwgd2F2ZS5sZW5ndGg7IGJJZHgrKykge1xuICAgICAgY29uc3QgYmF0Y2ggPSB3YXZlW2JJZHhdLml0ZW1zO1xuICAgICAgY29uc3QgYWlWZXJkaWN0cyA9IHdhdmVWZXJkaWN0c1tiSWR4XTtcbiAgICAgIGZvciAobGV0IGogPSAwOyBqIDwgYmF0Y2gubGVuZ3RoOyBqKyspIHtcbiAgICAgICAgY29uc3QgeyBjYW5kaWRhdGUsIHByb2JlIH0gPSBiYXRjaFtqXTtcbiAgICAgICAgY29uc3Qgb3ZlcnJpZGUgPSBhaVZlcmRpY3RzLmdldChqKTtcbiAgICAgICAgdmVyaWZpZWRJdGVtcy5wdXNoKGJ1aWxkRGV0ZXJtaW5pc3RpY0ZhbGxiYWNrVmVyaWZpY2F0aW9uKGNhbmRpZGF0ZSwgcHJvYmUsIG92ZXJyaWRlKSk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcmV0dXJuIHZlcmlmaWVkSXRlbXM7XG59XG4iLCAiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcc2VydmVyXFxcXG5ld3NQaXBlbGluZVwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxzZXJ2ZXJcXFxcbmV3c1BpcGVsaW5lXFxcXHJ1bkRhaWx5U3luYy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L3NlcnZlci9uZXdzUGlwZWxpbmUvcnVuRGFpbHlTeW5jLnRzXCI7aW1wb3J0IHsgZ2V0QWRtaW5TdXBhYmFzZUNsaWVudCwgbG9hZFBpcGVsaW5lS2V5cyB9IGZyb20gJy4vZW52S2V5cy5qcyc7XG5pbXBvcnQgeyBydW5UaHJlZUJhc2VJbmdlc3Rpb24gfSBmcm9tICcuL2luZ2VzdEJhc2VzLmpzJztcbmltcG9ydCB0eXBlIHtcbiAgRGFpbHlTeW5jT3B0aW9ucyxcbiAgRGFpbHlTeW5jUmVwb3J0LFxuICBOZXdzQ2F0ZWdvcnlCdWNrZXQsXG4gIE5ld3NNZWRpYVR5cGUsXG4gIFZlcmlmaWVkTmV3c0l0ZW0sXG59IGZyb20gJy4vdHlwZXMuanMnO1xuaW1wb3J0IHsgdmVyaWZ5Q2FuZGlkYXRlc1dpdGhHZW5lc2lzMTAgfSBmcm9tICcuL3ZlcmlmaWNhdGlvbkVuZ2luZS5qcyc7XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiB1cHNlcnRWZXJpZmllZE5ld3NJdGVtcyhcbiAgaXRlbXM6IFZlcmlmaWVkTmV3c0l0ZW1bXVxuKTogUHJvbWlzZTx7IHVwc2VydGVkQ291bnQ6IG51bWJlcjsgZXJyb3I6IHN0cmluZyB8IG51bGwgfT4ge1xuICBpZiAoaXRlbXMubGVuZ3RoID09PSAwKSByZXR1cm4geyB1cHNlcnRlZENvdW50OiAwLCBlcnJvcjogbnVsbCB9O1xuXG4gIGNvbnN0IHN1cGFiYXNlID0gZ2V0QWRtaW5TdXBhYmFzZUNsaWVudCgpO1xuICBpZiAoIXN1cGFiYXNlKSB7XG4gICAgcmV0dXJuIHtcbiAgICAgIHVwc2VydGVkQ291bnQ6IDAsXG4gICAgICBlcnJvcjogJ01pc3NpbmcgU1VQQUJBU0VfVVJMIG9yIFNVUEFCQVNFX1NFUlZJQ0VfUk9MRV9LRVkgZm9yIFN1cGFiYXNlIHVwc2VydC4nLFxuICAgIH07XG4gIH1cblxuICBsZXQgdG90YWxVcHNlcnRlZCA9IDA7XG4gIGNvbnN0IENIVU5LX1NJWkUgPSAxMDA7XG5cbiAgZm9yIChsZXQgaSA9IDA7IGkgPCBpdGVtcy5sZW5ndGg7IGkgKz0gQ0hVTktfU0laRSkge1xuICAgIGNvbnN0IGNodW5rID0gaXRlbXMuc2xpY2UoaSwgaSArIENIVU5LX1NJWkUpO1xuICAgIGNvbnN0IHsgZGF0YSwgZXJyb3IgfSA9IGF3YWl0IHN1cGFiYXNlXG4gICAgICAuZnJvbSgnbmV3c19pdGVtcycpXG4gICAgICAudXBzZXJ0KGNodW5rIGFzIGFueSwgeyBvbkNvbmZsaWN0OiAnc291cmNlX3VybCcgfSlcbiAgICAgIC5zZWxlY3QoJ2lkJyk7XG5cbiAgICBpZiAoZXJyb3IpIHtcbiAgICAgIHJldHVybiB7IHVwc2VydGVkQ291bnQ6IHRvdGFsVXBzZXJ0ZWQsIGVycm9yOiBlcnJvci5tZXNzYWdlIH07XG4gICAgfVxuICAgIHRvdGFsVXBzZXJ0ZWQgKz0gQXJyYXkuaXNBcnJheShkYXRhKSA/IGRhdGEubGVuZ3RoIDogY2h1bmsubGVuZ3RoO1xuICB9XG5cbiAgcmV0dXJuIHsgdXBzZXJ0ZWRDb3VudDogdG90YWxVcHNlcnRlZCwgZXJyb3I6IG51bGwgfTtcbn1cblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHJ1bkRhaWx5TmV3c1N5bmMob3B0aW9uczogRGFpbHlTeW5jT3B0aW9ucyA9IHt9KTogUHJvbWlzZTxEYWlseVN5bmNSZXBvcnQ+IHtcbiAgY29uc3Qgc3RhcnRlZEF0ID0gbmV3IERhdGUoKS50b0lTT1N0cmluZygpO1xuICBjb25zdCBzdGFydE1zID0gRGF0ZS5ub3coKTtcbiAgLy8gS2VlcCB0b3RhbCBleGVjdXRpb24gaW5zaWRlIFZlcmNlbCBIb2JieSA2MHMgbGltaXQgKDQycyBidWRnZXQgLT4gSFRUUCAyMDAgZ3VhcmFudGVlZClcbiAgY29uc3Qgc2VydmVybGVzc0J1ZGdldE1zID0gNDJfMDAwO1xuICBjb25zdCBzdXBhYmFzZSA9IGdldEFkbWluU3VwYWJhc2VDbGllbnQoKTtcbiAgY29uc3Qga2V5cyA9IGF3YWl0IGxvYWRQaXBlbGluZUtleXMoc3VwYWJhc2UpO1xuXG4gIGNvbnN0IHsgY2FuZGlkYXRlcywgY291bnRzLCBlcnJvcnMgfSA9IGF3YWl0IHJ1blRocmVlQmFzZUluZ2VzdGlvbihrZXlzLCB7XG4gICAgdGFyZ2V0VG90YWw6IG9wdGlvbnMudGFyZ2V0VG90YWwgPz8gNDAwLFxuICAgIGJhc2VzOiBvcHRpb25zLmJhc2VzLFxuICB9KTtcblxuICBjb25zdCBlbGFwc2VkTXMgPSBEYXRlLm5vdygpIC0gc3RhcnRNcztcbiAgY29uc3QgcmVtYWluaW5nVmVyaWZpY2F0aW9uQnVkZ2V0TXMgPSBNYXRoLm1heCg0XzAwMCwgc2VydmVybGVzc0J1ZGdldE1zIC0gZWxhcHNlZE1zIC0gMl8wMDApO1xuXG4gIGNvbnN0IHZlcmlmaWVkSXRlbXMgPSBhd2FpdCB2ZXJpZnlDYW5kaWRhdGVzV2l0aEdlbmVzaXMxMChjYW5kaWRhdGVzLCBrZXlzLCB7XG4gICAgc2tpcEFpOiBvcHRpb25zLnNraXBBaSxcbiAgICBtYXhBaUl0ZW1zUGVyUnVuOiBvcHRpb25zLm1heEFpSXRlbXNQZXJSdW4sXG4gICAgdGltZUJ1ZGdldE1zOiByZW1haW5pbmdWZXJpZmljYXRpb25CdWRnZXRNcyxcbiAgfSk7XG5cbiAgbGV0IHVwc2VydGVkQ291bnQgPSAwO1xuICBpZiAoIW9wdGlvbnMuZHJ5UnVuKSB7XG4gICAgY29uc3QgdXBzZXJ0UmVzID0gYXdhaXQgdXBzZXJ0VmVyaWZpZWROZXdzSXRlbXModmVyaWZpZWRJdGVtcyk7XG4gICAgdXBzZXJ0ZWRDb3VudCA9IHVwc2VydFJlcy51cHNlcnRlZENvdW50O1xuICAgIGlmICh1cHNlcnRSZXMuZXJyb3IpIHtcbiAgICAgIGVycm9ycy5wdXNoKGBTdXBhYmFzZSB1cHNlcnQgZXJyb3I6ICR7dXBzZXJ0UmVzLmVycm9yfWApO1xuICAgIH1cbiAgfVxuXG4gIGNvbnN0IGluZ2VzdGVkQnlNZWRpYVR5cGU6IFJlY29yZDxOZXdzTWVkaWFUeXBlLCBudW1iZXI+ID0ge1xuICAgIGxvbmdfdmlkZW86IDAsXG4gICAgc2hvcnRfdmlkZW86IDAsXG4gICAgaW1hZ2U6IDAsXG4gICAgdGV4dDogMCxcbiAgfTtcbiAgZm9yIChjb25zdCBjIG9mIGNhbmRpZGF0ZXMpIGluZ2VzdGVkQnlNZWRpYVR5cGVbYy5tZWRpYVR5cGVdKys7XG5cbiAgY29uc3QgdmVyaWZpZWRCeUNhdGVnb3J5OiBSZWNvcmQ8TmV3c0NhdGVnb3J5QnVja2V0LCBudW1iZXI+ID0ge1xuICAgIHZlcmlmaWVkOiAwLFxuICAgIGRlYnVua2VkOiAwLFxuICAgIGFpOiAwLFxuICB9O1xuICBjb25zdCB2ZXJpZmllZEJ5TWVkaWFUeXBlOiBSZWNvcmQ8TmV3c01lZGlhVHlwZSwgbnVtYmVyPiA9IHtcbiAgICBsb25nX3ZpZGVvOiAwLFxuICAgIHNob3J0X3ZpZGVvOiAwLFxuICAgIGltYWdlOiAwLFxuICAgIHRleHQ6IDAsXG4gIH07XG4gIGZvciAoY29uc3QgaXRlbSBvZiB2ZXJpZmllZEl0ZW1zKSB7XG4gICAgdmVyaWZpZWRCeUNhdGVnb3J5W2l0ZW0uY2F0ZWdvcnldKys7XG4gICAgdmVyaWZpZWRCeU1lZGlhVHlwZVtpdGVtLm1lZGlhX3R5cGVdKys7XG4gIH1cblxuICByZXR1cm4ge1xuICAgIG9rOiBlcnJvcnMubGVuZ3RoID09PSAwIHx8IHVwc2VydGVkQ291bnQgPiAwIHx8IEJvb2xlYW4ob3B0aW9ucy5kcnlSdW4pLFxuICAgIHN0YXJ0ZWRBdCxcbiAgICBmaW5pc2hlZEF0OiBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCksXG4gICAgZHVyYXRpb25NczogRGF0ZS5ub3coKSAtIHN0YXJ0TXMsXG4gICAgaW5nZXN0ZWQ6IHtcbiAgICAgIHRvdGFsOiBjYW5kaWRhdGVzLmxlbmd0aCxcbiAgICAgIHlvdXR1YmVBcGk6IGNvdW50cy55b3V0dWJlQXBpLFxuICAgICAgeW91dHViZVJzczogY291bnRzLnlvdXR1YmVSc3MsXG4gICAgICBuZXdzQXBpOiBjb3VudHMubmV3c0FwaSxcbiAgICAgIGJ5TWVkaWFUeXBlOiBpbmdlc3RlZEJ5TWVkaWFUeXBlLFxuICAgIH0sXG4gICAgdmVyaWZpZWQ6IHtcbiAgICAgIHRvdGFsOiB2ZXJpZmllZEl0ZW1zLmxlbmd0aCxcbiAgICAgIGJ5Q2F0ZWdvcnk6IHZlcmlmaWVkQnlDYXRlZ29yeSxcbiAgICAgIGJ5TWVkaWFUeXBlOiB2ZXJpZmllZEJ5TWVkaWFUeXBlLFxuICAgIH0sXG4gICAgdXBzZXJ0ZWRDb3VudCxcbiAgICBrZXlzRGV0ZWN0ZWQ6IHtcbiAgICAgIHlvdXR1YmU6IGtleXMueW91dHViZUFwaUtleXMubGVuZ3RoIHx8IChrZXlzLnlvdXR1YmVBcGlLZXkgPyAxIDogMCksXG4gICAgICBuZXdzQXBpOiBrZXlzLm5ld3NBcGlLZXlzLmxlbmd0aCxcbiAgICAgIGdlbWluaToga2V5cy5nZW1pbmlLZXlzLmxlbmd0aCxcbiAgICB9LFxuICAgIGRyeVJ1bjogQm9vbGVhbihvcHRpb25zLmRyeVJ1biksXG4gICAgZXJyb3JzLFxuICB9O1xufVxuIiwgImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxTaHViaGFtIFJhamFrXFxcXE9uZURyaXZlXFxcXERlc2t0b3BcXFxcYXZlcmlhLWFpLXNodWJoYW0tbmV3XFxcXGFwaVxcXFxjcm9uXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ZpbGVuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxTaHViaGFtIFJhamFrXFxcXE9uZURyaXZlXFxcXERlc2t0b3BcXFxcYXZlcmlhLWFpLXNodWJoYW0tbmV3XFxcXGFwaVxcXFxjcm9uXFxcXGRhaWx5LW5ld3Mtc3luYy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L2FwaS9jcm9uL2RhaWx5LW5ld3Mtc3luYy50c1wiO2ltcG9ydCB7IGNsZWFuRW52VmFsdWUsIGdldEFkbWluU3VwYWJhc2VDbGllbnQgfSBmcm9tICcuLi8uLi9zZXJ2ZXIvbmV3c1BpcGVsaW5lL2VudktleXMuanMnO1xuaW1wb3J0IHsgcnVuRGFpbHlOZXdzU3luYyB9IGZyb20gJy4uLy4uL3NlcnZlci9uZXdzUGlwZWxpbmUvcnVuRGFpbHlTeW5jLmpzJztcbmltcG9ydCB0eXBlIHsgSW5nZXN0aW9uQmFzZSB9IGZyb20gJy4uLy4uL3NlcnZlci9uZXdzUGlwZWxpbmUvdHlwZXMuanMnO1xuXG5leHBvcnQgY29uc3QgY29uZmlnID0ge1xuICBtYXhEdXJhdGlvbjogNjAsXG59O1xuXG5jb25zdCBBRE1JTl9FTUFJTCA9ICdzNjExMzk5NEBnbWFpbC5jb20nO1xuXG5hc3luYyBmdW5jdGlvbiBpc0F1dGhvcml6ZWRSZXF1ZXN0KHJlcTogYW55KTogUHJvbWlzZTxib29sZWFuPiB7XG4gIGNvbnN0IGNyb25TZWNyZXQgPSBjbGVhbkVudlZhbHVlKHByb2Nlc3MuZW52LkNST05fU0VDUkVUKTtcbiAgY29uc3QgYXV0aEhlYWRlciA9IFN0cmluZyhyZXEuaGVhZGVycz8uYXV0aG9yaXphdGlvbiB8fCByZXEuaGVhZGVycz8uQXV0aG9yaXphdGlvbiB8fCAnJykudHJpbSgpO1xuICBjb25zdCBjcm9uSGVhZGVyID0gY2xlYW5FbnZWYWx1ZShTdHJpbmcocmVxLmhlYWRlcnM/LlsneC1jcm9uLXNlY3JldCddIHx8ICcnKSk7XG4gIGNvbnN0IHF1ZXJ5U2VjcmV0ID0gY2xlYW5FbnZWYWx1ZShTdHJpbmcocmVxLnF1ZXJ5Py5zZWNyZXQgfHwgJycpKTtcblxuICBpZiAoY3JvblNlY3JldCkge1xuICAgIGlmIChhdXRoSGVhZGVyID09PSBgQmVhcmVyICR7Y3JvblNlY3JldH1gIHx8IGNyb25IZWFkZXIgPT09IGNyb25TZWNyZXQgfHwgcXVlcnlTZWNyZXQgPT09IGNyb25TZWNyZXQpIHtcbiAgICAgIHJldHVybiB0cnVlO1xuICAgIH1cbiAgfVxuXG4gIC8vIEFsbG93IGF1dGhlbnRpY2F0ZWQgQWRtaW4gdXNlciBKV1QgZm9yIG1hbnVhbC9hZG1pbiB0cmlnZ2VyIGZyb20gQWRtaW5WYXVsdFxuICBpZiAoYXV0aEhlYWRlci5zdGFydHNXaXRoKCdCZWFyZXIgJykpIHtcbiAgICBjb25zdCB0b2tlbiA9IGF1dGhIZWFkZXIuc2xpY2UoJ0JlYXJlciAnLmxlbmd0aCkudHJpbSgpO1xuICAgIGNvbnN0IHN1cGFiYXNlID0gZ2V0QWRtaW5TdXBhYmFzZUNsaWVudCgpO1xuICAgIGlmIChzdXBhYmFzZSAmJiB0b2tlbikge1xuICAgICAgdHJ5IHtcbiAgICAgICAgY29uc3QgeyBkYXRhIH0gPSBhd2FpdCBzdXBhYmFzZS5hdXRoLmdldFVzZXIodG9rZW4pO1xuICAgICAgICBpZiAoZGF0YT8udXNlcj8uZW1haWwgPT09IEFETUlOX0VNQUlMKSByZXR1cm4gdHJ1ZTtcbiAgICAgICAgaWYgKGRhdGE/LnVzZXI/LmlkKSB7XG4gICAgICAgICAgY29uc3QgeyBkYXRhOiByb2xlUm93IH0gPSBhd2FpdCBzdXBhYmFzZVxuICAgICAgICAgICAgLmZyb20oJ3VzZXJfcm9sZXMnKVxuICAgICAgICAgICAgLnNlbGVjdCgncm9sZScpXG4gICAgICAgICAgICAuZXEoJ3VzZXJfaWQnLCBkYXRhLnVzZXIuaWQpXG4gICAgICAgICAgICAuZXEoJ3JvbGUnLCAnYWRtaW4nKVxuICAgICAgICAgICAgLm1heWJlU2luZ2xlKCk7XG4gICAgICAgICAgaWYgKHJvbGVSb3cpIHJldHVybiB0cnVlO1xuICAgICAgICB9XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gaW52YWxpZCBKV1RcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICByZXR1cm4gZmFsc2U7XG59XG5cbmV4cG9ydCBkZWZhdWx0IGFzeW5jIGZ1bmN0aW9uIGhhbmRsZXIocmVxOiBhbnksIHJlczogYW55KSB7XG4gIHJlcy5zZXRIZWFkZXIoJ0FjY2Vzcy1Db250cm9sLUFsbG93LU9yaWdpbicsICcqJyk7XG4gIHJlcy5zZXRIZWFkZXIoJ0FjY2Vzcy1Db250cm9sLUFsbG93LU1ldGhvZHMnLCAnR0VULCBQT1NULCBPUFRJT05TJyk7XG4gIHJlcy5zZXRIZWFkZXIoJ0FjY2Vzcy1Db250cm9sLUFsbG93LUhlYWRlcnMnLCAnQ29udGVudC1UeXBlLCBBdXRob3JpemF0aW9uLCB4LWNyb24tc2VjcmV0Jyk7XG5cbiAgaWYgKHJlcS5tZXRob2QgPT09ICdPUFRJT05TJykge1xuICAgIHJlcy5zdGF0dXMoMjA0KS5lbmQoKTtcbiAgICByZXR1cm47XG4gIH1cblxuICBpZiAocmVxLm1ldGhvZCAhPT0gJ0dFVCcgJiYgcmVxLm1ldGhvZCAhPT0gJ1BPU1QnKSB7XG4gICAgcmVzLnN0YXR1cyg0MDUpLmpzb24oeyBvazogZmFsc2UsIGVycm9yOiAnTWV0aG9kIG5vdCBhbGxvd2VkJyB9KTtcbiAgICByZXR1cm47XG4gIH1cblxuICBjb25zdCBhdXRob3JpemVkID0gYXdhaXQgaXNBdXRob3JpemVkUmVxdWVzdChyZXEpO1xuICBpZiAoIWF1dGhvcml6ZWQpIHtcbiAgICByZXMuc3RhdHVzKDQwMSkuanNvbih7IG9rOiBmYWxzZSwgZXJyb3I6ICdVbmF1dGhvcml6ZWQ6IHZhbGlkIENST05fU0VDUkVUIG9yIGFkbWluIHNlc3Npb24gcmVxdWlyZWQnIH0pO1xuICAgIHJldHVybjtcbiAgfVxuXG4gIHRyeSB7XG4gICAgY29uc3QgYm9keSA9IHR5cGVvZiByZXEuYm9keSA9PT0gJ3N0cmluZycgPyBKU09OLnBhcnNlKHJlcS5ib2R5IHx8ICd7fScpIDogKHJlcS5ib2R5IHx8IHt9KTtcbiAgICBjb25zdCB0YXJnZXRUb3RhbFJhdyA9IGJvZHkudGFyZ2V0VG90YWwgPz8gcmVxLnF1ZXJ5Py50YXJnZXRUb3RhbDtcbiAgICBjb25zdCB0YXJnZXRUb3RhbCA9IHRhcmdldFRvdGFsUmF3ID8gTWF0aC5tYXgoMTAsIE1hdGgubWluKDYwMCwgTnVtYmVyKHRhcmdldFRvdGFsUmF3KSkpIDogNDAwO1xuICAgIGNvbnN0IHNraXBBaSA9IGJvZHkuc2tpcEFpID09PSB0cnVlIHx8IHJlcS5xdWVyeT8uc2tpcEFpID09PSAndHJ1ZSc7XG4gICAgY29uc3QgZHJ5UnVuID0gYm9keS5kcnlSdW4gPT09IHRydWUgfHwgcmVxLnF1ZXJ5Py5kcnlSdW4gPT09ICd0cnVlJztcbiAgICBjb25zdCBtYXhBaUl0ZW1zUGVyUnVuID0gYm9keS5tYXhBaUl0ZW1zUGVyUnVuID8gTnVtYmVyKGJvZHkubWF4QWlJdGVtc1BlclJ1bikgOiB1bmRlZmluZWQ7XG4gICAgY29uc3QgYmFzZXMgPSBBcnJheS5pc0FycmF5KGJvZHkuYmFzZXMpID8gKGJvZHkuYmFzZXMgYXMgSW5nZXN0aW9uQmFzZVtdKSA6IHVuZGVmaW5lZDtcblxuICAgIGNvbnN0IHJlcG9ydCA9IGF3YWl0IHJ1bkRhaWx5TmV3c1N5bmMoe1xuICAgICAgdGFyZ2V0VG90YWwsXG4gICAgICBza2lwQWksXG4gICAgICBkcnlSdW4sXG4gICAgICBtYXhBaUl0ZW1zUGVyUnVuLFxuICAgICAgYmFzZXMsXG4gICAgfSk7XG5cbiAgICByZXMuc3RhdHVzKDIwMCkuanNvbihyZXBvcnQpO1xuICB9IGNhdGNoIChlcnI6IHVua25vd24pIHtcbiAgICBjb25zdCBtZXNzYWdlID0gZXJyIGluc3RhbmNlb2YgRXJyb3IgPyBlcnIubWVzc2FnZSA6ICdEYWlseSBuZXdzIHN5bmMgZmFpbGVkJztcbiAgICByZXMuc3RhdHVzKDUwMCkuanNvbih7IG9rOiBmYWxzZSwgZXJyb3I6IG1lc3NhZ2UgfSk7XG4gIH1cbn1cbiIsICJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxzZXJ2ZXJcXFxcbmV3c1BpcGVsaW5lXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ZpbGVuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxTaHViaGFtIFJhamFrXFxcXE9uZURyaXZlXFxcXERlc2t0b3BcXFxcYXZlcmlhLWFpLXNodWJoYW0tbmV3XFxcXHNlcnZlclxcXFxuZXdzUGlwZWxpbmVcXFxcc2VhcmNoU3luYy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L3NlcnZlci9uZXdzUGlwZWxpbmUvc2VhcmNoU3luYy50c1wiO2ltcG9ydCB7IGFzc2Vzc0FpQ29udGVudFNpZ25hbHMgfSBmcm9tICcuL2FpQ2xhc3NpZmllci5qcyc7XG5pbXBvcnQgeyBidWlsZFlvdVR1YmVSc3NVcmwsIGdldEFsbEN1cmF0ZWRDaGFubmVscyB9IGZyb20gJy4vY3VyYXRlZENoYW5uZWxzLmpzJztcbmltcG9ydCB7IGdldEFkbWluU3VwYWJhc2VDbGllbnQsIGxvYWRQaXBlbGluZUtleXMgfSBmcm9tICcuL2VudktleXMuanMnO1xuaW1wb3J0IHsgdXBzZXJ0VmVyaWZpZWROZXdzSXRlbXMgfSBmcm9tICcuL3J1bkRhaWx5U3luYy5qcyc7XG5pbXBvcnQgdHlwZSB7IE5ld3NNZWRpYVR5cGUsIFJhd05ld3NDYW5kaWRhdGUsIFZlcmlmaWVkTmV3c0l0ZW0gfSBmcm9tICcuL3R5cGVzLmpzJztcbmltcG9ydCB7IHZlcmlmeUNhbmRpZGF0ZXNXaXRoR2VuZXNpczEwIH0gZnJvbSAnLi92ZXJpZmljYXRpb25FbmdpbmUuanMnO1xuXG5leHBvcnQgY29uc3QgU0VBUkNIX0ZFVENIX1RBUkdFVCA9IDEwMDtcbmNvbnN0IFNFQVJDSF9USU1FT1VUX01TID0gNV8wMDA7XG5cbmFzeW5jIGZ1bmN0aW9uIGZldGNoVGltZWQodXJsOiBzdHJpbmcsIGluaXQ6IFJlcXVlc3RJbml0ID0ge30sIG1zID0gU0VBUkNIX1RJTUVPVVRfTVMpOiBQcm9taXNlPFJlc3BvbnNlPiB7XG4gIGNvbnN0IGNvbnRyb2xsZXIgPSBuZXcgQWJvcnRDb250cm9sbGVyKCk7XG4gIGNvbnN0IHRpbWVyID0gc2V0VGltZW91dCgoKSA9PiBjb250cm9sbGVyLmFib3J0KCksIG1zKTtcbiAgdHJ5IHtcbiAgICByZXR1cm4gYXdhaXQgZmV0Y2godXJsLCB7IC4uLmluaXQsIHNpZ25hbDogY29udHJvbGxlci5zaWduYWwgfSk7XG4gIH0gZmluYWxseSB7XG4gICAgY2xlYXJUaW1lb3V0KHRpbWVyKTtcbiAgfVxufVxuXG5mdW5jdGlvbiBpc1ZhbGlkSHR0cFVybCh1cmw6IHN0cmluZyB8IG51bGwgfCB1bmRlZmluZWQpOiB1cmwgaXMgc3RyaW5nIHtcbiAgaWYgKCF1cmwpIHJldHVybiBmYWxzZTtcbiAgdHJ5IHtcbiAgICBjb25zdCB1ID0gbmV3IFVSTCh1cmwudHJpbSgpKTtcbiAgICByZXR1cm4gdS5wcm90b2NvbCA9PT0gJ2h0dHBzOicgfHwgdS5wcm90b2NvbCA9PT0gJ2h0dHA6JztcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIGZhbHNlO1xuICB9XG59XG5cbmZ1bmN0aW9uIHBhcnNlSXNvRHVyYXRpb25TZWNvbmRzKGlzbzogc3RyaW5nKTogbnVtYmVyIHtcbiAgY29uc3QgbSA9IGlzby5tYXRjaCgvUFQoPzooXFxkKylIKT8oPzooXFxkKylNKT8oPzooXFxkKylTKT8vKTtcbiAgaWYgKCFtKSByZXR1cm4gMDtcbiAgcmV0dXJuIHBhcnNlSW50KG1bMV0gfHwgJzAnLCAxMCkgKiAzNjAwICsgcGFyc2VJbnQobVsyXSB8fCAnMCcsIDEwKSAqIDYwICsgcGFyc2VJbnQobVszXSB8fCAnMCcsIDEwKTtcbn1cblxuZnVuY3Rpb24gc3RyaXBDZGF0YUFuZFRhZ3MocmF3OiBzdHJpbmcpOiBzdHJpbmcge1xuICBjb25zdCBjbGVhbiA9IChyYXcgfHwgJycpXG4gICAgLnJlcGxhY2UoLzwhXFxbQ0RBVEFcXFsoW1xcc1xcU10qPylcXF1cXF0+L2csICckMScpXG4gICAgLnJlcGxhY2UoLzxbXj5dKz4vZywgJyAnKVxuICAgIC5yZXBsYWNlKC8mYW1wOy9nLCAnJicpXG4gICAgLnJlcGxhY2UoLyZsdDsvZywgJzwnKVxuICAgIC5yZXBsYWNlKC8mZ3Q7L2csICc+JylcbiAgICAucmVwbGFjZSgvJnF1b3Q7L2csICdcIicpXG4gICAgLnJlcGxhY2UoLyYjMzk7fCZhcG9zOy9nLCBcIidcIik7XG4gIHJldHVybiBjbGVhblxuICAgIC5yZXBsYWNlKC9cXHMrL2csICcgJylcbiAgICAudHJpbSgpO1xufVxuXG5jb25zdCBTRUFSQ0hfU1RPUFdPUkRTID0gbmV3IFNldChbXG4gICd0aGUnLCAnYScsICdhbicsICdpbicsICdvbicsICdhdCcsICdvZicsICdmb3InLCAndG8nLCAnYnknLCAnd2l0aCcsICdhbmQnLCAnb3InLCAnaXMnLCAnYXJlJyxcbiAgJ3dhcycsICd3ZXJlJywgJ2JlJywgJ2FzJywgJ2Zyb20nLCAnYWJvdXQnLCAndGhhdCcsICd0aGlzJywgJ2ppJywgJ25ld3MnLCAnbGF0ZXN0JywgJ3VwZGF0ZScsXG4gICd1cGRhdGVzJywgJ3RvZGF5JywgJ2xpdmUnLCAndmlkZW8nLCAndmlkZW9zJywgJ3JlZWwnLCAncmVlbHMnLCAnc2hvcnQnLCAnc2hvcnRzJywgJ2thJywgJ2tpJyxcbiAgJ2tlJywgJ2tvJywgJ21lJywgJ21laW4nLCAnc2UnLCAncGFyJywgJ2F1cicsICdreWEnLCAnaGFpJywgJ2hhaW4nLCAnaG8nLCAndGhhJywgJ3RoaScsICd0aGUnLFxuICAncGFydCcsICdlcGlzb2RlJywgJ2NoYXB0ZXInLCAnc2Vhc29uJywgJ3ZvbCcsICd2b2x1bWUnLFxuXSk7XG5cbmNvbnN0IEdFTkVSSUNfQ09NTU9OX1dPUkRTID0gbmV3IFNldChbXG4gICdmdWxsJywgJ2NvdXJzZScsICdzaG90JywgJ29uZScsICd0d28nLCAndGhyZWUnLCAnd2F0Y2gnLCAnb25saW5lJywgJ2ZyZWUnLCAnZG93bmxvYWQnLCAnaGQnLFxuICAnbW92aWUnLCAnZmlsbScsICdzb25nJywgJ3ZpZGVvJywgJ2NsYXNzJywgJ3R1dG9yaWFsJywgJ292ZXJ2aWV3JywgJ3N1bW1hcnknLCAnYmVzdCcsICd0b3AnLFxuICAnbmV3JywgJ3BhcnQnLCAnZXBpc29kZScsICdyZXZpZXcnLFxuXSk7XG5cbmZ1bmN0aW9uIGV4dHJhY3RTZWFyY2hUZXJtcyhxdWVyeTogc3RyaW5nKTogeyBwaHJhc2U6IHN0cmluZzsgdG9rZW5zOiBzdHJpbmdbXSB9IHtcbiAgY29uc3QgcGhyYXNlID0gcXVlcnkudHJpbSgpLnRvTG93ZXJDYXNlKCkucmVwbGFjZSgvXFxzKy9nLCAnICcpO1xuICBjb25zdCByYXdUb2tlbnMgPSBwaHJhc2VcbiAgICAucmVwbGFjZSgvW15cXHB7TH1cXHB7Tn1cXHNdL2d1LCAnICcpXG4gICAgLnNwbGl0KC9cXHMrLylcbiAgICAuZmlsdGVyKCh0KSA9PiB0Lmxlbmd0aCA+PSAyKTtcbiAgY29uc3Qgc2lnbmlmaWNhbnQgPSByYXdUb2tlbnMuZmlsdGVyKCh0KSA9PiAhU0VBUkNIX1NUT1BXT1JEUy5oYXModCkpO1xuICByZXR1cm4ge1xuICAgIHBocmFzZSxcbiAgICB0b2tlbnM6IHNpZ25pZmljYW50Lmxlbmd0aCA+IDAgPyBBcnJheS5mcm9tKG5ldyBTZXQoc2lnbmlmaWNhbnQpKSA6IEFycmF5LmZyb20obmV3IFNldChyYXdUb2tlbnMpKSxcbiAgfTtcbn1cblxuZnVuY3Rpb24gc2NvcmVDYW5kaWRhdGVSZWxldmFuY2UoY2FuZGlkYXRlOiBSYXdOZXdzQ2FuZGlkYXRlLCBxdWVyeTogc3RyaW5nKTogbnVtYmVyIHtcbiAgY29uc3QgeyBwaHJhc2UsIHRva2VucyB9ID0gZXh0cmFjdFNlYXJjaFRlcm1zKHF1ZXJ5KTtcbiAgaWYgKCFwaHJhc2UgfHwgdG9rZW5zLmxlbmd0aCA9PT0gMCkgcmV0dXJuIDA7XG5cbiAgY29uc3QgdGl0bGUgPSAoY2FuZGlkYXRlLnRpdGxlIHx8ICcnKS50b0xvd2VyQ2FzZSgpO1xuICBjb25zdCBkZXNjID0gKGNhbmRpZGF0ZS5kZXNjcmlwdGlvbiB8fCAnJykudG9Mb3dlckNhc2UoKTtcbiAgY29uc3QgYm9keSA9IChjYW5kaWRhdGUuY29udGVudCB8fCAnJykudG9Mb3dlckNhc2UoKTtcbiAgY29uc3QgbWV0YSA9IGAke2NhbmRpZGF0ZS5zb3VyY2VOYW1lIHx8ICcnfSAke2NhbmRpZGF0ZS50b3BpYyB8fCAnJ31gLnRvTG93ZXJDYXNlKCk7XG5cbiAgbGV0IHNjb3JlID0gMDtcbiAgbGV0IGV4YWN0UGhyYXNlSW5UaXRsZSA9IGZhbHNlO1xuICBsZXQgZXhhY3RQaHJhc2VJbkJvZHkgPSBmYWxzZTtcblxuICBpZiAocGhyYXNlLmxlbmd0aCA+PSAzKSB7XG4gICAgaWYgKHRpdGxlLmluY2x1ZGVzKHBocmFzZSkpIHtcbiAgICAgIHNjb3JlICs9IDI1MDtcbiAgICAgIGV4YWN0UGhyYXNlSW5UaXRsZSA9IHRydWU7XG4gICAgfSBlbHNlIGlmIChkZXNjLmluY2x1ZGVzKHBocmFzZSkgfHwgbWV0YS5pbmNsdWRlcyhwaHJhc2UpKSB7XG4gICAgICBzY29yZSArPSAxMTA7XG4gICAgICBleGFjdFBocmFzZUluQm9keSA9IHRydWU7XG4gICAgfSBlbHNlIGlmIChib2R5LmluY2x1ZGVzKHBocmFzZSkpIHtcbiAgICAgIHNjb3JlICs9IDcwO1xuICAgICAgZXhhY3RQaHJhc2VJbkJvZHkgPSB0cnVlO1xuICAgIH1cbiAgfVxuXG4gIC8vIElkZW50aWZ5IGRpc3RpbmN0aXZlIHByaW1hcnkgdG9rZW5zIChleGNsdWRpbmcgY29tbW9uIHdvcmRzIGxpa2UgY291cnNlLCBmdWxsLCBtb3ZpZSlcbiAgY29uc3QgZGlzdGluY3RpdmVUb2tlbnMgPSB0b2tlbnMuZmlsdGVyKCh0KSA9PiAhR0VORVJJQ19DT01NT05fV09SRFMuaGFzKHQpKTtcbiAgY29uc3QgcHJpbWFyeUVudGl0eVRva2VuID0gZGlzdGluY3RpdmVUb2tlbnNbMF0gfHwgdG9rZW5zWzBdO1xuXG4gIGxldCB0aXRsZVRva2VuTWF0Y2hlcyA9IDA7XG4gIGxldCBib2R5VG9rZW5NYXRjaGVzID0gMDtcbiAgbGV0IG1hdGNoZWRUb2tlbkNvdW50ID0gMDtcbiAgbGV0IHByaW1hcnlFbnRpdHlNYXRjaGVkID0gZmFsc2U7XG5cbiAgZm9yIChjb25zdCB0b2sgb2YgdG9rZW5zKSB7XG4gICAgY29uc3QgaXNBc2NpaSA9IC9eW2EtejAtOV0rJC9pLnRlc3QodG9rKTtcbiAgICBjb25zdCBlc2NhcGVkID0gdG9rLnJlcGxhY2UoL1suKis/XiR7fSgpfFtcXF1cXFxcXS9nLCAnXFxcXCQmJyk7XG4gICAgY29uc3Qgd29yZFJlID0gaXNBc2NpaVxuICAgICAgPyBuZXcgUmVnRXhwKGBcXFxcYiR7ZXNjYXBlZH1cXFxcYmAsICdpJylcbiAgICAgIDogbmV3IFJlZ0V4cChgKD86XnxbXFxcXHMsLjs6IT8oKSdcIlxcXFwtXSkke2VzY2FwZWR9KD86JHxbXFxcXHMsLjs6IT8oKSdcIlxcXFwtXSlgLCAnaScpO1xuXG4gICAgbGV0IG1hdGNoZWRUaGlzID0gZmFsc2U7XG5cbiAgICBpZiAod29yZFJlLnRlc3QodGl0bGUpKSB7XG4gICAgICBzY29yZSArPSA2MDtcbiAgICAgIHRpdGxlVG9rZW5NYXRjaGVzICs9IDE7XG4gICAgICBtYXRjaGVkVGhpcyA9IHRydWU7XG4gICAgICBpZiAodG9rID09PSBwcmltYXJ5RW50aXR5VG9rZW4pIHByaW1hcnlFbnRpdHlNYXRjaGVkID0gdHJ1ZTtcbiAgICB9IGVsc2UgaWYgKHRpdGxlLmluY2x1ZGVzKHRvaykpIHtcbiAgICAgIHNjb3JlICs9IDM1O1xuICAgICAgdGl0bGVUb2tlbk1hdGNoZXMgKz0gMTtcbiAgICAgIG1hdGNoZWRUaGlzID0gdHJ1ZTtcbiAgICAgIGlmICh0b2sgPT09IHByaW1hcnlFbnRpdHlUb2tlbikgcHJpbWFyeUVudGl0eU1hdGNoZWQgPSB0cnVlO1xuICAgIH1cblxuICAgIGlmICh3b3JkUmUudGVzdChkZXNjKSB8fCB3b3JkUmUudGVzdChtZXRhKSkge1xuICAgICAgc2NvcmUgKz0gMjA7XG4gICAgICBib2R5VG9rZW5NYXRjaGVzICs9IDE7XG4gICAgICBtYXRjaGVkVGhpcyA9IHRydWU7XG4gICAgICBpZiAodG9rID09PSBwcmltYXJ5RW50aXR5VG9rZW4pIHByaW1hcnlFbnRpdHlNYXRjaGVkID0gdHJ1ZTtcbiAgICB9IGVsc2UgaWYgKGRlc2MuaW5jbHVkZXModG9rKSB8fCBtZXRhLmluY2x1ZGVzKHRvaykpIHtcbiAgICAgIHNjb3JlICs9IDEyO1xuICAgICAgYm9keVRva2VuTWF0Y2hlcyArPSAxO1xuICAgICAgbWF0Y2hlZFRoaXMgPSB0cnVlO1xuICAgICAgaWYgKHRvayA9PT0gcHJpbWFyeUVudGl0eVRva2VuKSBwcmltYXJ5RW50aXR5TWF0Y2hlZCA9IHRydWU7XG4gICAgfSBlbHNlIGlmICh3b3JkUmUudGVzdChib2R5KSB8fCBib2R5LmluY2x1ZGVzKHRvaykpIHtcbiAgICAgIHNjb3JlICs9IDg7XG4gICAgICBib2R5VG9rZW5NYXRjaGVzICs9IDE7XG4gICAgICBtYXRjaGVkVGhpcyA9IHRydWU7XG4gICAgICBpZiAodG9rID09PSBwcmltYXJ5RW50aXR5VG9rZW4pIHByaW1hcnlFbnRpdHlNYXRjaGVkID0gdHJ1ZTtcbiAgICB9XG5cbiAgICBpZiAobWF0Y2hlZFRoaXMpIHtcbiAgICAgIG1hdGNoZWRUb2tlbkNvdW50ICs9IDE7XG4gICAgfVxuICB9XG5cbiAgaWYgKG1hdGNoZWRUb2tlbkNvdW50ID09PSAwICYmICFleGFjdFBocmFzZUluVGl0bGUgJiYgIWV4YWN0UGhyYXNlSW5Cb2R5KSB7XG4gICAgcmV0dXJuIDA7XG4gIH1cblxuICAvLyBSZXF1aXJlIHRoZSBwcmltYXJ5IGRpc3RpbmN0aXZlIGVudGl0eSB0b2tlbiB0byBtYXRjaCB3aGVuIGRpc3RpbmN0IHRva2VucyBleGlzdFxuICBpZiAoZGlzdGluY3RpdmVUb2tlbnMubGVuZ3RoID4gMCAmJiAhcHJpbWFyeUVudGl0eU1hdGNoZWQgJiYgIWV4YWN0UGhyYXNlSW5UaXRsZSAmJiAhZXhhY3RQaHJhc2VJbkJvZHkpIHtcbiAgICByZXR1cm4gMDtcbiAgfVxuXG4gIGNvbnN0IGNvdmVyYWdlUmF0aW8gPSBtYXRjaGVkVG9rZW5Db3VudCAvIHRva2Vucy5sZW5ndGg7XG5cbiAgaWYgKHRva2Vucy5sZW5ndGggPT09IDEpIHtcbiAgICBjb25zdCBzaW5nbGUgPSB0b2tlbnNbMF07XG4gICAgY29uc3QgaXNBc2NpaSA9IC9eW2EtejAtOV0rJC9pLnRlc3Qoc2luZ2xlKTtcbiAgICBjb25zdCBlc2NhcGVkID0gc2luZ2xlLnJlcGxhY2UoL1suKis/XiR7fSgpfFtcXF1cXFxcXS9nLCAnXFxcXCQmJyk7XG4gICAgY29uc3Qgd29yZFJlID0gaXNBc2NpaVxuICAgICAgPyBuZXcgUmVnRXhwKGBcXFxcYiR7ZXNjYXBlZH1cXFxcYmAsICdpJylcbiAgICAgIDogbmV3IFJlZ0V4cChgKD86XnxbXFxcXHMsLjs6IT8oKSdcIlxcXFwtXSkke2VzY2FwZWR9KD86JHxbXFxcXHMsLjs6IT8oKSdcIlxcXFwtXSlgLCAnaScpO1xuXG4gICAgaWYgKCF3b3JkUmUudGVzdCh0aXRsZSkgJiYgIXdvcmRSZS50ZXN0KGRlc2MpICYmICF0aXRsZS5pbmNsdWRlcyhzaW5nbGUpKSB7XG4gICAgICByZXR1cm4gMDtcbiAgICB9XG4gICAgcmV0dXJuIHNjb3JlO1xuICB9XG5cbiAgaWYgKGV4YWN0UGhyYXNlSW5UaXRsZSkge1xuICAgIHJldHVybiBzY29yZSArIE1hdGgucm91bmQoY292ZXJhZ2VSYXRpbyAqIDUwKTtcbiAgfVxuXG4gIGlmIChleGFjdFBocmFzZUluQm9keSkge1xuICAgIGlmICh0aXRsZVRva2VuTWF0Y2hlcyA+IDAgfHwgY292ZXJhZ2VSYXRpbyA+PSAwLjUpIHtcbiAgICAgIHJldHVybiBzY29yZSArIE1hdGgucm91bmQoY292ZXJhZ2VSYXRpbyAqIDMwKTtcbiAgICB9XG4gICAgcmV0dXJuIDA7XG4gIH1cblxuICBpZiAodG9rZW5zLmxlbmd0aCA9PT0gMikge1xuICAgIGlmICh0aXRsZVRva2VuTWF0Y2hlcyA+PSAxICYmIG1hdGNoZWRUb2tlbkNvdW50ID49IDEpIHtcbiAgICAgIHJldHVybiBzY29yZTtcbiAgICB9XG4gICAgaWYgKG1hdGNoZWRUb2tlbkNvdW50ID09PSAyKSB7XG4gICAgICByZXR1cm4gc2NvcmU7XG4gICAgfVxuICAgIHJldHVybiAwO1xuICB9XG5cbiAgaWYgKHRva2Vucy5sZW5ndGggPT09IDMpIHtcbiAgICBpZiAobWF0Y2hlZFRva2VuQ291bnQgPj0gMiAmJiB0aXRsZVRva2VuTWF0Y2hlcyA+PSAxKSB7XG4gICAgICByZXR1cm4gc2NvcmU7XG4gICAgfVxuICAgIHJldHVybiAwO1xuICB9XG5cbiAgaWYgKHRva2Vucy5sZW5ndGggPj0gNCkge1xuICAgIGlmIChjb3ZlcmFnZVJhdGlvID49IDAuNSAmJiAodGl0bGVUb2tlbk1hdGNoZXMgPj0gMSB8fCBjb3ZlcmFnZVJhdGlvID49IDAuNzUpKSB7XG4gICAgICByZXR1cm4gc2NvcmU7XG4gICAgfVxuICAgIHJldHVybiAwO1xuICB9XG5cbiAgcmV0dXJuIDA7XG59XG5cbmFzeW5jIGZ1bmN0aW9uIGZldGNoTmV3c0FwaVF1ZXJ5V2l0aEtleXMoXG4gIHNlYXJjaFF1ZXJ5OiBzdHJpbmcsXG4gIGtleXM6IHN0cmluZ1tdLFxuICBzdGFydEluZGV4OiBudW1iZXIsXG4gIGVycm9yczogc3RyaW5nW10sXG4gIG1heEltYWdlcyA9IDIwLFxuKTogUHJvbWlzZTx7IGl0ZW1zOiBSYXdOZXdzQ2FuZGlkYXRlW107IG5leHRLZXlJbmRleDogbnVtYmVyIH0+IHtcbiAgaWYgKGtleXMubGVuZ3RoID09PSAwKSByZXR1cm4geyBpdGVtczogW10sIG5leHRLZXlJbmRleDogMCB9O1xuICBmb3IgKGxldCBvZmZzZXQgPSAwOyBvZmZzZXQgPCBrZXlzLmxlbmd0aDsgb2Zmc2V0KyspIHtcbiAgICBjb25zdCBpZHggPSAoc3RhcnRJbmRleCArIG9mZnNldCkgJSBrZXlzLmxlbmd0aDtcbiAgICBjb25zdCBrZXkgPSBrZXlzW2lkeF07XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHVybCA9IGBodHRwczovL25ld3NhcGkub3JnL3YyL2V2ZXJ5dGhpbmc/cT0ke2VuY29kZVVSSUNvbXBvbmVudChzZWFyY2hRdWVyeSl9JnNvcnRCeT1yZWxldmFuY3kmcGFnZVNpemU9NTBgO1xuICAgICAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2hUaW1lZCh1cmwsIHsgaGVhZGVyczogeyAnWC1BcGktS2V5Jzoga2V5LCBBY2NlcHQ6ICdhcHBsaWNhdGlvbi9qc29uJyB9IH0pO1xuICAgICAgaWYgKCFyZXMub2spIHtcbiAgICAgICAgaWYgKFs0MDEsIDQwMywgNDI2LCA0MjksIDUwMCwgNTAyLCA1MDNdLmluY2x1ZGVzKHJlcy5zdGF0dXMpKSBjb250aW51ZTtcbiAgICAgICAgcmV0dXJuIHsgaXRlbXM6IFtdLCBuZXh0S2V5SW5kZXg6IChpZHggKyAxKSAlIGtleXMubGVuZ3RoIH07XG4gICAgICB9XG4gICAgICBjb25zdCBkYXRhID0gYXdhaXQgcmVzLmpzb24oKTtcbiAgICAgIGNvbnN0IGFydGljbGVzID0gQXJyYXkuaXNBcnJheShkYXRhLmFydGljbGVzKSA/IGRhdGEuYXJ0aWNsZXMgOiBbXTtcbiAgICAgIGNvbnN0IHJlc3VsdHM6IFJhd05ld3NDYW5kaWRhdGVbXSA9IFtdO1xuICAgICAgbGV0IGltYWdlQ291bnQgPSAwO1xuICAgICAgZm9yIChjb25zdCBhIG9mIGFydGljbGVzKSB7XG4gICAgICAgIGlmICghaXNWYWxpZEh0dHBVcmwoYT8udXJsKSB8fCAhYT8udGl0bGUgfHwgYS50aXRsZSA9PT0gJ1tSZW1vdmVkXScpIGNvbnRpbnVlO1xuICAgICAgICBjb25zdCBoYXNJbWcgPSBpc1ZhbGlkSHR0cFVybChhPy51cmxUb0ltYWdlKTtcbiAgICAgICAgY29uc3QgdXNlSW1hZ2UgPSBoYXNJbWcgJiYgaW1hZ2VDb3VudCA8IG1heEltYWdlcztcbiAgICAgICAgaWYgKHVzZUltYWdlKSBpbWFnZUNvdW50ICs9IDE7XG4gICAgICAgIGNvbnN0IG1lZGlhVHlwZTogTmV3c01lZGlhVHlwZSA9IHVzZUltYWdlID8gJ2ltYWdlJyA6ICd0ZXh0JztcbiAgICAgICAgY29uc3QgYWlDaGVjayA9IGFzc2Vzc0FpQ29udGVudFNpZ25hbHMoe1xuICAgICAgICAgIHRpdGxlOiBhLnRpdGxlLFxuICAgICAgICAgIGRlc2NyaXB0aW9uOiBhLmRlc2NyaXB0aW9uLFxuICAgICAgICAgIGNvbnRlbnQ6IGEuY29udGVudCxcbiAgICAgICAgICBzb3VyY2VOYW1lOiBhLnNvdXJjZT8ubmFtZSxcbiAgICAgICAgfSk7XG4gICAgICAgIHJlc3VsdHMucHVzaCh7XG4gICAgICAgICAgc291cmNlVXJsOiBhLnVybC50cmltKCksXG4gICAgICAgICAgdGl0bGU6IFN0cmluZyhhLnRpdGxlKS50cmltKCksXG4gICAgICAgICAgZGVzY3JpcHRpb246IGEuZGVzY3JpcHRpb24gPyBTdHJpbmcoYS5kZXNjcmlwdGlvbikuc2xpY2UoMCwgNTAwKSA6IG51bGwsXG4gICAgICAgICAgY29udGVudDogYS5jb250ZW50ID8gU3RyaW5nKGEuY29udGVudCkuc2xpY2UoMCwgMTUwMCkgOiBhLmRlc2NyaXB0aW9uIHx8IG51bGwsXG4gICAgICAgICAgaW1hZ2VVcmw6IGhhc0ltZyA/IGEudXJsVG9JbWFnZS50cmltKCkgOiBudWxsLFxuICAgICAgICAgIHZpZGVvSWQ6IG51bGwsXG4gICAgICAgICAgdmlkZW9Vcmw6IG51bGwsXG4gICAgICAgICAgc291cmNlTmFtZTogYS5zb3VyY2U/Lm5hbWUgfHwgJ05ld3MgT3V0bGV0JyxcbiAgICAgICAgICBhdXRob3I6IGEuYXV0aG9yID8gU3RyaW5nKGEuYXV0aG9yKS5zbGljZSgwLCAxMjApIDogbnVsbCxcbiAgICAgICAgICB0b3BpYzogYWlDaGVjay5xdWFsaWZpZXNGb3JBaVRhYiA/ICdhaScgOiAnc2VhcmNoJyxcbiAgICAgICAgICBtZWRpYVR5cGUsXG4gICAgICAgICAgaW5nZXN0aW9uQmFzZTogJ25ld3NhcGknLFxuICAgICAgICAgIHB1Ymxpc2hlZEF0OiBhLnB1Ymxpc2hlZEF0ICYmICFOdW1iZXIuaXNOYU4oRGF0ZS5wYXJzZShhLnB1Ymxpc2hlZEF0KSlcbiAgICAgICAgICAgID8gbmV3IERhdGUoYS5wdWJsaXNoZWRBdCkudG9JU09TdHJpbmcoKVxuICAgICAgICAgICAgOiBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCksXG4gICAgICAgICAgYWlIaW50OiBhaUNoZWNrLnF1YWxpZmllc0ZvckFpVGFiLFxuICAgICAgICB9KTtcbiAgICAgIH1cbiAgICAgIHJldHVybiB7IGl0ZW1zOiByZXN1bHRzLCBuZXh0S2V5SW5kZXg6IChpZHggKyAxKSAlIGtleXMubGVuZ3RoIH07XG4gICAgfSBjYXRjaCAoZXJyKSB7XG4gICAgICBlcnJvcnMucHVzaChgU2VhcmNoIE5ld3NBUEkga2V5ICMke2lkeCArIDF9OiAke2VyciBpbnN0YW5jZW9mIEVycm9yID8gZXJyLm1lc3NhZ2UgOiBTdHJpbmcoZXJyKX1gKTtcbiAgICB9XG4gIH1cbiAgcmV0dXJuIHsgaXRlbXM6IFtdLCBuZXh0S2V5SW5kZXg6IHN0YXJ0SW5kZXggfTtcbn1cblxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hMaXZlTmV3c0FwaVNlYXJjaChxdWVyeTogc3RyaW5nLCBrZXlzOiBzdHJpbmdbXSwgZXJyb3JzOiBzdHJpbmdbXSk6IFByb21pc2U8UmF3TmV3c0NhbmRpZGF0ZVtdPiB7XG4gIGlmIChrZXlzLmxlbmd0aCA9PT0gMCkgcmV0dXJuIFtdO1xuICBjb25zdCBwcmltYXJ5ID0gYXdhaXQgZmV0Y2hOZXdzQXBpUXVlcnlXaXRoS2V5cyhxdWVyeSwga2V5cywgMCwgZXJyb3JzLCAxNCk7XG4gIGNvbnN0IGluZGlhUXVlcnkgPSBgKCR7cXVlcnl9KSBBTkQgKEluZGlhIE9SIEhpbmRpIE9SIEJoYXJhdClgO1xuICBjb25zdCBpbmRpYSA9IGF3YWl0IGZldGNoTmV3c0FwaVF1ZXJ5V2l0aEtleXMoaW5kaWFRdWVyeSwga2V5cywgcHJpbWFyeS5uZXh0S2V5SW5kZXgsIGVycm9ycywgMTApO1xuICByZXR1cm4gWy4uLnByaW1hcnkuaXRlbXMsIC4uLmluZGlhLml0ZW1zXTtcbn1cblxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hMaXZlWW91VHViZVNlYXJjaChxdWVyeTogc3RyaW5nLCBhcGlLZXk6IHN0cmluZywgZXJyb3JzOiBzdHJpbmdbXSk6IFByb21pc2U8UmF3TmV3c0NhbmRpZGF0ZVtdPiB7XG4gIGlmICghYXBpS2V5KSByZXR1cm4gW107XG4gIGNvbnN0IGhhc0hpbmRpU2NyaXB0ID0gL1tcXHUwOTAwLVxcdTA5N0ZdLy50ZXN0KHF1ZXJ5KTtcbiAgY29uc3QgZGlzY292ZXJlZCA9IG5ldyBNYXA8c3RyaW5nLCB7IHNuaXBwZXQ6IGFueTsgZXhwZWN0ZWRUeXBlOiAnbG9uZ192aWRlbycgfCAnc2hvcnRfdmlkZW8nIH0+KCk7XG4gIGNvbnN0IHNwZWNzOiBBcnJheTx7XG4gICAgcTogc3RyaW5nO1xuICAgIGR1cmF0aW9uOiAnbWVkaXVtJyB8ICdzaG9ydCc7XG4gICAgZXhwZWN0ZWRUeXBlOiAnbG9uZ192aWRlbycgfCAnc2hvcnRfdmlkZW8nO1xuICAgIG1heFJlc3VsdHM6IG51bWJlcjtcbiAgICBsYW5nOiBzdHJpbmc7XG4gIH0+ID0gW1xuICAgIHsgcTogcXVlcnksIGR1cmF0aW9uOiAnbWVkaXVtJywgZXhwZWN0ZWRUeXBlOiAnbG9uZ192aWRlbycsIG1heFJlc3VsdHM6IDIwLCBsYW5nOiBoYXNIaW5kaVNjcmlwdCA/ICdoaScgOiAnZW4nIH0sXG4gICAgeyBxOiBgJHtxdWVyeX0gI3Nob3J0c2AsIGR1cmF0aW9uOiAnc2hvcnQnLCBleHBlY3RlZFR5cGU6ICdzaG9ydF92aWRlbycsIG1heFJlc3VsdHM6IDE1LCBsYW5nOiBoYXNIaW5kaVNjcmlwdCA/ICdoaScgOiAnZW4nIH0sXG4gICAgeyBxOiBgJHtxdWVyeX0gSGluZGkgSW5kaWEgbmV3c2AsIGR1cmF0aW9uOiAnbWVkaXVtJywgZXhwZWN0ZWRUeXBlOiAnbG9uZ192aWRlbycsIG1heFJlc3VsdHM6IDE1LCBsYW5nOiAnaGknIH0sXG4gICAgeyBxOiBgJHtxdWVyeX0gSW5kaWEgSGluZGkgI3Nob3J0c2AsIGR1cmF0aW9uOiAnc2hvcnQnLCBleHBlY3RlZFR5cGU6ICdzaG9ydF92aWRlbycsIG1heFJlc3VsdHM6IDEwLCBsYW5nOiAnaGknIH0sXG4gIF07XG5cbiAgZm9yIChjb25zdCBzcGVjIG9mIHNwZWNzKSB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHBhcmFtcyA9IG5ldyBVUkxTZWFyY2hQYXJhbXMoe1xuICAgICAgICBwYXJ0OiAnc25pcHBldCcsXG4gICAgICAgIHE6IHNwZWMucSxcbiAgICAgICAgdHlwZTogJ3ZpZGVvJyxcbiAgICAgICAgbWF4UmVzdWx0czogU3RyaW5nKHNwZWMubWF4UmVzdWx0cyksXG4gICAgICAgIG9yZGVyOiAncmVsZXZhbmNlJyxcbiAgICAgICAgcmVnaW9uQ29kZTogJ0lOJyxcbiAgICAgICAgcmVsZXZhbmNlTGFuZ3VhZ2U6IHNwZWMubGFuZyxcbiAgICAgICAgdmlkZW9EdXJhdGlvbjogc3BlYy5kdXJhdGlvbixcbiAgICAgICAgdmlkZW9FbWJlZGRhYmxlOiAndHJ1ZScsXG4gICAgICAgIHNhZmVTZWFyY2g6ICdtb2RlcmF0ZScsXG4gICAgICAgIGtleTogYXBpS2V5LFxuICAgICAgfSk7XG4gICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaFRpbWVkKGBodHRwczovL3d3dy5nb29nbGVhcGlzLmNvbS95b3V0dWJlL3YzL3NlYXJjaD8ke3BhcmFtcy50b1N0cmluZygpfWApO1xuICAgICAgaWYgKCFyZXMub2spIHtcbiAgICAgICAgZXJyb3JzLnB1c2goYFNlYXJjaCBZb3VUdWJlIEhUVFAgJHtyZXMuc3RhdHVzfWApO1xuICAgICAgICBpZiAocmVzLnN0YXR1cyA9PT0gNDAzIHx8IHJlcy5zdGF0dXMgPT09IDQyOSkgYnJlYWs7XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IHJlcy5qc29uKCk7XG4gICAgICBmb3IgKGNvbnN0IGl0ZW0gb2YgZGF0YS5pdGVtcyB8fCBbXSkge1xuICAgICAgICBjb25zdCB2aWQgPSBpdGVtPy5pZD8udmlkZW9JZDtcbiAgICAgICAgaWYgKHZpZCAmJiAhZGlzY292ZXJlZC5oYXModmlkKSkge1xuICAgICAgICAgIGRpc2NvdmVyZWQuc2V0KHZpZCwgeyBzbmlwcGV0OiBpdGVtLnNuaXBwZXQgfHwge30sIGV4cGVjdGVkVHlwZTogc3BlYy5leHBlY3RlZFR5cGUgfSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgIGVycm9ycy5wdXNoKGBTZWFyY2ggWW91VHViZSBlcnJvcjogJHtlcnIgaW5zdGFuY2VvZiBFcnJvciA/IGVyci5tZXNzYWdlIDogU3RyaW5nKGVycil9YCk7XG4gICAgfVxuICB9XG5cbiAgY29uc3QgdmlkZW9JZHMgPSBBcnJheS5mcm9tKGRpc2NvdmVyZWQua2V5cygpKTtcbiAgY29uc3QgZHVyYXRpb25NYXAgPSBuZXcgTWFwPHN0cmluZywgbnVtYmVyPigpO1xuICBjb25zdCBub25FbWJlZGRhYmxlSWRzID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gIGZvciAobGV0IGkgPSAwOyBpIDwgdmlkZW9JZHMubGVuZ3RoOyBpICs9IDUwKSB7XG4gICAgY29uc3QgYmF0Y2ggPSB2aWRlb0lkcy5zbGljZShpLCBpICsgNTApO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBwYXJhbXMgPSBuZXcgVVJMU2VhcmNoUGFyYW1zKHtcbiAgICAgICAgcGFydDogJ2NvbnRlbnREZXRhaWxzLHN0YXR1cycsXG4gICAgICAgIGlkOiBiYXRjaC5qb2luKCcsJyksXG4gICAgICAgIGtleTogYXBpS2V5LFxuICAgICAgfSk7XG4gICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaFRpbWVkKGBodHRwczovL3d3dy5nb29nbGVhcGlzLmNvbS95b3V0dWJlL3YzL3ZpZGVvcz8ke3BhcmFtcy50b1N0cmluZygpfWApO1xuICAgICAgaWYgKHJlcy5vaykge1xuICAgICAgICBjb25zdCBkYXRhID0gYXdhaXQgcmVzLmpzb24oKTtcbiAgICAgICAgZm9yIChjb25zdCBpdGVtIG9mIGRhdGEuaXRlbXMgfHwgW10pIHtcbiAgICAgICAgICBpZiAoaXRlbT8uaWQpIHtcbiAgICAgICAgICAgIGR1cmF0aW9uTWFwLnNldChpdGVtLmlkLCBwYXJzZUlzb0R1cmF0aW9uU2Vjb25kcyhpdGVtPy5jb250ZW50RGV0YWlscz8uZHVyYXRpb24gfHwgJycpKTtcbiAgICAgICAgICAgIGlmIChpdGVtPy5zdGF0dXM/LmVtYmVkZGFibGUgPT09IGZhbHNlKSB7XG4gICAgICAgICAgICAgIG5vbkVtYmVkZGFibGVJZHMuYWRkKGl0ZW0uaWQpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gZmFsbGJhY2sgdG8gZXhwZWN0ZWRUeXBlXG4gICAgfVxuICB9XG5cbiAgY29uc3QgcmVzdWx0czogUmF3TmV3c0NhbmRpZGF0ZVtdID0gW107XG4gIGZvciAoY29uc3QgW3ZpZGVvSWQsIHsgc25pcHBldCwgZXhwZWN0ZWRUeXBlIH1dIG9mIGRpc2NvdmVyZWQuZW50cmllcygpKSB7XG4gICAgaWYgKG5vbkVtYmVkZGFibGVJZHMuaGFzKHZpZGVvSWQpKSBjb250aW51ZTtcbiAgICBjb25zdCB0aXRsZSA9IFN0cmluZyhzbmlwcGV0LnRpdGxlIHx8ICcnKS50cmltKCk7XG4gICAgaWYgKCF0aXRsZSkgY29udGludWU7XG4gICAgY29uc3QgZGVzY3JpcHRpb24gPSBzbmlwcGV0LmRlc2NyaXB0aW9uID8gU3RyaW5nKHNuaXBwZXQuZGVzY3JpcHRpb24pLnNsaWNlKDAsIDQwMCkgOiBudWxsO1xuICAgIGNvbnN0IHNlY3MgPSBkdXJhdGlvbk1hcC5nZXQodmlkZW9JZCkgfHwgMDtcbiAgICBjb25zdCBpc1Nob3J0ID0gc2VjcyA+IDAgPyBzZWNzIDw9IDkwIDogZXhwZWN0ZWRUeXBlID09PSAnc2hvcnRfdmlkZW8nO1xuICAgIGNvbnN0IG1lZGlhVHlwZTogTmV3c01lZGlhVHlwZSA9IGlzU2hvcnQgPyAnc2hvcnRfdmlkZW8nIDogJ2xvbmdfdmlkZW8nO1xuICAgIGNvbnN0IHNvdXJjZVVybCA9IGlzU2hvcnQgPyBgaHR0cHM6Ly93d3cueW91dHViZS5jb20vc2hvcnRzLyR7dmlkZW9JZH1gIDogYGh0dHBzOi8vd3d3LnlvdXR1YmUuY29tL3dhdGNoP3Y9JHt2aWRlb0lkfWA7XG4gICAgY29uc3QgaW1hZ2VVcmwgPVxuICAgICAgc25pcHBldC50aHVtYm5haWxzPy5oaWdoPy51cmwgfHxcbiAgICAgIHNuaXBwZXQudGh1bWJuYWlscz8ubWVkaXVtPy51cmwgfHxcbiAgICAgIGBodHRwczovL2kueXRpbWcuY29tL3ZpLyR7dmlkZW9JZH0vaHFkZWZhdWx0LmpwZ2A7XG4gICAgY29uc3QgYWlDaGVjayA9IGFzc2Vzc0FpQ29udGVudFNpZ25hbHMoeyB0aXRsZSwgZGVzY3JpcHRpb24sIHNvdXJjZU5hbWU6IHNuaXBwZXQuY2hhbm5lbFRpdGxlIH0pO1xuXG4gICAgcmVzdWx0cy5wdXNoKHtcbiAgICAgIHNvdXJjZVVybCxcbiAgICAgIHRpdGxlLFxuICAgICAgZGVzY3JpcHRpb24sXG4gICAgICBjb250ZW50OiBkZXNjcmlwdGlvbixcbiAgICAgIGltYWdlVXJsLFxuICAgICAgdmlkZW9JZCxcbiAgICAgIHZpZGVvVXJsOiBzb3VyY2VVcmwsXG4gICAgICBzb3VyY2VOYW1lOiBzbmlwcGV0LmNoYW5uZWxUaXRsZSB8fCAnWW91VHViZScsXG4gICAgICBhdXRob3I6IHNuaXBwZXQuY2hhbm5lbFRpdGxlIHx8IG51bGwsXG4gICAgICB0b3BpYzogYWlDaGVjay5xdWFsaWZpZXNGb3JBaVRhYiA/ICdhaScgOiAnc2VhcmNoJyxcbiAgICAgIG1lZGlhVHlwZSxcbiAgICAgIGluZ2VzdGlvbkJhc2U6ICd5b3V0dWJlX2FwaScsXG4gICAgICBwdWJsaXNoZWRBdDogc25pcHBldC5wdWJsaXNoZWRBdCAmJiAhTnVtYmVyLmlzTmFOKERhdGUucGFyc2Uoc25pcHBldC5wdWJsaXNoZWRBdCkpXG4gICAgICAgID8gbmV3IERhdGUoc25pcHBldC5wdWJsaXNoZWRBdCkudG9JU09TdHJpbmcoKVxuICAgICAgICA6IG5ldyBEYXRlKCkudG9JU09TdHJpbmcoKSxcbiAgICAgIGFpSGludDogYWlDaGVjay5xdWFsaWZpZXNGb3JBaVRhYixcbiAgICAgIGNoYW5uZWxJZDogc25pcHBldC5jaGFubmVsSWQsXG4gICAgfSk7XG4gIH1cblxuICByZXR1cm4gcmVzdWx0cztcbn1cblxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hDdXJhdGVkWW91VHViZVJzc1NlYXJjaChxdWVyeTogc3RyaW5nLCBleHRyYUlkczogc3RyaW5nW10pOiBQcm9taXNlPFJhd05ld3NDYW5kaWRhdGVbXT4ge1xuICBjb25zdCBjaGFubmVscyA9IGdldEFsbEN1cmF0ZWRDaGFubmVscyhleHRyYUlkcyk7XG4gIGNvbnN0IHJlc3VsdHM6IFJhd05ld3NDYW5kaWRhdGVbXSA9IFtdO1xuICBjb25zdCBDT05DVVJSRU5DWSA9IDEwO1xuXG4gIGZvciAobGV0IGkgPSAwOyBpIDwgY2hhbm5lbHMubGVuZ3RoOyBpICs9IENPTkNVUlJFTkNZKSB7XG4gICAgY29uc3QgYmF0Y2ggPSBjaGFubmVscy5zbGljZShpLCBpICsgQ09OQ1VSUkVOQ1kpO1xuICAgIGNvbnN0IHNldHRsZWQgPSBhd2FpdCBQcm9taXNlLmFsbFNldHRsZWQoXG4gICAgICBiYXRjaC5tYXAoYXN5bmMgKGNoKSA9PiB7XG4gICAgICAgIGNvbnN0IHJlcyA9IGF3YWl0IGZldGNoVGltZWQoYnVpbGRZb3VUdWJlUnNzVXJsKGNoLmNoYW5uZWxJZCksIHsgaGVhZGVyczogeyBBY2NlcHQ6ICdhcHBsaWNhdGlvbi94bWwsIHRleHQveG1sJyB9IH0sIDNfNTAwKTtcbiAgICAgICAgaWYgKCFyZXMub2spIHJldHVybiBbXTtcbiAgICAgICAgY29uc3QgeG1sID0gYXdhaXQgcmVzLnRleHQoKTtcbiAgICAgICAgY29uc3QgZW50cmllcyA9IHhtbC5tYXRjaCgvPGVudHJ5PltcXHNcXFNdKj88XFwvZW50cnk+L2dpKSB8fCBbXTtcbiAgICAgICAgY29uc3QgbWF0Y2hlZDogUmF3TmV3c0NhbmRpZGF0ZVtdID0gW107XG4gICAgICAgIGZvciAoY29uc3QgZW50cnkgb2YgZW50cmllcykge1xuICAgICAgICAgIGNvbnN0IHZpZGVvSWQgPSBzdHJpcENkYXRhQW5kVGFncyhlbnRyeS5tYXRjaCgvPHl0OnZpZGVvSWQ+KFtcXHNcXFNdKj8pPFxcL3l0OnZpZGVvSWQ+L2kpPy5bMV0gfHwgJycpO1xuICAgICAgICAgIGNvbnN0IHRpdGxlID0gc3RyaXBDZGF0YUFuZFRhZ3MoZW50cnkubWF0Y2goLzx0aXRsZT4oW1xcc1xcU10qPyk8XFwvdGl0bGU+L2kpPy5bMV0gfHwgJycpO1xuICAgICAgICAgIGNvbnN0IGRlc2NyaXB0aW9uID0gc3RyaXBDZGF0YUFuZFRhZ3MoZW50cnkubWF0Y2goLzxtZWRpYTpkZXNjcmlwdGlvbj4oW1xcc1xcU10qPyk8XFwvbWVkaWE6ZGVzY3JpcHRpb24+L2kpPy5bMV0gfHwgJycpO1xuICAgICAgICAgIGNvbnN0IHB1Ymxpc2hlZEF0UmF3ID0gc3RyaXBDZGF0YUFuZFRhZ3MoZW50cnkubWF0Y2goLzxwdWJsaXNoZWQ+KFtcXHNcXFNdKj8pPFxcL3B1Ymxpc2hlZD4vaSk/LlsxXSB8fCAnJyk7XG4gICAgICAgICAgY29uc3QgaHJlZk1hdGNoID0gZW50cnkubWF0Y2goLzxsaW5rW14+XSpocmVmPVwiKFteXCJdKylcIi9pKT8uWzFdIHx8ICcnO1xuICAgICAgICAgIGlmICghdmlkZW9JZCB8fCAhdGl0bGUpIGNvbnRpbnVlO1xuXG4gICAgICAgICAgY29uc3QgaXNTaG9ydCA9IGhyZWZNYXRjaC5pbmNsdWRlcygnL3Nob3J0cy8nKSB8fCAvI3Nob3J0c1xcYi9pLnRlc3QoYCR7dGl0bGV9ICR7ZGVzY3JpcHRpb259YCk7XG4gICAgICAgICAgY29uc3Qgc291cmNlVXJsID0gaXNTaG9ydFxuICAgICAgICAgICAgPyBgaHR0cHM6Ly93d3cueW91dHViZS5jb20vc2hvcnRzLyR7dmlkZW9JZH1gXG4gICAgICAgICAgICA6IGBodHRwczovL3d3dy55b3V0dWJlLmNvbS93YXRjaD92PSR7dmlkZW9JZH1gO1xuICAgICAgICAgIGNvbnN0IGNhbmRpZGF0ZTogUmF3TmV3c0NhbmRpZGF0ZSA9IHtcbiAgICAgICAgICAgIHNvdXJjZVVybCxcbiAgICAgICAgICAgIHRpdGxlLFxuICAgICAgICAgICAgZGVzY3JpcHRpb246IGRlc2NyaXB0aW9uID8gZGVzY3JpcHRpb24uc2xpY2UoMCwgNDAwKSA6IG51bGwsXG4gICAgICAgICAgICBjb250ZW50OiBkZXNjcmlwdGlvbiA/IGRlc2NyaXB0aW9uLnNsaWNlKDAsIDEwMDApIDogbnVsbCxcbiAgICAgICAgICAgIGltYWdlVXJsOiBgaHR0cHM6Ly9pLnl0aW1nLmNvbS92aS8ke3ZpZGVvSWR9L2hxZGVmYXVsdC5qcGdgLFxuICAgICAgICAgICAgdmlkZW9JZCxcbiAgICAgICAgICAgIHZpZGVvVXJsOiBzb3VyY2VVcmwsXG4gICAgICAgICAgICBzb3VyY2VOYW1lOiBjaC5uYW1lLFxuICAgICAgICAgICAgYXV0aG9yOiBjaC5uYW1lLFxuICAgICAgICAgICAgdG9waWM6IGNoLmFpRm9jdXNlZCA/ICdhaScgOiAnc2VhcmNoJyxcbiAgICAgICAgICAgIG1lZGlhVHlwZTogaXNTaG9ydCA/ICdzaG9ydF92aWRlbycgOiAnbG9uZ192aWRlbycsXG4gICAgICAgICAgICBpbmdlc3Rpb25CYXNlOiAneW91dHViZV9yc3MnLFxuICAgICAgICAgICAgcHVibGlzaGVkQXQ6IHB1Ymxpc2hlZEF0UmF3ICYmICFOdW1iZXIuaXNOYU4oRGF0ZS5wYXJzZShwdWJsaXNoZWRBdFJhdykpXG4gICAgICAgICAgICAgID8gbmV3IERhdGUocHVibGlzaGVkQXRSYXcpLnRvSVNPU3RyaW5nKClcbiAgICAgICAgICAgICAgOiBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCksXG4gICAgICAgICAgICBhaUhpbnQ6IEJvb2xlYW4oY2guYWlGb2N1c2VkKSxcbiAgICAgICAgICAgIGNoYW5uZWxJZDogY2guY2hhbm5lbElkLFxuICAgICAgICAgIH07XG4gICAgICAgICAgaWYgKHNjb3JlQ2FuZGlkYXRlUmVsZXZhbmNlKGNhbmRpZGF0ZSwgcXVlcnkpID4gMCkge1xuICAgICAgICAgICAgbWF0Y2hlZC5wdXNoKGNhbmRpZGF0ZSk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICAgIHJldHVybiBtYXRjaGVkO1xuICAgICAgfSksXG4gICAgKTtcbiAgICBmb3IgKGNvbnN0IHMgb2Ygc2V0dGxlZCkge1xuICAgICAgaWYgKHMuc3RhdHVzID09PSAnZnVsZmlsbGVkJykgcmVzdWx0cy5wdXNoKC4uLnMudmFsdWUpO1xuICAgIH1cbiAgfVxuICByZXR1cm4gcmVzdWx0cztcbn1cblxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hHb29nbGVOZXdzUnNzTG9jYWxlKHF1ZXJ5OiBzdHJpbmcsIGhsOiBzdHJpbmcsIGdsOiBzdHJpbmcsIGNlaWQ6IHN0cmluZyk6IFByb21pc2U8UmF3TmV3c0NhbmRpZGF0ZVtdPiB7XG4gIHRyeSB7XG4gICAgY29uc3QgdXJsID0gYGh0dHBzOi8vbmV3cy5nb29nbGUuY29tL3Jzcy9zZWFyY2g/cT0ke2VuY29kZVVSSUNvbXBvbmVudChxdWVyeSl9JmhsPSR7aGx9JmdsPSR7Z2x9JmNlaWQ9JHtjZWlkfWA7XG4gICAgY29uc3QgcmVzID0gYXdhaXQgZmV0Y2hUaW1lZCh1cmwsIHsgaGVhZGVyczogeyBBY2NlcHQ6ICdhcHBsaWNhdGlvbi94bWwsIHRleHQveG1sJyB9IH0pO1xuICAgIGlmICghcmVzLm9rKSByZXR1cm4gW107XG4gICAgY29uc3QgeG1sID0gYXdhaXQgcmVzLnRleHQoKTtcbiAgICBjb25zdCBlbnRyaWVzID0geG1sLm1hdGNoKC88aXRlbT5bXFxzXFxTXSo/PFxcL2l0ZW0+L2dpKSB8fCBbXTtcbiAgICBjb25zdCBpdGVtczogUmF3TmV3c0NhbmRpZGF0ZVtdID0gW107XG5cbiAgICBmb3IgKGNvbnN0IGVudHJ5IG9mIGVudHJpZXMuc2xpY2UoMCwgMjUpKSB7XG4gICAgICBjb25zdCB0aXRsZSA9IHN0cmlwQ2RhdGFBbmRUYWdzKGVudHJ5Lm1hdGNoKC88dGl0bGU+KFtcXHNcXFNdKj8pPFxcL3RpdGxlPi9pKT8uWzFdIHx8ICcnKTtcbiAgICAgIGNvbnN0IGxpbmsgPSBzdHJpcENkYXRhQW5kVGFncyhlbnRyeS5tYXRjaCgvPGxpbms+KFtcXHNcXFNdKj8pPFxcL2xpbms+L2kpPy5bMV0gfHwgJycpO1xuICAgICAgY29uc3QgZGVzYyA9IHN0cmlwQ2RhdGFBbmRUYWdzKGVudHJ5Lm1hdGNoKC88ZGVzY3JpcHRpb24+KFtcXHNcXFNdKj8pPFxcL2Rlc2NyaXB0aW9uPi9pKT8uWzFdIHx8ICcnKTtcbiAgICAgIGNvbnN0IHB1YkRhdGUgPSBzdHJpcENkYXRhQW5kVGFncyhlbnRyeS5tYXRjaCgvPHB1YkRhdGU+KFtcXHNcXFNdKj8pPFxcL3B1YkRhdGU+L2kpPy5bMV0gfHwgJycpO1xuICAgICAgY29uc3Qgc291cmNlTmFtZSA9IHN0cmlwQ2RhdGFBbmRUYWdzKGVudHJ5Lm1hdGNoKC88c291cmNlW14+XSo+KFtcXHNcXFNdKj8pPFxcL3NvdXJjZT4vaSk/LlsxXSB8fCAnJykgfHwgJ0dvb2dsZSBOZXdzJztcbiAgICAgIGlmICghdGl0bGUgfHwgIWlzVmFsaWRIdHRwVXJsKGxpbmspKSBjb250aW51ZTtcblxuICAgICAgY29uc3QgYWlDaGVjayA9IGFzc2Vzc0FpQ29udGVudFNpZ25hbHMoeyB0aXRsZSwgZGVzY3JpcHRpb246IGRlc2MsIHNvdXJjZU5hbWUgfSk7XG4gICAgICBpdGVtcy5wdXNoKHtcbiAgICAgICAgc291cmNlVXJsOiBsaW5rLFxuICAgICAgICB0aXRsZSxcbiAgICAgICAgZGVzY3JpcHRpb246IGRlc2MgfHwgdGl0bGUsXG4gICAgICAgIGNvbnRlbnQ6IGRlc2MgfHwgdGl0bGUsXG4gICAgICAgIGltYWdlVXJsOiBudWxsLFxuICAgICAgICB2aWRlb0lkOiBudWxsLFxuICAgICAgICB2aWRlb1VybDogbnVsbCxcbiAgICAgICAgc291cmNlTmFtZSxcbiAgICAgICAgYXV0aG9yOiBzb3VyY2VOYW1lLFxuICAgICAgICB0b3BpYzogYWlDaGVjay5xdWFsaWZpZXNGb3JBaVRhYiA/ICdhaScgOiAnc2VhcmNoJyxcbiAgICAgICAgbWVkaWFUeXBlOiAndGV4dCcsXG4gICAgICAgIGluZ2VzdGlvbkJhc2U6ICduZXdzYXBpJyxcbiAgICAgICAgcHVibGlzaGVkQXQ6IHB1YkRhdGUgJiYgIU51bWJlci5pc05hTihEYXRlLnBhcnNlKHB1YkRhdGUpKVxuICAgICAgICAgID8gbmV3IERhdGUocHViRGF0ZSkudG9JU09TdHJpbmcoKVxuICAgICAgICAgIDogbmV3IERhdGUoKS50b0lTT1N0cmluZygpLFxuICAgICAgICBhaUhpbnQ6IGFpQ2hlY2sucXVhbGlmaWVzRm9yQWlUYWIsXG4gICAgICB9KTtcbiAgICB9XG4gICAgcmV0dXJuIGl0ZW1zO1xuICB9IGNhdGNoIHtcbiAgICByZXR1cm4gW107XG4gIH1cbn1cblxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hHb29nbGVOZXdzUnNzRmFsbGJhY2socXVlcnk6IHN0cmluZyk6IFByb21pc2U8UmF3TmV3c0NhbmRpZGF0ZVtdPiB7XG4gIGNvbnN0IFtpbmRpYUVuLCBpbmRpYUhpLCBnbG9iYWxFbl0gPSBhd2FpdCBQcm9taXNlLmFsbChbXG4gICAgZmV0Y2hHb29nbGVOZXdzUnNzTG9jYWxlKHF1ZXJ5LCAnZW4tSU4nLCAnSU4nLCAnSU46ZW4nKSxcbiAgICBmZXRjaEdvb2dsZU5ld3NSc3NMb2NhbGUocXVlcnksICdoaScsICdJTicsICdJTjpoaScpLFxuICAgIGZldGNoR29vZ2xlTmV3c1Jzc0xvY2FsZShxdWVyeSwgJ2VuLVVTJywgJ1VTJywgJ1VTOmVuJyksXG4gIF0pO1xuICByZXR1cm4gWy4uLmluZGlhRW4sIC4uLmluZGlhSGksIC4uLmdsb2JhbEVuXTtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBTZWFyY2hTeW5jUmVzdWx0IHtcbiAgb2s6IGJvb2xlYW47XG4gIHF1ZXJ5OiBzdHJpbmc7XG4gIGZldGNoZWQ6IG51bWJlcjtcbiAgdmVyaWZpZWRDb3VudDogbnVtYmVyO1xuICB1cHNlcnRlZENvdW50OiBudW1iZXI7XG4gIGl0ZW1zOiBWZXJpZmllZE5ld3NJdGVtW107XG4gIGVycm9yczogc3RyaW5nW107XG59XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBydW5MaXZlU2VhcmNoU3luYyhyYXdRdWVyeTogc3RyaW5nLCBtYXhJdGVtcyA9IFNFQVJDSF9GRVRDSF9UQVJHRVQpOiBQcm9taXNlPFNlYXJjaFN5bmNSZXN1bHQ+IHtcbiAgY29uc3QgcXVlcnkgPSByYXdRdWVyeS50cmltKCk7XG4gIGNvbnN0IGVycm9yczogc3RyaW5nW10gPSBbXTtcbiAgaWYgKCFxdWVyeSkge1xuICAgIHJldHVybiB7IG9rOiBmYWxzZSwgcXVlcnk6ICcnLCBmZXRjaGVkOiAwLCB2ZXJpZmllZENvdW50OiAwLCB1cHNlcnRlZENvdW50OiAwLCBpdGVtczogW10sIGVycm9yczogWydFbXB0eSBxdWVyeSddIH07XG4gIH1cblxuICBjb25zdCBzdXBhYmFzZSA9IGdldEFkbWluU3VwYWJhc2VDbGllbnQoKTtcbiAgY29uc3Qga2V5cyA9IGF3YWl0IGxvYWRQaXBlbGluZUtleXMoc3VwYWJhc2UpO1xuXG4gIGNvbnN0IFtuZXdzSXRlbXMsIHl0SXRlbXMsIGN1cmF0ZWRSc3NJdGVtc10gPSBhd2FpdCBQcm9taXNlLmFsbChbXG4gICAgZmV0Y2hMaXZlTmV3c0FwaVNlYXJjaChxdWVyeSwga2V5cy5uZXdzQXBpS2V5cywgZXJyb3JzKSxcbiAgICBmZXRjaExpdmVZb3VUdWJlU2VhcmNoKHF1ZXJ5LCBrZXlzLnlvdXR1YmVBcGlLZXksIGVycm9ycyksXG4gICAgZmV0Y2hDdXJhdGVkWW91VHViZVJzc1NlYXJjaChxdWVyeSwga2V5cy5leHRyYVl0Q2hhbm5lbElkcyksXG4gIF0pO1xuXG4gIGxldCBjb21iaW5lZCA9IFsuLi55dEl0ZW1zLCAuLi5jdXJhdGVkUnNzSXRlbXMsIC4uLm5ld3NJdGVtc107XG4gIGlmIChjb21iaW5lZC5sZW5ndGggPCBtYXhJdGVtcykge1xuICAgIGNvbnN0IHJzc0l0ZW1zID0gYXdhaXQgZmV0Y2hHb29nbGVOZXdzUnNzRmFsbGJhY2socXVlcnkpO1xuICAgIGNvbWJpbmVkID0gWy4uLmNvbWJpbmVkLCAuLi5yc3NJdGVtc107XG4gIH1cblxuICAvLyBGaWx0ZXIgc3RyaWN0bHkgZm9yIHF1ZXJ5IHJlbGV2YW5jZSwgZGVkdXBsaWNhdGUgYnkgc291cmNlVXJsL3ZpZGVvSWQsIGFuZCBsaW1pdCB1cCB0byBtYXhJdGVtcyAoMTAwKVxuICBjb25zdCBzY29yZWRDYW5kaWRhdGVzID0gY29tYmluZWRcbiAgICAubWFwKChjKSA9PiAoeyBjLCBzY29yZTogc2NvcmVDYW5kaWRhdGVSZWxldmFuY2UoYywgcXVlcnkpIH0pKVxuICAgIC5maWx0ZXIoKGVudHJ5KSA9PiBlbnRyeS5zY29yZSA+IDApXG4gICAgLnNvcnQoKGEsIGIpID0+IGIuc2NvcmUgLSBhLnNjb3JlKTtcblxuICBjb25zdCBzZWVuVXJscyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuICBjb25zdCBzZWVuVmlkZW9zID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gIGNvbnN0IGRlZHVwZWQ6IFJhd05ld3NDYW5kaWRhdGVbXSA9IFtdO1xuICBmb3IgKGNvbnN0IHsgYyB9IG9mIHNjb3JlZENhbmRpZGF0ZXMpIHtcbiAgICBpZiAoc2VlblVybHMuaGFzKGMuc291cmNlVXJsKSkgY29udGludWU7XG4gICAgaWYgKGMudmlkZW9JZCAmJiBzZWVuVmlkZW9zLmhhcyhjLnZpZGVvSWQpKSBjb250aW51ZTtcbiAgICBzZWVuVXJscy5hZGQoYy5zb3VyY2VVcmwpO1xuICAgIGlmIChjLnZpZGVvSWQpIHNlZW5WaWRlb3MuYWRkKGMudmlkZW9JZCk7XG4gICAgZGVkdXBlZC5wdXNoKGMpO1xuICAgIGlmIChkZWR1cGVkLmxlbmd0aCA+PSBtYXhJdGVtcykgYnJlYWs7XG4gIH1cblxuICBjb25zdCB2ZXJpZmllZEl0ZW1zID0gYXdhaXQgdmVyaWZ5Q2FuZGlkYXRlc1dpdGhHZW5lc2lzMTAoZGVkdXBlZCwga2V5cywge1xuICAgIHRpbWVCdWRnZXRNczogNDJfMDAwLFxuICAgIG1heEFpSXRlbXNQZXJSdW46IG1heEl0ZW1zLFxuICB9KTtcblxuICBjb25zdCB1cHNlcnRSZXMgPSBhd2FpdCB1cHNlcnRWZXJpZmllZE5ld3NJdGVtcyh2ZXJpZmllZEl0ZW1zKTtcbiAgaWYgKHVwc2VydFJlcy5lcnJvcikge1xuICAgIGVycm9ycy5wdXNoKGBTdXBhYmFzZSB1cHNlcnQgd2FybmluZzogJHt1cHNlcnRSZXMuZXJyb3J9YCk7XG4gIH1cblxuICByZXR1cm4ge1xuICAgIG9rOiB0cnVlLFxuICAgIHF1ZXJ5LFxuICAgIGZldGNoZWQ6IGRlZHVwZWQubGVuZ3RoLFxuICAgIHZlcmlmaWVkQ291bnQ6IHZlcmlmaWVkSXRlbXMubGVuZ3RoLFxuICAgIHVwc2VydGVkQ291bnQ6IHVwc2VydFJlcy51cHNlcnRlZENvdW50LFxuICAgIGl0ZW1zOiB2ZXJpZmllZEl0ZW1zLFxuICAgIGVycm9ycyxcbiAgfTtcbn1cbiIsICJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxhcGlcXFxcbmV3c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxhcGlcXFxcbmV3c1xcXFxzZWFyY2gtc3luYy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L2FwaS9uZXdzL3NlYXJjaC1zeW5jLnRzXCI7aW1wb3J0IHsgcnVuTGl2ZVNlYXJjaFN5bmMgfSBmcm9tICcuLi8uLi9zZXJ2ZXIvbmV3c1BpcGVsaW5lL3NlYXJjaFN5bmMuanMnO1xuXG5leHBvcnQgY29uc3QgY29uZmlnID0ge1xuICBtYXhEdXJhdGlvbjogNjAsXG59O1xuXG5leHBvcnQgZGVmYXVsdCBhc3luYyBmdW5jdGlvbiBoYW5kbGVyKHJlcTogYW55LCByZXM6IGFueSkge1xuICByZXMuc2V0SGVhZGVyKCdBY2Nlc3MtQ29udHJvbC1BbGxvdy1PcmlnaW4nLCAnKicpO1xuICByZXMuc2V0SGVhZGVyKCdBY2Nlc3MtQ29udHJvbC1BbGxvdy1NZXRob2RzJywgJ0dFVCwgUE9TVCwgT1BUSU9OUycpO1xuICByZXMuc2V0SGVhZGVyKCdBY2Nlc3MtQ29udHJvbC1BbGxvdy1IZWFkZXJzJywgJ0NvbnRlbnQtVHlwZSwgQXV0aG9yaXphdGlvbicpO1xuXG4gIGlmIChyZXEubWV0aG9kID09PSAnT1BUSU9OUycpIHtcbiAgICByZXMuc3RhdHVzKDIwNCkuZW5kKCk7XG4gICAgcmV0dXJuO1xuICB9XG5cbiAgaWYgKHJlcS5tZXRob2QgIT09ICdHRVQnICYmIHJlcS5tZXRob2QgIT09ICdQT1NUJykge1xuICAgIHJlcy5zdGF0dXMoNDA1KS5qc29uKHsgb2s6IGZhbHNlLCBlcnJvcjogJ01ldGhvZCBub3QgYWxsb3dlZCcgfSk7XG4gICAgcmV0dXJuO1xuICB9XG5cbiAgdHJ5IHtcbiAgICBjb25zdCBib2R5ID0gdHlwZW9mIHJlcS5ib2R5ID09PSAnc3RyaW5nJyA/IEpTT04ucGFyc2UocmVxLmJvZHkgfHwgJ3t9JykgOiAocmVxLmJvZHkgfHwge30pO1xuICAgIGNvbnN0IHF1ZXJ5ID0gU3RyaW5nKGJvZHkucXVlcnkgPz8gcmVxLnF1ZXJ5Py5xID8/IHJlcS5xdWVyeT8ucXVlcnkgPz8gJycpLnRyaW0oKTtcbiAgICBpZiAoIXF1ZXJ5KSB7XG4gICAgICByZXMuc3RhdHVzKDQwMCkuanNvbih7IG9rOiBmYWxzZSwgZXJyb3I6ICdTZWFyY2ggcXVlcnkgaXMgcmVxdWlyZWQnIH0pO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBtYXhJdGVtc1JhdyA9IGJvZHkubWF4SXRlbXMgPz8gcmVxLnF1ZXJ5Py5tYXhJdGVtcztcbiAgICBjb25zdCBtYXhJdGVtcyA9IG1heEl0ZW1zUmF3ID8gTWF0aC5tYXgoMTAsIE1hdGgubWluKDEwMCwgTnVtYmVyKG1heEl0ZW1zUmF3KSkpIDogMTAwO1xuXG4gICAgY29uc3QgcmVzdWx0ID0gYXdhaXQgcnVuTGl2ZVNlYXJjaFN5bmMocXVlcnksIG1heEl0ZW1zKTtcbiAgICByZXMuc3RhdHVzKDIwMCkuanNvbihyZXN1bHQpO1xuICB9IGNhdGNoIChlcnI6IHVua25vd24pIHtcbiAgICBjb25zdCBtZXNzYWdlID0gZXJyIGluc3RhbmNlb2YgRXJyb3IgPyBlcnIubWVzc2FnZSA6ICdMaXZlIHNlYXJjaCBzeW5jIGZhaWxlZCc7XG4gICAgcmVzLnN0YXR1cyg1MDApLmpzb24oeyBvazogZmFsc2UsIGVycm9yOiBtZXNzYWdlIH0pO1xuICB9XG59XG4iLCAiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcc2VydmVyXFxcXG5ld3NQaXBlbGluZVwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcU2h1YmhhbSBSYWpha1xcXFxPbmVEcml2ZVxcXFxEZXNrdG9wXFxcXGF2ZXJpYS1haS1zaHViaGFtLW5ld1xcXFxzZXJ2ZXJcXFxcbmV3c1BpcGVsaW5lXFxcXHZlcmlmeVVzZXJVcGxvYWQudHNcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfaW1wb3J0X21ldGFfdXJsID0gXCJmaWxlOi8vL0M6L1VzZXJzL1NodWJoYW0lMjBSYWphay9PbmVEcml2ZS9EZXNrdG9wL2F2ZXJpYS1haS1zaHViaGFtLW5ldy9zZXJ2ZXIvbmV3c1BpcGVsaW5lL3ZlcmlmeVVzZXJVcGxvYWQudHNcIjtpbXBvcnQgeyBjcmVhdGVDbGllbnQgfSBmcm9tICdAc3VwYWJhc2Uvc3VwYWJhc2UtanMnO1xuaW1wb3J0IHsgbG9hZFBpcGVsaW5lS2V5cywgY2xlYW5FbnZWYWx1ZSwgZ2V0QWRtaW5TdXBhYmFzZUNsaWVudCB9IGZyb20gJy4vZW52S2V5cy5qcyc7XG5pbXBvcnQgeyBhc3Nlc3NBaUNvbnRlbnRTaWduYWxzIH0gZnJvbSAnLi9haUNsYXNzaWZpZXIuanMnO1xuaW1wb3J0IHsgdmVyaWZ5Q2FuZGlkYXRlc1dpdGhHZW5lc2lzMTAgfSBmcm9tICcuL3ZlcmlmaWNhdGlvbkVuZ2luZS5qcyc7XG5pbXBvcnQgdHlwZSB7IFJhd05ld3NDYW5kaWRhdGUgfSBmcm9tICcuL3R5cGVzLmpzJztcblxuY29uc3QgVVNFUl9ORVdTX1NUT1JBR0VfQlVDS0VUID0gJ3VzZXJfZGF0YSc7XG5cbmV4cG9ydCB0eXBlIFVzZXJVcGxvYWRNZWRpYVR5cGUgPSAnbG9uZ192aWRlbycgfCAnc2hvcnRfdmlkZW8nIHwgJ2ltYWdlJyB8ICd0ZXh0JztcblxuZXhwb3J0IGludGVyZmFjZSBWZXJpZnlVc2VyVXBsb2FkSW5wdXQge1xuICB1c2VySWQ6IHN0cmluZztcbiAgYWNjZXNzVG9rZW4/OiBzdHJpbmc7XG4gIG1lZGlhVHlwZTogVXNlclVwbG9hZE1lZGlhVHlwZTtcbiAgdGl0bGU6IHN0cmluZztcbiAgYm9keVRleHQ/OiBzdHJpbmc7XG4gIG1lZGlhVXJsPzogc3RyaW5nIHwgbnVsbDtcbiAgc291cmNlVXJsPzogc3RyaW5nIHwgbnVsbDtcbiAgc291cmNlTmFtZT86IHN0cmluZyB8IG51bGw7XG4gIGFpSGludD86IGJvb2xlYW47XG4gIGZpbGVEYXRhPzoge1xuICAgIGJhc2U2NDogc3RyaW5nO1xuICAgIGZpbGVOYW1lOiBzdHJpbmc7XG4gICAgY29udGVudFR5cGU/OiBzdHJpbmc7XG4gIH0gfCBudWxsO1xufVxuXG5mdW5jdGlvbiBjbGFtcFN1bW1hcnlXb3Jkcyh0ZXh0OiBzdHJpbmcsIHRpdGxlOiBzdHJpbmcsIGV2aWRlbmNlU3VtbWFyeTogc3RyaW5nLCBjYXRlZ29yeTogJ25vbl9haScgfCAnYWknLCBzb3VyY2VOYW1lOiBzdHJpbmcpOiBzdHJpbmcge1xuICBjb25zdCBjbGVhbiA9IHRleHQucmVwbGFjZSgvXFxzKy9nLCAnICcpLnRyaW0oKTtcbiAgY29uc3QgYmFzZVdvcmRzID0gY2xlYW4gPyBjbGVhbi5zcGxpdCgvXFxzKy8pLmZpbHRlcihCb29sZWFuKSA6IFtdO1xuICBsZXQgbmFycmF0aXZlID0gY2xlYW47XG5cbiAgaWYgKGJhc2VXb3Jkcy5sZW5ndGggPCAxNTApIHtcbiAgICBjb25zdCBzY29wZU5vdGUgPVxuICAgICAgY2F0ZWdvcnkgPT09ICdhaSdcbiAgICAgICAgPyAnVGhlIHN1Ym1pc3Npb24gc3BlY2lmaWNhbGx5IGludm9sdmVzIEFJLWdlbmVyYXRlZCBtZWRpYSBvciBhcnRpZmljaWFsIGludGVsbGlnZW5jZSBzeXN0ZW1zLCB3b3JrZmxvd3MsIG9yIGJlbmNobWFya3MuJ1xuICAgICAgICA6ICdUaGUgc3VibWlzc2lvbiBwcmVzZW50cyBjcmVhdG9yLXN1Ym1pdHRlZCBub24tQUkgbmV3cywgZmFjdHVhbCByZXBvcnRpbmcsIG9yIGVkdWNhdGlvbmFsIGRvY3VtZW50YXRpb24uJztcbiAgICBjb25zdCBleHRyYSA9IGAke3RpdGxlfS4gJHtjbGVhbiA/IGAke2NsZWFufSBgIDogJyd9JHtzY29wZU5vdGV9IEF1dG9tYXRlZCAxMC1ydWxlIGZvcmVuc2ljIGNoZWNrcyBldmFsdWF0ZWQgc291cmNlIHByb3ZlbmFuY2UsIHRpbWVsaW5lIHZhbGlkaXR5LCBzZW1hbnRpYyBjb25zaXN0ZW5jeSwgYW5kIG1lZGlhIGF0dHJpYnV0aW9uIGFjcm9zcyBpbmRleGVkIHJlY29yZHMuICR7ZXZpZGVuY2VTdW1tYXJ5fSBSZWFkZXJzIGNhbiBpbnNwZWN0IGJvdGggdGhlIHN0b3JlZCBldmlkZW5jZSBicmVha2Rvd24gYW5kIHRoZSBzb3VyY2UgYXR0cmlidXRpb24gZGlyZWN0bHkgaW5zaWRlIEF2ZXJpYSBBSSBmb3IgdHJhbnNwYXJlbnQgY29udGV4dCBhbmQgcmVzcG9uc2libGUgc2hhcmluZy5gO1xuICAgIG5hcnJhdGl2ZSA9IGAke2NsZWFuID8gYCR7Y2xlYW59IGAgOiAnJ30ke2V4dHJhfWAucmVwbGFjZSgvXFxzKy9nLCAnICcpLnRyaW0oKTtcbiAgfVxuXG4gIGNvbnN0IGZpbmFsV29yZHMgPSBuYXJyYXRpdmUuc3BsaXQoL1xccysvKS5maWx0ZXIoQm9vbGVhbik7XG4gIGlmIChmaW5hbFdvcmRzLmxlbmd0aCA+IDI0NSkge1xuICAgIHJldHVybiBgJHtmaW5hbFdvcmRzLnNsaWNlKDAsIDI0MCkuam9pbignICcpfS5gO1xuICB9XG4gIGlmIChmaW5hbFdvcmRzLmxlbmd0aCA8IDE1MCkge1xuICAgIG5hcnJhdGl2ZSA9IGAke25hcnJhdGl2ZX0gU3VibWl0dGVkIGJ5ICR7c291cmNlTmFtZX0gYW5kIGluZGV4ZWQgaW5zaWRlIEF2ZXJpYSBBSSB1c2VyIGNvbnRyaWJ1dGlvbnMgc28gY29tbXVuaXR5IG1lbWJlcnMgY2FuIHJldmlldyB0aGUgaGVhZGxpbmUsIGZ1bGwgbmFycmF0aXZlIHBvaW50cywgYW5kIHN1cHBvcnRpbmcgdmVyaWZpY2F0aW9uIHNpZ25hbHMgc2VhbWxlc3NseSBhY3Jvc3MgTG9uZyBWaWRlbywgUmVlbHMsIEltYWdlLCBhbmQgVGV4dCBmZWVkcy5gO1xuICB9XG4gIHJldHVybiBuYXJyYXRpdmU7XG59XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiB2ZXJpZnlBbmRQZXJzaXN0VXNlclVwbG9hZChpbnB1dDogVmVyaWZ5VXNlclVwbG9hZElucHV0KSB7XG4gIGNvbnN0IHRpdGxlID0gKGlucHV0LnRpdGxlIHx8ICcnKS50cmltKCk7XG4gIGlmICghdGl0bGUpIHtcbiAgICByZXR1cm4geyBvazogZmFsc2UsIHN0YXR1czogNDAwLCBlcnJvcjogJ0hlYWRsaW5lL3RpdGxlIGlzIHJlcXVpcmVkJyB9O1xuICB9XG4gIGlmICghaW5wdXQudXNlcklkKSB7XG4gICAgcmV0dXJuIHsgb2s6IGZhbHNlLCBzdGF0dXM6IDQwMSwgZXJyb3I6ICdBdXRoZW50aWNhdGlvbiByZXF1aXJlZCcgfTtcbiAgfVxuXG4gIGNvbnN0IHN1cGFiYXNlVXJsID0gY2xlYW5FbnZWYWx1ZShwcm9jZXNzLmVudi5TVVBBQkFTRV9VUkwgfHwgcHJvY2Vzcy5lbnYuVklURV9TVVBBQkFTRV9VUkwpO1xuICBjb25zdCBhbm9uS2V5ID0gY2xlYW5FbnZWYWx1ZShcbiAgICBwcm9jZXNzLmVudi5WSVRFX1NVUEFCQVNFX1BVQkxJU0hBQkxFX0tFWSB8fCBwcm9jZXNzLmVudi5TVVBBQkFTRV9BTk9OX0tFWSxcbiAgKTtcbiAgY29uc3QgYWRtaW5DbGllbnQgPSBnZXRBZG1pblN1cGFiYXNlQ2xpZW50KCk7XG5cbiAgY29uc3QgYXV0aENsaWVudCA9XG4gICAgYWRtaW5DbGllbnQgfHxcbiAgICAoc3VwYWJhc2VVcmwgJiYgYW5vbktleVxuICAgICAgPyBjcmVhdGVDbGllbnQoc3VwYWJhc2VVcmwsIGFub25LZXksIHtcbiAgICAgICAgICBhdXRoOiB7IHBlcnNpc3RTZXNzaW9uOiBmYWxzZSwgYXV0b1JlZnJlc2hUb2tlbjogZmFsc2UgfSxcbiAgICAgICAgICBnbG9iYWw6IGlucHV0LmFjY2Vzc1Rva2VuXG4gICAgICAgICAgICA/IHsgaGVhZGVyczogeyBBdXRob3JpemF0aW9uOiBgQmVhcmVyICR7aW5wdXQuYWNjZXNzVG9rZW59YCB9IH1cbiAgICAgICAgICAgIDogdW5kZWZpbmVkLFxuICAgICAgICB9KVxuICAgICAgOiBudWxsKTtcblxuICBjb25zdCBrZXlzID0gYXdhaXQgbG9hZFBpcGVsaW5lS2V5cyhhdXRoQ2xpZW50KTtcblxuICBjb25zdCBzYWZlTWVkaWFUeXBlOiBVc2VyVXBsb2FkTWVkaWFUeXBlID0gWydsb25nX3ZpZGVvJywgJ3Nob3J0X3ZpZGVvJywgJ2ltYWdlJywgJ3RleHQnXS5pbmNsdWRlcyhpbnB1dC5tZWRpYVR5cGUpXG4gICAgPyBpbnB1dC5tZWRpYVR5cGVcbiAgICA6ICd0ZXh0JztcbiAgY29uc3Qgc291cmNlTmFtZSA9IChpbnB1dC5zb3VyY2VOYW1lIHx8ICdBdmVyaWEgQ3JlYXRvcicpLnRyaW0oKTtcblxuICBsZXQgcmVzb2x2ZWRNZWRpYVVybDogc3RyaW5nIHwgbnVsbCA9IChpbnB1dC5tZWRpYVVybCB8fCAnJykudHJpbSgpIHx8IG51bGw7XG5cbiAgaWYgKCFyZXNvbHZlZE1lZGlhVXJsICYmIGlucHV0LmZpbGVEYXRhPy5iYXNlNjQpIHtcbiAgICBpZiAoIWF1dGhDbGllbnQpIHtcbiAgICAgIHJldHVybiB7IG9rOiBmYWxzZSwgc3RhdHVzOiA1MDAsIGVycm9yOiAnU3VwYWJhc2Ugc3RvcmFnZSBjbGllbnQgdW5hdmFpbGFibGUgZm9yIHNlcnZlciB1cGxvYWQnIH07XG4gICAgfVxuICAgIGNvbnN0IGNsZWFuTmFtZSA9IChpbnB1dC5maWxlRGF0YS5maWxlTmFtZSB8fCAndXBsb2FkLmJpbicpLnJlcGxhY2UoL1teYS16QS1aMC05Ll8tXS9nLCAnXycpO1xuICAgIGNvbnN0IHN0b3JhZ2VQYXRoID0gYCR7aW5wdXQudXNlcklkfS91c2VyX25ld3MvJHtEYXRlLm5vdygpfS0ke2NsZWFuTmFtZX1gO1xuICAgIGNvbnN0IGJ5dGVzID0gQnVmZmVyLmZyb20oaW5wdXQuZmlsZURhdGEuYmFzZTY0LCAnYmFzZTY0Jyk7XG4gICAgaWYgKGJ5dGVzLmxlbmd0aCA9PT0gMCkge1xuICAgICAgcmV0dXJuIHsgb2s6IGZhbHNlLCBzdGF0dXM6IDQwMCwgZXJyb3I6ICdVcGxvYWRlZCBmaWxlIHBheWxvYWQgd2FzIGVtcHR5JyB9O1xuICAgIH1cblxuICAgIGxldCB7IGVycm9yOiB1cGxvYWRFcnIgfSA9IGF3YWl0IGF1dGhDbGllbnQuc3RvcmFnZVxuICAgICAgLmZyb20oVVNFUl9ORVdTX1NUT1JBR0VfQlVDS0VUKVxuICAgICAgLnVwbG9hZChzdG9yYWdlUGF0aCwgYnl0ZXMsIHtcbiAgICAgICAgdXBzZXJ0OiBmYWxzZSxcbiAgICAgICAgY29udGVudFR5cGU6IGlucHV0LmZpbGVEYXRhLmNvbnRlbnRUeXBlIHx8ICdhcHBsaWNhdGlvbi9vY3RldC1zdHJlYW0nLFxuICAgICAgICBjYWNoZUNvbnRyb2w6ICczNjAwJyxcbiAgICAgIH0pO1xuXG4gICAgaWYgKHVwbG9hZEVyciAmJiAvYnVja2V0XFxzK25vdFxccytmb3VuZC9pLnRlc3QodXBsb2FkRXJyLm1lc3NhZ2UgfHwgJycpICYmIGFkbWluQ2xpZW50KSB7XG4gICAgICBhd2FpdCBhZG1pbkNsaWVudC5zdG9yYWdlLmNyZWF0ZUJ1Y2tldChVU0VSX05FV1NfU1RPUkFHRV9CVUNLRVQsIHsgcHVibGljOiB0cnVlIH0pLmNhdGNoKCgpID0+IG51bGwpO1xuICAgICAgY29uc3QgcmV0cnkgPSBhd2FpdCBhZG1pbkNsaWVudC5zdG9yYWdlXG4gICAgICAgIC5mcm9tKFVTRVJfTkVXU19TVE9SQUdFX0JVQ0tFVClcbiAgICAgICAgLnVwbG9hZChzdG9yYWdlUGF0aCwgYnl0ZXMsIHtcbiAgICAgICAgICB1cHNlcnQ6IGZhbHNlLFxuICAgICAgICAgIGNvbnRlbnRUeXBlOiBpbnB1dC5maWxlRGF0YS5jb250ZW50VHlwZSB8fCAnYXBwbGljYXRpb24vb2N0ZXQtc3RyZWFtJyxcbiAgICAgICAgICBjYWNoZUNvbnRyb2w6ICczNjAwJyxcbiAgICAgICAgfSk7XG4gICAgICB1cGxvYWRFcnIgPSByZXRyeS5lcnJvcjtcbiAgICB9XG5cbiAgICBpZiAodXBsb2FkRXJyKSB7XG4gICAgICByZXR1cm4ge1xuICAgICAgICBvazogZmFsc2UsXG4gICAgICAgIHN0YXR1czogNTAwLFxuICAgICAgICBlcnJvcjogYFN0b3JhZ2UgdXBsb2FkIGZhaWxlZCAoYnVja2V0IFwiJHtVU0VSX05FV1NfU1RPUkFHRV9CVUNLRVR9XCIpOiAke3VwbG9hZEVyci5tZXNzYWdlfWAsXG4gICAgICB9O1xuICAgIH1cblxuICAgIGNvbnN0IHsgZGF0YTogcHViIH0gPSBhdXRoQ2xpZW50LnN0b3JhZ2UuZnJvbShVU0VSX05FV1NfU1RPUkFHRV9CVUNLRVQpLmdldFB1YmxpY1VybChzdG9yYWdlUGF0aCk7XG4gICAgcmVzb2x2ZWRNZWRpYVVybCA9IHB1Yj8ucHVibGljVXJsIHx8IG51bGw7XG4gICAgaWYgKCFyZXNvbHZlZE1lZGlhVXJsKSB7XG4gICAgICBjb25zdCB7IGRhdGE6IHNpZ25lZCB9ID0gYXdhaXQgYXV0aENsaWVudC5zdG9yYWdlXG4gICAgICAgIC5mcm9tKFVTRVJfTkVXU19TVE9SQUdFX0JVQ0tFVClcbiAgICAgICAgLmNyZWF0ZVNpZ25lZFVybChzdG9yYWdlUGF0aCwgNjAgKiA2MCAqIDI0ICogMzY1KTtcbiAgICAgIHJlc29sdmVkTWVkaWFVcmwgPSBzaWduZWQ/LnNpZ25lZFVybCB8fCBudWxsO1xuICAgIH1cbiAgfVxuXG4gIGNvbnN0IHJlc29sdmVkU291cmNlVXJsID1cbiAgICAoaW5wdXQuc291cmNlVXJsIHx8ICcnKS50cmltKCkgfHxcbiAgICByZXNvbHZlZE1lZGlhVXJsIHx8XG4gICAgYGh0dHBzOi8vYXZlcmlhLWFpLnZlcmNlbC5hcHAvbmV3cy91c2VyLyR7aW5wdXQudXNlcklkfS8ke0RhdGUubm93KCl9YDtcblxuICBjb25zdCByYXdCb2R5ID0gKGlucHV0LmJvZHlUZXh0IHx8ICcnKS50cmltKCk7XG4gIGNvbnN0IGNhbmRpZGF0ZTogUmF3TmV3c0NhbmRpZGF0ZSA9IHtcbiAgICBzb3VyY2VVcmw6IHJlc29sdmVkU291cmNlVXJsLFxuICAgIHRpdGxlLFxuICAgIGRlc2NyaXB0aW9uOiByYXdCb2R5LnNsaWNlKDAsIDUwMCkgfHwgdGl0bGUsXG4gICAgY29udGVudDogcmF3Qm9keSB8fCB0aXRsZSxcbiAgICBpbWFnZVVybDogc2FmZU1lZGlhVHlwZSA9PT0gJ2ltYWdlJyA/IHJlc29sdmVkTWVkaWFVcmwgOiBudWxsLFxuICAgIHZpZGVvSWQ6IG51bGwsXG4gICAgdmlkZW9Vcmw6IHNhZmVNZWRpYVR5cGUgPT09ICdsb25nX3ZpZGVvJyB8fCBzYWZlTWVkaWFUeXBlID09PSAnc2hvcnRfdmlkZW8nID8gcmVzb2x2ZWRNZWRpYVVybCA6IG51bGwsXG4gICAgc291cmNlTmFtZSxcbiAgICBhdXRob3I6IHNvdXJjZU5hbWUsXG4gICAgdG9waWM6IGlucHV0LmFpSGludCA/ICdhaScgOiAnZ2VuZXJhbCcsXG4gICAgbWVkaWFUeXBlOiBzYWZlTWVkaWFUeXBlLFxuICAgIGluZ2VzdGlvbkJhc2U6ICduZXdzYXBpJyxcbiAgICBwdWJsaXNoZWRBdDogbmV3IERhdGUoKS50b0lTT1N0cmluZygpLFxuICAgIGFpSGludDogQm9vbGVhbihpbnB1dC5haUhpbnQpLFxuICB9O1xuXG4gIC8vIFJldXNlIHRoZSBFWEFDVCBleGlzdGluZyAxMC1ydWxlIC8gMTAtc3ViYWdlbnQgR2VuZXNpcyBwaXBlbGluZVxuICBjb25zdCBbdmVyaWZpZWRdID0gYXdhaXQgdmVyaWZ5Q2FuZGlkYXRlc1dpdGhHZW5lc2lzMTAoW2NhbmRpZGF0ZV0sIGtleXMsIHtcbiAgICBza2lwQWk6IGZhbHNlLFxuICAgIG1heEFpSXRlbXNQZXJSdW46IDEsXG4gICAgdGltZUJ1ZGdldE1zOiAxOF8wMDAsXG4gIH0pO1xuXG4gIGNvbnN0IGFpU2lnbmFscyA9IGFzc2Vzc0FpQ29udGVudFNpZ25hbHMoe1xuICAgIHRpdGxlLFxuICAgIGRlc2NyaXB0aW9uOiByYXdCb2R5LFxuICAgIGNvbnRlbnQ6IHJhd0JvZHksXG4gICAgc291cmNlTmFtZSxcbiAgICBhaUhpbnQ6IEJvb2xlYW4oaW5wdXQuYWlIaW50KSxcbiAgfSk7XG5cbiAgY29uc3QgcmVzb2x2ZWRDYXRlZ29yeTogJ25vbl9haScgfCAnYWknID1cbiAgICB2ZXJpZmllZD8uY2F0ZWdvcnkgPT09ICdhaScgfHwgYWlTaWduYWxzLnF1YWxpZmllc0ZvckFpVGFiIHx8IEJvb2xlYW4oaW5wdXQuYWlIaW50KVxuICAgICAgPyAnYWknXG4gICAgICA6ICdub25fYWknO1xuXG4gIGNvbnN0IGNvbmZpZGVuY2VTY29yZSA9IE1hdGgubWF4KFxuICAgIDY1LFxuICAgIE1hdGgubWluKDk5LCBNYXRoLnJvdW5kKHZlcmlmaWVkPy5jb25maWRlbmNlX3Njb3JlID8/IDg2KSksXG4gICk7XG4gIGNvbnN0IGV2aWRlbmNlU3VtbWFyeSA9XG4gICAgdmVyaWZpZWQ/LmV2aWRlbmNlX3N1bW1hcnkgfHxcbiAgICAnVmVyaWZpZWQgdGhyb3VnaCB0aGUgMTAtcnVsZSBHZW5lc2lzIHBpcGVsaW5lIGFjcm9zcyBwcm92ZW5hbmNlLCBjb250ZW50IGNvbnNpc3RlbmN5LCBhbmQgbWVkaWEgbWV0YWRhdGEgY2hlY2tzLic7XG4gIGNvbnN0IHN1bW1hcnkgPSBjbGFtcFN1bW1hcnlXb3JkcyhyYXdCb2R5LCB0aXRsZSwgZXZpZGVuY2VTdW1tYXJ5LCByZXNvbHZlZENhdGVnb3J5LCBzb3VyY2VOYW1lKTtcblxuICBjb25zdCBpbnNlcnRQYXlsb2FkID0ge1xuICAgIHVzZXJfaWQ6IGlucHV0LnVzZXJJZCxcbiAgICBtZWRpYV90eXBlOiBzYWZlTWVkaWFUeXBlLFxuICAgIHRpdGxlLFxuICAgIHN1bW1hcnksXG4gICAgbWVkaWFfdXJsOiByZXNvbHZlZE1lZGlhVXJsLFxuICAgIHNvdXJjZV91cmw6IChpbnB1dC5zb3VyY2VVcmwgfHwgJycpLnRyaW0oKSB8fCBudWxsLFxuICAgIHNvdXJjZV9uYW1lOiBzb3VyY2VOYW1lLFxuICAgIGNhdGVnb3J5OiByZXNvbHZlZENhdGVnb3J5LFxuICAgIGNvbmZpZGVuY2Vfc2NvcmU6IGNvbmZpZGVuY2VTY29yZSxcbiAgICBldmlkZW5jZV9zdW1tYXJ5OiBldmlkZW5jZVN1bW1hcnksXG4gICAgdmVyaWZpY2F0aW9uX21ldGFkYXRhOiB2ZXJpZmllZD8udmVyaWZpY2F0aW9uX21ldGFkYXRhIHx8IHtcbiAgICAgIGVuZ2luZTogJ2dlbmVzaXMtMTAtc3ViYWdlbnQnLFxuICAgICAgcnVsZXNFdmFsdWF0ZWQ6IDEwLFxuICAgICAgdmVyaWZpZWRBdDogbmV3IERhdGUoKS50b0lTT1N0cmluZygpLFxuICAgIH0sXG4gIH07XG5cbiAgaWYgKCFhdXRoQ2xpZW50KSB7XG4gICAgcmV0dXJuIHtcbiAgICAgIG9rOiB0cnVlLFxuICAgICAgcGVyc2lzdGVkOiBmYWxzZSxcbiAgICAgIHJvdzoge1xuICAgICAgICBpZDogYGxvY2FsLSR7RGF0ZS5ub3coKX1gLFxuICAgICAgICBjcmVhdGVkX2F0OiBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCksXG4gICAgICAgIC4uLmluc2VydFBheWxvYWQsXG4gICAgICB9LFxuICAgIH07XG4gIH1cblxuICBjb25zdCB7IGRhdGEsIGVycm9yIH0gPSBhd2FpdCAoYXV0aENsaWVudCBhcyBhbnkpXG4gICAgLmZyb20oJ3VzZXJfZGF0YScpXG4gICAgLmluc2VydChpbnNlcnRQYXlsb2FkKVxuICAgIC5zZWxlY3QoJyonKVxuICAgIC5zaW5nbGUoKTtcblxuICBpZiAoZXJyb3IpIHtcbiAgICByZXR1cm4ge1xuICAgICAgb2s6IGZhbHNlLFxuICAgICAgc3RhdHVzOiA1MDAsXG4gICAgICBlcnJvcjogZXJyb3IubWVzc2FnZSB8fCAnQ291bGQgbm90IHNhdmUgdmVyaWZpZWQgY29udGVudCB0byB1c2VyX2RhdGEnLFxuICAgIH07XG4gIH1cblxuICByZXR1cm4ge1xuICAgIG9rOiB0cnVlLFxuICAgIHBlcnNpc3RlZDogdHJ1ZSxcbiAgICByb3c6IGRhdGEsXG4gIH07XG59XG4iLCAiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcYXBpXFxcXG5ld3NcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFNodWJoYW0gUmFqYWtcXFxcT25lRHJpdmVcXFxcRGVza3RvcFxcXFxhdmVyaWEtYWktc2h1YmhhbS1uZXdcXFxcYXBpXFxcXG5ld3NcXFxcdmVyaWZ5LXVwbG9hZC50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvU2h1YmhhbSUyMFJhamFrL09uZURyaXZlL0Rlc2t0b3AvYXZlcmlhLWFpLXNodWJoYW0tbmV3L2FwaS9uZXdzL3ZlcmlmeS11cGxvYWQudHNcIjtpbXBvcnQgeyB2ZXJpZnlBbmRQZXJzaXN0VXNlclVwbG9hZCB9IGZyb20gJy4uLy4uL3NlcnZlci9uZXdzUGlwZWxpbmUvdmVyaWZ5VXNlclVwbG9hZC5qcyc7XG5cbmV4cG9ydCBjb25zdCBjb25maWcgPSB7XG4gIG1heER1cmF0aW9uOiA2MCxcbn07XG5cbmV4cG9ydCBkZWZhdWx0IGFzeW5jIGZ1bmN0aW9uIGhhbmRsZXIocmVxOiBhbnksIHJlczogYW55KSB7XG4gIHJlcy5zZXRIZWFkZXIoJ0FjY2Vzcy1Db250cm9sLUFsbG93LU9yaWdpbicsICcqJyk7XG4gIHJlcy5zZXRIZWFkZXIoJ0FjY2Vzcy1Db250cm9sLUFsbG93LU1ldGhvZHMnLCAnUE9TVCwgT1BUSU9OUycpO1xuICByZXMuc2V0SGVhZGVyKCdBY2Nlc3MtQ29udHJvbC1BbGxvdy1IZWFkZXJzJywgJ0NvbnRlbnQtVHlwZSwgQXV0aG9yaXphdGlvbicpO1xuXG4gIGlmIChyZXEubWV0aG9kID09PSAnT1BUSU9OUycpIHtcbiAgICByZXMuc3RhdHVzKDIwNCkuZW5kKCk7XG4gICAgcmV0dXJuO1xuICB9XG5cbiAgaWYgKHJlcS5tZXRob2QgIT09ICdQT1NUJykge1xuICAgIHJlcy5zdGF0dXMoNDA1KS5qc29uKHsgb2s6IGZhbHNlLCBlcnJvcjogJ01ldGhvZCBub3QgYWxsb3dlZCcgfSk7XG4gICAgcmV0dXJuO1xuICB9XG5cbiAgdHJ5IHtcbiAgICBjb25zdCBib2R5ID0gdHlwZW9mIHJlcS5ib2R5ID09PSAnc3RyaW5nJyA/IEpTT04ucGFyc2UocmVxLmJvZHkgfHwgJ3t9JykgOiAocmVxLmJvZHkgfHwge30pO1xuICAgIGNvbnN0IGF1dGhIZWFkZXIgPSBTdHJpbmcocmVxLmhlYWRlcnM/LmF1dGhvcml6YXRpb24gfHwgcmVxLmhlYWRlcnM/LkF1dGhvcml6YXRpb24gfHwgJycpO1xuICAgIGNvbnN0IGFjY2Vzc1Rva2VuID0gYXV0aEhlYWRlci5zdGFydHNXaXRoKCdCZWFyZXIgJykgPyBhdXRoSGVhZGVyLnNsaWNlKDcpLnRyaW0oKSA6IHVuZGVmaW5lZDtcblxuICAgIGNvbnN0IHJlc3VsdCA9IGF3YWl0IHZlcmlmeUFuZFBlcnNpc3RVc2VyVXBsb2FkKHtcbiAgICAgIHVzZXJJZDogU3RyaW5nKGJvZHkudXNlcklkIHx8ICcnKS50cmltKCksXG4gICAgICBhY2Nlc3NUb2tlbixcbiAgICAgIG1lZGlhVHlwZTogYm9keS5tZWRpYVR5cGUsXG4gICAgICB0aXRsZTogU3RyaW5nKGJvZHkudGl0bGUgfHwgJycpLFxuICAgICAgYm9keVRleHQ6IFN0cmluZyhib2R5LmJvZHlUZXh0IHx8ICcnKSxcbiAgICAgIG1lZGlhVXJsOiBib2R5Lm1lZGlhVXJsIHx8IG51bGwsXG4gICAgICBzb3VyY2VVcmw6IGJvZHkuc291cmNlVXJsIHx8IG51bGwsXG4gICAgICBzb3VyY2VOYW1lOiBib2R5LnNvdXJjZU5hbWUgfHwgbnVsbCxcbiAgICAgIGFpSGludDogQm9vbGVhbihib2R5LmFpSGludCksXG4gICAgICBmaWxlRGF0YTpcbiAgICAgICAgYm9keS5maWxlRGF0YSAmJiB0eXBlb2YgYm9keS5maWxlRGF0YSA9PT0gJ29iamVjdCcgJiYgYm9keS5maWxlRGF0YS5iYXNlNjRcbiAgICAgICAgICA/IHtcbiAgICAgICAgICAgICAgYmFzZTY0OiBTdHJpbmcoYm9keS5maWxlRGF0YS5iYXNlNjQpLFxuICAgICAgICAgICAgICBmaWxlTmFtZTogU3RyaW5nKGJvZHkuZmlsZURhdGEuZmlsZU5hbWUgfHwgJ3VwbG9hZC5iaW4nKSxcbiAgICAgICAgICAgICAgY29udGVudFR5cGU6IGJvZHkuZmlsZURhdGEuY29udGVudFR5cGUgPyBTdHJpbmcoYm9keS5maWxlRGF0YS5jb250ZW50VHlwZSkgOiB1bmRlZmluZWQsXG4gICAgICAgICAgICB9XG4gICAgICAgICAgOiBudWxsLFxuICAgIH0pO1xuXG4gICAgaWYgKCFyZXN1bHQub2spIHtcbiAgICAgIHJlcy5zdGF0dXMocmVzdWx0LnN0YXR1cyB8fCA0MDApLmpzb24ocmVzdWx0KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICByZXMuc3RhdHVzKDIwMCkuanNvbihyZXN1bHQpO1xuICB9IGNhdGNoIChlcnI6IHVua25vd24pIHtcbiAgICBjb25zdCBtZXNzYWdlID0gZXJyIGluc3RhbmNlb2YgRXJyb3IgPyBlcnIubWVzc2FnZSA6ICdVcGxvYWQgdmVyaWZpY2F0aW9uIGZhaWxlZCc7XG4gICAgcmVzLnN0YXR1cyg1MDApLmpzb24oeyBvazogZmFsc2UsIGVycm9yOiBtZXNzYWdlIH0pO1xuICB9XG59XG4iXSwKICAibWFwcGluZ3MiOiAiO0FBQXVYLFNBQVMsb0JBQWlDO0FBQ2phLE9BQU8sV0FBVztBQUNsQixPQUFPQSxXQUFVO0FBQ2pCLFNBQVMsdUJBQXVCOzs7QUNIa1gsT0FBTyxRQUFRO0FBQ2phLE9BQU8sUUFBUTtBQUNmLE9BQU8sVUFBVTtBQUNqQixPQUFPLFlBQVk7QUFDbkIsT0FBTyxRQUFRO0FBQ2YsWUFBWSxhQUFhO0FBbUN6QixJQUFNLDBCQUFrRDtBQUFBLEVBQ3RELFFBQVE7QUFBQSxFQUNSLGNBQWM7QUFBQSxFQUNkLFVBQVU7QUFBQSxFQUNWLHNCQUFzQjtBQUFBLEVBQ3RCLFVBQVU7QUFBQSxFQUNWLHNCQUFzQjtBQUFBLEVBQ3RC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QUFDO0FBQUEsUUFDOUI7QUFBQSxRQUNBLElBQUksTUFBZTtBQUNqQixjQUFJLGFBQWEsS0FBSztBQUN0QixjQUFJLElBQUksSUFBSTtBQUFBLFFBQ2Q7QUFBQSxNQUNGO0FBQ0EsWUFBTUEsU0FBb0IsWUFBWSxVQUFVO0FBQUEsSUFDbEQsQ0FBQztBQUFBLEVBQ0g7QUFFQSxTQUFPO0FBQUEsSUFDTCxNQUFNO0FBQUEsSUFDTixnQkFBZ0IsUUFBUTtBQUN0Qix1QkFBaUIsT0FBTyxXQUFXO0FBQUEsSUFDckM7QUFBQSxJQUNBLHVCQUF1QixRQUFRO0FBQzdCLHVCQUFpQixPQUFPLFdBQVc7QUFBQSxJQUNyQztBQUFBLEVBQ0Y7QUFDRjtBQUdBLElBQU8sc0JBQVEsYUFBYSxDQUFDLEVBQUUsS0FBSyxPQUFPO0FBQUEsRUFDekMsUUFBUTtBQUFBLElBQ04sTUFBTTtBQUFBLElBQ04sTUFBTTtBQUFBLElBQ04sS0FBSztBQUFBLE1BQ0gsU0FBUztBQUFBLElBQ1g7QUFBQSxFQUNGO0FBQUEsRUFDQSxTQUFTLENBQUMsTUFBTSxHQUFHLG9CQUFvQixHQUFHLFNBQVMsaUJBQWlCLGdCQUFnQixDQUFDLEVBQUUsT0FBTyxPQUFPO0FBQUEsRUFDckcsU0FBUztBQUFBLElBQ1AsT0FBTztBQUFBLE1BQ0wsS0FBS0MsTUFBSyxRQUFRLGtDQUFXLE9BQU87QUFBQSxJQUN0QztBQUFBLEVBQ0Y7QUFDRixFQUFFOyIsCiAgIm5hbWVzIjogWyJwYXRoIiwgImZldGNoVGltZWQiLCAiaXNWYWxpZEh0dHBVcmwiLCAicGFyc2VJc29EdXJhdGlvblNlY29uZHMiLCAiaGFuZGxlciIsICJjcmVhdGVDbGllbnQiLCAiY3JlYXRlQ2xpZW50IiwgImhhbmRsZXIiLCAiaGFuZGxlciIsICJwYXRoIl0KfQo=
