// The round button in a page's top right corner that brings a closed side panel back.
// It lives in its own closed box, styled directly, so the website's styles can't reach it.

(() => {
  const TAG = "research-collector-launcher";
  let host = null;

  const style = (element, rules) => {
    for (const [name, value] of Object.entries(rules)) element.style.setProperty(name, value, "important");
  };

  // Tabler's layout-sidebar-right-expand (MIT): the chevron points left, towards opening.
  function icon() {
    const make = (name) => document.createElementNS("http://www.w3.org/2000/svg", name);
    const svg = make("svg");
    const attributes = {
      viewBox: "0 0 24 24", width: "20", height: "20", fill: "none", stroke: "currentColor",
      "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    };
    for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value);
    for (const d of [
      "M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2l0 -12",
      "M15 4v16",
      "M10 10l-2 2l2 2",
    ]) {
      const path = make("path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  }

  function open(event) {
    if (!event.isTrusted) return; // Only a real click, never one made up by the website.
    if (!chrome.runtime?.id) return hide(); // Left over from before the extension was reloaded.
    chrome.runtime.sendMessage({ type: "open-panel" })
      .catch((error) => console.warn("Research Collector could not reopen:", error));
  }

  function show() {
    if (host?.isConnected) return;
    host = document.createElement(TAG);
    style(host, { all: "initial", position: "fixed", top: "16px", right: "16px", "z-index": "2147483647" });
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Open Research Collector";
    button.setAttribute("aria-label", button.title);
    // Colours match popup/tokens.css.
    style(button, {
      all: "initial", display: "grid", "place-items": "center", width: "40px", height: "40px",
      "box-sizing": "border-box", border: "1px solid #dcdcdc", "border-radius": "50%",
      background: "#ffffff", color: "#767676", cursor: "pointer",
      "box-shadow": "0 1px 2px rgb(0 0 0 / 0.08), 0 4px 14px rgb(0 0 0 / 0.14)",
    });
    const tint = (colour) => () => style(button, { background: colour });
    button.addEventListener("pointerenter", tint("#eef1f0"));
    button.addEventListener("pointerleave", tint("#ffffff"));
    button.addEventListener("focus", () => {
      if (button.matches(":focus-visible")) style(button, { outline: "2px solid #274d45", "outline-offset": "2px" });
    });
    button.addEventListener("blur", () => style(button, { outline: "none" }));
    button.addEventListener("click", open);
    button.append(icon());
    host.attachShadow({ mode: "closed" }).append(button);
    document.documentElement.append(host);
  }

  function hide() {
    host?.remove();
    host = null;
  }

  // A button left behind by an earlier copy of the extension no longer works.
  document.querySelectorAll(TAG).forEach((old) => old.remove());

  window.researchLauncher = { show, hide };
})();
