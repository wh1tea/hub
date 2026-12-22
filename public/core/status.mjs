// Shared status line helper.

export function createStatus(statusEl) {
  return (message, isError = false) => {
    statusEl.textContent = message;
    statusEl.dataset.error = isError ? "true" : "false";
  };
}
