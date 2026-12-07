# swallowarbor.com

The public site for Swallow Arbor, served by GitHub Pages from `main`. README.md says how it is laid out and
deployed; the DNS, the Bluesky handle and the deployment notes are in the private homelab repo under
`services/swallowarbor/`.

Several sessions often work on these repos at once, so this checkout stays on `main` and is only ever pulled;
the work happens in a worktree on a branch of its own, started from a fresh `main`:
`git checkout main && git pull --ff-only && git worktree add -b <topic> .worktrees/<topic>` (`.worktrees/` is
gitignored; the EnterWorktree tool also works, after the pull). Commit only the files you changed, never
`git add -A` or `git commit -a`. When the change is done, push the branch and open a pull request
(`gh pr create`); do not merge it yourself.
Every PR is squash-merged into one commit, so keep a PR to one change and write its title and body as the
commit message they become. Pages redeploys about a minute after the merge. Then remove the
worktree.
