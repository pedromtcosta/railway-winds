import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const helper = resolve(import.meta.dir, "../scripts/commit-from-message.sh");

for (const retry of [false, true]) {
  test(`finishing a ${retry ? "previously committed" : "staged"} PR preserves subsequent edits`, () => {
    const dir = mkdtempSync(join(tmpdir(), "railway-pr-test-"));
    const run = (program: string, ...args: string[]) => execFileSync(program, args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    }).trim();
    const git = (...args: string[]) => run("git", ...args);
    const branch = "local-pr/example";
    try {
      git("init", "-q", "-b", "main");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      writeFileSync(join(dir, ".gitignore"), ".commit-messages/\n");
      git("add", ".gitignore");
      git("commit", "-qm", "Initial commit");
      git("switch", "-qc", branch);

      mkdirSync(join(dir, ".commit-messages", "local-pr"), { recursive: true });
      writeFileSync(join(dir, ".commit-messages", branch), "Add file\n");
      writeFileSync(join(dir, "file"), "staged version\n");
      git("add", "file");
      if (retry) git("commit", "-qm", "Add file");
      writeFileSync(join(dir, "file"), "work in progress\n");
      writeFileSync(join(dir, "notes"), "untracked\n");
      run("sh", helper);

      expect(git("branch", "--show-current")).toBe("main");
      expect(git("branch", "--list", branch)).toBe("");
      expect(git("rev-list", "--count", "HEAD")).toBe("2");
      expect(git("show", "HEAD:file")).toBe("staged version");
      expect(readFileSync(join(dir, "file"), "utf8")).toBe("work in progress\n");
      expect(readFileSync(join(dir, "notes"), "utf8")).toBe("untracked\n");
      expect(git("diff", "--cached", "--name-only")).toBe("");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
