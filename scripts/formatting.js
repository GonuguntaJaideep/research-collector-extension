// Makes a clean copy of a selection's basic formatting.
// Website HTML is untrusted, so we never keep it as-is: we build a new copy
// using only the tags listed here, and no attributes except safe link addresses.

(() => {
  if (window.researchFormatting) return;

  const KEPT = new Set([
    "A", "B", "BLOCKQUOTE", "BR", "CODE", "DIV", "EM", "H1", "H2", "H3", "H4", "H5", "H6",
    "I", "LI", "OL", "P", "PRE", "S", "STRONG", "SUB", "SUP", "TABLE", "TBODY", "TD",
    "TH", "THEAD", "TR", "U", "UL",
  ]);
  // Removed together with everything inside them. Images are out of scope for V1.
  const DROPPED = "script, style, noscript, template, iframe, object, embed, svg, canvas, img, video, audio, input, textarea, select";
  const SAFE_LINKS = ["http:", "https:", "mailto:"];

  function safeAddress(link) {
    try {
      const url = new URL(link.getAttribute("href"), document.baseURI);
      return SAFE_LINKS.includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  // An empty element of the same tag, with no attributes from the website.
  function cleanShell(source, scratch) {
    const copy = scratch.createElement(source.tagName.toLowerCase());
    if (source.tagName === "A" && source.hasAttribute("href")) {
      const address = safeAddress(source);
      if (address) copy.setAttribute("href", address);
    }
    return copy;
  }

  function copyClean(source, target, scratch) {
    for (const child of source.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        target.append(scratch.createTextNode(child.data));
      } else if (child.nodeType === Node.ELEMENT_NODE && !child.matches(DROPPED)) {
        if (KEPT.has(child.tagName)) {
          const copy = cleanShell(child, scratch);
          copyClean(child, copy, scratch);
          target.append(copy);
        } else {
          copyClean(child, target, scratch); // Unknown tag: keep only its contents.
        }
      }
    }
  }

  function toCleanHtml(range) {
    // A detached document: nothing in it can load or run.
    const scratch = document.implementation.createHTMLDocument("");
    const holder = scratch.createElement("div");
    copyClean(range.cloneContents(), holder, scratch);

    // A selection inside a bold word or heading doesn't include that tag, so add it back.
    let around = range.commonAncestorContainer;
    if (around.nodeType === Node.TEXT_NODE) around = around.parentElement;
    for (; around && around !== document.body; around = around.parentElement) {
      if (!KEPT.has(around.tagName) || around.tagName === "DIV") continue;
      const wrapper = cleanShell(around, scratch);
      wrapper.append(...holder.childNodes);
      holder.append(wrapper);
    }
    return holder.innerHTML.trim();
  }

  window.researchFormatting = { toCleanHtml };
})();
