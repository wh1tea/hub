// Hub shell: top-left page navigation, shared theme, and lazy page modules.

const PAGES = {
  task: { title: "Task", module: "./task.js" },
  vocabulary: { title: "Vocabulary", module: "./vocab.js" },
  ideas: { title: "Ideas", module: "./ideas.js" },
};

const ALIASES = { vocab: "vocabulary" };
const THEME_KEY = "hub.theme";
const root = document.documentElement;
const nav = document.querySelector("#pages");
const themeButton = document.querySelector("#theme");
const sections = new Map(
  [...document.querySelectorAll(".page")].map((section) => [
    section.dataset.page,
    section,
  ]),
);

let theme = root.dataset.theme;
const modules = new Map();

function applyTheme() {
  root.dataset.theme = theme;
  themeButton.textContent = theme === "dark" ? "Light" : "Dark";
  themeButton.setAttribute("aria-pressed", String(theme === "dark"));
}

themeButton.addEventListener("click", () => {
  theme = theme === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, theme);
  applyTheme();
});

applyTheme();

function parseHash() {
  const [rawPage, rawList] = location.hash.replace(/^#/, "").split("/");
  const key = rawPage || "task";
  const page = ALIASES[key] ?? key;
  return {
    page: PAGES[page] ? page : "task",
    listId: rawList ? decodeURIComponent(rawList) : null,
  };
}

async function loadModule(page) {
  if (!modules.has(page)) {
    const promise = import(PAGES[page].module).then(async (mod) => {
      await mod.init();
      return mod;
    });
    modules.set(page, promise);
    return { mod: await promise, fresh: true };
  }
  return { mod: await modules.get(page), fresh: false };
}

async function renderRoute() {
  const { page, listId } = parseHash();

  for (const [key, section] of sections) {
    section.hidden = key !== page;
  }
  for (const link of nav.querySelectorAll("a[data-page]")) {
    if (link.dataset.page === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = `${PAGES[page].title} · Hub`;

  try {
    const { mod, fresh } = await loadModule(page);
    if (listId) mod.focusList?.(listId);
    else if (!fresh) mod.refresh?.();
  } catch (error) {
    console.error(`Could not load ${page}:`, error);
  }
}

nav.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-page]");
  if (!link) return;
  // Clicking the already active page still refreshes its data.
  if (parseHash().page === link.dataset.page && !parseHash().listId) {
    renderRoute();
  }
});

window.addEventListener("hashchange", renderRoute);
renderRoute();
