GH Auth Selector switches the active GitHub CLI (gh) account from the Paseo sidebar. It is a port of the VS Code extension mu5dvlp/gh-auth-selector.

The sidebar footer shows the active gh account. Pressing it opens a list of every account gh knows about, grouped by host, and choosing one runs `gh auth switch --hostname <host> --user <user>` on the daemon machine. The same list is available as a screen from the Command Center ("GitHub: gh のアカウントを切り替え").

## Setup

GitHub CLI must be installed on the daemon machine and logged in with `gh auth login`. Switching is most useful with two or more accounts. If the daemon cannot find gh on its PATH, it tries common install locations, or you can set the path in the plugin settings.

## What it changes

This switches the gh CLI account only. When `gh auth setup-git` has been run, git uses gh as its credential helper for github.com, so switching also changes which account git push and pull use, including for agents running on that daemon.

## Settings

- gh path: the gh executable. Empty means auto-detect.
- Target host: limit the list to one host, such as github.com. Empty means all hosts.
- Show host name: show `login@host` in the sidebar.
- Refresh interval: how often to re-read the auth state, so switches made in a terminal show up. 0 disables it. The state is also re-read when the app regains focus.

## Data and limits

The plugin runs `gh auth status --json hosts` and `gh auth switch` locally. It never requests or displays tokens, and error messages are redacted before they are logged. It sends nothing over the network itself. Logging in with a new account is interactive, so the plugin copies `gh auth login` to the clipboard for you to run in a terminal.
