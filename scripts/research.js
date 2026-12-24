// Reading what has been collected. Shared by the side panel and the background script,
// so both describe a saved passage in exactly the same way.

const KEY_PREFIX = "page:";

// Every saved page that still has something on it.
async function savedPages() {
  const stored = await chrome.storage.local.get(null);
  return Object.entries(stored)
    .filter(([key, entry]) => key.startsWith(KEY_PREFIX) && entry?.passages?.length)
    .map(([key, entry]) => ({ key, ...entry }));
}

// Only real web and file addresses may become links.
function parseAddress(address) {
  try {
    const url = new URL(address);
    return ["http:", "https:", "file:"].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

// Passages saved before metadata existed borrow what their page entry knows.
function sourceOf(entry, passage) {
  const saved = passage.source ?? { title: entry.title };
  const url = parseAddress(saved.url) ?? parseAddress(entry.key.slice(KEY_PREFIX.length));
  const host = saved.domain || url?.hostname || "";
  const fallback = url?.protocol === "file:" ? "Local file" : "Unknown website";
  return {
    url: url?.href ?? "",
    title: saved.title?.trim() || "Untitled page",
    domain: host.replace(/^www\./, "") || fallback,
  };
}

// Everything collected, oldest first, with missing details already filled in.
async function itemsToSend() {
  const pages = await savedPages();
  return pages
    .flatMap((entry) => entry.passages.map((passage) => ({
      id: passage.id,
      type: passage.type === "image" ? "image" : "text",
      text: passage.text ?? "",
      html: passage.html ?? "",
      image: passage.image ?? null,
      timestamp: passage.timestamp || 0,
      source: sourceOf(entry, passage),
    })))
    .sort((a, b) => a.timestamp - b.timestamp);
}
