import { spawnSync } from "node:child_process";

// Source archives have no Git worktree. Keep installation a no-op there.
const worktree = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
  stdio: "ignore",
});

if (worktree.status === 0) {
  spawnSync("git", ["config", "core.hooksPath", ".githooks"], {
    stdio: "inherit",
  });
}
