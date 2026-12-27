"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ALLOWED_CLI = new Set(["code", "cursor"]);
const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost"]);
const ALLOWED_VIEWS = new Set([
  "connect",
  "sync",
  "office",
  "triage",
  "gates",
  "roles",
  "setup",
]);

function isSafeExternalUrl(raw) {
  if (typeof raw !== "string") return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isValidCloudUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:" && ALLOWED_HOSTS.has(u.hostname)) return true;
    return false;
  } catch {
    return false;
  }
}

function isValidBridgeMeta(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (obj.protocol !== "kakuin-bridge/1") return false;
  if (typeof obj.host !== "string" || !ALLOWED_HOSTS.has(obj.host))
    return false;
  const port = Number(obj.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  return true;
}

function isValidToken(tok) {
  return typeof tok === "string" && /^[0-9a-f]{32}$/.test(tok.trim());
}

function isAllowedIdeCli(cli) {
  return typeof cli === "string" && ALLOWED_CLI.has(cli);
}

function isAllowedView(view) {
  return typeof view === "string" && ALLOWED_VIEWS.has(view);
}

function isAllowedApiPath(apiPath) {
  if (typeof apiPath !== "string") return false;
  if (!apiPath.startsWith("/api/")) return false;
  if (
    apiPath.includes("..") ||
    apiPath.includes("://") ||
    apiPath.includes("\\")
  )
    return false;
  return true;
}

function sanitizeWorkspaces(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 512) continue;
    if (trimmed.includes("\0")) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function resolveKakuinBinary({
  isPackaged,
  resourcesPath,
  repoRoot,
  platform,
}) {
  const ext = platform === "win32" ? ".exe" : "";
  const candidates = [];
  if (isPackaged && resourcesPath) {
    candidates.push(path.join(resourcesPath, "bin", `kakuin${ext}`));
  }
  if (repoRoot) {
    candidates.push(
      path.join(repoRoot, "desktop", "resources", "bin", `kakuin${ext}`)
    );
    candidates.push(path.join(repoRoot, "target", "release", `kakuin${ext}`));
    candidates.push(path.join(repoRoot, "target", "debug", `kakuin${ext}`));
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // ignore probe errors
    }
  }
  return `kakuin${ext}`;
}

function resolveVsixPath({ isPackaged, resourcesPath, repoRoot }) {
  const candidates = [];
  if (isPackaged && resourcesPath) {
    candidates.push(path.join(resourcesPath, "ext", "kakuin-ide-bridge.vsix"));
  }
  if (repoRoot) {
    candidates.push(
      path.join(
        repoRoot,
        "desktop",
        "resources",
        "ext",
        "kakuin-ide-bridge.vsix"
      )
    );
    candidates.push(
      path.join(repoRoot, "extensions", "vscode", "kakuin-ide-bridge.vsix")
    );
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // ignore probe errors
    }
  }
  return null;
}

module.exports = {
  isSafeExternalUrl,
  isValidCloudUrl,
  isValidBridgeMeta,
  isValidToken,
  isAllowedIdeCli,
  isAllowedView,
  isAllowedApiPath,
  sanitizeWorkspaces,
  resolveKakuinBinary,
  resolveVsixPath,
};
