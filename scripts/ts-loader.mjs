import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const HOOK_CODE = `
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = ${JSON.stringify(PROJECT_ROOT)};

function tryResolveFile(basePath) {
  for (const candidate of [
    basePath,
    basePath + ".ts",
    basePath + ".tsx",
    basePath + ".js",
    basePath + ".mjs",
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.js"),
  ]) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return pathToFileURL(candidate).href;
      }
    } catch {}
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const target = path.join(ROOT, specifier.slice(2));
    const hit = tryResolveFile(target);
    if (hit) return { url: hit, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file://")) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const target = path.resolve(parentDir, specifier);
    const hit = tryResolveFile(target);
    if (hit) return { url: hit, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

const dataUrl = `data:text/javascript;base64,${Buffer.from(HOOK_CODE, "utf8").toString("base64")}`;
register(dataUrl, pathToFileURL(path.join(PROJECT_ROOT, "scripts", "ts-loader.mjs")));
void fs;
