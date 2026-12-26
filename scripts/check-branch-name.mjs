#!/usr/bin/env node
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

const args = process.argv.slice(2);
const modeArg = args.find((a) => a.startsWith("--mode="));
const branchArg = args.find((a) => a.startsWith("--branch="));
const mode = modeArg ? modeArg.slice("--mode=".length) : "commit";

function getCurrentBranch() {
  if (branchArg) return branchArg.slice("--branch=".length).trim();
  return execSync("git rev-parse --abbrev-ref HEAD", {
    encoding: "utf8",
  }).trim();
}

function isMergeInProgress() {
  if (branchArg) return false;
  try {
    const mergeHeadPath = execSync("git rev-parse --git-path MERGE_HEAD", {
      encoding: "utf8",
    }).trim();
    return existsSync(mergeHeadPath);
  } catch {
    return false;
  }
}

const branch = getCurrentBranch();

if (!branch || branch === "HEAD") {
  process.exit(0);
}

if (branch === "main" || branch === "master") {
  if (mode === "push") {
    process.exit(0);
  }
  if (isMergeInProgress() || process.env.HUSKY_ALLOW_MAIN === "1") {
    process.exit(0);
  }
  console.error(
    `\n[branch-check] Direct commits to '${branch}' are blocked.\n` +
      `Hãy tạo nhánh theo chuẩn convention trước khi commit:\n` +
      `  feat/<scope>-<desc> | fix/<scope>-<desc> | refactor/<scope>-<desc>\n` +
      `  docs/<scope>-<desc> | test/<scope>-<desc> | chore/<scope>-<desc>\n` +
      `  (Ví dụ: feat/cli-new-flag, chore/husky-git-hooks)\n`
  );
  process.exit(1);
}

const STANDARD_RE =
  /^(feat|fix|refactor|docs|test|chore|ci|build|perf|style)\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RELEASE_RE = /^release\/v\d+\.\d+\.\d+(?:[-.][a-z0-9]+)*$/;

if (branch.length > 40) {
  console.error(
    `\n[branch-check] Tên nhánh '${branch}' dài ${branch.length} ký tự (tối đa 40 ký tự).\n`
  );
  process.exit(1);
}

if (!STANDARD_RE.test(branch) && !RELEASE_RE.test(branch)) {
  console.error(
    `\n[branch-check] Tên nhánh '${branch}' không đúng chuẩn convention.\n` +
      `Định dạng hợp lệ (chữ thường, kebab-case, tối đa 40 ký tự):\n` +
      `  <type>/<scope>-<short-description>\n` +
      `  (type: feat, fix, refactor, docs, test, chore, ci, build, perf, style)\n` +
      `  hoặc: release/v<major>.<minor>.<patch>\n` +
      `Ví dụ:\n` +
      `  feat/cli-add-export, fix/init-crlf-check, docs/setup-guide, release/v0.2.0\n`
  );
  process.exit(1);
}
