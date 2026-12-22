# Git Graph

Shows the commit graph of the current workspace in a Paseo panel, similar to `git log --graph`.

## How it works

The plugin runs `git log` in the workspace directory on the daemon host and draws the branch lanes, merges, and refs in the app. It refreshes every 10 seconds and when the window regains focus.

## Features

- Workspace panel (also available in the Explorer) and a Command Center item, "Git グラフを開く"
- Lane-colored commit graph with branch, remote, tag, and HEAD labels
- Choose which branches the graph shows: all branches, HEAD only, the current branch and its upstream, or any set of local and remote branches. The choice is saved per project on the daemon host and shared by its worktrees. Deleted branches are dropped with a notice; if none remain, HEAD is shown.
- Right-click (web and desktop) or long-press (mobile) a commit for a menu: create a tag (lightweight, or annotated when a message is given, optionally pushing it), copy the commit hash, and push or delete the tags on that commit. Deleting can also remove the tag from a remote.
- The same menu also creates a branch at a commit (optionally checking it out), checks out or deletes the branches on that commit (remote branches get a tracking branch; no force options are used, so a conflict with uncommitted changes fails), and cherry-picks a commit onto the current branch (only on a clean worktree; a conflict is aborted automatically).
- Manage remotes from the toolbar: list them with their URLs (credentials masked), add one (optionally fetching it), fetch, change the URL, rename, or remove.
- Search the loaded commits by subject, author, email, hash prefix, or ref name from the toolbar, with a match counter and previous / next buttons. Commits that are not loaded yet are not searched.
- Tap a commit to see its full hash, author, date, parents, and refs
- Loads 300 commits first, with "load more" up to 5000

## Requirements

- Git on the daemon host
- Paseo 0.19.2 or later

## Data and permissions

The plugin reads history with `git log`, `git for-each-ref`, `git rev-parse`, `git symbolic-ref`, and `git remote`. Only branch names that `git for-each-ref` reports are passed to `git log`. Tag actions run `git tag`, `git tag -d`, `git push`, `git check-ref-format`, and `git show-ref`; branch actions run `git branch`, `git switch`, and `git for-each-ref`; cherry-pick runs `git cherry-pick` (and `--abort` on failure), `git status`, and `git rev-list`; remote actions run `git remote add`, `remove`, `rename`, `set-url`, `get-url`, and `git fetch`. These change the repository (and a remote, when you choose to push or delete a tag there). Removing a remote also drops its remote-tracking branches and the upstream settings that point at it; the remote repository itself is not touched. Branch names and commits sent from the app are validated, and checkout and delete targets must match what `git for-each-ref` reports. New remote names and URLs are validated too: names and URLs starting with `-` and `<transport>::<address>` URLs such as `ext::` are rejected. Pushes and fetches use the git credentials of the machine running the Paseo daemon and fail instead of prompting. Credentials in URLs are masked in the remote list and in error messages. The plugin sends no other data outside Paseo.
