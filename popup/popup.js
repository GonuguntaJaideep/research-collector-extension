// The side panel: shows every saved passage and acts as the remote control for the current tab.
// The saved list comes straight from storage. Anything that touches a web page goes through
// that page's content script.

const byId = (id) => document.getElementById(id);
const tray = byId("tray");
const toggleButton = byId("toggle");
const toggleLabel = byId("toggle-label");
const noticeText = byId("notice");
const warningText = byId("warning");
const resultBox = byId("result");
const resultText = byId("result-text");
const changeButton = byId("change");
const sendButton = byId("send");
const sendLabel = byId("send-label");
const countText = byId("count");
const closeButton = byId("close");
const emptyState = byId("empty");
const hintText = byId("hint");
const list = byId("list");
const itemTemplate = byId("item-template");

let windowId;
let tabId;
let page = null; // The current tab's state, or null when we can't reach it.
let latestConnect = 0;
let sending = false;
let hasItems = false;
let drawing = Promise.resolve();
const cards = new Map(); // Passage ID -> its card, so the list updates without flashing.
const lines = new Map(); // Tab ID -> the open line to a page that is selecting.

const countOf = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function showMessage(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

// ---- The tray ----

// Saved pages: the current one first, then the most recently used.
async function loadPages() {
  const newest = (entry) => entry.passages.at(-1).timestamp || 0;
  return (await savedPages())
    .sort((a, b) => (b.key === page?.key) - (a.key === page?.key) || newest(b) - newest(a));
}

// ---- Where a passage came from ----

function whenText(date) {
  const now = new Date();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return time;
  const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return `${date.toLocaleDateString([], { day: "numeric", month: "short", year })}, ${time}`;
}

function showTime(element, timestamp) {
  const date = new Date(timestamp || NaN);
  if (Number.isNaN(date.getTime())) {
    element.textContent = "Date unknown";
    return;
  }
  element.textContent = whenText(date);
  element.dateTime = date.toISOString();
  element.title = date.toLocaleString([], { dateStyle: "full", timeStyle: "short" });
}

function showSource(card, entry, passage) {
  const source = sourceOf(entry, passage);
  const link = card.querySelector(".source");
  if (source.url) {
    link.href = source.url;
    link.title = `${source.title}\n${source.url}`;
  }
  card.querySelector(".source-title").textContent = source.title; // As text, never as HTML.
  card.querySelector(".source-domain").textContent = source.domain;
}

// Chrome won't follow a plain link to a local file from here, so open the tab ourselves.
function openFile(event) {
  const address = event.currentTarget.href;
  if (!address.startsWith("file:")) return;
  event.preventDefault();
  chrome.tabs.create({ url: address });
}

// ---- Cards ----

function showText(card, passage) {
  card.querySelector("figure").remove();
  card.querySelector("mark").textContent = passage.text || "(no text saved)";
}

// The preview loads from the website itself: only the address was saved.
function showImage(card, passage) {
  card.querySelector("blockquote").remove();
  card.querySelector(".remove").title = "Remove this image";
  card.querySelector(".remove").setAttribute("aria-label", "Remove this image");
  const preview = card.querySelector(".preview");
  const broken = card.querySelector(".broken");
  const caption = card.querySelector("figcaption");
  const { url = "", alt = "" } = passage.image ?? {};
  const address = url.startsWith("data:image/") ? url : parseAddress(url)?.href;
  const fail = () => { preview.hidden = true; broken.hidden = false; };
  caption.textContent = alt;
  caption.hidden = !alt;
  preview.alt = alt || "Collected image";
  preview.addEventListener("error", fail);
  if (address) preview.src = address;
  else fail();
}

function createCard(entry, passage) {
  const card = itemTemplate.content.firstElementChild.cloneNode(true);
  if (passage.type === "image") showImage(card, passage);
  else showText(card, passage);
  showSource(card, entry, passage);
  showTime(card.querySelector("time"), passage.timestamp);
  card.querySelector(".source").addEventListener("click", openFile);
  card.querySelector(".remove").addEventListener("click", () => removePassage(entry.key, passage.id));
  card.querySelector(".more").addEventListener("click", () => toggleCard(card));
  card.classList.add("new");
  card.addEventListener("animationend", () => card.classList.remove("new"));
  return card;
}

function toggleCard(card) {
  const open = card.classList.toggle("open");
  const more = card.querySelector(".more");
  more.textContent = open ? "Show less" : "Show more";
  more.setAttribute("aria-expanded", String(open));
}

// "Show more" appears only on passages that are actually cut off.
function markLongCards() {
  for (const card of cards.values()) {
    const quote = card.querySelector("blockquote");
    if (!quote) continue;
    const cutOff = quote.scrollHeight > quote.clientHeight + 1;
    card.querySelector(".more").hidden = !cutOff && !card.classList.contains("open");
  }
}

// Runs when the list changes, the panel is resized or the font arrives.
new ResizeObserver(markLongCards).observe(list);

function cardFor(entry, passage) {
  if (!cards.has(passage.id)) cards.set(passage.id, createCard(entry, passage));
  return cards.get(passage.id);
}

// One page's cards, newest first.
const cardsFor = (entry) => [...entry.passages].reverse().map((passage) => cardFor(entry, passage));

function renderSummary(pages) {
  const items = pages.flatMap((entry) => entry.passages);
  hasItems = items.length > 0;
  const pictures = items.filter((item) => item.type === "image").length;
  countText.textContent = `${countOf(items.length - pictures, "text")}, ${countOf(pictures, "image")}`;
  emptyState.hidden = hasItems;
  renderSend();
}

async function drawTray() {
  const pages = await loadPages();
  const ids = new Set(pages.flatMap((entry) => entry.passages.map((passage) => passage.id)));
  for (const id of cards.keys()) if (!ids.has(id)) cards.delete(id);

  const focused = document.activeElement;
  const scrolled = tray.scrollTop;
  list.replaceChildren(...pages.flatMap(cardsFor));
  tray.scrollTop = scrolled;
  markLongCards();
  if (focused?.isConnected) focused.focus({ preventScroll: true });
  renderSummary(pages);
}

// Redraws happen one at a time, so an older one can never land on top of a newer one.
function renderTray() {
  drawing = drawing.then(drawTray)
    .catch((error) => console.warn("Research Collector could not draw the list:", error));
  return drawing;
}

// Storage is changed here directly; every open page notices and drops the highlight.
async function deletePassage(key, id) {
  const entry = (await chrome.storage.local.get(key))[key];
  if (!entry) return;
  entry.passages = entry.passages.filter((passage) => passage.id !== id);
  if (entry.passages.length) await chrome.storage.local.set({ [key]: entry });
  else await chrome.storage.local.remove(key);
}

async function removePassage(key, id) {
  const buttons = () => [...list.querySelectorAll(".remove")];
  const position = buttons().indexOf(cards.get(id)?.querySelector(".remove"));
  try {
    await deletePassage(key, id);
  } catch (error) {
    console.warn("Research Collector could not remove a passage:", error);
    showMessage(warningText, "That item could not be removed. Try again.");
    return;
  }
  await renderTray();
  // Keep keyboard users where they were.
  buttons()[Math.min(position, buttons().length - 1)]?.focus({ preventScroll: true });
}

// ---- The current tab ----

function renderControls() {
  const collecting = Boolean(page?.collecting);
  toggleLabel.textContent = collecting ? "Stop" : "Select";
  toggleButton.classList.toggle("on", collecting);
  toggleButton.disabled = !page;
  if (!page) hintText.textContent = "Your collected passages will show up here.";
  else if (collecting) hintText.textContent = "Now drag over a sentence, or click an image.";
  else hintText.textContent = "Press Select, then drag over a sentence or click an image.";
}

function warningFor(state) {
  if (state.error) return state.error;
  if (!state.missing) return "";
  return `${countOf(state.missing, "saved item")} on this page could not be found to highlight. Nothing was lost.`;
}

// If this panel closes, Chrome drops the line: a page that is selecting offers a way back.
function holdLine(id) {
  if (lines.has(id)) return;
  const line = chrome.tabs.connect(id, { name: "panel" });
  line.onDisconnect.addListener(() => {
    void chrome.runtime.lastError; // A tab we never worked with has nobody to answer.
    lines.delete(id);
  });
  lines.set(id, line);
}

async function usePageState(state) {
  if (!state.ok) throw new Error("The page could not finish the request.");
  holdLine(tabId);
  const error = warningFor(state);
  page = state;
  showMessage(noticeText, "");
  showMessage(warningText, error);
  renderControls();
  await renderTray();
}

async function losePage(message) {
  page = null;
  showMessage(noticeText, message);
  showMessage(warningText, "");
  renderControls();
  await renderTray();
}

function sendToPage(type, id = tabId) {
  return chrome.tabs.sendMessage(id, { type });
}

// Ping first: a reply means the script is already in the page.
// No reply means we need to put it there.
async function connectToPage(id) {
  try {
    return await sendToPage("ping", id);
  } catch {
    const target = { tabId: id };
    await chrome.scripting.insertCSS({ target, files: ["styles/highlights.css"] });
    await chrome.scripting.executeScript({
      target,
      files: ["scripts/locator.js", "scripts/formatting.js", "scripts/images.js", "scripts/launcher.js", "scripts/content.js"],
    });
    return sendToPage("ping", id);
  }
}

function explainFailure(url = "") {
  if (url.startsWith("file:")) {
    return "Can't read this file. Turn on \"Allow access to file URLs\" in the extension's details.";
  }
  return "To collect on this page, click the Research Collector icon in Chrome's toolbar. Chrome's own pages and the Web Store are always blocked.";
}

// Points the panel at whichever tab is in front.
async function connect() {
  const request = ++latestConnect;
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!tab || request !== latestConnect) return;
  tabId = tab.id;
  try {
    const state = await connectToPage(tab.id);
    if (request !== latestConnect) return;
    if (!state.highlightsSupported) await losePage("This version of Chrome can't draw highlights. Please update it.");
    else await usePageState(state);
  } catch (error) {
    if (request !== latestConnect) return;
    console.debug("Research Collector could not connect:", error);
    await losePage(explainFailure(tab.url));
  }
}

// Sends a command to the page and redraws the panel from its answer.
async function runOnPage(type) {
  const request = latestConnect;
  try {
    const state = await sendToPage(type);
    if (request === latestConnect) await usePageState(state);
  } catch {
    if (request === latestConnect) await losePage("Lost contact with this page. Refresh it, then click the extension icon.");
  }
}

// ---- Sending to the research app ----

// The background script does the sending and writes down how it goes; we only show it.
const STUCK_AFTER = 30000;

function renderSend() {
  sendLabel.textContent = sending ? "Sending…" : "Send";
  sendButton.disabled = sending || !hasItems;
}

function describeTransfer(state, destination) {
  if (state.status === "sending") return "Sending…";
  if (state.status === "sent") {
    const where = state.workspace ? ` to "${state.workspace}"` : "";
    const kept = state.left ? ` ${countOf(state.left, "item")} could not be sent and stayed here.` : "";
    return `Sent ${countOf(state.count, "item")}${where}. They show up on the canvas when your app is open.${kept}`;
  }
  if (state.reason === "destination") return "Not sent: that workspace can't be found. Choose it again. Nothing was removed.";
  if (state.reason === "unreachable") return `Not sent: couldn't reach your app at ${destination?.base ?? "this computer"}. Is "npm run dev" running? Nothing was removed.`;
  return "Not sent: your app did not save it. Nothing was removed. Try again.";
}

const isStuck = (state) => state?.status === "sending" && Date.now() - state.at > STUCK_AFTER;

async function renderTransfer() {
  const { transfer, destination } = await chrome.storage.local.get(["transfer", "destination"]);
  const state = isStuck(transfer) ? { status: "failed" } : transfer;
  sending = state?.status === "sending";
  renderSend();
  resultBox.hidden = !state;
  if (!state) return;
  resultBox.classList.toggle("note-err", state.status === "failed");
  resultText.textContent = describeTransfer(state, destination);
  changeButton.hidden = sending || !destination;
}

const startTransfer = () => chrome.runtime.sendMessage({ type: "transfer" }).catch(() => {});

// The first send asks where to put things; after that one press is enough.
async function sendToWorkspace() {
  const { destination } = await chrome.storage.local.get("destination");
  if (!destination) return openSetup(startTransfer);
  sending = true;
  renderSend();
  await startTransfer();
}

// An old outcome is not news the next time the panel opens.
async function forgetOutcome() {
  const { transfer } = await chrome.storage.local.get("transfer");
  if (transfer && (transfer.status !== "sending" || isStuck(transfer))) await chrome.storage.local.remove("transfer");
}

// ---- Staying up to date ----

sendButton.addEventListener("click", sendToWorkspace);
changeButton.addEventListener("click", async () => {
  const { transfer } = await chrome.storage.local.get("transfer");
  openSetup(transfer?.reason === "destination" ? startTransfer : null);
});
closeButton.addEventListener("click", () => window.close());

toggleButton.addEventListener("click", () => runOnPage(page.collecting ? "stop" : "start"));

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.transfer || changes.destination) renderTransfer();
  // A passage was added or removed, here or in any tab.
  if (!Object.keys(changes).some((key) => key.startsWith(KEY_PREFIX))) return;
  renderTray();
  if (page) runOnPage("ping"); // Refreshes the "could not be highlighted" note.
});

chrome.tabs.onActivated.addListener((active) => {
  if (active.windowId !== windowId) return;
  connect();
});

// A reload or a new address in the front tab.
chrome.tabs.onUpdated.addListener((id, change) => {
  if (id === tabId && change.status === "complete") connect();
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "invoked" && message.windowId === windowId) connect();
  if (message?.type === "page-changed" && sender.tab?.id === tabId) runOnPage("ping");
});

async function init() {
  windowId = (await chrome.windows.getCurrent()).id;
  renderControls();
  await forgetOutcome();
  await renderTransfer();
  await connect();
  // Pages still showing a reopen button take it down now that the panel is back.
  for (const tab of await chrome.tabs.query({ windowId })) holdLine(tab.id);
}

init();
