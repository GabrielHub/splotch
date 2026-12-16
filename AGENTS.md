# Splotch workflow

1. Before starting work in a Git worktree, fetch the latest `origin/main`. Start new branches from that commit. For an existing task branch, integrate the latest main before editing. Preserve local changes and resolve any conflicts before proceeding.
2. When the work is complete, run the relevant checks in [CONTRIBUTING.md](CONTRIBUTING.md), commit the task changes, push the branch, and automatically open a draft pull request against `main`. If the branch already has a pull request, update it instead.
3. Share the pull request link and check results, then ask the user if it is ready to merge. Wait for explicit approval and passing required checks before merging.
