import { GOOGLE_CLIENT_ID } from "./config.js";
import * as vaults from "./vault.js";
import { askAI, ANSWER, PRACTICE, MODELS } from "./ai.js";
import { runLocal, compileRemote, LANGUAGES } from "./compile.js";
import { el, button, editor, flowChart } from "./ui.js";

const $ = id => document.getElementById(id);
const show = id => ["login", "lock", "app"].forEach(s => $(s).hidden = s !== id);
const store = {
  get: k => { try { return JSON.parse(localStorage.getItem("cm-" + k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem("cm-" + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const MODES = {
  write: { label: "Write code", hint: "e.g. Find the second largest number in a list" },
  fix: { label: "Fix my code", hint: "Paste your code and say what goes wrong" },
  explain: { label: "Explain", hint: "Paste code, or ask a Python or SQL question" },
  sql: { label: "SQL", hint: "e.g. Top 3 students by marks in each class" },
  practice: { label: "Practice", hint: "Pick a topic, e.g. loops, dictionaries, recursion" },
};
const LEVELS = { child: "a school student aged about 12", college: "a college student", interview: "someone preparing for a job interview; include time and space complexity" };
let profile, vault, key, entries = [], current = null, mode = "write", abort, idle;

/* ---------- sign in and lock ---------- */
function decodeJwt(token) {
  const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0))));
}
function onCredential({ credential }) {
  const p = decodeJwt(credential);
  if (p.aud !== GOOGLE_CLIENT_ID || !p.email_verified || !p.email.endsWith("@gmail.com"))
    return $("loginMsg").textContent = "Please sign in with a verified @gmail.com account.";
  profile = { id: p.sub, email: p.email };
  store.set("profile", profile);
  showLock();
}
function showLogin() {
  show("login");
  if (!GOOGLE_CLIENT_ID) return $("demo").hidden = false;
  const s = el("script", { src: "https://accounts.google.com/gsi/client" });
  s.onload = () => {
    google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: onCredential });
    google.accounts.id.renderButton($("gbtn"), { theme: "outline", size: "large" });
  };
  s.onerror = () => $("loginMsg").textContent = "Could not reach Google sign-in. Check your internet.";
  document.head.append(s);
}
$("demo").onclick = () => { profile = { id: "demo", email: "demo (this device)" }; store.set("profile", profile); showLock(); };

async function showLock() {
  const exists = !!(await vaults.getUser(profile.id))?.check;
  show("lock");
  $("lockForm").reset();
  $("lockMsg").textContent = "";
  $("lockTitle").textContent = exists ? "Welcome back" : "Create a passphrase";
  $("lockHelp").textContent = profile.email + (exists ? "" : ". At least 10 characters. It encrypts your history and key, and cannot be recovered.");
  $("pass2").hidden = exists;
  $("pass2").required = !exists;
}
$("lockForm").onsubmit = async e => {
  e.preventDefault();
  const creating = !$("pass2").hidden;
  if (creating && $("pass").value !== $("pass2").value) return $("lockMsg").textContent = "The two passphrases do not match.";
  $("lockMsg").textContent = "Working…";
  try { vault = await (creating ? vaults.createVault : vaults.unlockVault)(profile.id, $("pass").value); }
  catch { return $("lockMsg").textContent = "Wrong passphrase."; }
  $("lockForm").reset();
  await openApp();
};
$("forgot").onclick = async () => {
  if (confirm("Permanently erase your saved history and key on this device?")) { await vaults.eraseUser(profile.id); showLock(); }
};
function signOut() { store.set("profile", null); window.google?.accounts.id.disableAutoSelect(); location.reload(); }
$("switch").onclick = $("logout").onclick = signOut;
$("lockBtn").onclick = () => location.reload();
function resetIdle() { clearTimeout(idle); if (vault) idle = setTimeout(() => abort ? resetIdle() : location.reload(), 15 * 60000); }
["pointerdown", "keydown"].forEach(ev => addEventListener(ev, resetIdle));

async function openApp() {
  show("app");
  $("who").textContent = profile.email;
  $("retention").value = vault.days;
  key = await vaults.getSecret(vault);
  entries = await vaults.loadEntries(vault);
  drawHistory();
  setMode("write");
  resetIdle();
  if (!key) $("settings").showModal();
}

/* ---------- settings ---------- */
for (const [id, label] of Object.entries(MODELS)) $("model").add(new Option(label, id));
$("model").value = MODELS[store.get("model")] ? store.get("model") : $("model").options[0].value;
$("model").onchange = () => store.set("model", $("model").value);
$("level").value = LEVELS[store.get("level")] ? store.get("level") : "child";
$("level").onchange = () => store.set("level", $("level").value);
$("openSettings").onclick = () => $("settings").showModal();
$("saveKey").onclick = async () => {
  const value = $("key").value.trim();
  if (!value) return $("keyMsg").textContent = "Paste your key first.";
  await vaults.setSecret(vault, key = value);
  $("key").value = "";
  $("settings").close();
};
$("forgetKey").onclick = async () => { await vaults.setSecret(vault, key = null); $("keyMsg").textContent = "Key removed."; };
$("retention").onchange = async () => {
  const days = +$("retention").value;
  if (days < vault.days && !confirm("Older history will be deleted now. Continue?")) return $("retention").value = vault.days;
  await vaults.setRetention(vault, days);
  entries = await vaults.loadEntries(vault);
  drawHistory();
};
$("clear").onclick = async () => {
  if (!confirm("Delete all your saved history?")) return;
  await vaults.clearEntries(vault.id);
  entries = [];
  drawHistory();
  setMode(mode);
};
$("theme").onclick = () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  store.set("theme", document.documentElement.dataset.theme);
};
document.documentElement.dataset.theme = store.get("theme") || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
setInterval(async () => { if (await vaults.purgeExpired() && vault) { entries = await vaults.loadEntries(vault); drawHistory(); } }, 3600000);

/* ---------- modes and history ---------- */
for (const [id, m] of Object.entries(MODES)) $("modes").append(Object.assign(button(m.label, () => setMode(id)), { id: "mode-" + id }));
function setMode(id) {
  mode = id;
  current = null;
  Object.keys(MODES).forEach(m => $("mode-" + m).classList.toggle("on", m === id));
  $("q").placeholder = MODES[id].hint;
  $("send").textContent = id === "practice" ? "New challenge" : "Ask";
  $("result").replaceChildren(el("p", { className: "empty", textContent: MODES[id].hint }));
}
function drawHistory() {
  const find = $("search").value.toLowerCase();
  const items = entries.filter(e => (e.prompt + e.result.title).toLowerCase().includes(find)).reverse();
  $("history").replaceChildren(...items.map(e => el("li", {},
    button(e.result.title || e.prompt.slice(0, 40), () => { if (abort) return; setMode(e.mode); render(e); }),
    Object.assign(button("✕", async () => {
      await vaults.deleteEntry(e.id);
      entries = entries.filter(x => x.id !== e.id);
      drawHistory();
      if (current?.id === e.id) setMode(mode);
    }), { ariaLabel: "Delete this item" }))));
}
$("search").oninput = drawHistory;
$("export").onclick = () => download("codementor-notes.md", entries.map(e => {
  const r = e.result;
  return `## ${r.title}\n\n${e.prompt}\n\n` + (r.problem ? r.problem + "\n\n" : "") +
    (r.code || r.solution ? "```\n" + (r.code || r.solution) + "\n```\n\n" : "") + (r.explanation || []).map(x => "- " + x).join("\n");
}).join("\n\n"));
function download(name, text) {
  const a = el("a", { download: name, href: URL.createObjectURL(new Blob([text], { type: "text/plain" })) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- AI with verification ---------- */
function rules(kind) {
  const level = LEVELS[$("level").value];
  const base = `You are an expert, careful programming teacher. Explain for ${level}. Be correct before being brief. Return JSON only. Never leave code out or write "...". Use 4 spaces per indent.`;
  if (kind === "practice") return `${base}
Create one small Python challenge on the given topic. problem: clear statement with an example and the exact function name. starter: function signature with "pass". solution: complete correct solution. tests: 4 or 5 plain assert statements calling the function, including edge cases. hint: one helpful hint that does not give the answer.`;
  const common = "explanation: 3 to 6 short points with an everyday example. steps: 3 to 8 flow chart steps of at most 8 words, decision steps starting with 'If'. title: at most 6 words.";
  if (kind === "sql") return `${base}
code: only the answer query. sampleData: SQLite CREATE TABLE and INSERT statements that match the query and include edge cases. tests: empty. ${common}`;
  const job = { write: "Write a complete Python program that solves the request. Never call input(); use sample values and print results.",
    fix: "The user gives broken code. code: the full corrected program. Start the explanation with what was wrong and why.",
    explain: "Answer the question or explain the given code line by line. code: the code being explained or a short example, unchanged if the user gave it." }[kind];
  return `${base}
${job} sampleData: empty. tests: 2 to 4 plain assert statements that check the functions in code, or empty if there are none. ${common}`;
}

// What must succeed before an answer is shown. Returns null when there is nothing to run.
function verify(kind, r, language) {
  if (kind === "practice") return runLocal(`${r.solution}\n\n${r.tests}`, "check");
  if (!r.code?.trim()) return null;
  if (language) return compileRemote(language, r.code);
  if (kind === "sql") return runLocal(`${(r.sampleData || "").replace(/;?\s*$/, ";")}\n${r.code}`, "sql");
  return runLocal(`${r.code}\n\n${r.tests || ""}`, "check");
}

// Ask, test, and send failures back to be corrected (three tries in all).
async function generate({ kind, prompt, language, system, schema, messages }) {
  let result, check;
  for (let attempt = 1; attempt <= 3; attempt++) {
    status(attempt === 1 ? "Thinking…" : "A test failed. Correcting the code…");
    result = await askAI({ key, model: $("model").value, system, schema, messages, signal: abort.signal });
    status(language ? `Compiling the ${language} code…` : "Testing the code before showing it…");
    check = await verify(kind, result, language);
    if (abort.signal.aborted) throw new DOMException("", "AbortError");
    if (!check || check.ok || check.unavailable) break;
    // A library that cannot work in the browser is not a mistake in the code.
    if (/ModuleNotFoundError|blocked in the test run/.test(check.out)) { check = { ok: false, unavailable: true, out: "Uses a library that cannot be tested in the browser." }; break; }
    messages = [...messages.slice(0, messages.findLastIndex(m => m.role === "user") + 1),
      { role: "model", text: JSON.stringify(result) },
      { role: "user", text: `Running this failed with:\n${check.out.slice(-1200)}\nFind the real cause (the code or a wrong test) and return the complete corrected JSON.` }];
  }
  return { result, check: check && { ok: check.ok, unavailable: !!check.unavailable, out: check.out.slice(-4000) } };
}

const status = text => $("status").textContent = text;
async function busy(task) {
  if (abort) return;
  if (!key) return $("settings").showModal();
  abort = new AbortController();
  $("send").disabled = true;
  $("stop").hidden = false;
  try { await task(); status(""); }
  catch (e) { status(e.name === "AbortError" ? "Stopped." : e instanceof TypeError ? "Could not connect. Check your internet." : e.message); }
  abort = null;
  $("send").disabled = false;
  $("stop").hidden = true;
}
$("stop").onclick = () => abort?.abort();

$("ask").onsubmit = e => {
  e.preventDefault();
  const prompt = $("q").value.trim();
  if (!prompt) return;
  busy(async () => {
    const kind = mode;
    // An open answer in the same mode is sent back so corrections and follow-ups have the full code.
    const past = current && current.mode === kind && kind !== "practice"
      ? [{ role: "user", text: current.prompt }, { role: "model", text: JSON.stringify(current.result) }] : [];
    const { result, check } = await generate({ kind, prompt, system: rules(kind), schema: kind === "practice" ? PRACTICE : ANSWER,
      messages: [...past, { role: "user", text: prompt }] });
    if (kind === "practice" && !check?.ok) throw new Error("Could not make a reliable challenge. Please try again.");
    const entry = { mode: kind, prompt, result, check };
    entry.id = await vaults.saveEntry(vault, entry);
    entries.push(entry);
    $("q").value = "";
    drawHistory();
    render(entry);
  });
};
$("q").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && mode !== "fix" && mode !== "explain") { e.preventDefault(); $("ask").requestSubmit(); } };

/* ---------- showing results ---------- */
function badge(check, language) {
  if (!check) return null;
  if (check.unavailable) return el("p", { className: "badge warn", textContent: "Not tested: " + check.out });
  return el("p", { className: "badge " + (check.ok ? "ok" : "bad"),
    textContent: check.ok ? `✔ ${language ? "Compiled and ran" : "Ran"} without errors. Check that the output is what you wanted.`
      : "✖ This code still fails its test. See the output below." });
}
function runPanel(code, lang, sample, first) {
  const box = editor(code, lang + " code");
  const input = el("textarea", { className: "stdin", rows: 2, placeholder: "Program input, one value per line (optional)" });
  const out = el("pre", { className: "out", hidden: !first, textContent: first?.out || "" });
  const run = button("▶ Run", async () => {
    run.disabled = true;
    out.hidden = false;
    out.textContent = "Running…";
    const r = lang === "Python" ? await runLocal(box.value, "python", input.value)
      : lang === "SQL" ? await runLocal(`${sample.replace(/;?\s*$/, ";")}\n${box.value}`, "sql")
      : await compileRemote(lang, box.value, input.value);
    out.textContent = r.out;
    run.disabled = false;
  }, "primary");
  const ext = { Python: "py", SQL: "sql", C: "c", "C++": "cpp", Java: "java", JavaScript: "js", TypeScript: "ts", "C#": "cs", Go: "go", Rust: "rs", R: "r", PHP: "php", Swift: "swift" }[lang];
  const copy = button("Copy", async () => { await navigator.clipboard.writeText(box.value); copy.textContent = "Copied"; });
  return el("div", {}, box, lang !== "SQL" && input,
    el("div", { className: "row" }, run, copy, button("Download", () => download("code." + ext, box.value))), out);
}
const points = list => el("ul", {}, ...(list || []).map(x => el("li", { textContent: x })));
function tabs(panels) {
  const bar = el("div", { className: "tabs" }), body = el("div");
  panels.filter(Boolean).forEach(([name, node], i) => {
    node.hidden = i > 0;
    const tab = button(name, () => { [...body.children].forEach(c => c.hidden = c !== node); [...bar.children].forEach(c => c.classList.toggle("on", c === tab)); }, i ? "" : "on");
    bar.append(tab);
    body.append(node);
  });
  return el("div", {}, bar, body);
}
function render(entry) {
  current = entry;
  const r = entry.result;
  if (entry.mode === "practice") return renderPractice(r);
  const lang = entry.mode === "sql" ? "SQL" : "Python";
  $("result").replaceChildren(el("h2", { textContent: r.title }), el("p", { className: "muted prompt", textContent: entry.prompt }), badge(entry.check),
    tabs([
      r.code?.trim() && ["Code", el("div", {}, runPanel(r.code, lang, r.sampleData || "", entry.check),
        lang === "SQL" && el("details", {}, el("summary", { textContent: "Sample tables used" }), el("pre", { textContent: r.sampleData })))],
      ["Explanation", el("div", {}, points(r.explanation))],
      r.steps?.length && ["Flow chart", flowChart(r.steps)],
      r.code?.trim() && lang === "Python" && ["Other languages", convertPanel(entry)],
    ]));
}
function convertPanel(entry) {
  const out = el("div");
  const draw = language => {
    const c = entry.converted?.[language];
    if (!c) return out.replaceChildren();
    out.replaceChildren(el("h3", { textContent: language }), badge(c.check, language) || "", runPanel(c.result.code, language, "", c.check), points(c.result.explanation));
  };
  const pick = el("select", { ariaLabel: "Convert to" }, new Option("Convert to…", ""), ...LANGUAGES.map(l => new Option(l)));
  pick.onchange = () => {
    const language = pick.value;
    if (!language) return;
    if (entry.converted?.[language]) return draw(language);
    busy(async () => {
      const done = await generate({ kind: "write", language, schema: ANSWER,
        system: `You translate programs into ${language}, keeping the same behaviour and output. Return JSON only. code: one complete ${language} program that compiles by itself, standard library only, 4 space indents (Java: class Main, not public). sampleData and tests: empty. explanation: main differences from Python, for ${LEVELS[$("level").value]}. title and steps: short.`,
        messages: [{ role: "user", text: entry.result.code }] });
      (entry.converted ??= {})[language] = done;
      await vaults.updateEntry(vault, entry.id, { mode: entry.mode, prompt: entry.prompt, result: entry.result, check: entry.check, converted: entry.converted });
      draw(language);
    });
  };
  return el("div", {}, el("p", { className: "muted", textContent: "Compiling uses the free Wandbox service, so the code is sent to it." }), pick, out);
}
function renderPractice(p) {
  const box = editor(p.starter, "Your solution");
  const out = el("pre", { className: "out", hidden: true });
  const extra = el("div");
  const test = button("✔ Check my answer", async () => {
    test.disabled = true;
    out.hidden = false;
    out.textContent = "Testing…";
    const r = await runLocal(`${box.value}\n\n${p.tests}\nprint("All tests passed. Well done!")`, "check");
    out.textContent = r.out;
    test.disabled = false;
  }, "primary");
  $("result").replaceChildren(el("h2", { textContent: p.title }), el("p", { className: "prompt", textContent: p.problem }), box,
    el("div", { className: "row" }, test,
      button("Hint", () => extra.replaceChildren(el("p", { textContent: "💡 " + p.hint }))),
      button("Show solution", () => extra.replaceChildren(el("pre", { textContent: p.solution })))), out, extra);
}

const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
$("mic").hidden = !Speech;
$("mic").onclick = () => {
  const r = new Speech();
  r.lang = "en-IN";
  r.onresult = e => $("q").value += e.results[0][0].transcript;
  r.onerror = () => status("Allow the microphone to use voice typing.");
  r.start();
};

/* ---------- start ---------- */
// Remove the offline cache left by the earlier version of this site, if any.
navigator.serviceWorker?.getRegistration().then(r => r?.scope === new URL("./", location.href).href && r.unregister());
await vaults.purgeExpired();
profile = store.get("profile");
if (profile && (!GOOGLE_CLIENT_ID || profile.id !== "demo")) showLock(); else showLogin();
