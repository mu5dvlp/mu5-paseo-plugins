// client/shell.ts のテスト（開発用スクリプト）。`npm test` で実行する。
// client/ に置くと配布物（files）に入り、バンドル対象になりうる。node:assert を使うので scripts/ に置き、files には含めない。
import assert from "node:assert/strict";
import {
  addRequest,
  addTombstone,
  classifyEvent,
  extractShellPermissions,
  removeRequest,
  replaceList,
  type PendingShellPermission,
} from "../client/pendingStore.ts";
import { parseShellCommand, type ParsedCommand, type Risk } from "../client/shell.ts";

const inputs: string[] = [];
function parse(cmd: string): ParsedCommand {
  inputs.push(cmd);
  return parseShellCommand(cmd);
}
const seps = (p: ParsedCommand) => p.segments.map((s) => s.separator);
const names = (p: ParsedCommand) => p.segments.map((s) => s.commandName);
const risks = (p: ParsedCommand) => p.segments.map((s) => s.risk);
function risk(cmd: string): Risk {
  return parse(cmd).risk;
}
let count = 0;
function test(name: string, fn: () => void) {
  fn();
  count++;
  console.log(`ok - ${name}`);
}

test("example from the brief", () => {
  const p = parse('cat aaa && echo "b && c; d" ; ls -la | grep x');
  assert.deepEqual(seps(p), ["", "&&", ";", "|"]);
  assert.deepEqual(names(p), ["cat", "echo", "ls", "grep"]);
  assert.deepEqual(p.segments.map((s) => s.pipeStage), [0, 0, 0, 1]);
  assert.equal(p.segments[1].tokens[1].kind, "string");
  assert.equal(p.segments[1].tokens[1].text, '"b && c; d"');
  assert.deepEqual(risks(p), ["readonly", "readonly", "readonly", "readonly"]);
  assert.equal(p.risk, "readonly");
});

test("separators inside quotes and escapes are not split", () => {
  assert.equal(parse("echo 'a && b'").segments.length, 1);
  assert.equal(parse('echo "a \\" && b"').segments.length, 1);
  assert.equal(parse("echo a\\;b").segments.length, 1);
  assert.equal(parse("echo $'a\\'b && c'").segments.length, 1);
  assert.equal(parse("echo ${x:-a;b}").segments.length, 1);
  assert.deepEqual(names(parse("(cd a; ls) && pwd")), [null, "cd", "ls", null, "pwd"]);
  assert.deepEqual(names(parse("{ cd a; ls; } && pwd")), [null, "cd", "ls", null, "pwd"]);
});

test("all separators", () => {
  const p = parse("a && b || c ; d | e |& f & g\nh");
  assert.deepEqual(seps(p), ["", "&&", "||", ";", "|", "|&", "&", "\n"]);
});

test("hidden rm in $(...) raises risk and lists nested", () => {
  const p = parse("echo $(rm -rf x)");
  assert.equal(p.segments.length, 1);
  assert.equal(p.segments[0].ownRisk, "readonly");
  assert.equal(p.risk, "danger");
  assert.deepEqual(p.segments[0].nested.map((x) => x.name), ["rm"]);
  assert.equal(risk("echo `rm x`"), "danger");
  assert.equal(risk('echo "$(echo $(rm x))"'), "danger");
  assert.equal(risk("echo $(echo hi)"), "readonly");
  assert.equal(risk("cat <(rm x)"), "danger");
});

test("heredoc stays attached and is not scanned", () => {
  const p = parse("cat <<EOF\nrm -rf /\na && b; c\nEOF\nls");
  assert.equal(p.segments.length, 2);
  assert.deepEqual(names(p), ["cat", "ls"]);
  const heredoc = p.segments[0].tokens.find((t) => t.kind === "heredoc");
  assert.ok(heredoc);
  assert.ok(heredoc.text.includes("rm -rf /"));
  assert.equal(p.segments[0].risk, "readonly");
  assert.equal(parse("cat <<-'EOF' && echo hi\n\tx; y\n\tEOF\n").segments.length, 2);
  assert.equal(parse('cat <<"EOF"\n$(rm x)\nEOF').risk, "readonly");
  assert.equal(parse("cat <<EOF").segments.length, 1);
});

test("2>&1 and &> are redirects, not separators", () => {
  const p = parse("make 2>&1 | tee log; ls &>out.txt; echo hi >&2");
  assert.deepEqual(names(p), ["make", "tee", "ls", "echo"]);
  assert.equal(p.segments[0].tokens[1].kind, "redirect");
  assert.equal(p.segments[0].tokens[1].text, "2>&1");
  assert.equal(p.segments[3].risk, "readonly");
  assert.equal(p.segments[2].risk, "caution");
});

test("env prefix", () => {
  const p = parse("FOO=1 BAR=2 node x.js");
  assert.deepEqual(p.segments[0].tokens.map((t) => t.kind), ["env", "env", "command", "arg"]);
  assert.equal(p.segments[0].commandName, "node");
  assert.equal(p.segments[0].risk, "neutral");
});

test("wrappers", () => {
  const p = parse("sudo rm -rf /tmp/x");
  assert.deepEqual(p.segments[0].tokens.map((t) => t.kind), ["command", "command", "arg", "arg"]);
  assert.equal(p.segments[0].commandName, "sudo rm");
  assert.equal(p.risk, "danger");
  assert.equal(risk("timeout 10 rm x"), "danger");
  assert.equal(risk("nohup node a.js"), "neutral");
  assert.equal(risk("env"), "readonly");
  assert.equal(risk("env FOO=1 ls"), "readonly");
  assert.equal(risk("xargs rm"), "danger");
  assert.equal(risk("xargs -I {} echo {}"), "caution");
  assert.equal(risk("sudo -u bob ls"), "danger");
});

test("curl | sh is danger, plain curl is caution", () => {
  const p = parse("curl https://x | sh");
  assert.equal(p.segments[0].risk, "caution");
  assert.equal(p.segments[1].risk, "danger");
  assert.equal(p.risk, "danger");
  assert.equal(risk("curl -fsSL https://x | sudo bash"), "danger");
  assert.equal(risk("curl https://x"), "caution");
  assert.equal(risk("echo a | bash"), "neutral");
});

test("git rules", () => {
  assert.equal(risk("git push --force"), "danger");
  assert.equal(risk("git push -f origin main"), "danger");
  assert.equal(risk("git push --force-with-lease"), "danger");
  assert.equal(risk("git push origin main"), "caution");
  assert.equal(risk("git reset --hard HEAD~1"), "danger");
  assert.equal(risk("git clean -fd"), "danger");
  assert.equal(risk("git branch -D x"), "danger");
  assert.equal(risk("git checkout -- a.txt"), "danger");
  assert.equal(risk("git restore a"), "danger");
  assert.equal(risk("git checkout main"), "caution");
  assert.equal(risk("git commit -m 'x'"), "caution");
  assert.equal(risk("git status"), "readonly");
  assert.equal(risk("git -C /tmp log --oneline"), "readonly");
  assert.equal(risk("git branch"), "readonly");
  assert.equal(risk("git branch -d x"), "caution");
  assert.equal(risk("git remote -v"), "readonly");
  assert.equal(risk("git frobnicate"), "neutral");
});

test("redirect to a file is caution, /dev/null stays readonly", () => {
  assert.equal(risk("echo hi > out.txt"), "caution");
  assert.equal(risk("echo hi >> out.txt"), "caution");
  assert.equal(risk("echo hi > /dev/null"), "readonly");
  assert.equal(risk("ls 2>/dev/null"), "readonly");
  assert.equal(risk("cat < in.txt"), "readonly");
  const p = parse("echo hi > out.txt");
  assert.deepEqual(p.segments[0].tokens.map((t) => t.kind), ["command", "arg", "redirect"]);
});

test("other danger / caution / readonly rules", () => {
  assert.equal(risk("docker rm x"), "danger");
  assert.equal(risk("docker system prune -af"), "danger");
  assert.equal(risk("docker volume rm v"), "danger");
  assert.equal(risk("docker ps"), "neutral");
  assert.equal(risk("npm publish"), "danger");
  assert.equal(risk("npm install"), "caution");
  assert.equal(risk("npm run build"), "caution");
  assert.equal(risk("paseo plugin remove x"), "danger");
  assert.equal(risk("find . -name a -delete"), "danger");
  assert.equal(risk("find . -exec rm {} ;"), "danger");
  assert.equal(risk("find . -name a"), "readonly");
  assert.equal(risk("sed -i s/a/b/ f"), "caution");
  assert.equal(risk("bash -c 'ls'"), "caution");
  assert.equal(risk("mkfs.ext4 /dev/sda"), "danger");
  assert.equal(risk("mv a b"), "caution");
  assert.equal(risk("somethingunknown"), "neutral");
  assert.equal(risk("/bin/rm x"), "danger");
});

test("unbalanced quotes and parens do not throw", () => {
  const bad = ['echo "abc && rm x', "echo 'abc", "echo $(rm x", "echo `rm x", "{ a; b", "(a && b", "echo ${x", "cat <<EOF\nabc", "echo \\", "a &&", "&& a", ";;", ">", "2>", "$'x"];
  for (const c of bad) {
    const p = parse(c);
    assert.ok(p.segments.length >= 0);
  }
  assert.equal(parse('echo "abc && rm x').segments.length, 1);
  assert.deepEqual(parse("").segments, []);
  assert.deepEqual(parse("   \n ").segments, []);
});

test("line continuation is not a separator", () => {
  const p = parse("ls \\\n  -la \\\n  /tmp");
  assert.equal(p.segments.length, 1);
  assert.equal(p.segments[0].commandName, "ls");
  assert.equal(parse("ec\\\nho hi").segments.length, 1);
});

test("comments", () => {
  const p = parse("ls # a && b\npwd");
  assert.deepEqual(names(p), ["ls", "pwd"]);
  assert.equal(p.segments[0].tokens[1].kind, "comment");
  assert.equal(parse("echo a#b").segments[0].tokens.length, 2);
});

test("trailing background separator is kept", () => {
  const p = parse("sleep 1 &");
  assert.equal(p.trailingSeparator, "&");
  assert.equal(p.segments.length, 1);
});

test("summary commands", () => {
  const p = parse("cat a && rm b");
  assert.deepEqual(p.commands, [
    { name: "cat", risk: "readonly", nested: false },
    { name: "rm", risk: "danger", nested: false },
  ]);
});

test("shell keywords do not hide the real command", () => {
  const p = parse("if [ -f x ]; then rm x; fi");
  assert.deepEqual(names(p), ["[", "rm", null]);
  assert.deepEqual(p.segments[0].tokens.map((t) => t.kind).slice(0, 2), ["keyword", "command"]);
  assert.deepEqual(p.segments[1].tokens.map((t) => t.kind), ["keyword", "command", "arg"]);
  assert.equal(p.segments[1].risk, "danger");
  assert.equal(p.segments[2].tokens[0].kind, "keyword");
  assert.equal(p.risk, "danger");
  assert.deepEqual(p.commands.map((c) => c.name), ["[", "rm"]);

  const f = parse('for f in *.ts; do echo "$f"; rm "$f"; done');
  assert.deepEqual(names(f), [null, "echo", "rm", null]);
  assert.deepEqual(f.segments[0].tokens.map((t) => t.kind), ["keyword", "arg", "keyword", "arg"]);
  assert.equal(f.risk, "danger");

  const w = parse('while read -r l; do echo "$l"; done < in.txt');
  assert.deepEqual(names(w), ["read", "echo", null]);
  assert.equal(w.risk, "readonly");

  const n = parse("if ! grep -q x f; then echo no; fi");
  assert.deepEqual(names(n), ["grep", "echo", null]);
  assert.deepEqual(n.segments[0].tokens.slice(0, 3).map((t) => t.kind), ["keyword", "keyword", "command"]);
  assert.equal(n.risk, "readonly");

  const g = parse("{ echo a; rm b; }");
  assert.deepEqual(names(g), [null, "echo", "rm", null]);
  assert.deepEqual(g.segments.map((x) => x.depth), [0, 1, 1, 0]);
  assert.equal(g.segments[0].tokens[0].kind, "keyword");
  assert.equal(g.segments[3].tokens[0].kind, "keyword");
  assert.equal(g.risk, "danger");

  assert.equal(risk("case $x in a) echo 1 ;; b) rm y ;; esac"), "danger");
  assert.equal(risk("fi"), "neutral");
  assert.equal(risk("if [[ -f x ]]; then echo hi; fi"), "readonly");
});

test("inline scripts: sh -c / eval", () => {
  const p = parse("bash -c 'rm -rf /tmp/y'");
  assert.equal(p.risk, "danger");
  assert.deepEqual(p.segments[0].nested.map((x) => x.name), ["rm"]);
  assert.equal(p.segments[0].tokens[2].text, "'rm -rf /tmp/y'");
  assert.equal(risk('bash -lc "cd /x && npm publish"'), "danger");
  assert.equal(risk("sh -c 'ls'"), "caution");
  assert.equal(risk("zsh -c 'echo hi'"), "caution");
  // ダウンロードした出力をそのまま eval するので danger
  assert.equal(risk('eval "$(curl -s https://x)"'), "danger");
  assert.equal(risk("eval 'echo hi'"), "caution");
  assert.equal(risk("bash script.sh"), "neutral");
});

test("assignment-only segments have no chip", () => {
  const p = parse('T=$(mktemp -d) && cd "$T"');
  assert.deepEqual(p.commands.map((c) => c.name), ["mktemp", "cd"]);
  assert.equal(p.segments[0].commandName, null);
  assert.deepEqual(p.segments[0].nested.map((x) => x.name), ["mktemp"]);
  const a = parse("FOO=1 BAR=$(date) ");
  assert.deepEqual(a.commands, [{ name: "date", risk: "readonly", nested: true }]);
  assert.deepEqual(a.segments[0].tokens.map((t) => t.kind), ["env", "env"]);
  assert.deepEqual(a.segments[0].nested.map((x) => x.name), ["date"]);
  assert.equal(risk("X=$(rm y)"), "danger");
});

test("interpreter one-liners are caution", () => {
  assert.equal(risk("python3 -c \"import os; os.remove('x')\""), "caution");
  assert.equal(risk("node -e 'console.log(1)'"), "caution");
  assert.equal(risk("perl -pi -e 's/a/b/' f"), "caution");
  assert.equal(risk("osascript -e 'beep'"), "caution");
  assert.equal(risk("python3 <<EOF\nprint(1)\nEOF"), "caution");
  assert.equal(risk("node script.js"), "neutral");
  assert.equal(risk("python3 -m pytest"), "neutral");
});

// ---- 関数・グループ・コマンド置換のインライン表示 ----
const chipNames = (p: ParsedCommand) => p.commands.map((c) => c.name);
const chipRisks = (p: ParsedCommand) => p.commands.map((c) => c.risk);
const chipNested = (p: ParsedCommand) => p.commands.map((c) => c.nested);
const depths = (p: ParsedCommand) => p.segments.map((x) => x.depth);
/** command として印が付いた語（Part の中も含む）を、ソース順に {text, risk} で返す */
function commandWords(p: ParsedCommand): { text: string; risk?: Risk }[] {
  const out: { text: string; risk?: Risk }[] = [];
  for (const seg of p.segments) {
    for (const t of seg.tokens) {
      if (t.parts) {
        for (const part of t.parts) if (part.kind === "command") out.push({ text: part.text, risk: part.risk });
      } else if (t.kind === "command") out.push({ text: t.text, risk: t.risk });
    }
  }
  return out;
}

test("function definitions: header is funcdef, body commands are rows", () => {
  const p = parse('check() { git status --short; rm -f "$1"; }; check a.txt');
  assert.deepEqual(names(p), [null, "git", "rm", null, "check"]);
  assert.deepEqual(depths(p), [0, 1, 1, 0, 0]);
  assert.deepEqual(p.segments[0].tokens.map((t) => t.kind), ["funcdef", "keyword"]);
  assert.deepEqual(chipNames(p), ["git", "rm", "check"]);
  // 呼び出しは本体のリスクの最大値（rm があるので danger）
  assert.deepEqual(chipRisks(p), ["readonly", "danger", "danger"]);
  assert.deepEqual(commandWords(p).map((w) => w.text), ["git", "rm", "check"]);
  assert.equal(p.risk, "danger");

  const f = parse("function build { npm run build && cp a b; }");
  assert.deepEqual(f.segments[0].tokens.map((t) => t.kind), ["keyword", "funcdef", "keyword"]);
  assert.deepEqual(chipNames(f), ["npm", "cp"]);
  assert.deepEqual(parse("function build() { ls; }").segments[0].tokens.map((t) => t.kind), ["keyword", "funcdef", "keyword"]);
  assert.deepEqual(parse("build () { ls; }").segments[0].tokens.map((t) => t.kind), ["funcdef", "funcdef", "keyword"]);
  assert.deepEqual(parse("build ( ) { ls; }").segments[0].tokens.map((t) => t.kind), ["funcdef", "funcdef", "keyword"]);

  const m = parse('show() {\n  cat "$1" | head -5\n}\nshow x');
  assert.deepEqual(chipNames(m), ["cat", "head", "show"]);
  assert.deepEqual(depths(m), [0, 1, 1, 0, 0]);
  assert.deepEqual(chipRisks(m), ["readonly", "readonly", "readonly"]);
});

test("function defined then called, nested functions, subshell bodies", () => {
  assert.deepEqual(chipRisks(parse("rmall() { rm -rf \"$1\"; }; rmall x")), ["danger", "danger"]);
  assert.deepEqual(chipRisks(parse("g() { ls; }; g")), ["readonly", "readonly"]);
  const n = parse("outer() { inner() { rm x; }; inner; }; outer");
  assert.deepEqual(depths(n), [0, 1, 2, 1, 1, 0, 0]);
  assert.deepEqual(chipNames(n), ["rm", "inner", "outer"]);
  assert.deepEqual(chipRisks(n), ["danger", "danger", "danger"]);
  const sub = parse("f() ( cd /tmp; ls )");
  assert.deepEqual(depths(sub), [0, 1, 1, 0]);
  assert.deepEqual(chipNames(sub), ["cd", "ls"]);
  const u = parse("foo() { echo a");
  assert.deepEqual(chipNames(u), ["echo"]);
  assert.doesNotThrow(() => parse("foo() { echo a; ( b"));
});

test("groups and subshells are flattened into indented rows", () => {
  const p = parse("( cd /tmp && rm -rf z ) && echo ok");
  assert.deepEqual(names(p), [null, "cd", "rm", null, "echo"]);
  assert.deepEqual(depths(p), [0, 1, 1, 0, 0]);
  assert.deepEqual(chipNames(p), ["cd", "rm", "echo"]);
  assert.equal(p.risk, "danger");
  const g = parse("{ a; } > out.txt");
  assert.deepEqual(g.segments[g.segments.length - 1].tokens.map((t) => t.kind), ["keyword", "redirect"]);
  const q = parse("( a; b ) | c");
  assert.deepEqual(names(q), [null, "a", "b", null, "c"]);
  assert.equal(q.segments[4].pipeStage, 1);
  assert.deepEqual(depths(parse("{ { a; }; b; }")), [0, 1, 2, 1, 1, 0]);
});

test("command substitutions are marked inline with their own risk", () => {
  const p = parse("n=$(paseo permit ls --json 2>/dev/null | grep -c '\"id\"'); [ \"$n\" -gt 0 ] && break");
  assert.deepEqual(chipNames(p), ["paseo", "grep", "[", "break"]);
  assert.deepEqual(chipNested(p), [true, true, false, false]);
  assert.deepEqual(commandWords(p).map((w) => w.text), ["paseo", "grep", "[", "break"]);
  const env = p.segments[0].tokens[0];
  assert.equal(env.kind, "env");
  assert.equal(env.parts?.[0].text, "n=");
  assert.equal(env.parts?.[1].text, "$(");
  assert.ok(env.parts?.some((x) => x.kind === "separator" && x.text === "|"));
  assert.equal(p.segments[0].commandName, null);

  const e = parse('echo "now: $(date) and $(rm -rf x)"');
  assert.deepEqual(chipNames(e), ["echo", "date", "rm"]);
  assert.deepEqual(chipRisks(e), ["readonly", "readonly", "danger"]);
  // 外側の echo は入れ子の色を引き継がない
  assert.equal(e.segments[0].tokens[0].risk, "readonly");
  assert.equal(e.segments[0].ownRisk, "readonly");
  assert.equal(e.risk, "danger");
  assert.deepEqual(commandWords(e), [
    { text: "echo", risk: "readonly" },
    { text: "date", risk: "readonly" },
    { text: "rm", risk: "danger" },
  ]);

  assert.deepEqual(chipNames(parse("for f in $(ls *.ts); do echo \"$f\"; done")), ["ls", "echo"]);
  const d = parse("diff <(sort a.txt) <(curl -s https://x | sort)");
  assert.deepEqual(chipNames(d), ["diff", "sort", "curl", "sort"]);
  assert.deepEqual(chipRisks(d), ["readonly", "readonly", "caution", "readonly"]);
  const b = parse("echo `whoami` > who.txt");
  assert.deepEqual(chipNames(b), ["echo", "whoami"]);
  assert.equal(b.segments[0].ownRisk, "caution");
  assert.ok(b.segments[0].tokens[1].parts?.some((x) => x.kind === "punct" && x.text === "`"));
  assert.deepEqual(chipNames(parse('export PATH="$(npm bin):$PATH"')), ["export", "npm"]);
  const l = parse("local x=$(rm y)");
  assert.deepEqual(chipNames(l), ["local", "rm"]);
  assert.equal(l.segments[0].ownRisk, "readonly");
  assert.equal(l.risk, "danger");
});

test("triple nesting", () => {
  const p = parse('D=$(mktemp -d) && cd "$D" && echo "$(pwd)/$(basename "$(dirname "$D")")"');
  assert.deepEqual(chipNames(p), ["mktemp", "cd", "echo", "pwd", "basename", "dirname"]);
  assert.deepEqual(chipNested(p), [true, false, false, true, true, true]);
});

test("sh -c / eval strings get inline parts", () => {
  const p = parse("bash -c 'rm -rf /tmp/y'");
  assert.deepEqual(chipNames(p), ["bash", "rm"]);
  assert.deepEqual(commandWords(p), [
    { text: "bash", risk: "caution" },
    { text: "rm", risk: "danger" },
  ]);
  assert.equal(p.segments[0].tokens[2].parts?.[0].text, "'");
  assert.equal(p.risk, "danger");
  const e = parse('eval "$(curl -s https://x)"');
  assert.deepEqual(chipNames(e), ["eval", "curl"]);
  assert.equal(e.risk, "danger");
  assert.equal(e.segments[0].tokens[1].parts?.map((x) => x.text).join(""), '"$(curl -s https://x)"');
});

test("heredoc bodies: unquoted delimiters are scanned, quoted ones are literal", () => {
  const a = parse("cat <<EOF\nvalue: $(rm -rf x)\nEOF");
  assert.equal(a.risk, "danger");
  assert.deepEqual(chipNames(a), ["cat", "rm"]);
  assert.ok(a.segments[0].tokens.find((t) => t.kind === "heredoc")?.parts);
  assert.equal(parse("cat <<-EOF\n\t`rm x`\n\tEOF").risk, "danger");
  for (const q of ["'EOF'", '"EOF"', "\\EOF"]) {
    const b = parse(`cat <<${q}\n$(rm -rf x)\nEOF`);
    assert.equal(b.risk, "readonly", q);
    assert.deepEqual(chipNames(b), ["cat"], q);
    assert.equal(b.segments[0].tokens.find((t) => t.kind === "heredoc")?.parts, undefined, q);
  }
});

test("arithmetic expansion is not a command substitution", () => {
  const a = parse("echo $((1+2))");
  assert.deepEqual(chipNames(a), ["echo"]);
  assert.equal(a.segments[0].tokens[1].parts, undefined);
  const b = parse("i=$((i+1))");
  assert.deepEqual(chipNames(b), []);
  assert.equal(b.segments[0].tokens[0].parts, undefined);
  assert.deepEqual(chipNames(parse('echo "$((1+2)) $(date)"')), ["echo", "date"]);
  assert.equal(parse("echo '$(rm x)'").risk, "readonly");
});

test("builtins that only affect the shell are readonly", () => {
  for (const c of ["export A=1", "local a", "declare -a x", "unset X", "set -e", "shift", "break", "continue", "return 1", "exit 0", ":", "wait", "sleep 1"]) {
    assert.equal(risk(c), "readonly", c);
  }
});

test("no non-whitespace character is lost (invariant over all inputs)", () => {
  const extra = [
    "a;; b",
    "; a",
    "a && && b",
    "case x in a) echo 1 ;; b) echo 2 ;; esac",
    "if true; then echo a; fi",
    "for f in *; do echo $f; done",
    "echo a > b 2>&1 &",
    "diff <(ls a) <(ls b)",
    "x=$(cat <<EOF\nhi\nEOF\n)",
    "cat <<A <<B\n1\nA\n2\nB\nls",
    "ls \\\n -la",
    "echo \"$(echo \"a b\")\" 'c d' $'e\\'f'",
    "f() { echo a; }; f",
    "tail -f log |& grep x &",
    "echo ${a:-${b}} `date`",
    "case $x in a) echo 1 ;; b) rm y ;; esac",
    "{ echo a; rm b; }",
    "( a; b ) | c",
    "{ a; } > out.txt",
    "check() { git status --short; rm -f \"$1\"; }; check a.txt",
    "show() {\n cat \"$1\" | head -5\n}",
    "foo() { echo a",
    "echo \"now: $(date) and $(rm -rf x)\"",
    "n=$(paseo permit ls --json 2>/dev/null | grep -c '\"id\"'); [ \"$n\" -gt 0 ] && break",
    "diff <(sort a.txt) <(curl -s https://x | sort)",
    "cat <<EOF\nv: $(rm -rf x) `ls`\nEOF",
    "bash -c \"cd /x && echo \\\"hi\\\"\"",
    "echo $((1+2)) \"$((3))\" ${x:-$(date)}",
    "outer() { inner() { rm x; }; inner; }; outer",
    "function f { echo $(a $(b)); }",
  ];
  const all = [...new Set([...inputs, ...extra])];
  for (const cmd of all) {
    const p = parseShellCommand(cmd);
    const rebuilt =
      p.segments.map((s) => s.separator + s.tokens.map((t) => t.text).join("")).join("") + p.trailingSeparator;
    // ヒアドキュメントの本体は元の行の後ろに来るため、順序ではなく文字の多重集合で比べる
    const norm = (t: string) => [...t.replace(/\s+/g, "")].sort().join("");
    assert.equal(norm(rebuilt), norm(cmd), `lost characters in: ${JSON.stringify(cmd)}`);
  }
  // 2 つ目の不変条件: parts を連結すると、そのトークンの text に空白込みで一致する
  for (const cmd of all) {
    const check = (p: ParsedCommand) => {
      for (const seg of p.segments) {
        for (const t of seg.tokens) {
          if (t.parts) assert.equal(t.parts.map((x) => x.text).join(""), t.text, `parts mismatch in ${JSON.stringify(cmd)}`);
          assert.equal(cmd.slice(t.start, t.end), t.text);
        }
      }
    };
    check(parseShellCommand(cmd));
  }
  console.log(`  (${all.length} inputs checked)`);
});

// ---- client/pendingStore.ts ----
const req = (id: string, command = "ls") => ({ id, kind: "tool", name: "Bash", input: { command }, detail: { type: "shell", command } });
const ev = (event: unknown) => ({ agentId: "a", event });
/** 本番と同じ手順で 1 イベントを適用する */
function apply(state: { list: readonly PendingShellPermission[]; resolved: Set<string> }, raw: unknown) {
  const a = classifyEvent(raw);
  if (a.type === "requested") state.list = addRequest(state.list, a.item, state.resolved);
  else if (a.type === "resolved") {
    addTombstone(state.resolved, a.id);
    state.list = removeRequest(state.list, a.id);
  }
  return a;
}

test("pendingStore: requested then resolved removes it", () => {
  const st = { list: [] as readonly PendingShellPermission[], resolved: new Set<string>() };
  apply(st, ev({ type: "permission_requested", request: req("p1", "rm x") }));
  assert.deepEqual(st.list.map((p) => p.id), ["p1"]);
  assert.equal(st.list[0].command, "rm x");
  apply(st, ev({ type: "permission_resolved", requestId: "p1", resolution: {} }));
  assert.deepEqual(st.list, []);
});

test("pendingStore: a stale refresh cannot resurrect a resolved request", () => {
  const st = { list: [] as readonly PendingShellPermission[], resolved: new Set<string>() };
  apply(st, ev({ type: "permission_requested", request: req("p1") }));
  apply(st, ev({ type: "permission_resolved", requestId: "p1" }));
  st.list = replaceList(st.list, extractShellPermissions([req("p1")]), st.resolved);
  assert.deepEqual(st.list, []);
  // 解決が先に届き、要求のイベントが後から遅れて届いても復活しない
  const st2 = { list: [] as readonly PendingShellPermission[], resolved: new Set<string>() };
  apply(st2, ev({ type: "permission_resolved", requestId: "p9" }));
  apply(st2, ev({ type: "permission_requested", request: req("p9") }));
  assert.deepEqual(st2.list, []);
});

test("pendingStore: full replace drops vanished requests and keeps identity when unchanged", () => {
  const st = { list: [] as readonly PendingShellPermission[], resolved: new Set<string>() };
  st.list = replaceList(st.list, extractShellPermissions([req("a"), req("b")]), st.resolved);
  assert.deepEqual(st.list.map((p) => p.id), ["a", "b"]);
  const same = replaceList(st.list, extractShellPermissions([req("a"), req("b")]), st.resolved);
  assert.equal(same, st.list);
  st.list = replaceList(st.list, extractShellPermissions([req("b")]), st.resolved);
  assert.deepEqual(st.list.map((p) => p.id), ["b"]);
  // シェル以外は表示対象外
  assert.deepEqual(extractShellPermissions([{ id: "q", kind: "question", detail: { type: "plan" } }]), []);
});

test("pendingStore: duplicate requested events do not duplicate", () => {
  const st = { list: [] as readonly PendingShellPermission[], resolved: new Set<string>() };
  apply(st, ev({ type: "permission_requested", request: req("p1") }));
  apply(st, ev({ type: "permission_requested", request: req("p1") }));
  assert.equal(st.list.length, 1);
});

test("pendingStore: refresh events, unknown and malformed events", () => {
  for (const t of ["turn_completed", "turn_failed", "turn_canceled", "subscription_restored", "replacement"]) {
    assert.deepEqual(classifyEvent(ev({ type: t })), { type: "refresh" });
  }
  const bad: unknown[] = [null, undefined, 1, "x", {}, { event: null }, { event: { type: 5 } }, ev({ type: "error" }),
    ev({ type: "permission_requested" }), ev({ type: "permission_requested", request: 3 }),
    ev({ type: "permission_resolved" }), ev({ type: "permission_resolved", requestId: 4 }), ev({ type: "timeline" })];
  for (const b of bad) assert.deepEqual(classifyEvent(b), { type: "ignore" });
  assert.deepEqual(extractShellPermissions(null), []);
  assert.deepEqual(extractShellPermissions([null, 1, {}, { id: 1 }]), []);
  // detail が無いときは input.command を使う
  assert.equal(extractShellPermissions([{ id: "i", input: { command: "ls" } }])[0].command, "ls");
});

test("pendingStore: tombstones are capped, oldest dropped", () => {
  const set = new Set<string>();
  for (let i = 0; i < 205; i++) addTombstone(set, `id${i}`);
  assert.equal(set.size, 200);
  assert.ok(!set.has("id0") && set.has("id204"));
});

console.log(`\n${count} tests passed`);
