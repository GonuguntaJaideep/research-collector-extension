// Describes where a passage is on the page, and finds it again later.
// Saving and finding must read the page's text the same way, so both live here.

(() => {
  if (window.researchLocator) return;

  const CONTEXT_LENGTH = 32; // Characters saved before and after a passage.
  const SKIPPED_TAGS = "script, style, noscript, textarea";

  const collapseSpaces = (text) => text.replace(/\s+/g, " ");

  // Reads the page's text as one long string, remembering where each piece came from.
  function readPage() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => node.parentElement?.closest(SKIPPED_TAGS)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
    });
    const nodes = []; // Each text node, and where it begins in the long string.
    let text = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      nodes.push({ node, offset: text.length });
      text += node.data;
    }
    return { nodes, text };
  }

  // Turns positions in the long string back into a Range on the page.
  function createRange(nodes, start, end) {
    const first = nodes.find(({ node, offset }) => start < offset + node.length);
    const last = nodes.find(({ node, offset }) => end <= offset + node.length);
    const range = document.createRange();
    range.setStart(first.node, start - first.offset);
    range.setEnd(last.node, end - last.offset);
    return range;
  }

  // Where a selected range begins and ends in the long string.
  function positionsOf(selected, nodes) {
    let start = -1;
    let end = -1;
    for (const { node, offset } of nodes) {
      if (!selected.intersectsNode(node)) continue;
      const from = node === selected.startContainer ? selected.startOffset : 0;
      const to = node === selected.endContainer ? selected.endOffset : node.length;
      if (to <= from) continue;
      if (start < 0) start = offset + from;
      end = offset + to;
    }
    return { start, end };
  }

  // Trims stray spaces off a selection, then returns:
  //   range   - exactly what to paint now
  //   locator - what will let us find it again after a reload
  function describe(selected) {
    const { nodes, text } = readPage();
    let { start, end } = positionsOf(selected, nodes);
    if (start < 0) return null;
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    if (start === end) return null;

    // Spaces and line breaks are collapsed so layout changes matter less.
    const before = collapseSpaces(text.slice(0, start));
    return {
      range: createRange(nodes, start, end),
      locator: {
        exact: collapseSpaces(text.slice(start, end)),
        prefix: before.slice(-CONTEXT_LENGTH),
        suffix: collapseSpaces(text.slice(end)).slice(0, CONTEXT_LENGTH),
        start: before.length,
      },
    };
  }

  // The page text with spaces collapsed, plus each character's original position.
  function collapseWithPositions(raw) {
    let text = "";
    const positions = [];
    let previousWasSpace = false;
    for (let i = 0; i < raw.length; i++) {
      const isSpace = /\s/.test(raw[i]);
      if (!(isSpace && previousWasSpace)) {
        text += isSpace ? " " : raw[i];
        positions.push(i);
      }
      previousWasSpace = isSpace;
    }
    return { text, positions };
  }

  // How many characters next to a match agree with what we saved.
  function contextScore(text, at, { exact, prefix, suffix }) {
    let before = 0;
    while (before < prefix.length && text[at - 1 - before] === prefix[prefix.length - 1 - before]) before++;
    let after = 0;
    while (after < suffix.length && text[at + exact.length + after] === suffix[after]) after++;
    return before + after;
  }

  // The same words can appear twice. Best surroundings win; old position breaks ties.
  function bestMatch(text, locator) {
    let best = null;
    for (let at = text.indexOf(locator.exact); at >= 0; at = text.indexOf(locator.exact, at + 1)) {
      const match = { at, score: contextScore(text, at, locator), distance: Math.abs(at - locator.start) };
      if (!best || match.score > best.score || (match.score === best.score && match.distance < best.distance)) {
        best = match;
      }
    }
    return best;
  }

  // Reads the page once and returns a function that finds any locator in it.
  function createFinder() {
    const page = readPage();
    const { text, positions } = collapseWithPositions(page.text);
    return (locator) => {
      const match = bestMatch(text, locator);
      if (!match) return null;
      const start = positions[match.at];
      const end = positions[match.at + locator.exact.length - 1] + 1;
      return createRange(page.nodes, start, end);
    };
  }

  // True while a painted range still covers the words we saved.
  function stillMatches(range, locator) {
    const strip = (text) => text.replace(/\s+/g, "");
    // range.toString() would include code hidden inside <style> or <script> tags.
    const copy = range.cloneContents();
    copy.querySelectorAll(SKIPPED_TAGS).forEach((element) => element.remove());
    return range.startContainer.isConnected && strip(copy.textContent) === strip(locator.exact);
  }

  window.researchLocator = { describe, createFinder, stillMatches };
})();
