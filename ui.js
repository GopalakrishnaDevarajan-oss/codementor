// Small DOM helpers. AI text is only ever inserted as text, never as HTML.
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c !== null && c !== undefined && c !== false));
  return node;
}
export const button = (label, onclick, className = "") => el("button", { type: "button", textContent: label, onclick, className });

// Code box that keeps indentation: Tab inserts 4 spaces, Enter keeps the current indent.
export function editor(value, label) {
  const box = el("textarea", { className: "editor", value, spellcheck: false, wrap: "off", ariaLabel: label });
  box.rows = Math.min(28, Math.max(6, value.split("\n").length + 1));
  box.onkeydown = e => {
    const { selectionStart: a, selectionEnd: b } = box;
    let insert;
    if (e.key === "Tab" && !e.shiftKey) insert = "    ";
    else if (e.key === "Enter") {
      const line = box.value.slice(0, a).split("\n").pop();
      insert = "\n" + line.match(/^ */)[0] + (/[:{]\s*$/.test(line) ? "    " : "");
    } else return; // Shift+Tab still moves focus out of the box
    e.preventDefault();
    box.setRangeText(insert, a, b, "end");
  };
  return box;
}

export function flowChart(steps) {
  return el("div", { className: "flow" }, ...steps.map(s =>
    el("div", { textContent: s, className: /^(if|is|while|for each|repeat)\b|\?$/i.test(s) ? "if" : "" })));
}
