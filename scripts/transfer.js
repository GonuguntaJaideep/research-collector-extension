// Sends the tray to the research app. Runs in the background script, so it needs no web page:
// it talks straight to the app's server. Items leave the tray only after the server says
// it has saved them.

const SEND_TIME_LIMIT = 15000;
let running = null;

const setTransfer = (state) => chrome.storage.local.set({ transfer: { ...state, at: Date.now() } });

async function postToApp(base, body) {
  let response;
  try {
    response = await fetch(`${base}/api/collect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      signal: AbortSignal.timeout(SEND_TIME_LIMIT),
    });
  } catch (error) {
    throw Object.assign(new Error(error.message), { reason: "unreachable" });
  }
  const answer = await response.json().catch(() => null);
  if (response.ok && Array.isArray(answer?.saved)) return answer;
  const reason = answer?.error === "unknown_destination" ? "destination" : "refused";
  throw Object.assign(new Error(`The app answered ${response.status}`), { reason });
}

// A finished send ends the session: every page stops selecting.
async function stopSelecting() {
  const tabs = await chrome.tabs.query({});
  // Most tabs have no script of ours and simply don't answer.
  await Promise.all(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, { type: "stop" }).catch(() => {})));
}

// Takes only the confirmed items out of the tray. Anything collected meanwhile stays.
async function removeSent(ids) {
  for (const { key } of await savedPages()) {
    const entry = (await chrome.storage.local.get(key))[key];
    if (!entry?.passages.some((passage) => ids.has(passage.id))) continue;
    entry.passages = entry.passages.filter((passage) => !ids.has(passage.id));
    if (entry.passages.length) await chrome.storage.local.set({ [key]: entry });
    else await chrome.storage.local.remove(key);
  }
}

async function runTransfer() {
  const { destination } = await chrome.storage.local.get("destination");
  const items = await itemsToSend();
  if (!destination || !items.length) return;
  await setTransfer({ status: "sending" });
  try {
    const answer = await postToApp(destination.base, { workspaceId: destination.workspaceId, items });
    const saved = new Set(answer.saved);
    await stopSelecting(); // First, so the panel sees it when the tray changes.
    await removeSent(saved);
    const left = items.filter((item) => !saved.has(item.id)).length;
    await setTransfer({ status: "sent", count: saved.size, left, workspace: answer.workspace });
  } catch (error) {
    console.warn("Research Collector could not send:", error.message);
    await setTransfer({ status: "failed", reason: error.reason ?? "unknown" });
  }
}

// A second press while one is on its way joins it instead of sending twice.
function transfer() {
  running ??= runTransfer().finally(() => { running = null; });
  return running;
}
