// Everything about pictures on a page: which clicks count, what we save, and the yellow
// outline around the ones already collected. Only addresses are kept, never image files.

(() => {
  if (window.researchImages) return;

  const MARK = "data-research-collected"; // Both names must match highlights.css.
  const ACTIVE = "data-research-collecting";
  const MIN_SIZE = 24; // Smaller than this is an icon, and its click belongs to the site.
  const MAX_INLINE = 4000; // Longer "data:" addresses are really whole image files.

  let marked = new Map(); // Outlined <img> -> the saved image it stands for.

  function imageAt(target) {
    if (!(target instanceof HTMLImageElement)) return null;
    const box = target.getBoundingClientRect();
    return box.width >= MIN_SIZE && box.height >= MIN_SIZE ? target : null;
  }

  function isLasting(address) {
    if (/^(https?|file):/.test(address)) return true;
    return address.startsWith("data:image/") && address.length <= MAX_INLINE;
  }

  // What gets saved, or null when the picture has no address that will still work later.
  function describe(img) {
    const url = img.currentSrc || img.src;
    if (!isLasting(url)) return null;
    return { url, src: isLasting(img.src) ? img.src : "", alt: img.alt.trim() };
  }

  // A site may serve another size of the same picture, so the plain address counts too.
  function isSame(img, saved) {
    if (img.currentSrc === saved.url || img.src === saved.url) return true;
    return Boolean(saved.src) && !saved.src.startsWith("data:") && img.src === saved.src;
  }

  function outline(img, saved) {
    img.setAttribute(MARK, "");
    marked.set(img, saved);
  }

  // Outlines exactly the images in the list. Returns how many of them aren't on the page.
  function markAll(list) {
    marked = new Map();
    const found = new Set();
    for (const img of document.images) {
      const matches = list.filter((saved) => isSame(img, saved));
      if (!matches.length) img.removeAttribute(MARK);
      else outline(img, matches[0]);
      matches.forEach((saved) => found.add(saved));
    }
    return list.filter((saved) => !found.has(saved)).length;
  }

  // True when the page has redrawn or swapped a picture we had outlined.
  const isStale = () => [...marked].some(([img, saved]) =>
    !img.isConnected || !img.hasAttribute(MARK) || !isSame(img, saved));

  const setCollecting = (on) => document.documentElement.toggleAttribute(ACTIVE, on);

  window.researchImages = { imageAt, describe, outline, markAll, isStale, setCollecting };
})();
