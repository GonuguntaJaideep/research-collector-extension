// The one-time setup: which app and which workspace receive research. The answer is
// remembered, so the app does not need to be open afterwards.

const DEFAULT_APP = "http://localhost:3000";
const setupForm = document.getElementById("setup");
const addressInput = document.getElementById("app-address");
const workspaceField = document.getElementById("workspace-field");
const workspaceSelect = document.getElementById("workspace");
const setupMessage = document.getElementById("setup-message");
const setupSave = document.getElementById("setup-save");
let afterSetup = null;
let foundAt = ""; // The app address the listed workspaces came from.

function say(message) {
  setupMessage.textContent = message;
  setupMessage.hidden = !message;
}

// Only an app on this computer: the extension asks Chrome for no wider access than that.
function appAddress(text) {
  try {
    const url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `http://${text.trim()}`);
    return url.protocol === "http:" && url.hostname === "localhost" ? url.origin : "";
  } catch {
    return "";
  }
}

function showStep(found) {
  foundAt = found;
  workspaceField.hidden = !found;
  setupSave.textContent = found ? "Save" : "Find workspaces";
}

async function findWorkspaces() {
  const base = appAddress(addressInput.value);
  if (!base) return say("Use the address of the app on this computer, like http://localhost:3000");
  say("Looking for your workspaces…");
  setupSave.disabled = true;
  try {
    const response = await fetch(`${base}/api/collect`, { credentials: "omit", signal: AbortSignal.timeout(15000) });
    const answer = response.ok ? await response.json() : null;
    if (!Array.isArray(answer?.workspaces)) return say("That address answered, but it isn't your research app.");
    if (!answer.workspaces.length) return say("Open your research app in Chrome once, then press Find workspaces again.");
    workspaceSelect.replaceChildren(...answer.workspaces.map((w) => new Option(w.name, w.id)));
    const { destination } = await chrome.storage.local.get("destination");
    const keep = answer.workspaces.some((w) => w.id === destination?.workspaceId);
    workspaceSelect.value = keep ? destination.workspaceId : answer.workspaces[0].id;
    showStep(base);
    say("");
    workspaceSelect.focus();
  } catch {
    say("Couldn't reach your app. Start it with \"npm run dev\", then try again.");
  } finally {
    setupSave.disabled = false;
  }
}

async function saveDestination() {
  const name = workspaceSelect.selectedOptions[0].textContent;
  await chrome.storage.local.set({ destination: { base: foundAt, workspaceId: workspaceSelect.value, name } });
  await chrome.storage.local.remove("transfer");
  setupForm.hidden = true;
  afterSetup?.();
}

// `then` runs after saving, for example the send that needed a destination.
async function openSetup(then) {
  afterSetup = then;
  const { destination } = await chrome.storage.local.get("destination");
  addressInput.value = destination?.base ?? DEFAULT_APP;
  showStep("");
  say("");
  setupForm.hidden = false;
  await findWorkspaces();
}

setupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (foundAt && foundAt === appAddress(addressInput.value)) saveDestination();
  else findWorkspaces();
});
addressInput.addEventListener("input", () => showStep(""));
document.getElementById("setup-cancel").addEventListener("click", () => { setupForm.hidden = true; });
