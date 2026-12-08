# Git Graph

Shows the commit graph of the current workspace in a Paseo panel, similar to `git log --graph`.

## How it works

The plugin runs `git log` in the workspace directory on the daemon host and draws the branch lanes, merges, and refs in the app. It refreshes every 10 seconds and when the window regains focus.

## Features

- Workspace panel (also available in the Explorer) and a Command Center item, "Git グラフを開く"
- Lane-colored commit graph with branch, remote, tag, and HEAD labels
- Choose which branches the graph shows: all branches, HEAD only, the current branch and its upstream, or any set of local and remote branches. The choice is saved per project on the daemon host and shared by its worktrees. Deleted branches are dropped with a notice; if none remain, HEAD is shown.
- Tap a commit to see its full hash, author, date, parents, and refs
- Loads 300 commits first, with "load more" up to 5000

## Requirements

- Git on the daemon host
- Paseo 0.19.2 or later

## Data and permissions

The plugin only reads repository history with `git log`, `git for-each-ref`, `git rev-parse`, `git symbolic-ref`, and `git remote`. Only branch names that `git for-each-ref` reports are passed to `git log`. It does not modify the repository and sends no data outside Paseo.
