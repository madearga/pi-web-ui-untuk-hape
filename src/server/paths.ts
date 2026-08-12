/**
 * Workspace root validation.
 *
 * WORKSPACE_ROOTS (platform path-delimited, ":" on POSIX) restricts which
 * directories may be opened as workspaces. Defaults to the home directory.
 * All paths are canonicalized with realpath and checked with filesystem-aware
 * descendant logic (not string prefix), so symlink escapes are blocked.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function parseWorkspaceRoots(env = process.env): string[] {
  const raw = env.WORKSPACE_ROOTS;
  if (!raw) return [os.homedir()];
  return raw
    .split(path.delimiter)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Canonicalize a root; returns null if it does not exist or is not a dir. */
export function canonicalRoot(p: string): string | null {
  try {
    const real = fs.realpathSync(p);
    if (!fs.statSync(real).isDirectory()) return null;
    return real;
  } catch {
    return null;
  }
}

export function resolveWorkspaceRoots(env = process.env): string[] {
  const out: string[] = [];
  for (const p of parseWorkspaceRoots(env)) {
    const real = canonicalRoot(p);
    if (real && !out.includes(real)) out.push(real);
  }
  return out;
}

/** True when `candidate` (realpath) is inside `root` (realpath), filesystem-aware. */
export function isDescendant(candidate: string, root: string): boolean {
  if (candidate === root) return true;
  const rel = path.relative(root, candidate);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Validate + canonicalize a workspace path. Throws with a clear message when
 * the path is outside every configured root, does not exist, or is not a dir.
 */
export function resolveWorkspacePath(input: string, roots: string[]): string {
  const abs = path.resolve(input);
  let real: string;
  try {
    real = fs.realpathSync(abs);
  } catch {
    throw new Error(`Path does not exist: ${input}`);
  }
  if (!fs.statSync(real).isDirectory()) {
    throw new Error(`Not a directory: ${input}`);
  }
  const realRoots = roots.map(canonicalRoot).filter((r): r is string => r !== null);
  if (realRoots.length === 0) {
    throw new Error("No workspace roots configured");
  }
  if (!realRoots.some((root) => isDescendant(real, root))) {
    throw new Error(`Path is outside allowed workspace roots: ${input}`);
  }
  return real;
}
