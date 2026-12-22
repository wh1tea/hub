# Hub

A single local app combining **Task**, **Vocabulary** and **Ideas**. Switch pages
from the top-left navigation (`Task / Vocabulary / Ideas`); each page keeps its
existing behaviour, data format and import/export workflow.

## Run

    start.bat          # or: npm start / node server.mjs

Then open <http://127.0.0.1:2027/>. Requires Node.js 18 or newer; no dependencies
to install. Set `PORT` to override the default port.

## Navigation

| Link | Hash route | Page module |
| --- | --- | --- |
| Task | `#task` (or `#task/<listId>`) | `public/task.js` |
| Vocabulary | `#vocabulary` (or `#vocabulary/<listId>`) | `public/vocab.js` |
| Ideas | `#ideas` | `public/ideas.js` |

Page switching is client-side; the active page is loaded once and refreshed when
you return to it. Theme (`hub.theme`) is shared across all three pages.

## How data is stored

Local data lives under `data/`, which is ignored by git and re-read on every
request. Each file can also be edited by hand and refreshed in the browser.

    data/task/*.json    one task list per file: { version, id, title, steps }
    data/vocab/*.json   one vocabulary list per file: { version, id, title, words }
    data/ideas.json     single ideas document: { version, ideas }

On first run, `data/ideas.json` adopts `seed/ideas.json` (the migrated legacy
ideas) if no local file exists. Mutations are serialized and written through an
atomic temp-file replace, so a crash cannot leave a half-written file.

## APIs

| Prefix | Endpoints |
| --- | --- |
| `/api/task/lists` | `GET`, `PUT /:id`, `POST /:id/steps`, `PATCH /:id/steps/:stepId` |
| `/api/vocab/lists` | `GET`, `PUT /:id`, `POST /:id/words`, `PATCH /:id/words/:wordId` |
| `/api/ideas` | `GET`, `POST`, `PUT`, `PATCH /:id`, `DELETE /:id` |

## Offline / static hosting (GitHub Pages)

`public/` is a self-contained static site: `index.html`, `style.css`, `app.js`
and the three page modules. On a static host there is no API, so each page falls
back to browser `localStorage` using its original storage keys
(`task.lists`, `vocabulary.lists`, `ideas.items`). Export on one device, copy the
JSON file, and Import it on another.

## Layout

    server.mjs              static files + namespaced APIs on port 2027
    src/server/http.mjs     shared HTTP and storage helpers
    src/server/task.mjs     task API
    src/server/vocab.mjs    vocabulary API
    src/server/ideas.mjs    ideas API
    public/                 static SPA (top-left navigation + three pages)
    seed/ideas.json         initial ideas adopted on first run
    data/                   local data (ignored by git)
    start.bat               launch and open the browser
