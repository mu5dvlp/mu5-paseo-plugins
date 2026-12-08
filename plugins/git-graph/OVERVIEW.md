# Git Graph

Shows the commit graph of the current workspace in a Paseo panel, similar to `git log --graph`.

## How it works

The plugin runs `git log` in the workspace directory on the daemon host and draws the branch lanes, merges, and refs in the app. It refreshes every 10 seconds and when the window regains focus.

## Features

- Workspace panel (also available in the Explorer) and a Command Center item, "Git グラフを開く"
- Lane-colored commit graph with branch, remote, tag, and HEAD labels
- Toggle between all branches and HEAD only
- Tap a commit to see its full hash, author, date, parents, and refs
- Loads 300 commits first, with "load more" up to 5000

## Requirements

- Git on the daemon host
- Paseo 0.19.2 or later

## Data and permissions

The plugin only reads repository history with `git log`, `git rev-parse`, `git symbolic-ref`, and `git remote`. It does not modify the repository and sends no data outside Paseo.
