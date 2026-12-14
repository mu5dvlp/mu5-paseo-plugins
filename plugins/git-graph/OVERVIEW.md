# Git Graph

Shows the commit graph of the current workspace in a Paseo panel, similar to `git log --graph`.

## How it works

The plugin runs `git log` in the workspace directory on the daemon host and draws the branch lanes, merges, and refs in the app. It refreshes every 10 seconds and when the window regains focus.

## Features

- Workspace panel (also available in the Explorer) and a Command Center item, "Git グラフを開く"
- Lane-colored commit graph with branch, remote, tag, and HEAD labels
- Choose which branches the graph shows: all branches, HEAD only, the current branch and its upstream, or any set of local and remote branches. The choice is saved per project on the daemon host and shared by its worktrees. Deleted branches are dropped with a notice; if none remain, HEAD is shown.
- Right-click (web and desktop) or long-press (mobile) a commit for a menu: create a tag (lightweight, or annotated when a message is given, optionally pushing it), copy the commit hash, and push or delete the tags on that commit. Deleting can also remove the tag from a remote.
- Tap a commit to see its full hash, author, date, parents, and refs
- Loads 300 commits first, with "load more" up to 5000

## Requirements

- Git on the daemon host
- Paseo 0.19.2 or later

## Data and permissions

The plugin reads history with `git log`, `git for-each-ref`, `git rev-parse`, `git symbolic-ref`, and `git remote`. Only branch names that `git for-each-ref` reports are passed to `git log`. Tag actions run `git tag`, `git tag -d`, `git push`, `git check-ref-format`, and `git show-ref`, and change the repository (and a remote, when you choose to push or delete there). Pushes use the git credentials of the machine running the Paseo daemon and fail instead of prompting. Credentials in URLs are masked in error messages. The plugin sends no other data outside Paseo.
