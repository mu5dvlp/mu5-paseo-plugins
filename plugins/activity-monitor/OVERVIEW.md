Activity Monitor answers one question: is it safe to quit Paseo right now?

A "稼働状況" (Activity) row at the top of the sidebar opens a screen, and a Command Center item opens it too. The row shows how many things would stop if you quit. The screen starts with a verdict banner: either "safe to close" or the number of things that would stop, with a short breakdown. Below it:

- Running agents, including helper (background) agents and agents that left shells or monitors running, grouped by project and workspace, with provider, model, and how long they have been running. Tap one to open it.
- Agents waiting for you, such as a pending permission request. These stop too.
- Running workspace scripts and services, and workspace setup.
- Schedules due in the next few hours, which will not fire while Paseo is closed.
- The number of open terminals, for information only.

The screen refreshes every few seconds. Idle agents are not counted. The interface is in Japanese.

## Limits

Claude Code's own in-process Task subagents are not Paseo agents and are not visible to plugins, so they are not listed separately. Whether a terminal is busy cannot be told, so terminals never count toward the verdict. The schedule list is read from the `paseo` command line on the daemon machine and is shown for reference only.
