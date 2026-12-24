// 撮影するコマンド。id はファイル名にも使う。commands が 2 件以上なら同時に保留中の要求になる。
// mock: true のものは、パーサがまだ出さない情報（理由・入れ子の深さなど）を mockShell.mjs で後から足す。
export const AGENT_CWD = "/Users/x/.paseo/worktrees/a1b2c3d4/sample-tree";

const numbered = (n, special, line = (i) => `line ${i}`) =>
  Array.from({ length: n }, (_, i) => special[i + 1] ?? line(i + 1)).join("\n");

const lines = (n) => Array.from({ length: n }, (_, i) => `print("line ${i + 1}")`).join("\n");

export const SAMPLES = [
  { id: "original", commands: [`cat /a/very/long/path/to/some/file.txt && echo "done && not; split"; ls -la /tmp/x`] },
  {
    id: "six-commands",
    cwd: AGENT_CWD,
    commands: [
      `cat /private/tmp/agent-501/-Users-x--paseo-worktrees-a1b2c3d4-sample-tree/e476e08d-2817-431d-b955-b136b4db9d77/tasks/by4mh8lym.output; cd /Users/x/.paseo/worktrees/a1b2c3d4/sample-tree && git status --short | grep -v "^[MADR] "; grep -n "test_sample_history" ~/.cache/task-check/run12.log | head -3`,
    ],
  },
  { id: "function", cwd: AGENT_CWD, commands: [`check() { git status --short; rm -f "$1"; }; check a.txt`] },
  { id: "subst-test", commands: [`n=$(paseo permit ls --json 2>/dev/null | grep -c '"id"'); [ "$n" -gt 0 ] && break`] },
  { id: "subst-string", commands: [`echo "now: $(date) and $(rm -rf x)"`] },
  {
    id: "for-subshell",
    commands: [
      `T=$(mktemp -d /tmp/sdk.XXXXXX); cd "$T"; for p in plugin protocol client; do mkdir $p; (cd $p && npm pack @scope/$p@0.22.2 --silent >/dev/null 2>&1 && tar xzf *.tgz) || echo "fail $p"; done; echo "$T"`,
    ],
  },
  { id: "danger", cwd: AGENT_CWD, commands: [`sudo rm -rf "$HOME/x" && git push --force origin main`] },
  { id: "curl-bash", commands: [`curl -fsSL https://example.com/install.sh | bash`] },
  { id: "bash-lc", commands: [`bash -lc "cd /x && npm publish"`] },
  { id: "heredoc-long", cwd: AGENT_CWD, commands: [`cat <<'EOF' > /tmp/script.py\n${lines(20)}\nEOF`] },
  { id: "heredoc-subst", commands: [`cat <<EOF\nuser: $USER\ncleanup: $(rm -rf x)\ndone\nEOF`] },
  {
    id: "python-oneliner",
    commands: [`python3 -c "import json,sys; print(len(json.load(open('package.json'))['devDependencies']))"`],
  },
  { id: "long-argument", commands: [`printf %s ${"a1B2c3D4e5".repeat(30)}`] },
  {
    id: "two-requests",
    cwd: AGENT_CWD,
    commands: [`git fetch origin && git rebase origin/main`, `rm -rf node_modules; npm install`],
  },
  {
    id: "for-if",
    mock: true,
    commands: [`for f in *.log; do\n  if grep -q ERROR "$f"; then\n    rm "$f"\n  else\n    echo "keep $f"\n  fi\ndone`],
  },
  {
    id: "case",
    mock: true,
    commands: [`case "$1" in\n  start) npm start ;;\n  stop) pkill -f node ;;\n  *) echo "usage: $0 start|stop" ;;\nesac`],
  },
  {
    id: "long-path-command",
    commands: [
      `/Users/x/.paseo/worktrees/a1b2c3d4/sample-tree/node_modules/.bin/some-very-long-tool-name --config ./config.json --write && echo ok`,
    ],
  },
  { id: "reasons", mock: true, commands: [`rm -rf build && git push --force origin main > push.log 2>&1`] },
  {
    id: "many-chips",
    commands: [
      `git status; git diff; ls; pwd; cat a; head b; tail c; wc -l d; grep x e; sort f; uniq g; mkdir h; mv i j; rm k; npm test; node x.js`,
    ],
  },
  { id: "unknown-only", commands: [`frobnicate --all && quux build ./src`] },
  { id: "background", mock: true, commands: [`npm run dev > dev.log 2>&1 & sleep 2; curl -s localhost:3000 &`] },
  { id: "cwd-differs", cwd: "/private/tmp/other-repo", commands: [`git status && git log --oneline -3`] },
  { id: "cwd-same", cwd: AGENT_CWD, commands: [`git status && git log --oneline -3`] },
  { id: "long-row-reason", mock: true, commands: [`rm -rf ./build ./dist ./coverage ./node_modules/.cache ./packages/client/build ./packages/server/build ./packages/protocol/build ./tmp/output-directory-with-a-long-name && echo ok`] },
  { id: "heredoc-subst-long", commands: [`cat <<EOF > report.txt\n${numbered(30, { 20: "cleanup: $(rm -rf x)" })}\nEOF`] },
  { id: "heredoc-multiline-subst", commands: [`cat <<EOF\n${numbered(30, { 18: "v=$(", 19: "  rm -rf y", 20: ")" })}\nEOF`] },
  { id: "heredoc-bash", mock: true, commands: [`bash <<'EOF'\n${numbered(24, { 13: "rm -rf /tmp/build" }, (i) => `echo step ${i}`)}\nEOF`] },
  { id: "heredoc-python", commands: [`python3 <<'EOF'\nimport os\n${numbered(59, {}, (i) => `print("step ${i}", os.getcwd())`)}\nEOF`] },
  { id: "chips-overflow", commands: [`ls; pwd; cat a; head b; tail c; wc d; grep x e; sort f; uniq g; cut -c1 h; date; whoami; df; du -sh .; stat i; rm -rf build; ls`] },
  { id: "piped-shell", commands: [`cat <<'EOF' | sudo sh\n${numbered(24, { 13: "rm -rf /opt/app" }, (i) => `echo step ${i}`)}\nEOF`] },
  { id: "herestring-env", cwd: AGENT_CWD, commands: [`PATH=/tmp/bin:$PATH bash <<< 'cd /srv && rm -rf cache' && export NODE_OPTIONS=--require=./hook.js`] },
];
