// Runs inside the web page. It owns everything that touches the page.
// Needs locator.js, formatting.js, images.js and launcher.js to be injected first.
// Wrapped in a function so injecting it twice can't clash or double up.

(() => {
  if (window.researchCollectorLoaded) return;
  window.researchCollectorLoaded = true;

  const { describe, createFinder, stillMatches } = window.researchLocator;
  const { toCleanHtml } = window.researchFormatting;
  const images = window.researchImages;
  const launcher = window.researchLauncher;

  const HIGHLIGHT_NAME = "research-collector"; // Must match highlights.css.
  const KEY_PREFIX = "page:";
  const RECHECK_DELAY = 500; // How soon after a page change we look again.
  const MAX_SEARCHES = 20; // Stop hunting for lost text on pages that never stop changing.
  const EDITABLE = "input, textarea, [contenteditable]:not([contenteditable='false'])";

  const ranges = new Map(); // Passage ID -> the Range that is painted yellow.
  const locators = new Map(); // Passage ID -> the saved description of its text.
  const unsaved = new Set(); // IDs painted but still on their way into storage.
  const pendingImages = new Map(); // The same, for images on their way into storage.
  let highlight; // One yellow "marker" that holds every range.
  let collecting = false;
  let selectionIsNew = false;
  let clickSeriesId = null; // Passage made by the current double/triple-click.
  let missing = 0; // Saved passages we could not find on the page.
  let lastError = "";
  let syncedKey = ""; // The address the highlights were last matched against.
  let searches = 0; // Automatic hunts for lost text so far.
  let recheckTimer = null;
  let queue = Promise.resolve();

  function highlightsSupported() {
    return typeof Highlight === "function" && Boolean(window.CSS?.highlights);
  }

  // Storage work runs one job at a time, so quick actions can't overwrite each other.
  function inTurn(job) {
    const result = queue.then(job);
    queue = result.catch((error) => console.warn("Research Collector:", error));
    return result;
  }

  // ---- Storage: one entry per page ----

  // The "#section" part of an address is the same page, except on sites that
  // use "#/" or "#!" for separate pages.
  function pageKey() {
    const url = new URL(location.href);
    if (!/^#[/!]/.test(url.hash)) url.hash = "";
    return KEY_PREFIX + url.href;
  }

  // Always read fresh: another tab may have changed the same page's entry.
  async function loadPage(key) {
    const stored = await chrome.storage.local.get(key);
    return stored[key] ?? { title: document.title, passages: [] };
  }

  async function savePage(key, page) {
    if (page.passages.length) await chrome.storage.local.set({ [key]: page });
    else await chrome.storage.local.remove(key);
  }

  async function storePassage(key, passage) {
    try {
      const page = await loadPage(key);
      page.title = document.title;
      page.passages.push(passage);
      await savePage(key, page);
      lastError = "";
    } catch (error) {
      // Don't leave a highlight that pretends the passage was saved.
      unpaint(passage.id);
      lastError = "The last selection could not be saved. Storage may be full.";
      tellPanel();
      throw error;
    } finally {
      unsaved.delete(passage.id);
    }
  }

  async function deletePassage(key, id) {
    const page = await loadPage(key);
    page.passages = page.passages.filter((passage) => passage.id !== id);
    await savePage(key, page);
  }

  // ---- Highlighting ----

  // Adds to the marker without touching the ranges already in it.
  function paint(id, range, locator) {
    highlight ??= new Highlight();
    CSS.highlights.set(HIGHLIGHT_NAME, highlight);
    highlight.add(range);
    ranges.set(id, range);
    locators.set(id, locator);
  }

  function unpaint(id) {
    if (!ranges.has(id)) return;
    highlight.delete(ranges.get(id));
    ranges.delete(id);
    locators.delete(id);
  }

  function contains(outer, inner) {
    return outer.compareBoundaryPoints(Range.START_TO_START, inner) <= 0 &&
      outer.compareBoundaryPoints(Range.END_TO_END, inner) >= 0;
  }

  // True for an exact repeat, or a selection that sits inside a highlight.
  // Partly overlapping selections are allowed.
  function isAlreadyHighlighted(range) {
    return [...ranges.values()].some((existing) => contains(existing, range));
  }

  // ---- Restoring ----

  // Makes the yellow on screen agree with what is saved for this address.
  async function syncHighlights() {
    const key = pageKey();
    const { passages } = await loadPage(key);
    syncedKey = key;
    const texts = passages.filter((passage) => passage.type !== "image");
    const saved = new Map(texts.map((passage) => [passage.id, passage]));

    // Drop highlights that were removed, belong to another address, or got redrawn.
    for (const [id, range] of ranges) {
      if (unsaved.has(id)) continue;
      if (!saved.has(id) || !stillMatches(range, saved.get(id).locator)) unpaint(id);
    }

    const lost = texts.filter((passage) => !ranges.has(passage.id));
    if (lost.length) {
      const find = createFinder();
      for (const passage of lost) {
        const range = find(passage.locator);
        if (range) paint(passage.id, range, passage.locator);
      }
    }
    const pictures = passages.filter((passage) => passage.type === "image").map((passage) => passage.image);
    const lostPictures = images.markAll([...pictures, ...pendingImages.values()]);
    missing = texts.filter((passage) => !ranges.has(passage.id)).length + lostPictures;
  }

  // ---- Keeping up with pages that redraw themselves ----

  function needsSync() {
    if (pageKey() !== syncedKey) return true;
    const redrawn = [...ranges].some(([id, range]) =>
      !unsaved.has(id) && !stillMatches(range, locators.get(id)));
    return redrawn || images.isStale() || (missing > 0 && searches < MAX_SEARCHES);
  }

  async function recheck() {
    if (!needsSync()) return;
    const moved = pageKey() !== syncedKey;
    const missingBefore = missing;
    if (moved) searches = 0;
    else if (missing > 0) searches++;
    await syncHighlights();
    if (moved || missing !== missingBefore) tellPanel();
  }

  // Saved passages can be removed from the side panel or another tab: repaint to match.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[pageKey()]) inTurn(syncHighlights);
  });

  // Busy pages change constantly, so changes are gathered into one check.
  const watcher = new MutationObserver(() => recheckSoon());

  function recheckSoon() {
    if (recheckTimer) return;
    recheckTimer = setTimeout(() => {
      recheckTimer = null;
      // The extension was reloaded or removed: this old copy should go quiet.
      if (!chrome.runtime?.id) watcher.disconnect();
      else inTurn(recheck);
    }, RECHECK_DELAY);
  }

  watcher.observe(document.documentElement, {
    childList: true, characterData: true, subtree: true, attributeFilter: ["src", "srcset"],
  });
  // A picture that finishes loading late may be one we are looking for.
  document.addEventListener("load", (event) => {
    if (event.target instanceof HTMLImageElement) recheckSoon();
  }, true);

  // ---- Turning a selection into a passage ----

  function isInEditable(node) {
    const element = node instanceof Element ? node : node.parentElement;
    return Boolean(element?.closest(EDITABLE)) || Boolean(element?.isContentEditable);
  }

  // crypto.randomUUID() is missing on plain http pages, so build our own.
  function createId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function readSelection() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    // Text selected inside a typing box belongs to the user's typing, not the page.
    if (document.activeElement?.matches("input, textarea")) return null;

    const selected = selection.getRangeAt(0);
    if (isInEditable(selected.startContainer) || isInEditable(selected.endContainer)) return null;

    const text = selection.toString().trim();
    const described = text && describe(selected);
    return described ? { text, ...described } : null;
  }

  // Where a passage came from. Read at the moment of selecting, and kept on the passage itself.
  function describeSource() {
    return { url: location.href, title: document.title.trim(), domain: location.hostname };
  }

  // Paints straight away, then saves in the background.
  function collectSelection() {
    if (!collecting || !selectionIsNew) return;
    selectionIsNew = false;
    const found = readSelection();
    if (!found) return;

    // Clear the blue selection, otherwise it hides the yellow underneath.
    window.getSelection().removeAllRanges();
    if (isAlreadyHighlighted(found.range)) return;

    const key = pageKey();
    const passage = {
      id: createId(),
      text: found.text,
      html: toCleanHtml(found.range),
      timestamp: Date.now(), // Date and time collected.
      source: describeSource(),
      locator: found.locator,
    };

    // A third click grows the double-clicked word into a paragraph:
    // swap the word for the paragraph.
    const wordId = clickSeriesId;
    if (ranges.has(wordId) && contains(found.range, ranges.get(wordId))) {
      unpaint(wordId);
      inTurn(async () => {
        await deletePassage(key, wordId);
        unpaint(wordId); // In case a restore repainted it while we waited.
      });
    }

    unsaved.add(passage.id);
    paint(passage.id, found.range, passage.locator);
    clickSeriesId = passage.id;
    inTurn(() => storePassage(key, passage));
  }

  // ---- Turning a clicked picture into an item ----

  async function saveImage(key, item) {
    try {
      const page = await loadPage(key);
      const isRepeat = page.passages.some((other) => other.image?.url === item.image.url);
      if (!isRepeat) await storePassage(key, item);
    } finally {
      pendingImages.delete(item.id);
      await syncHighlights();
    }
  }

  // Outlines straight away, then saves in the background.
  function collectImage(img) {
    const image = images.describe(img);
    if (!image) {
      lastError = "That image has no lasting web address, so it was not saved.";
      tellPanel();
      return;
    }
    if ([...pendingImages.values()].some((other) => other.url === image.url)) return;

    const key = pageKey();
    const item = { id: createId(), type: "image", image, timestamp: Date.now(), source: describeSource() };
    pendingImages.set(item.id, image);
    images.outline(img, image);
    inTurn(() => saveImage(key, item));
  }

  // ---- Watching the mouse and keyboard ----

  // No waiting: a zero delay only lets the browser finish updating the selection.
  const collectSoon = () => setTimeout(collectSelection, 0);

  const listeners = {
    // A plain click on a picture collects it, and the site doesn't get the click.
    // Ctrl, Shift or Alt clicks are left alone, so links can still be opened.
    click: (event) => {
      if (!event.isTrusted || event.button !== 0) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const img = images.imageAt(event.target);
      if (!img || !window.getSelection().isCollapsed) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      collectImage(img);
    },
    selectionchange: () => { selectionIsNew = true; },
    mouseup: (event) => {
      if (event.button !== 0) return;
      // event.detail counts clicks in a row. 1 (or a drag) starts afresh.
      if (event.detail <= 1) clickSeriesId = null;
      collectSoon();
    },
    // Keyboard selecting (Shift + arrows) finishes when Shift is let go.
    keyup: (event) => {
      if (event.key !== "Shift") return;
      clickSeriesId = null;
      collectSoon();
    },
  };

  // Reloading the extension leaves the old copy of this script running in open pages. It can't
  // save anything any more, so it must let go of the mouse the moment it notices.
  const isOrphaned = () => !chrome.runtime?.id;

  function retire() {
    removeListeners();
    watcher.disconnect();
    launcher.hide();
    collecting = false;
    for (const id of [...ranges.keys()]) unpaint(id);
  }

  // selectionchange only happens on the document. The rest are heard on the window, which comes
  // first, so a fresh copy gets the selection before any left-over copy can clear it.
  const targetOf = (type) => (type === "selectionchange" ? document : window);

  const guarded = Object.fromEntries(Object.entries(listeners).map(([type, listener]) => [
    type, (event) => (isOrphaned() ? retire() : listener(event)),
  ]));

  function removeListeners() {
    for (const [type, listener] of Object.entries(guarded)) {
      targetOf(type).removeEventListener(type, listener, true);
    }
  }

  // "true" = hear the event first, even if the website tries to swallow it.
  function startCollecting() {
    if (collecting) return;
    collecting = true;
    selectionIsNew = false; // Text selected before Start is not collected.
    for (const [type, listener] of Object.entries(guarded)) {
      targetOf(type).addEventListener(type, listener, true);
    }
    images.setCollecting(true);
    updateBadge();
  }

  function stopCollecting() {
    collecting = false;
    removeListeners();
    launcher.hide(); // A closed panel needs no way back once selecting is over.
    images.setCollecting(false);
    updateBadge();
  }

  // Only the background script may change the extension's icon, so ask it.
  function updateBadge() {
    chrome.runtime.sendMessage({ type: "badge", collecting })
      .catch((error) => console.warn("Research Collector icon label:", error));
  }

  // ---- Talking to the side panel ----

  // For news the panel can't see in storage. It may well be closed, which is fine.
  function tellPanel() {
    chrome.runtime.sendMessage({ type: "page-changed" }).catch(() => {});
  }

  async function getState() {
    searches = 0; // Asking from the panel gives lost text a fresh round of searching.
    await syncHighlights();
    return {
      ok: true,
      highlightsSupported: highlightsSupported(),
      collecting,
      key: pageKey(),
      missing,
      error: lastError,
    };
  }

  const commands = {
    ping: () => {},
    start: startCollecting,
    stop: stopCollecting,
  };

  // The side panel holds a line open to every page it has worked with. Closing the panel, by
  // any route, only puts it out of the way: a page that is selecting carries on, and shows a
  // button that brings the panel back.
  const panels = new Set();
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "panel") return;
    panels.add(port);
    launcher.hide();
    port.onDisconnect.addListener(() => {
      panels.delete(port);
      if (!panels.size && !isOrphaned() && collecting) launcher.show();
    });
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!Object.hasOwn(commands, message?.type)) return false;
    inTurn(async () => {
      if (message.type !== "ping") lastError = ""; // A save error stays until you do something else.
      await commands[message.type]();
      return getState();
    }).then(sendResponse, () => sendResponse({ ok: false }));
    return true; // The answer comes later.
  });
})();
