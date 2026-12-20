# mu5 Sidebar

A sidebar view that makes the workspace list easier to scan. Each project is separated from the next by a divider line, and the workspaces inside a project are indented under its heading.

## How it works

The plugin adds a sidebar view named "mu5 Sidebar". Select it in Settings > Sidebar > Sidebar view. Installing the plugin does not change the current view.

## Capabilities

- Divider line between projects.
- Workspaces indented under their project heading.
- Pinned workspaces listed at the top.
- Project icon (the custom icon set in Paseo, the icon Paseo picks automatically from the repository, or the first letter of the project name).
- Workspace status: blue spinner while running, colored dot for needs input, failed, or finished. An idle workspace whose agent still has background shells or monitors running also shows the blue spinner.
- Drag the grip (shown on hover, or always on touch layouts) to reorder projects, and workspaces within a project or the pinned list. The order is stored on this device.
- A … button on each workspace (also right-click, or long press on touch) opens actions: rename, pin or unpin, labels, copy path, copy branch name, and archive (with confirmation), and "PR を関連づける" (link a pull request by number or URL). Mark as read or unread, open folder, and multi-select are not available to plugins.
- A settings button on each project heading opens its project settings.
- Project names, workspace names, branch names and pull request titles are each cut to one line with an ellipsis by default; choose "折り返す" (wrap) for any of them in the plugin settings to wrap it instead. Stored on this device.
- The text size of the sidebar can be set in pixels in the plugin settings: enter the workspace-name size (9-24 px, default 12) and all other sidebar text scales proportionally. Menus, dialogs and the settings screen are not scaled. Stored on this device.
- A "対応中" (follow-up) section above the workspace list shows sessions that need you: waiting for permission, running, unread results or errors, unsent drafts, or awaiting your reply. "完了" (done) removes a finished session until its next turn. Click the section heading to collapse or expand it; the state is stored on this device.
- Click a project heading to collapse or expand it. The collapsed state is stored on this device.
- The + button on a project heading creates a workspace in the project directory and opens it with an idle chat agent (settings copied from your most recent agent) and a terminal tab. Right-click or long press opens the regular New workspace screen, which is also used when there is no recent agent to copy from. Without a first prompt Paseo does not auto-name the workspace, so this view shows the title of its first chat as the name while no name is set (display only; Paseo's own name is unchanged, and renaming from the … menu overrides it).
- The eye button on a project heading (off by default; enable "Show project hide button" in the plugin settings; shown on hover, or always on touch layouts) hides the project from this view. Hidden projects are listed in a collapsed "Hidden projects" section at the bottom, where each can be shown again. Hiding does not remove the project from Paseo; the hidden list is stored on this device. Pinned workspaces of a hidden project stay in the pinned list.
- The red trash button on a project heading (shown on hover in the place of the collapsed workspace count, or always on touch layouts; also on each row of the hidden list) removes the project and its workspaces from Paseo after a confirmation. Files on disk are not changed. The plugin SDK has no API for this, so the server part runs the paseo CLI bundled with the app (`project ls` / `project delete`) on the daemon machine; it can only remove projects that belong to the host handling the request.
- Each workspace row shows the GitHub pull request for its branch (`#number title`), colored by state: open (green), draft (gray), merged (purple), closed (red). Clicking it opens the workspace like the rest of the row (it does not open the pull request). Toggle it with "ワークスペースに関連する PR を表示" in the plugin settings (on by default). Only the 100 most recently listed pull requests per project are searched, so old branches may not match, and pull requests from forks are ignored. Use "PR を関連づける" in the workspace menu to link extra pull requests by number (`123`, `#123`) or GitHub URL; they are looked up in the project's repository, shown below the branch's pull request, and removed with "#N の関連づけを解除". Below the input, the three most recently updated pull requests not linked yet are suggested (narrowed by a typed number prefix or title text); click one to link it. Links are stored in the workspace metadata (`mu5-sidebar.pullRequests`). Names are never guessed from the workspace name.

To find pull requests, the server part runs the GitHub CLI (`gh pr list`, and `gh pr view <number>` for linked ones) on the daemon machine in the project directory, so it talks to GitHub with whatever account `gh` is logged in as; `gh` must be installed and logged in, and only GitHub is supported. Results are fetched once per project and refreshed every two minutes.

The server part reads the custom project icon that Paseo stores in its home directory (`projects/icons`), and for projects without one it looks for an icon file in the repository (for example `favicon.*`, `icon.png`, `logo.svg` in `public` or `assets`) using the same rules as the Paseo daemon. Neither is a public Paseo API; if they change, the view may differ from Paseo or show the first letter instead. No data leaves the daemon machine.
