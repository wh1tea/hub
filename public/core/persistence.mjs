// Dual-mode loading: server API when available, browser storage for static hosting.

export function createDualStore({ api, storageKey, version, legacyKey, itemKey }) {
  let mode = "api";

  function saveLocal(data) {
    localStorage.setItem(storageKey, JSON.stringify({ version, ...data }));
  }

  function readLocal() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (saved) return saved;
    } catch {
      // Fall through to the previous single-list format.
    }
    if (legacyKey) {
      try {
        const legacy = JSON.parse(localStorage.getItem(legacyKey) ?? "null");
        if (legacy && Array.isArray(legacy[itemKey])) return { lists: [legacy] };
      } catch {
        // Ignore unreadable legacy data and start empty.
      }
    }
    return null;
  }

  async function load() {
    let response = null;
    try {
      response = await fetch(api);
    } catch {
      // No server (e.g. GitHub Pages or a file path): use local data.
    }

    if (response?.ok) {
      mode = "api";
      return await response.json();
    }
    if (response && response.status !== 404) {
      throw new Error(`Could not load: HTTP ${response.status}`);
    }
    mode = "local";
    return readLocal();
  }

  return {
    get mode() {
      return mode;
    },
    saveLocal,
    load,
  };
}
