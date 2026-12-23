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
  assert.equal(parse("(cd a; ls) && pwd").segments.length, 2);
  assert.equal(parse("{ cd a; ls; } && pwd").segments.length, 2);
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
    { name: "cat", risk: "readonly" },
    { name: "rm", risk: "danger" },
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
  assert.equal(g.segments.length, 1);
  assert.equal(g.segments[0].tokens[0].kind, "keyword");
  assert.equal(g.segments[0].tokens[g.segments[0].tokens.length - 1].kind, "keyword");
  assert.equal(g.risk, "danger");
  assert.deepEqual(g.segments[0].nested.map((x) => x.name), ["echo", "rm"]);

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
  assert.deepEqual(p.commands.map((c) => c.name), ["cd"]);
  assert.equal(p.segments[0].commandName, null);
  assert.deepEqual(p.segments[0].nested.map((x) => x.name), ["mktemp"]);
  const a = parse("FOO=1 BAR=$(date) ");
  assert.deepEqual(a.commands, []);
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
