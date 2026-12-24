// Background script. Three small jobs: open the side panel (from the icon or the button on a page),
// show "ON" on the icon while a tab is collecting, and send the tray to the research app.
// Chrome clears a tab's label by itself when that tab loads a new page.
importScripts("research.js", "transfer.js");

// The panel asks; the sending happens here, and carries on even if the panel is closed.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "transfer" || sender.tab) return; // Only from our own panel.
  transfer().catch((error) => console.warn("Research Collector transfer:", error));
});

// Clicking the icon also gives us temporary access to that tab (activeTab).
// open() must be called straight away, while Chrome still counts it as your click.
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId })
    .catch((error) => console.warn("Research Collector side panel:", error));
  // A panel that is already open needs to hear that it may now use this tab.
  chrome.runtime.sendMessage({ type: "invoked", windowId: tab.windowId })
    .catch(() => {}); // Nobody is listening while the panel is still opening.
});

// The round button a page shows after the panel is closed. Chrome allows opening the panel
// only straight away, while it still counts as your click.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "open-panel" || !sender.tab) return;
  chrome.sidePanel.open({ windowId: sender.tab.windowId })
    .catch((error) => console.warn("Research Collector side panel:", error));
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "badge" || !sender.tab) return;
  const tabId = sender.tab.id;
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#274d45" }); // --chat-accent-line
  chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
  chrome.action.setBadgeText({ tabId, text: message.collecting ? "ON" : "" });
});
