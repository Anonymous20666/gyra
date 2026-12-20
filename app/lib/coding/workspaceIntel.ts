import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  detectLanguage,
  extractExports,
  extractImports,
  extractSymbols,
  type CodeSymbol,
} from "./codeindex";
import { listMaskedWorkspaceEnv } from "./devPack";
import { loadRepositoryInstructions } from "./repoInstructions";
import {
  publicWorkspacePath,
  readWorkspaceFilesOnDisk,
  resolveProjectRoot,
  runVpsShellCommand,
  sanitizeProjectSlug,
} from "./vpsFs";

const execFileAsync = promisify(execFile);

export interface WorkspaceProjectIntel {
  slug: string;
  workspaceRoot: string; // "/workspace/<slug>"
  framework:
    | "nextjs"
    | "vite"
    | "react"
    | "astro"
    | "nuxt"
    | "sveltekit"
    | "express"
    | "node"
    | "fastapi"
    | "flask"
    | "django"
    | "python"
    | "go"
    | "rust"
    | "php"
    | "docker"
    | "monorepo"
    | "static_html"
    | "unknown";
  frameworkLabel: string;
  packageManager: "pnpm" | "yarn" | "bun" | "npm" | "pip" | "go" | "cargo" | "composer" | "none";
  primaryLanguage: string;
  languageCounts: Record<string, number>;
  totalFiles: number;
  topFiles: string[];
  subProjects?: string[];
  scripts: Record<string, string>;
  dependencies: string[];
  devDependencies: string[];
  hasTypeScript: boolean;
  hasTailwind: boolean;
  testRunner:
    | "vitest"
    | "jest"
    | "playwright"
    | "pytest"
    | "go_test"
    | "cargo_test"
    | "phpunit"
    | "node_test"
    | "npm_test"
    | "none";
  recommendedDevCommand: string | null;
  envSecretKeys: string[];
  projectInstructions: string | null;
  git: {
    initialized: boolean;
    branch: string | null;
    dirtyCount: number;
    remoteUrl: string | null;
  };
}

export interface WorkspaceSearchHit {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface WorkspaceDiagnosticItem {
  source: "typescript" | "eslint" | "python" | "go" | "rust" | "php" | "syntax";
  severity: "error" | "warning";
  file: string;
  line: number;
  column: number;
  message: string;
  code?: string;
}

export interface WorkspaceTestSuiteResult {
  runner: string;
  command: string;
  passed: boolean;
  skipped?: boolean;
  exitCode: number;
  durationMs: number;
  total: number;
  passedCount: number;
  failedCount: number;
  failures: Array<{ name: string; file?: string; message: string }>;
  rawOutput: string;
}

export async function inspectWorkspaceProject(rawSlug: string): Promise<WorkspaceProjectIntel> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const files = readWorkspaceFilesOnDisk(slug, 300);
  const paths = Object.keys(files).sort();

  const languageCounts: Record<string, number> = {};
  for (const rel of paths) {
    const lang = detectLanguage(rel);
    languageCounts[lang] = (languageCounts[lang] ?? 0) + 1;
  }

  const sortedLangs = Object.entries(languageCounts).sort((a, b) => b[1] - a[1]);
  const primaryLanguage = sortedLangs[0]?.[0] ?? "javascript";

  // Package manager detection via lockfiles / manifests
  let packageManager: WorkspaceProjectIntel["packageManager"] = "none";
  if (fs.existsSync(path.join(root, "pnpm-lock.yaml"))) packageManager = "pnpm";
  else if (fs.existsSync(path.join(root, "yarn.lock"))) packageManager = "yarn";
  else if (fs.existsSync(path.join(root, "bun.lockb")) || fs.existsSync(path.join(root, "bun.lock"))) packageManager = "bun";
  else if (fs.existsSync(path.join(root, "package.json"))) packageManager = "npm";
  else if (fs.existsSync(path.join(root, "go.mod"))) packageManager = "go";
  else if (fs.existsSync(path.join(root, "Cargo.toml"))) packageManager = "cargo";
  else if (fs.existsSync(path.join(root, "composer.json"))) packageManager = "composer";
  else if (fs.existsSync(path.join(root, "requirements.txt")) || fs.existsSync(path.join(root, "pyproject.toml"))) {
    packageManager = "pip";
  }

  // Detect nested monorepo sub-projects (e.g., frontend/ + backend/, apps/*, packages/*, services/*)
  const subProjects: string[] = [];
  const subProjectMarkers = new Set(["package.json", "go.mod", "Cargo.toml", "pyproject.toml", "requirements.txt", "composer.json", "manage.py"]);
  for (const rel of paths) {
    const parts = rel.split("/");
    if (parts.length === 2 && subProjectMarkers.has(parts[1])) {
      if (!subProjects.includes(parts[0])) subProjects.push(parts[0]);
    } else if (parts.length === 3 && ["apps", "packages", "services"].includes(parts[0]) && subProjectMarkers.has(parts[2])) {
      const subDir = `${parts[0]}/${parts[1]}`;
      if (!subProjects.includes(subDir)) subProjects.push(subDir);
    }
  }

  let scripts: Record<string, string> = {};
  let dependencies: string[] = [];
  let devDependencies: string[] = [];
  const pkgRaw = files["package.json"]?.content;
  if (pkgRaw) {
    try {
      const pkg = JSON.parse(pkgRaw) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      scripts = pkg.scripts ?? {};
      dependencies = Object.keys(pkg.dependencies ?? {});
      devDependencies = Object.keys(pkg.devDependencies ?? {});
    } catch {
      // malformed package.json
    }
  }

  const allDeps = new Set([...dependencies, ...devDependencies]);
  const hasTypeScript =
    allDeps.has("typescript") ||
    Boolean(files["tsconfig.json"]) ||
    paths.some((p) => p.endsWith(".ts") || p.endsWith(".tsx"));
  const hasTailwind =
    allDeps.has("tailwindcss") ||
    paths.some((p) => p.startsWith("tailwind.config") || p.startsWith("postcss.config"));

  // Framework detection (JS/TS, Python, Go, Rust, PHP, Docker, Monorepos, Static)
  let framework: WorkspaceProjectIntel["framework"] = "unknown";
  let frameworkLabel = "Custom Project";
  const pyContent =
    (files["requirements.txt"]?.content ?? "") + "\n" + (files["pyproject.toml"]?.content ?? "");
  const hasGoMod = Boolean(files["go.mod"]) || fs.existsSync(path.join(root, "go.mod"));
  const hasCargoToml = Boolean(files["Cargo.toml"]) || fs.existsSync(path.join(root, "Cargo.toml"));
  const hasComposer = Boolean(files["composer.json"]) || fs.existsSync(path.join(root, "composer.json"));
  const hasManagePy = Boolean(files["manage.py"]) || fs.existsSync(path.join(root, "manage.py"));
  const hasDockerCompose =
    paths.includes("docker-compose.yml") ||
    paths.includes("docker-compose.yaml") ||
    paths.includes("compose.yml");

  if (subProjects.length >= 2 && !allDeps.has("next") && !allDeps.has("vite")) {
    framework = "monorepo";
    frameworkLabel = `Monorepo (${subProjects.slice(0, 3).join(", ")})`;
  } else if (allDeps.has("next") || paths.some((p) => p.startsWith("next.config"))) {
    framework = "nextjs";
    frameworkLabel = "Next.js";
  } else if (allDeps.has("astro")) {
    framework = "astro";
    frameworkLabel = "Astro";
  } else if (allDeps.has("nuxt")) {
    framework = "nuxt";
    frameworkLabel = "Nuxt";
  } else if (allDeps.has("@sveltejs/kit")) {
    framework = "sveltekit";
    frameworkLabel = "SvelteKit";
  } else if (allDeps.has("vite") || paths.some((p) => p.startsWith("vite.config"))) {
    framework = "vite";
    frameworkLabel = allDeps.has("react") ? "React + Vite" : "Vite";
  } else if (allDeps.has("react")) {
    framework = "react";
    frameworkLabel = "React";
  } else if (allDeps.has("express") || allDeps.has("fastify") || allDeps.has("hono") || allDeps.has("koa")) {
    framework = "express";
    frameworkLabel = "Node HTTP Service";
  } else if (hasGoMod || (paths.some((p) => p.endsWith(".go")) && !pkgRaw)) {
    framework = "go";
    frameworkLabel = "Go";
  } else if (hasCargoToml || (paths.some((p) => p.endsWith(".rs")) && !pkgRaw)) {
    framework = "rust";
    frameworkLabel = "Rust";
  } else if (hasManagePy || /django/i.test(pyContent)) {
    framework = "django";
    frameworkLabel = "Python Django";
  } else if (/fastapi/i.test(pyContent)) {
    framework = "fastapi";
    frameworkLabel = "Python FastAPI";
  } else if (/flask/i.test(pyContent)) {
    framework = "flask";
    frameworkLabel = "Python Flask";
  } else if (hasComposer || (paths.some((p) => p.endsWith(".php")) && !pkgRaw)) {
    framework = "php";
    frameworkLabel = fs.existsSync(path.join(root, "artisan")) ? "PHP Laravel" : "PHP";
  } else if (paths.some((p) => p.endsWith(".py")) && !pkgRaw) {
    framework = "python";
    frameworkLabel = "Python";
  } else if (hasDockerCompose && !pkgRaw) {
    framework = "docker";
    frameworkLabel = "Docker Compose Service";
  } else if (paths.includes("index.html") || paths.includes("public/index.html")) {
    framework = "static_html";
    frameworkLabel = "HTML / CSS / JS";
  } else if (pkgRaw) {
    framework = "node";
    frameworkLabel = hasTypeScript ? "Node + TypeScript" : "Node.js";
  }

  // Test runner detection
  let testRunner: WorkspaceProjectIntel["testRunner"] = "none";
  if (allDeps.has("vitest")) testRunner = "vitest";
  else if (allDeps.has("jest")) testRunner = "jest";
  else if (allDeps.has("@playwright/test")) testRunner = "playwright";
  else if (framework === "go" || paths.some((p) => p.endsWith("_test.go"))) testRunner = "go_test";
  else if (framework === "rust" || hasCargoToml) testRunner = "cargo_test";
  else if (framework === "php" && (files["composer.json"]?.content ?? "").includes("phpunit")) {
    testRunner = "phpunit";
  } else if (/pytest/i.test(pyContent) || paths.some((p) => p.startsWith("tests/") && p.endsWith(".py"))) {
    testRunner = "pytest";
  } else if (scripts.test && scripts.test.includes("node --test")) {
    testRunner = "node_test";
  } else if (scripts.test) {
    testRunner = "npm_test";
  }

  // Recommended preview server command
  let recommendedDevCommand: string | null = null;
  const runPrefix = packageManager === "pnpm" ? "pnpm" : packageManager === "yarn" ? "yarn" : packageManager === "bun" ? "bun" : "npm";
  if (framework === "nextjs") recommendedDevCommand = `${runPrefix} run dev`;
  else if (framework === "vite" || framework === "astro" || framework === "nuxt" || framework === "sveltekit") {
    recommendedDevCommand = `${runPrefix} run dev`;
  } else if (framework === "django") {
    recommendedDevCommand = "python3 manage.py runserver";
  } else if (framework === "fastapi") {
    recommendedDevCommand = "python3 -m uvicorn main:app --host 127.0.0.1";
  } else if (framework === "flask") {
    recommendedDevCommand = "python3 app.py";
  } else if (framework === "go") {
    recommendedDevCommand = "go run .";
  } else if (framework === "php") {
    recommendedDevCommand = fs.existsSync(path.join(root, "public/index.php"))
      ? "php -S 127.0.0.1:4100 -t public"
      : "php -S 127.0.0.1:4100";
  } else if (framework === "monorepo") {
    const webSub = subProjects.find((sp) => /(^|\/)(web|frontend|client|app)$/.test(sp));
    if (webSub && fs.existsSync(path.join(root, webSub, "package.json"))) {
      recommendedDevCommand = `npm --prefix ${webSub} run dev`;
    } else if (webSub && fs.existsSync(path.join(root, webSub, "index.html"))) {
      recommendedDevCommand = `python3 -m http.server --directory ${webSub}`;
    }
  } else if (scripts.dev && (framework === "express" || scripts.dev.includes("server") || scripts.dev.includes("http"))) {
    recommendedDevCommand = `${runPrefix} run dev`;
  } else if (framework === "static_html" || paths.some((p) => p.endsWith(".html"))) {
    recommendedDevCommand = "python3 -m http.server";
  } else if (scripts.start) {
    recommendedDevCommand = `${runPrefix} start`;
  }

  // Project-level persistent instructions (merges root AGENTS.md, GYRA.md, CLAUDE.md, .gyra/instructions.md, .cursorrules + nested AGENTS.md)
  const repoInst = loadRepositoryInstructions(slug, { maxTotalChars: 6_500 });
  const projectInstructions: string | null = repoInst.mergedPromptBlock || null;

  // Git metadata
  const git = {
    initialized: fs.existsSync(path.join(root, ".git")),
    branch: null as string | null,
    dirtyCount: 0,
    remoteUrl: null as string | null,
  };
  if (git.initialized) {
    try {
      const { stdout: branchOut } = await execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
        cwd: root,
        timeout: 3_000,
      });
      git.branch = branchOut.trim() || null;
      const { stdout: statusOut } = await execFileAsync("git", ["status", "--porcelain"], {
        cwd: root,
        timeout: 3_000,
      });
      git.dirtyCount = statusOut.trim() ? statusOut.trim().split("\n").length : 0;
      const { stdout: remoteOut } = await execFileAsync("git", ["config", "--get", "remote.origin.url"], {
        cwd: root,
        timeout: 3_000,
      }).catch(() => ({ stdout: "" }));
      if (remoteOut.trim()) {
        // Strip embedded PAT tokens if present
        git.remoteUrl = remoteOut.trim().replace(/https:\/\/[^@]+@github\.com/i, "https://github.com");
      }
    } catch {
      // git not clean or empty repo
    }
  }

  const envSecretKeys = listMaskedWorkspaceEnv(slug).map((e) => e.key);

  return {
    slug,
    workspaceRoot: publicWorkspacePath(slug),
    framework,
    frameworkLabel,
    packageManager,
    primaryLanguage,
    languageCounts,
    totalFiles: paths.length,
    topFiles: paths.slice(0, 60),
    ...(subProjects.length > 0 ? { subProjects } : {}),
    scripts,
    dependencies: dependencies.slice(0, 50),
    devDependencies: devDependencies.slice(0, 40),
    hasTypeScript,
    hasTailwind,
    testRunner,
    recommendedDevCommand,
    envSecretKeys,
    projectInstructions,
    git,
  };
}

export async function searchWorkspaceCode(
  rawSlug: string,
  query: string,
  opts?: { glob?: string; caseSensitive?: boolean; maxResults?: number },
): Promise<{ query: string; totalMatches: number; matches: WorkspaceSearchHit[] }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const trimmed = query.trim();
  if (!trimmed) return { query: "", totalMatches: 0, matches: [] };
  const maxResults = Math.min(Math.max(opts?.maxResults ?? 60, 1), 200);

  // Try ripgrep first for sub-20ms indexed search
  try {
    const args = [
      "--line-number",
      "--column",
      "--no-heading",
      "--color=never",
      "--max-count=40",
      "--glob=!node_modules/**",
      "--glob=!.git/**",
      "--glob=!.next/**",
      "--glob=!dist/**",
      "--glob=!.gyra/**",
      "--glob=!.env*",
    ];
    if (!opts?.caseSensitive) args.push("--ignore-case");
    if (opts?.glob) args.push(`--glob=${opts.glob}`);
    args.push("--", trimmed, ".");

    const { stdout } = await execFileAsync("rg", args, {
      cwd: root,
      timeout: 8_000,
      maxBuffer: 512_000,
    }).catch((err: { code?: number; stdout?: string }) => {
      if (err.code === 1) return { stdout: "" }; // 1 = no matches
      throw err;
    });

    const matches: WorkspaceSearchHit[] = [];
    for (const line of (stdout || "").split("\n")) {
      if (!line.trim()) continue;
      const m = /^([^:]+):(\d+):(\d+):(.*)$/.exec(line);
      if (m) {
        matches.push({
          file: m[1].replace(/^\.\//, ""),
          line: Number(m[2]),
          column: Number(m[3]),
          text: m[4].slice(0, 240),
        });
        if (matches.length >= maxResults) break;
      }
    }
    return { query: trimmed, totalMatches: matches.length, matches };
  } catch {
    // Pure in-process fallback when rg binary is absent
    const files = readWorkspaceFilesOnDisk(slug, 250);
    const needle = opts?.caseSensitive ? trimmed : trimmed.toLowerCase();
    const matches: WorkspaceSearchHit[] = [];
    for (const [rel, file] of Object.entries(files)) {
      const lines = file.content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const hay = opts?.caseSensitive ? lines[i] : lines[i].toLowerCase();
        const col = hay.indexOf(needle);
        if (col !== -1) {
          matches.push({
            file: rel,
            line: i + 1,
            column: col + 1,
            text: lines[i].slice(0, 240),
          });
          if (matches.length >= maxResults) {
            return { query: trimmed, totalMatches: matches.length, matches };
          }
        }
      }
    }
    return { query: trimmed, totalMatches: matches.length, matches };
  }
}

export function findWorkspaceSymbols(
  rawSlug: string,
  symbolQuery?: string,
): {
  totalSymbols: number;
  symbols: Array<CodeSymbol & { imports?: string[]; exports?: string[] }>;
} {
  const slug = sanitizeProjectSlug(rawSlug);
  const files = readWorkspaceFilesOnDisk(slug, 250);
  const q = symbolQuery?.trim().toLowerCase() ?? "";
  const all: Array<CodeSymbol & { imports?: string[]; exports?: string[] }> = [];

  for (const [rel, file] of Object.entries(files)) {
    const syms = extractSymbols(file.content, rel).map((s) => ({ ...s, file: rel }));
    const fileImports = extractImports(file.content);
    const fileExports = extractExports(file.content);
    for (const sym of syms) {
      if (!q || sym.name.toLowerCase().includes(q) || rel.toLowerCase().includes(q)) {
        all.push({
          ...sym,
          imports: fileImports.slice(0, 10),
          exports: fileExports.slice(0, 10),
        });
      }
    }
  }

  return {
    totalSymbols: all.length,
    symbols: all.slice(0, 100),
  };
}

export async function runWorkspaceDiagnostics(rawSlug: string): Promise<{
  passed: boolean;
  checkedTools: string[];
  errorCount: number;
  warningCount: number;
  diagnostics: WorkspaceDiagnosticItem[];
}> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const files = readWorkspaceFilesOnDisk(slug, 240);
  const paths = Object.keys(files).filter((p) => !files[p]?.isBinary);
  const diagnostics: WorkspaceDiagnosticItem[] = [];
  const checkedTools: string[] = [];

  // 1. Real TypeScript / JSConfig typecheck (`tsc --noEmit --pretty false`) via local or global tsc
  const hasTsOrJsConfig =
    fs.existsSync(path.join(root, "tsconfig.json")) || fs.existsSync(path.join(root, "jsconfig.json"));
  const hasTsSource = paths.some((p) => /\.tsx?$/.test(p));
  if (hasTsOrJsConfig || hasTsSource) {
    const localTsc = path.join(root, "node_modules/.bin/tsc");
    const projectFlag = fs.existsSync(path.join(root, "tsconfig.json"))
      ? "--project tsconfig.json"
      : fs.existsSync(path.join(root, "jsconfig.json"))
        ? "--project jsconfig.json"
        : "";
    const tscBin = fs.existsSync(localTsc) ? "./node_modules/.bin/tsc" : "tsc";
    const tscCmd = `${tscBin} --noEmit --pretty false ${projectFlag}`.trim();
    const res = await runVpsShellCommand(slug, tscCmd, { timeoutMs: 35_000 });
    if (res.exitCode !== 127) {
      checkedTools.push("tsc");
      const combined = `${res.stdout}\n${res.stderr}`;
      for (const line of combined.split("\n")) {
        const m = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/.exec(line.trim());
        if (m) {
          diagnostics.push({
            source: "typescript",
            severity: m[4] === "warning" ? "warning" : "error",
            file: m[1].replace(/^\.\//, "").replace(/^\/workspace\/[^/]+\//, ""),
            line: Number(m[2]),
            column: Number(m[3]),
            code: m[5],
            message: m[6],
          });
        }
      }
    }
  }

  // 2. Real ESLint static analyzer (`eslint --format json`) if eslint config exists
  const hasEslintConfig = paths.some(
    (p) => /^eslint\.config\.(m|c)?(js|ts)$/.test(p) || /^\.eslintrc(\.(js|cjs|json|ya?ml))?$/.test(p),
  );
  if (hasEslintConfig) {
    const localEslint = path.join(root, "node_modules/.bin/eslint");
    const eslintBin = fs.existsSync(localEslint) ? "./node_modules/.bin/eslint" : "eslint";
    const res = await runVpsShellCommand(slug, `${eslintBin} . --format json`, { timeoutMs: 30_000 });
    const jsonStart = res.stdout.indexOf("[");
    if (jsonStart !== -1) {
      try {
        const parsed = JSON.parse(res.stdout.slice(jsonStart)) as Array<{
          filePath?: string;
          messages?: Array<{
            line?: number;
            column?: number;
            severity?: number;
            ruleId?: string | null;
            message?: string;
          }>;
        }>;
        checkedTools.push("eslint");
        for (const fileEntry of parsed) {
          const rawFp = fileEntry.filePath || "";
          const relFp = rawFp
            .replace(root + path.sep, "")
            .replace(/^\/workspace\/[^/]+\//, "")
            .replace(/^\.\//, "");
          for (const msg of fileEntry.messages ?? []) {
            diagnostics.push({
              source: "eslint",
              severity: msg.severity === 2 ? "error" : "warning",
              file: relFp || "workspace",
              line: msg.line ?? 1,
              column: msg.column ?? 1,
              code: msg.ruleId ?? "eslint",
              message: msg.message ?? "ESLint issue",
            });
          }
        }
      } catch {
        // non-JSON eslint failure (missing plugin in workspace); keep fast fallbacks
      }
    }
  }

  // 3. Fast Node JS syntax check (`node --check`) on .js/.mjs/.cjs files
  const jsFiles = paths.filter((p) => /\.(m|c)?js$/.test(p)).slice(0, 25);
  if (jsFiles.length > 0) {
    checkedTools.push("node --check");
    for (const rel of jsFiles) {
      const res = await runVpsShellCommand(slug, `node --check "${rel.replace(/"/g, '\\"')}"`, { timeoutMs: 8_000 });
      if (res.exitCode !== 0) {
        const errText = (res.stderr || res.stdout).trim();
        const lineMatch = /:(\d+)\b/.exec(errText);
        diagnostics.push({
          source: "syntax",
          severity: "error",
          file: rel,
          line: lineMatch ? Number(lineMatch[1]) : 1,
          column: 1,
          code: "JS_SYNTAX",
          message: errText.split("\n").slice(0, 4).join(" "),
        });
      }
    }
  }

  // 4. JSON validity check on .json files
  for (const jsonRel of paths.filter((p) => p.endsWith(".json")).slice(0, 20)) {
    checkedTools.push("json-parse");
    try {
      JSON.parse(files[jsonRel].content);
    } catch (err) {
      diagnostics.push({
        source: "syntax",
        severity: "error",
        file: jsonRel,
        line: 1,
        column: 1,
        code: "JSON_PARSE",
        message: err instanceof Error ? err.message : "Invalid JSON",
      });
    }
  }

  // 5. Real Pyright static typechecker (`pyright --outputjson`) + `py_compile` fallback on Python projects
  const pyFiles = paths.filter((p) => p.endsWith(".py")).slice(0, 30);
  if (pyFiles.length > 0 || fs.existsSync(path.join(root, "pyproject.toml"))) {
    let pyrightRan = false;
    const pyrightRes = await runVpsShellCommand(slug, "pyright --outputjson", { timeoutMs: 30_000 });
    const pyJsonIdx = pyrightRes.stdout.indexOf("{");
    if (pyJsonIdx !== -1) {
      try {
        const parsed = JSON.parse(pyrightRes.stdout.slice(pyJsonIdx)) as {
          generalDiagnostics?: Array<{
            file?: string;
            severity?: string;
            message?: string;
            rule?: string;
            range?: { start?: { line?: number; character?: number } };
          }>;
        };
        pyrightRan = true;
        checkedTools.push("pyright");
        for (const d of parsed.generalDiagnostics ?? []) {
          const relFp = (d.file || "")
            .replace(root + path.sep, "")
            .replace(/^\/workspace\/[^/]+\//, "")
            .replace(/^\.\//, "");
          diagnostics.push({
            source: "python",
            severity: d.severity === "warning" || d.severity === "information" ? "warning" : "error",
            file: relFp || pyFiles[0] || "main.py",
            line: (d.range?.start?.line ?? 0) + 1,
            column: (d.range?.start?.character ?? 0) + 1,
            code: d.rule ?? "pyright",
            message: d.message ?? "Python type diagnostic",
          });
        }
      } catch {
        pyrightRan = false;
      }
    }

    if (!pyrightRan && pyFiles.length > 0) {
      checkedTools.push("python3 -m py_compile");
      for (const rel of pyFiles) {
        const res = await runVpsShellCommand(slug, `python3 -m py_compile "${rel.replace(/"/g, '\\"')}"`, {
          timeoutMs: 8_000,
        });
        if (res.exitCode !== 0) {
          const errText = (res.stderr || res.stdout).trim();
          const lineMatch = /line (\d+)/i.exec(errText);
          diagnostics.push({
            source: "python",
            severity: "error",
            file: rel,
            line: lineMatch ? Number(lineMatch[1]) : 1,
            column: 1,
            code: "PY_SYNTAX",
            message: errText.split("\n").slice(-3).join(" "),
          });
        }
      }
    }
  }

  // 6. Go (`go vet ./...`), Rust (`cargo check --message-format=short`), and PHP (`php -l`) static analyzers
  if (fs.existsSync(path.join(root, "go.mod")) || paths.some((p) => p.endsWith(".go"))) {
    const goRes = await runVpsShellCommand(slug, "go vet ./...", { timeoutMs: 30_000 });
    if (goRes.exitCode !== 127) {
      checkedTools.push("go vet");
      const combined = `${goRes.stdout}\n${goRes.stderr}`;
      for (const line of combined.split("\n")) {
        const m = /^\.?\/?([^\s:]+\.go):(\d+)(?::(\d+))?:\s*(.+)$/.exec(line.trim());
        if (m) {
          diagnostics.push({
            source: "go",
            severity: "error",
            file: m[1],
            line: Number(m[2]),
            column: m[3] ? Number(m[3]) : 1,
            code: "GO_VET",
            message: m[4],
          });
        }
      }
    }
  }

  if (fs.existsSync(path.join(root, "Cargo.toml"))) {
    const cargoRes = await runVpsShellCommand(slug, "cargo check --message-format=short", {
      timeoutMs: 45_000,
    });
    if (cargoRes.exitCode !== 127) {
      checkedTools.push("cargo check");
      const combined = `${cargoRes.stdout}\n${cargoRes.stderr}`;
      for (const line of combined.split("\n")) {
        const m = /^([^\s:]+\.rs):(\d+):(\d+):\s*(error|warning)(?:\[([^\]]+)\])?:\s*(.+)$/.exec(
          line.trim(),
        );
        if (m) {
          diagnostics.push({
            source: "rust",
            severity: m[4] === "warning" ? "warning" : "error",
            file: m[1],
            line: Number(m[2]),
            column: Number(m[3]),
            code: m[5] ?? "RUSTC",
            message: m[6],
          });
        }
      }
    }
  }

  const phpFiles = paths.filter((p) => p.endsWith(".php")).slice(0, 20);
  if (phpFiles.length > 0) {
    let phpAvailable = true;
    for (const rel of phpFiles) {
      if (!phpAvailable) break;
      const res = await runVpsShellCommand(slug, `php -l "${rel.replace(/"/g, '\\"')}"`, {
        timeoutMs: 8_000,
      });
      if (res.exitCode === 127) {
        phpAvailable = false;
        break;
      }
      checkedTools.push("php -l");
      if (res.exitCode !== 0) {
        const errText = `${res.stdout}\n${res.stderr}`.trim();
        const lineMatch = /on line (\d+)/i.exec(errText);
        diagnostics.push({
          source: "php",
          severity: "error",
          file: rel,
          line: lineMatch ? Number(lineMatch[1]) : 1,
          column: 1,
          code: "PHP_SYNTAX",
          message: errText.split("\n").slice(0, 3).join(" "),
        });
      }
    }
  }

  const uniqueTools = Array.from(new Set(checkedTools));
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warningCount = diagnostics.filter((d) => d.severity === "warning").length;

  return {
    passed: errorCount === 0,
    checkedTools: uniqueTools,
    errorCount,
    warningCount,
    diagnostics: diagnostics.slice(0, 80),
  };
}

export async function runWorkspaceTests(
  rawSlug: string,
  customCommand?: string,
): Promise<WorkspaceTestSuiteResult> {
  const slug = sanitizeProjectSlug(rawSlug);
  const intel = await inspectWorkspaceProject(slug);

  let runner: string = intel.testRunner;
  let command = customCommand?.trim() || "";

  if (!command) {
    if (intel.testRunner === "vitest") command = "npx vitest run --reporter=json";
    else if (intel.testRunner === "jest") command = "npx jest --json";
    else if (intel.testRunner === "pytest") command = "python3 -m pytest -q";
    else if (intel.testRunner === "go_test") command = "go test ./...";
    else if (intel.testRunner === "cargo_test") command = "cargo test";
    else if (intel.testRunner === "phpunit") command = "./vendor/bin/phpunit";
    else if (intel.scripts.test) command = "npm test";
    else {
      return {
        runner: "none",
        command: "",
        passed: false,
        skipped: true,
        exitCode: 0,
        durationMs: 0,
        total: 0,
        passedCount: 0,
        failedCount: 0,
        failures: [],
        rawOutput: "No test runner or package.json test script configured in workspace (tests were not run).",
      };
    }
  } else {
    runner = "custom";
  }

  const res = await runVpsShellCommand(slug, command, { timeoutMs: 60_000 });
  const rawOutput = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();

  // Attempt Vitest/Jest JSON output parsing if available
  const jsonStart = res.stdout.indexOf('{"numTotalTests"');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(res.stdout.slice(jsonStart)) as {
        success?: boolean;
        numTotalTests?: number;
        numPassedTests?: number;
        numFailedTests?: number;
        testResults?: Array<{
          name?: string;
          assertionResults?: Array<{ fullName?: string; status?: string; failureMessages?: string[] }>;
        }>;
      };
      const failures: Array<{ name: string; file?: string; message: string }> = [];
      for (const suite of parsed.testResults ?? []) {
        for (const a of suite.assertionResults ?? []) {
          if (a.status === "failed") {
            failures.push({
              name: a.fullName || "Test assertion",
              file: suite.name,
              message: (a.failureMessages ?? []).join("\n").slice(0, 500),
            });
          }
        }
      }
      const failedCount = parsed.numFailedTests ?? failures.length;
      return {
        runner,
        command,
        passed: res.exitCode === 0 && failedCount === 0,
        exitCode: res.exitCode,
        durationMs: res.durationMs,
        total: parsed.numTotalTests ?? 0,
        passedCount: parsed.numPassedTests ?? 0,
        failedCount,
        failures,
        rawOutput: rawOutput.slice(0, 12_000),
      };
    } catch {
      // fall through to exit-code report
    }
  }

  return {
    runner,
    command,
    passed: res.exitCode === 0,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    total: res.exitCode === 0 ? 1 : 1,
    passedCount: res.exitCode === 0 ? 1 : 0,
    failedCount: res.exitCode === 0 ? 0 : 1,
    failures:
      res.exitCode === 0
        ? []
        : [
            {
              name: command,
              message: rawOutput.slice(-1200) || `Exited with code ${res.exitCode}`,
            },
          ],
    rawOutput: rawOutput.slice(0, 12_000),
  };
}

export function formatProjectIntelBriefing(intel: WorkspaceProjectIntel): string {
  const lines = [
    `Workspace: ${intel.workspaceRoot} (${intel.totalFiles} files)`,
    `Stack: ${intel.frameworkLabel} · Primary language: ${intel.primaryLanguage}${intel.hasTypeScript ? " (TypeScript)" : ""}${intel.hasTailwind ? " + Tailwind CSS" : ""}`,
    `Package Manager: ${intel.packageManager}${Object.keys(intel.scripts).length > 0 ? ` · Scripts: ${Object.entries(intel.scripts).map(([k, v]) => `${k}="${v}"`).join(", ")}` : ""}`,
  ];
  if (intel.subProjects && intel.subProjects.length > 0) {
    lines.push(`Monorepo Sub-Projects: ${intel.subProjects.join(", ")}`);
  }
  if (intel.dependencies.length > 0) {
    lines.push(`Dependencies: ${intel.dependencies.slice(0, 25).join(", ")}`);
  }
  if (intel.recommendedDevCommand) {
    lines.push(`Recommended Preview Command: ${intel.recommendedDevCommand}`);
  }
  if (intel.git.initialized) {
    lines.push(
      `Git: branch=${intel.git.branch ?? "HEAD"} · uncommitted_files=${intel.git.dirtyCount}${intel.git.remoteUrl ? ` · remote=${intel.git.remoteUrl}` : ""}`,
    );
  }
  if (intel.envSecretKeys.length > 0) {
    lines.push(`Configured Workspace Secret Keys (.env): ${intel.envSecretKeys.join(", ")}`);
  }
  if (intel.topFiles.length > 0) {
    lines.push(`Workspace Files:\n${intel.topFiles.map((f) => `  - ${f}`).join("\n")}`);
  }
  if (intel.projectInstructions) {
    lines.push(`Project Rules & Conventions:\n${intel.projectInstructions}`);
  }
  return lines.join("\n");
}
