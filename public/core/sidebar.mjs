// Shared bottom-right floating ball and navigation panel for all three pages.

export function createSidebar() {
  const sidebar = document.querySelector("#sidebar");
  const toggle = document.querySelector("#lists-toggle");
  const titleEl = document.querySelector("#sidebar-title");
  const nav = document.querySelector("#sidebar-nav");
  let activeId = null;
  let onSelect = null;

  function setActive(id) {
    if (id === activeId) return;
    activeId = id;
    for (const link of nav.querySelectorAll("a[data-list]")) {
      if (link.dataset.list === id) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  }

  function setOpen(open) {
    sidebar.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute(
      "aria-label",
      open ? "Hide section navigation" : "Show section navigation",
    );
    toggle.textContent = open ? "×" : "☰";
  }

  function render(entries, title = "Lists") {
    titleEl.textContent = title;
    if (!entries.length) {
      const empty = document.createElement("li");
      empty.className = "nav-empty";
      empty.textContent = "No entries";
      nav.replaceChildren(empty);
      setActive(null);
      return;
    }
    nav.replaceChildren(
      ...entries.map((entry) => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.href = entry.href;
        link.dataset.list = entry.id;
        link.append(
          Object.assign(document.createElement("span"), {
            className: "nav-title",
            textContent: entry.title,
          }),
          Object.assign(document.createElement("span"), {
            className: "nav-count",
            textContent: String(entry.count),
          }),
        );
        item.append(link);
        return item;
      }),
    );
  }

  toggle.addEventListener("click", () => setOpen(sidebar.hidden));

  document.addEventListener("click", (event) => {
    if (!sidebar.hidden && !event.target.closest("#sidebar, #lists-toggle")) {
      setOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !sidebar.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });

  nav.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-list]");
    if (!link) return;
    setActive(link.dataset.list);
    setOpen(false);
    onSelect?.(link.dataset.list);
  });

  return {
    render,
    setOpen,
    setActive,
    isOpen: () => !sidebar.hidden,
    setHandler(fn) {
      onSelect = fn;
    },
    reset() {
      setOpen(false);
      setActive(null);
      onSelect = null;
    },
  };
}
