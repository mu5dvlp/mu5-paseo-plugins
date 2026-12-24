Permission Preview adds a read-only command breakdown above Paseo's built-in permission card whenever an agent asks to run a shell command.

The built-in card shows the command as one long line, such as `cat aaa && echo "b" ; ls -la | grep x`. This plugin splits it into one row per command.

## What it shows

- A header with an estimated verdict and the number of commands: 「危険な操作あり」 (destructive), 「書き換え・実行あり」 (changes or runs something), 「不明なコマンドあり」 (unknown), or 「読み取りのみ」 (read-only). A bar on the left edge repeats the verdict color.
- Chips that list the command names in execution order. Identical ones are merged with an `×N` count; if more than 12 remain, the rest are folded into `+N`, but destructive and changing commands are always listed. Destructive ones are tinted and start with `!`, unknown ones end with `?`, and commands found inside a substitution or a `-c` string have a dashed border.
- One row per command. Only `&&`, `||`, `|` and `|&` are drawn in front of a row; `;` and newlines are implied by the row break, and `&` is shown at the end of the row it applies to, labeled 「バックグラウンド」. Wrapped arguments are aligned under the arguments.
- A short reason label, when one is known, right after the row (below it on narrow screens).
- When the verdict is “unknown”, unknown command names in the rows also end with `?`.
- Runners such as `uv run`, `npx` and `pnpm exec` take the color of the command they run: `uv run mypy` is read-only, `uv run pytest` is changing. A plain `curl` GET is read-only; saving or sending data is changing; `-X DELETE`, `terraform apply` and `aws s3 rm` are destructive. The commands inside `lftp -e` are read as FTP commands, and database clients are judged by the query on the command line.
- Commands inside `$( ... )`, backticks, `<( ... )`, `bash -c '...'` and `eval '...'` are colored in place. Function bodies, `{ ... }` groups and `( ... )` subshells are shown as indented rows.
- Nothing is hidden from the command, with one exception: a heredoc body longer than 12 lines shows the first 10 lines and the last line, and counts the omitted lines. Lines that run a command are never omitted, and a body fed to a shell is shown in full. A script fed to another interpreter such as `python3` or `node` is not analyzed; beyond 40 lines it shows the first 38 and the last.
- The working directory is shown only when it differs from the agent's.
- The card appears only when it helps: two or more commands, a command longer than 80 characters, or a command estimated as caution or danger.

## Risk colors

Color is used only for risk.

- Red: likely destructive or privileged, such as `rm`, `sudo`, `git push --force`, `git reset --hard`, `docker rm`, `curl ... | sh`.
- Yellow: changes or runs something, such as `mv`, `mkdir`, `git commit`, `npm install`, `sed -i`, or a redirect to a file. Running a script (`node x.js`, `./run.sh`, `npm test`, `make`) is yellow because its contents are not read.
- Green: read-only commands such as `cat`, `ls`, `grep`, `git status`.
- No color, with a `?`: unknown command or subcommand. Unknown is never shown as safe.

`rm` is red unless every target is a literal path under a temporary directory (`/tmp/`, `/private/tmp/`, `/var/folders/`, `$TMPDIR/`); then it is yellow.

Commands run by another command (`find -exec`, `xargs`, `ssh`, `docker exec`, `sudo`, `timeout`) and scripts passed as text (`bash -c`, `bash <<<`, `bash <<EOF`, `cat <<EOF | sh`) are colored too. Setting a variable that can change what runs, such as `PATH` or `NODE_OPTIONS`, is yellow.

The full list is in the tables at the top of `client/shell.ts`. The verdict is a heuristic estimate. Always check the original command in the built-in card below, which still has the approve and deny buttons.

## Limits

- Copying a row may put the command name and its arguments on separate lines. Copy from the built-in card instead.
- A heredoc that is written to a file and then run is treated as file content and can be shortened.
- Paseo plugins cannot replace or restyle the built-in permission card, so this is an extra card above it.
- Only shell commands are shown. Other permission requests are left to the built-in card.
- Requires Paseo 0.22.2 or later, because it uses the chat footer slot.
- Everything runs in the app. The plugin sends nothing anywhere and has no settings.
