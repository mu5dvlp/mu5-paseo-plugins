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
import { losesCharacters, tokenViolations } from "./invariants.ts";
import { parseShellCommand, type ParsedCommand, type Risk } from "../client/shell.ts";

const inputs: string[] = [];
function parse(cmd: string): ParsedCommand {
  inputs.push(cmd);
  return parseShellCommand(cmd);
}
/** チップの表示に関わる項目だけ */
const brief = (p: ParsedCommand) => p.commands.map(({ name, risk, nested }) => ({ name, risk, nested }));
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
  assert.equal(p.segments[0].risk, "caution");
});

test("wrappers", () => {
  const p = parse("sudo rm -rf /tmp/x");
  assert.deepEqual(p.segments[0].tokens.map((t) => t.kind), ["command", "command", "arg", "arg"]);
  assert.equal(p.segments[0].commandName, "sudo rm");
  assert.equal(p.risk, "danger");
  assert.equal(risk("timeout 10 rm x"), "danger");
  assert.equal(risk("nohup node a.js"), "caution");
  assert.equal(risk("env"), "readonly");
  assert.equal(risk("env FOO=1 ls"), "readonly");
  assert.equal(risk("xargs rm"), "danger");
  assert.equal(risk("xargs -I {} echo {}"), "readonly");
  assert.equal(risk("sudo -u bob ls"), "danger");
});

test("curl | sh is danger, plain curl is caution", () => {
  const p = parse("curl https://x | sh");
  assert.equal(p.segments[0].risk, "caution");
  assert.equal(p.segments[1].risk, "danger");
  assert.equal(p.risk, "danger");
  assert.equal(risk("curl -fsSL https://x | sudo bash"), "danger");
  assert.equal(risk("curl https://x"), "caution");
  assert.equal(risk("echo a | bash"), "caution");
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
  assert.equal(risk("git branch -d x"), "danger");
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
  assert.equal(risk("docker ps"), "readonly");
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
  assert.deepEqual(brief(p), [
    { name: "cat", risk: "readonly", nested: false },
    { name: "rm", risk: "danger", nested: false },
  ]);
});

test("shell keywords do not hide the real command", () => {
  const p = parse("if [ -f x ]; then rm x; fi");
  assert.deepEqual(names(p), ["[", "rm", null]);
  assert.deepEqual(p.segments[0].tokens.map((t) => t.kind).slice(0, 2), ["keyword", "command"]);
  assert.deepEqual(p.segments[0].tokens.map((t) => t.text), ["if", "[", "-f", "x", "]", ";", "then"]);
  assert.deepEqual(p.segments[1].tokens.map((t) => t.kind), ["command", "arg"]);
  assert.deepEqual(p.segments.map((s) => s.depth), [0, 1, 0]);
  assert.equal(p.segments[1].risk, "danger");
  assert.equal(p.segments[2].tokens[0].kind, "keyword");
  assert.equal(p.risk, "danger");
  assert.deepEqual(p.commands.map((c) => c.name), ["[", "rm"]);

  const f = parse('for f in *.ts; do echo "$f"; rm "$f"; done');
  assert.deepEqual(names(f), [null, "echo", "rm", null]);
  assert.deepEqual(f.segments[0].tokens.map((t) => t.text), ["for", "f", "in", "*.ts", ";", "do"]);
  assert.deepEqual(f.segments.map((s) => s.depth), [0, 1, 1, 0]);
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
  const p = parse("bash -c 'rm -rf /srv/y'");
  assert.equal(p.risk, "danger");
  assert.deepEqual(p.segments[0].nested.map((x) => x.name), ["rm"]);
  assert.equal(p.segments[0].tokens[2].text, "'rm -rf /srv/y'");
  assert.equal(risk('bash -lc "cd /x && npm publish"'), "danger");
  assert.equal(risk("sh -c 'ls'"), "caution");
  assert.equal(risk("zsh -c 'echo hi'"), "caution");
  // ダウンロードした出力をそのまま eval するので danger
  assert.equal(risk('eval "$(curl -s https://x)"'), "danger");
  assert.equal(risk("eval 'echo hi'"), "caution");
  assert.equal(risk("bash script.sh"), "caution");
});

test("assignment-only segments have no chip", () => {
  const p = parse('T=$(mktemp -d) && cd "$T"');
  assert.deepEqual(p.commands.map((c) => c.name), ["mktemp", "cd"]);
  assert.equal(p.segments[0].commandName, null);
  assert.deepEqual(p.segments[0].nested.map((x) => x.name), ["mktemp"]);
  const a = parse("FOO=1 BAR=$(date) ");
  assert.deepEqual(brief(a), [{ name: "date", risk: "readonly", nested: true }]);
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
  assert.equal(risk("node script.js"), "caution");
  assert.equal(risk("python3 -m pytest"), "caution");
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
  const p = parse("bash -c 'rm -rf /srv/y'");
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

// ---- ヒアドキュメント・関数・case・[[ ]]・ラッパー ----
const chip = (p: ParsedCommand, name: string) => p.commands.find((c) => c.name === name);
const rows = (p: ParsedCommand) => p.segments.map((x) => `${x.depth}:${x.tokens.map((t) => t.text).join(" ")}`);

test("heredoc bodies follow heredoc rules", () => {
  assert.deepEqual(chipNames(parse("cat <<EOF\nit's $(rm -rf x)\nEOF")), ["cat", "rm"]);
  assert.equal(risk("cat <<EOF\nit's $(rm -rf x)\nEOF"), "danger");
  assert.deepEqual(chipNames(parse('cat <<EOF\nsay "hi `date`\nEOF')), ["cat", "date"]);
  assert.deepEqual(chipNames(parse("cat <<EOF\np=>({a}); f<(x); y >(z)\nEOF")), ["cat"]);
  assert.deepEqual(chipNames(parse("cat <<EOF\n\\$(rm x) \\`rm y\\` ${a:-$(date)}\nEOF")), ["cat", "date"]);
  assert.deepEqual(chipNames(parse("cat <<'EOF'\n$(rm x)\nEOF")), ["cat"]);
  // `$( )` の中のヒアドキュメントの引用符や `)` は、置換の終わりを乱さない
  assert.deepEqual(chipNames(parse("git commit -m \"$(cat <<'EOF'\nit's (done) :)\nEOF\n)\" && ls")), ["git", "cat", "ls"]);
});

test("heredocs fed to a shell are scripts", () => {
  for (const c of ["bash <<EOF\nrm -rf x\nEOF", "sh -s -- a <<'EOF'\nrm -rf x\nEOF", "zsh <<-EOF\n\trm -rf x\n\tEOF", "ssh host <<'EOF'\nrm -rf x\nEOF", "ssh host bash -s <<EOF\nrm -rf x\nEOF"]) {
    const p = parse(c);
    assert.equal(chip(p, "rm")?.nested, true, c);
    assert.equal(p.risk, "danger", c);
  }
  assert.equal(risk("python3 <<'EOF'\nimport os\nEOF"), "caution");
  assert.deepEqual(chipNames(parse("bash run.sh <<EOF\nrm x\nEOF")), ["bash"]);
  assert.deepEqual(chipNames(parse("bash <<EOF\necho \\$(rm x)\nEOF")), ["bash", "echo", "rm"]);
});

test("escaped quotes and substitutions inside a -c string", () => {
  const p = parse('bash -c "echo \\"a b\\" && echo \\$(rm x)"');
  assert.deepEqual(chipNames(p), ["bash", "echo", "echo", "rm"]);
});

test("function headers glued to the brace", () => {
  for (const c of ["f(){ rm -rf x; }; f", "f(){\n rm -rf x\n}\nf", "function f(){ rm -rf x; }; f", "f (){ rm -rf x; }; f"]) {
    const p = parse(c);
    assert.deepEqual(chipNames(p), ["rm", "f"], c);
    assert.deepEqual(chipRisks(p), ["danger", "danger"], c);
  }
});

test("case statements", () => {
  const p = parse("case $x in (a|b) rm y ;; c) ls ;& *) echo no\nesac");
  assert.deepEqual(chipNames(p), ["rm", "ls", "echo"]);
  assert.deepEqual(rows(p), ["0:case $x in", "1:(a|b) rm y ;;", "1:c) ls ;&", "1:*) echo no", "0:esac"]);
  assert.equal(p.segments[1].tokens[0].kind, "keyword");
  assert.equal(risk("case $x in a) rm y ;; esac"), "danger");
  assert.deepEqual(chipNames(parse('case "$1" in\n  -h) ;;\n  start)\n    node s.js\n    ;;\nesac; ls')), ["node", "ls"]);
  assert.deepEqual(chipNames(parse("x=$(case $y in a) echo 1;; *) rm q;; esac); ls")), ["echo", "rm", "ls"]);
});

test("[[ ]] and (( )) are single units", () => {
  const p = parse("[[ $a < b || ( -n $c && d > e ) ]] && echo ok");
  assert.deepEqual(chipNames(p), ["[[", "echo"]);
  assert.equal(p.risk, "readonly");
  const a = parse("((a<b && c>d)); ls");
  assert.deepEqual(chipNames(a), ["((", "ls"]);
  assert.equal(a.risk, "readonly");
  assert.deepEqual(chipNames(parse("for ((i=0;i<3;i++)); do echo $i; done")), ["echo"]);
  assert.deepEqual(chipNames(parse("if (( n > 3 )); then rm x; fi")), ["((", "rm"]);
});

test("wrappers and prefixes find the real command", () => {
  for (const c of [
    "time -p rm x", "coproc rm x", "coproc NAME { rm x; }", "stdbuf -oL -e 0 rm x", "nice -n 10 rm x", "env -i A=1 rm x",
    "timeout -k 5 10 rm x", "sudo -u bob -E rm x", "nohup rm x", "caffeinate -i rm x", "watch -n 1 rm x", "watch -n 1 'rm x'",
    "arch -x86_64 rm x", "xargs -I{} -n1 -P4 rm {}", "command rm x", "exec rm x", "noglob rm x", "nocorrect rm x", "{rm,-rf,x}",
  ]) {
    assert.equal(risk(c), "danger", c);
  }
  assert.equal(parse("ls | xargs").commands[1].name, "xargs");
  assert.equal(risk("command -v rm"), "readonly");
});

test("commands given as arguments", () => {
  for (const c of [
    "find . -exec rm -f {} +", "find . -ok sh -c 'rm \"$1\"' _ {} \\;", "ssh -p 22 host 'cd /x && rm -rf y'", "ssh host rm -rf y",
    "docker exec -it web rm -rf /data", "docker run --rm -v /:/h alpine sh -c 'rm -rf /h'", "docker run --entrypoint rm alpine x",
    "kubectl exec -it pod -- rm x", "trap 'rm -rf x' EXIT", "git submodule foreach 'git clean -fd'", "npm exec -- rm x",
  ]) {
    assert.equal(risk(c), "danger", c);
  }
  const s = parse("ssh host 'ls'");
  assert.deepEqual(chipNames(s), ["ssh", "ls"]);
  assert.equal(chip(s, "ssh")?.reason, "リモートで実行");
  const n = parse("npx -y @scope/pkg@1 --x");
  assert.deepEqual(chipNames(n), ["npx", "@scope/pkg@1"]);
  assert.equal(chip(n, "@scope/pkg@1")?.nested, true);
  assert.equal(n.risk, "caution");
  assert.equal(chip(parse("find . -exec grep -l x {} +"), "grep")?.nested, true);
});

test("global options before a subcommand are skipped", () => {
  for (const c of [
    "git -C /x reset --hard", "git -c a.b=c --no-pager clean -fd", "git --git-dir=/x/.git push -f", "git --git-dir /x push origin +main",
    "docker --context x rm a", "docker compose -f a.yml down -v", "npm --prefix /x publish", "paseo --host h plugin remove x",
    "gh -R o/r repo delete --yes",
  ]) {
    assert.equal(risk(c), "danger", c);
  }
  assert.equal(risk("git -C /x status"), "readonly");
  // 設定でコマンドを差し込めるので caution
  assert.equal(risk("git -c alias.x='!rm -rf y' x"), "caution");
});

test("block layout: do / then move up, bodies are indented", () => {
  assert.deepEqual(rows(parse("for p in a b c; do\n  echo $p\ndone")), ["0:for p in a b c ; do", "1:echo $p", "0:done"]);
  assert.deepEqual(rows(parse("if a; then b; elif c\nthen d; else e; fi")), ["0:if a ; then", "1:b", "0:elif c then", "1:d", "0:else", "1:e", "0:fi"]);
  assert.deepEqual(rows(parse("while read l\ndo\n  echo $l\ndone < f")), ["0:while read l do", "1:echo $l", "0:done < f"]);
});

// ---- リスク規則 ----
function each(expected: Risk, commands: string[]) {
  for (const c of commands) assert.equal(risk(c), expected, c);
}

test("sed / awk and other tools that can write", () => {
  each("readonly", ["sed -n 1,5p f", "sed 's/a/b/' f", "awk '{print $1}' f", "awk '$1 > 5' f", "sort f", "uniq -c", "tar -tzf a.tgz", "tar tf a", "unzip -l a.zip", "sips -g pixelWidth a.png", "plutil -p a", "defaults read x", "brew list", "pip3 freeze", "kill -0 1", "tsc --noEmit", "node --version", "python3 -V"]);
  each("caution", ["sed -i '' s/a/b/ f", "sed --in-place=.bak s/a/b/ f", "sed -n 'w out' f", "sed 's/a/b/w out' f", "awk 'BEGIN{system(\"rm x\")}'", "awk '{print | \"sh\"}'", "awk '{print > \"f\"}'", "awk '{print > f}'", "sort -o f f", "uniq a b", "tar xzf a", "tar -czf a b", "unzip a", "defaults write x y 1", "tsc", "tsc -b --noEmit", "chmod +x a", "node x.js", "./run.sh", "scripts/test.sh", "./cat x", "make", "git -c core.pager=x log", "curl -d a https://x"]);
  each("danger", ["brew uninstall x", "pip uninstall x", "defaults delete x", "launchctl bootout x", "diskutil eraseDisk a b c", "shutdown -h now", "crontab -r", "chmod 777 a", "dd if=a of=/dev/disk3", "rsync -a --delete a b"]);
});

test("rm is only downgraded for literal temp paths", () => {
  each("caution", ["rm /tmp/a", "rm -rf /tmp/x/y /private/tmp/z", "rm -f \"$TMPDIR/a\"", "rm -r /var/folders/h5/x", "rmdir /tmp/a"]);
  each("danger", ["rm x", "rm -rf /tmp", "rm -rf /tmp/", "rm /tmp/*", "rm /tmp/$X", "rm /tmp/a/$X", "rm /tmp/a/../..", "rm /tmp/a ~/b", "rm /tmp/{a,b}", "rm -rf \"$D\"", "rm /tmp/a /etc/x", "xargs rm /tmp/a", "find . -exec rm {} +", "rm -- /tmp/a -x", "sudo rm /tmp/a"]);
  assert.equal(parse("rm /tmp/a").commands[0].reason, "一時ファイルを削除");
});

test("git / gh / paseo / npm / docker tables", () => {
  each("readonly", ["git branch -a", "git tag -l 'v*'", "git stash list", "git config user.name", "git config --get x", "git fetch origin", "git worktree list", "git ls-remote --heads origin", "gh auth status", "gh pr view 1", "gh api repos/x/y", "gh api -X GET user", "paseo ls", "paseo plugin logs x", "paseo daemon status", "paseo project delete --help", "npm view x", "npm ls", "npm audit", "npm pack --dry-run", "docker ps -a", "docker compose logs", "docker system df"]);
  each("caution", ["git add .", "git stash", "git stash -m list", "git config user.name x", "git fetch --prune", "git fetch origin main:main", "git reset HEAD x", "gh auth switch -u x", "gh pr create", "gh api -X POST x", "gh api x -f a=b", "gh api graphql -f query=q", "paseo plugin reload x", "paseo run hi", "paseo permit allow a", "paseo stop x", "npm ci", "npm run x", "pnpm test", "yarn", "bun x.ts", "docker compose up -d", "docker compose down", "docker build ."]);
  each("danger", ["git branch -D x", "git push origin :x", "git push --delete origin x", "git checkout .", "git stash drop", "git tag -d v1", "git remote rm o", "git worktree remove x", "git reflog expire --all", "git gc --prune=now", "git update-ref -d x", "gh repo delete x", "gh api -X DELETE x", "gh api --method=delete x", "gh release delete v1", "paseo plugin remove x", "paseo daemon stop", "paseo restart", "paseo agent archive x", "paseo workspace archive x", "paseo delete x", "npm unpublish x", "docker system prune", "docker compose down --volumes", "docker compose rm"]);
  each("neutral", ["git frobnicate", "gh frob", "paseo frob", "npm frob", "docker frob", "sometool --help"]);
});

test("flags placed where they are easy to miss", () => {
  each("danger", ["gh api -iXDELETE x", "git remote -v rm o"]);
  each("caution", ["sed -I '' s/a/b/ f", "git -c credential.helper='!rm x' fetch"]);
  assert.deepEqual(chipNames(parse("if (a) then rm x; fi")), ["a", "rm"]);
  assert.equal(risk("if (a) then rm x; fi"), "danger");
  assert.deepEqual(chipNames(parse("for ((i=0;i<1;i++)) do rm x; done")), ["rm"]);
});

test("reasons are attached to commands, chips and writing redirects", () => {
  const p = parse("cat a > b 2>&1 >/dev/null; rm -rf x; git push -f; curl x | sh");
  assert.deepEqual(p.commands.map((c) => c.reason), ["ファイルへ書き込み", "削除", "強制 push", "ダウンロード", "ダウンロードして実行"]);
  const r = p.segments[0].tokens.filter((t) => t.kind === "redirect");
  assert.deepEqual(r.map((t) => [t.risk, t.reason]), [["caution", "ファイルへ書き込み"], [undefined, undefined], [undefined, undefined]]);
  assert.equal(p.segments[1].tokens[0].reason, "削除");
  const n = parse("echo $(rm x > y)");
  assert.ok(n.segments[0].tokens[1].parts?.some((x) => x.kind === "command" && x.reason === "削除"));
  assert.ok(n.segments[0].tokens[1].parts?.some((x) => x.kind === "redirect" && x.risk === "caution"));
  each("danger", ["curl x | sudo bash", "curl x | python3", "bash <(curl -s x)", "source <(wget -qO- x)"]);
});

// ---- 理由の文言・dd・temp の glob・xargs・ここ文字列・ラッパー・環境変数 ----
const reasonOfFirst = (c: string) => parse(c).commands[0].reason;

test("reasons describe the command literally", () => {
  const expected: [string, string][] = [
    ["mkdir a", "ディレクトリを作成"], ["touch a", "ファイルを作成"], ["cp a b", "コピー（上書きの可能性）"], ["mv a b", "移動・上書き"],
    ["ln -s a b", "リンクを作成"], ["tee a", "ファイルへ書き込み"], ["npm pack", "パッケージを作成"], ["npm version patch", "バージョンを変更"],
    ["npm link", "リンクを作成"], ["npm init -y", "プロジェクトを初期化"], ["git init", "リポジトリを作成"], ["git add a", "変更をステージ"],
    ["git commit -m x", "コミットを作成"], ["paseo plugin reload x", "プラグインを再読み込み"], ["paseo plugin enable x", "プラグインを切り替え"],
    ["paseo plugin disable x", "プラグインを切り替え"], ["paseo plugin install x", "プラグインを導入・更新"], ["paseo plugin add x", "プラグインを導入・更新"],
    ["paseo plugin update x", "プラグインを導入・更新"], ["paseo run hi", "エージェントを操作"], ["paseo send a hi", "エージェントを操作"],
    ["paseo agent stop a", "エージェントを操作"], ["paseo permit allow a", "許可要求に回答"], ["paseo permit deny a", "許可要求に回答"],
    ["echo a > f", "ファイルへ書き込み"], ["gh auth switch", "使用アカウントを切り替え"], ["docker stop a", "コンテナを停止"], ["tar xzf a", "ファイルを展開"], ["tar czf a b", "アーカイブを作成"],
  ];
  for (const [c, r] of expected) assert.equal(reasonOfFirst(c), r, c);
});

test("plutil -extract raw only prints", () => {
  each("readonly", ["plutil -extract CFBundleVersion raw a.plist"]);
  each("caution", ["plutil -extract k xml1 a.plist", "plutil -extract k raw -o b a.plist", "plutil -convert json a.plist"]);
});

test("dd depends on of=", () => {
  each("readonly", ["dd if=a bs=1 count=4", "dd if=/dev/zero count=1", "dd if=a of=/dev/null"]);
  each("caution", ["dd if=a of=b", "dd if=a of=$TMPDIR/x"]);
  each("danger", ["dd if=a of=/dev/disk2", "dd of=../dev/sda", "dd if=a of=$DEV", "dd if=a of=\"$D/x\"", "xargs dd if=a"]);
  assert.equal(reasonOfFirst("dd if=a of=b"), "ファイルへ書き込み");
  assert.equal(reasonOfFirst("dd of=/dev/disk2"), "ディスクを直接書き換え");
});

test("rm temp globs need 3 literal characters in the last component", () => {
  each("caution", ["rm /tmp/qw-test.*", "rm -rf /tmp/a/abc?", "rm /private/tmp/log[0-9]"]);
  each("danger", ["rm /tmp/*", "rm /tmp/a*", "rm /tmp/ab*", "rm /tmp/x/*", "rm /tmp/abc*/y", "rm /tmp/.*", "rm /tmp/abc$X*", "rm /tmp/abc* /etc/x"]);
});

test("xargs with a harmless target is readonly", () => {
  each("readonly", ["ls | xargs", "ls | xargs cat", "ls | xargs -n1 grep x", "ls | xargs -I{} basename {}", "ls | xargs wc -l"]);
  each("caution", ["ls | xargs git log", "ls | xargs sed -n p", "ls | xargs find", "ls | xargs cat > out", "ls | xargs ./cat", "ls | xargs sh -c 'echo'", "ls | xargs mkdir"]);
  each("danger", ["ls | xargs rm", "ls | xargs sudo cat"]);
  assert.equal(parse("ls | xargs cat").commands[1].reason, undefined);
});

test("here-strings and heredocs piped into a shell are scripts", () => {
  for (const c of [
    "bash <<< 'rm -rf x'", "sh <<<\"cd /x && rm y\"", "sudo sh <<< 'rm y'", "ssh host <<< 'rm y'", "cat <<EOF | bash\nrm -rf x\nEOF",
    "cat <<'EOF' | sudo sh\nrm -rf x\nEOF", "cat <<EOF | grep -v a | bash -s\nrm x\nEOF", "cat <<< 'rm x' | sh", "cat <<EOF | ssh host\nrm x\nEOF",
  ]) {
    const p = parse(c);
    assert.equal(chip(p, "rm")?.nested, true, c);
    assert.equal(p.risk, "danger", c);
  }
  assert.deepEqual(chipNames(parse("cat <<EOF | bash\necho $(date)\nEOF")), ["cat", "echo", "date", "bash"]);
  assert.deepEqual(chipNames(parse("cat <<EOF | grep x\nrm x\nEOF")), ["cat", "grep"]);
  assert.deepEqual(chipNames(parse("cat <<EOF | bash run.sh\nrm x\nEOF")), ["cat", "bash"]);
  assert.deepEqual(chipNames(parse("grep a <<< 'rm x'")), ["grep"]);
});

test("more wrappers and su", () => {
  for (const c of [
    "setsid rm x", "flock /tmp/l rm x", "flock -n -w 5 /tmp/l rm x", "flock /tmp/l -c 'rm x'", "unbuffer rm x", "chronic rm x",
    "ionice -c 3 -n 7 rm x", "taskset 0x3 rm x", "taskset -c 0-3 rm x", "doas rm x", "sg staff -c 'rm x'", "runuser -u bob -- rm x",
    "runuser bob -c 'rm x'", "su -c 'rm x'", "su - bob -c 'rm x'",
  ]) {
    assert.equal(risk(c), "danger", c);
    assert.ok(parse(c).commands.some((x) => x.name.split(" ").includes("rm")), c);
  }
  for (const c of ["su bob", "su -c ls", "sg staff ls", "runuser -u bob ls"]) assert.equal(risk(c), "danger", c);
  assert.equal(reasonOfFirst("su -c ls"), "別ユーザーで実行");
  assert.equal(risk("setsid ls"), "readonly");
});

test("harmless pager settings are not flagged", () => {
  for (const c of ["GIT_PAGER=cat git log", "PAGER=cat git diff", "GIT_PAGER= git log", "PAGER=less man ls"]) {
    const p = parse(c);
    assert.ok(!p.segments[0].tokens.some((x) => x.reason === "環境変数で実行内容を変更"), c);
  }
  assert.equal(parse("GIT_PAGER=cat git log").risk, "readonly");
});

test("environment assignments that change what runs", () => {
  for (const c of [
    "PATH=/tmp/x:$PATH ls", "LD_PRELOAD=a.so cat f", "env NODE_OPTIONS=--require=x node --version", "export GIT_SSH_COMMAND='sh x'",
    'export PATH="$(npm bin):$PATH"', "PATH+=:/x", "declare -x BASH_ENV=a", "GIT_PAGER='sh x' git log", "sudo PATH=/x ls",
  ]) {
    const p = parse(c);
    const t = p.segments[0].tokens.find((x) => x.reason === "環境変数で実行内容を変更");
    assert.equal(t?.kind, "env", c);
    assert.equal(t?.risk, "caution", c);
    assert.ok(p.risk === "caution" || p.risk === "danger", c);
  }
  each("readonly", ["FOO=1 ls", "export A=1", "MYPATH=/x ls", "echo PATH=/x", "grep PATH= f"]);
  // コマンド自身の色は変えない
  assert.equal(parse("PAGER=cat git log").commands[0].risk, "readonly");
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
    assert.ok(!losesCharacters(cmd, parseShellCommand(cmd)), `lost characters in: ${JSON.stringify(cmd)}`);
  }
  // 2 つ目の不変条件: parts を連結すると、そのトークンの text に空白込みで一致する
  for (const cmd of all) {
    assert.deepEqual(tokenViolations(cmd, parseShellCommand(cmd)), [], `parts mismatch in ${JSON.stringify(cmd)}`);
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
