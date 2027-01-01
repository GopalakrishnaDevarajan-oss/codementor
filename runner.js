// Runs Python (and SQL through Python's sqlite3) in a separate worker so a loop can be stopped.
import { loadPyodide } from "https://cdn.jsdelivr.net/npm/pyodide@314.0.8/pyodide.mjs";

const SQL = `
import sqlite3
def _run(script):
    db, buf, rows_out = sqlite3.connect(":memory:"), "", []
    def execute(statement):
        cur = db.execute(statement)
        if cur.description:
            rows_out.append(" | ".join(d[0] for d in cur.description))
            rows_out.extend(" | ".join(map(str, r)) for r in cur.fetchmany(100))
    # Split into statements at semicolons, even when several share a line.
    for ch in script:
        buf += ch
        if ch == ";" and sqlite3.complete_statement(buf):
            execute(buf)
            buf = ""
    if buf.strip():
        execute(buf)
    print("\\n".join(rows_out) or "Done. No rows to show.")
_run(SCRIPT)
`;

let runtime, out = "";
const add = s => { if (out.length < 20000) out += s + "\n"; };

function lockDown() {
  const blocked = () => { throw new Error("blocked in the test run"); };
  for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "indexedDB", "caches", "importScripts"]) {
    Object.defineProperty(self, name, { value: blocked, configurable: false });
  }
}

onmessage = async ({ data: { code, lang, stdin = "" } }) => {
  out = "";
  let ok = true;
  try {
    const py = await (runtime ??= loadPyodide({ stdout: add, stderr: add }));
    const globals = py.toPy({});
    if (lang === "check") {
      // Compile first, then test-run with network and browser storage switched off.
      globals.set("SCRIPT", code);
      await py.runPythonAsync("compile(SCRIPT, 'code', 'exec')", { globals });
      await py.loadPackagesFromImports(code);
      lockDown();
      await py.runPythonAsync(code, { globals });
    } else if (lang === "sql") {
      await py.loadPackage("sqlite3").catch(() => {});
      globals.set("SCRIPT", code);
      await py.runPythonAsync(SQL, { globals });
    } else {
      await py.loadPackagesFromImports(code);
      globals.set("STDIN", stdin);
      await py.runPythonAsync("import sys, io\nsys.stdin = io.StringIO(STDIN)", { globals });
      await py.runPythonAsync(code, { globals });
    }
  } catch (e) {
    ok = false;
    add(String(e.message || e).split("\n").slice(-6).join("\n"));
  }
  postMessage({ ok, out: out.trim() || "(no output)" });
};
