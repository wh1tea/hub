# Hub

A single local app combining **Task**, **Vocabulary**, **Ideas** and **Log**.
Switch pages from the top-left navigation (`Task / Vocabulary / Ideas / Log`).
All pages share the same controls: a fixed bottom-right ball that opens a
navigation panel, Import/Export, and an add form; each page keeps its own data
format. On the Log page every added entry is automatically stamped with the
current local time (`HH:mm YYYY/MM/DD`).

## Run

    start.bat          # or: npm start / node server.mjs

Then open <http://127.0.0.1:2027/>. Requires Node.js 18 or newer; no dependencies
to install. Set `PORT` to override the default port.

## Navigation

| Link | Hash route | Bottom-right panel | Page module |
| --- | --- | --- | --- |
| Task | `#task` (or `#task/<listId>`) | Lists | `public/pages/task.mjs` |
| Vocabulary | `#vocabulary` (or `#vocabulary/<listId>`) | Lists | `public/pages/vocab.mjs` |
| Ideas | `#ideas` (or `#ideas/<status>`) | Statuses (filter) | `public/pages/ideas.mjs` |
| Log | `#log` (or `#log/<listId>`) | Lists | `public/pages/log.mjs` |

Page switching is client-side; the active page is loaded once and refreshed when
you return to it. Theme (`hub.theme`), the floating ball and the navigation panel
are shared by all three pages.

On the Task page the default locked view shows each step title as a link to its
`link` field (opened in a new tab); unlock to edit text and links inline.

## How data is stored

Local data lives under `data/`, which is ignored by git and re-read on every
request. Each file can also be edited by hand and refreshed in the browser.

    data/task/*.json    one task list per file: { version, id, title, steps }
    data/vocab/*.json   one vocabulary list per file: { version, id, title, words }
    data/ideas.json     single ideas document: { version, ideas }
    data/log/*.json     one log list per file: { version, id, title, entries }

On first run, `data/ideas.json` adopts `seed/ideas.json` (the migrated legacy
ideas) if no local file exists. Mutations are serialized and written through an
atomic temp-file replace, so a crash cannot leave a half-written file.

## APIs

| Prefix | Endpoints |
| --- | --- |
| `/api/task/lists` | `GET`, `PUT /:id`, `POST /:id/steps`, `PATCH /:id/steps/:stepId` |
| `/api/vocab/lists` | `GET`, `PUT /:id`, `POST /:id/words`, `PATCH /:id/words/:wordId` |
| `/api/ideas` | `GET`, `POST`, `PUT`, `PATCH /:id`, `DELETE /:id` |
| `/api/log/lists` | `GET`, `PUT /:id`, `POST /:id/entries`, `PATCH /:id/entries/:entryId` |

## Offline / static hosting (GitHub Pages)

`public/` is a self-contained static site: `index.html`, `style.css`, `app.js`,
`core/` and `pages/`. On a static host there is no API, so each page falls back
to browser `localStorage` using its original storage keys
(`task.lists`, `vocabulary.lists`, `ideas.items`, `log.lists`). Export on one
device, copy the JSON file, and Import it on another.

## Layout

    server.mjs                  static files + namespaced APIs on port 2027
    src/server/http.mjs         shared HTTP and storage helpers
    src/server/list-store.mjs   shared multi-list API store (task + vocabulary)
    src/server/task.mjs         task domain rules and routes
    src/server/vocab.mjs        vocabulary domain rules and routes
    src/server/ideas.mjs        ideas API
    src/server/log.mjs          log domain rules and routes (auto timestamp)
    public/index.html           SPA shell and page markup
    public/style.css            shared styles
    public/app.js               router, theme, sidebar wiring
    public/core/                http, text, status, sidebar, list-page controller
    public/pages/               task, vocab, ideas and log page modules
    seed/ideas.json             initial ideas adopted on first run
    data/                       local data (ignored by git)
    start.bat                   launch and open the browser
