Permission Preview adds a read-only command breakdown above Paseo's built-in permission card whenever an agent asks to run a shell command.

The built-in card shows the command as one long line, such as `cat aaa && echo "b" ; ls -la | grep x`. This plugin splits it into one row per command. A gutter on the left shows the separator before each row (`&&`, `||`, `;`, `|`), and the command name in each row is bold and colored by a rough risk estimate. A row of chips at the top lists the command names in execution order.

## What it shows

- Quoted strings, redirects, environment assignments, comments and heredoc bodies each get their own style. Nothing is hidden from the command, except that only the first 12 lines of a heredoc body are shown, and the card says so.
- Commands inside `$( ... )`, backticks, `<( ... )`, `bash -c '...'` and `eval '...'` are marked in place with their own risk color, and they raise the row's risk. Function bodies, `{ ... }` groups and `( ... )` subshells are shown as indented rows. Chips for commands found inside a substitution have a dashed border.
- The card appears only when it helps: two or more commands, a command longer than 80 characters, or a command estimated as caution or danger.

## Risk colors

- Red: likely destructive, such as `rm`, `sudo`, `git push --force`, `curl ... | sh`.
- Yellow: changes something, such as `mv`, `git commit`, `npm install`, or a redirect to a file.
- Green: read-only commands such as `cat`, `ls`, `git status`.
- No color: unknown. Unknown is never shown as safe.

The colors are a heuristic hint. Always check the original command in the built-in card below, which still has the approve and deny buttons.

## Limits

- Paseo plugins cannot replace or restyle the built-in permission card, so this is an extra card above it.
- Only shell commands are shown. Other permission requests are left to the built-in card.
- Requires Paseo 0.22.2 or later, because it uses the chat footer slot.
- Everything runs in the app. The plugin sends nothing anywhere and has no settings.
