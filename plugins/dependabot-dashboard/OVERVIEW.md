Dependabot Dashboard collects the open Dependabot alerts from every GitHub repository you can access, including personal, collaborator, and organization repositories, into one Paseo screen.

A Dependabot row at the top of the sidebar shows the number of open alerts and opens the dashboard. Alerts are grouped by repository, with the most severe first. You can filter by severity, owner, available fix, open Dependabot pull request, and runtime dependencies, or search by package, repository, summary, GHSA or CVE ID, and manifest path. Pressing an alert opens it on GitHub. The interface is in Japanese.

## Setup

GitHub CLI (gh) must be installed on the daemon machine and logged in with `gh auth login`. If the daemon cannot find gh on its PATH, it tries common install locations, or you can set the path in the plugin settings.

## Which repositories are included

The dashboard uses the active gh account on github.com. When you switch accounts with `gh auth switch`, the previous account's results are discarded and the dashboard loads again.

GitHub returns alerts only to people with write access or a security role. Repositories you can only read are listed separately as not checkable, because an empty result there does not mean there are no alerts. Repositories with Dependabot alerts turned off are listed too.

## Settings

- gh path: the gh executable. Empty means auto-detect.
- Refresh interval: minutes between automatic refreshes while a Paseo app is connected. The default is 30, and 0 turns it off.
- Include archived repositories: off by default.
- Sidebar count: the lowest severity to count, or no count.

## Data and limits

The plugin runs read-only GraphQL queries through `gh api graphql` and keeps the results in memory on the daemon. It does not read gh tokens, dismiss alerts, or change repositories. One refresh uses about one request per 100 repositories plus one per 100 alerts in each affected repository. GitHub Enterprise Server is not supported.
