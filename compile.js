// Python and SQL run inside the browser. Other languages are compiled by the free Wandbox service.
export const LANGUAGES = ["C", "C++", "Java", "JavaScript", "TypeScript", "C#", "Go", "Rust", "R", "PHP", "Swift"];
const WANDBOX = "https://wandbox.org/api/";
let catalog;

export function runLocal(code, lang, stdin = "", ms = 45000) {
  return new Promise(resolve => {
    const worker = new Worker("runner.js", { type: "module" });
    const done = result => { clearTimeout(timer); worker.terminate(); resolve(result); };
    const timer = setTimeout(() => done({ ok: false, out: `Stopped after ${ms / 1000} seconds. There may be an endless loop.` }), ms);
    worker.onmessage = e => done(e.data);
    worker.onerror = () => done({ ok: false, unavailable: true, out: "Python could not start. Check your internet and try again." });
    worker.postMessage({ code, lang, stdin });
  });
}

export async function compileRemote(language, code, stdin = "") {
  try {
    catalog ??= await (await fetch(WANDBOX + "list.json", { signal: AbortSignal.timeout(15000) })).json();
    const matches = catalog.filter(c => c.language === language);
    const compiler = matches.find(c => !c.name.includes("head")) || matches[0];
    if (!compiler) return { ok: false, unavailable: true, out: `The online compiler has no ${language} support.` };
    // Wandbox saves Java as prog.java, so the main class must not be public.
    if (language === "Java") code = code.replace(/\bpublic\s+(final\s+)?class\b/g, "$1class");
    const res = await fetch(WANDBOX + "compile.json", {
      method: "POST", signal: AbortSignal.timeout(60000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ compiler: compiler.name, code, stdin }),
    });
    if (!res.ok) throw new Error(res.status);
    const r = await res.json();
    const ok = String(r.status) === "0" && !r.signal;
    const out = [r.compiler_error, r.program_output, r.program_error, r.signal].filter(Boolean).join("\n").trim();
    return { ok, out: out.slice(0, 20000) || "(no output)" };
  } catch {
    catalog = undefined;
    return { ok: false, unavailable: true, out: "The online compiler could not be reached. The code was not checked." };
  }
}
