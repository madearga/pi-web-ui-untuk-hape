import { describe, expect, it } from "vitest";
import { canonicalRoot, isDescendant, resolveWorkspacePath, resolveWorkspaceRoots } from "../src/server/paths";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

describe("workspace paths", () => {
  it("isDescendant is filesystem-aware", () => {
    expect(isDescendant("/a/b/c", "/a/b")).toBe(true);
    expect(isDescendant("/a/b", "/a/b")).toBe(true);
    expect(isDescendant("/a/bc", "/a/b")).toBe(false); // not a prefix match
    expect(isDescendant("/a", "/a/b")).toBe(false);
  });

  it("resolveWorkspacePath canonicalizes and enforces roots", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "piwebui-"));
    const roots = [tmp];
    const inside = path.join(tmp, "sub");
    fs.mkdirSync(inside);
    expect(resolveWorkspacePath(inside, roots)).toBe(fs.realpathSync(inside));
    expect(() => resolveWorkspacePath("/etc", roots)).toThrow(/outside allowed workspace roots/);
    expect(() => resolveWorkspacePath(path.join(tmp, "missing"), roots)).toThrow(/does not exist/);
  });

  it("resolveWorkspaceRoots defaults to home and canonicalizes", () => {
    const roots = resolveWorkspaceRoots({ WORKSPACE_ROOTS: "" } as NodeJS.ProcessEnv);
    expect(roots).toContain(fs.realpathSync(os.homedir()));
  });

  it("canonicalRoot returns null for missing dirs", () => {
    expect(canonicalRoot("/definitely/not/here")).toBeNull();
  });
});
