# ScriptedLines — Build Progress & Multi-Developer Tracker

> **Last Updated:** 2026-12-26  
> **Runtime:** Unified Node.js 22 (Express 5 + Vite / React 19) on port `3000`  
> **Reference Backend:** `/backend/` (original Python FastAPI / SQLAlchemy kept untouched as reference)  
> **Documentation Hub:** [`/docs/index.html`](/docs/index.html) (`admin.html`, `developer.html`, `user.html`)

---

## Status Legend

| Badge | Meaning |
| --- | --- |
| **Complete** | Implemented, wired end-to-end, and safe to build on top of. |
| **Migrated / In-Memory** | Working end-to-end against the Node.js Express API using the in-memory store (`server/store.js`). Needs database persistence before production. |
| **Partial / Shell** | UI shell or partial backend route exists; core domain logic or sub-tabs are still pending. |
| **Planned** | Scoped in `second_phase.md` or `docs/NEXT_STEPS.md`, not yet started. |

---

## Stage-by-Stage Build Progress

| Stage | Area | Status | Notes & Key Files |
| --- | --- | --- | --- |
| **Stage 0** | GitHub Import Migration (Node/Express + Vite) | **Complete** | Unified root `package.json`, `server/index.js` (Express 5 + Vite middleware in dev, `frontend/dist` in prod), `frontend/vite.config.js` (`0.0.0.0:3000`), `metadata.json`. |
| **Stage 1** | Auth, RBAC & Multi-Tenant Accounts | **Migrated / In-Memory** | HS256 JWT + SHA-256 prehash + `bcryptjs`. Roles: `owner`, `admin`, `draftsman`, `viewer`, `scriptedlines_admin`. Tenant isolation returns `404` on cross-company non-admin access; `scriptedlines_admin` has read-only cross-company access (`403` on writes). Files: `server/auth.js`, `server/routes/users.js`, `server/routes/companies.js`. |
| **Stage 1B** | Direct Admin Access & Demo Role Switcher | **Complete (Dev/Demo)** | Auto quick-login to `owner` (`admin@scriptedlines.com`) via `RequireAuth.jsx` when not explicitly signed out. Role switcher on Login page and in `UserMenu.jsx`. Gated by `DISABLE_DEMO_ACCESS` (`GET /api/users/demo-status`, `POST /api/users/quick-session`). |
| **Stage 1C** | Account Settings & Company Admin UI | **Complete** | Wired in `frontend/src/pages/ProjectsPage/components/UserMenu.jsx`: Account Settings (`PUT /api/users/:id`), Company Details (`GET/PUT /api/companies/:id`), Join Code (`GET` + `POST .../regenerate`), and Team & Roles (`GET /api/companies/:id/users` + `PUT /api/users/:id`). |
| **Stage 2** | Projects Space & Archive Lifecycle | **Migrated / In-Memory** | Project sidebar, create/edit wizard, archive/restore dialogs, drawing explorer, drawing CRUD, revisions, search/filter. Files: `server/routes/projects.js`, `server/routes/drawings.js`, `frontend/src/pages/ProjectsPage/*`. |
| **Stage 3** | Material Catalog & CSV Seed Pipeline | **Migrated / In-Memory** | Zero-dependency RFC-4180 parser (`server/csvLoader.js`) loading real Formica seeds: `formica_na_laminates.csv` (390 laminates) and `formica_laminate_options.csv` (1,820 variants), plus 7 core substrates and 8 sample library products. Routes: `server/routes/laminates.js`, `server/routes/cores.js`, `server/routes/products.js`. |
| **Stage 4** | Project Setup (Materials & Hardware) | **Partial / Shell** | Laminates and Core substrates tabs are functional. **11 of 13 material sub-tabs and 5 of 5 hardware sub-tabs** in `frontend/src/components/ProjectSetup.jsx` are UI shells awaiting schemas/APIs. |
| **Stage 5** | CAD Workspace & Paper Space | **Migrated / In-Memory** | Interactive scaled Paper Space (`Elevation` / `Plan` / `Section`), drag-and-drop & click-to-add (`+`) product placement persisted via `/api/drawings/:id/products`, drag/resize/rotate/flip/duplicate/delete, drafting grid & snap, CAD shapes (`wall`, `line`, `rectangle`, `circle`), `text` notes, auto-scaled `dim_linear` dimensions, multi-page sheets, undo/redo, live SVG Title Block, and iframe-safe SVG / printable HTML exports. Files: `PaperSpace.jsx`, `ProductGraphic.jsx`, `Workspace.jsx`, `drawingScale.js`. |
| **Stage 5B** | CADCraft Studio (Web AutoCAD-like + AI) | **Migrated / In-Memory** | Separate **CADCraft Studio** tab inside Projects + fullscreen `/cadcraft/:projectId` route + `CAD` buttons on drawings and Workspace top bar. High-DPI HTML5 Canvas 2D vector engine inspired by `storytold/cadcraft`'s command-driven workflow: CLI aliases/history (`L`, `REC`, `C`, `A`, `T`, `D`, `M`, `CO`, `RO`, `SC`, `MI`, `O`, `AR`, `ZE`, `U`, `REDO`), relative/polar coords, adaptive grid, OSNAP (`END`/`MID`/`CEN`/`QUAD`), ORTHO, hot grips (`Space` cycles Stretch/Move/Rotate/Scale/Mirror), layers, properties, Model/Layout1 toggle, ASCII DXF import/export, SVG/printable HTML export, ScriptedLines drawing importer, and server-side **Gemini AI Co-Drafter** (`POST /api/cadcraft/:projectId/ai` via `@google/genai` `gemini-helium`, requires `GEMINI_API_KEY`). Files: `server/gemini.js`, `server/routes/cadcraft.js`, `frontend/src/components/cadcraft/*`, `frontend/src/pages/CadCraftPage.jsx`. |
| **Stage 5C** | Upstream Web Bridge, AI Suggestions & End-to-End Pipeline | **Migrated / In-Memory** | Added **Upstream Web View** inside CADCraft Studio tracking `storytold/cadcraft`'s live `main` branch commit & release (`GET /api/cadcraft/upstream/status`) with real `?host=parent` `postMessage` DXF bridge (`CADCRAFT_WEB_URL`), **Proactive AI Suggestions** (`POST /api/cadcraft/:projectId/ai-suggest`) with auto-analyze toggle and one-click Apply Fix cards, and **Pipeline & Compliance** tab covering: Requirements + AI Generate, Draft/Review Version Control with geometric Diff & Restore, live **LEED / FSC / FR / CARB P2** compliance rule engine & checklist, shareable public **Client Review Portal** (`/client-review/:token`), Feedback Loop linked to CADCraft AI, and multi-gate Approvals & Final Release lock with audit log. Files: `server/routes/pipeline.js`, `UpstreamCadView.jsx`, `ProjectPipelineTab.jsx`, `ClientReviewPage.jsx`. |
| **Stage 5D** | Unified Products, Compliance Presets & Custom Presets | **Migrated / In-Memory** | Seeded 8 **LEED / FSC / FR / CARB P2** compliance presets (`LEED-B2D`, `LEED-B3DR`, `FSC-T2D`, `FSC-U2D`, `FR-B2D`, `FR-T2D`, `FR-CT`, `ALL-SB2D`) alongside 8 base products. Added company-scoped custom preset CRUD (`POST/PUT/DELETE /api/products`) with compliance filtering (`?compliance=`), compliance badges + **Core Substrate** on Paper Space (`ProductGraphic.jsx`, `PaperSpace.jsx`, `ProductsPanel.jsx`, `Workspace.jsx`), and full **Products & Presets** tab inside CADCraft Studio (`CadProductsPanel.jsx`) with bidirectional sync directly into the linked Paper Space drawing and one-click **Save as Custom Preset** from both Paper Space and CADCraft. |
| **Stage 6** | Geometry Engine | **Planned** | `backend/geometry/{elevation,plan}.py` are empty stubs; `section.py` and `side_section.py` require full fabrication-level CAD detail generation. |
| **Stage 7** | BOM Generation & Exports | **Migrated / In-Memory** | Live client-side millwork BOM & hardware calculator (`bomCalc.js`) referencing materials strictly by string **CODE**, live **BOM** & **Hardware** right-panel tabs, server sync (`DELETE /api/bom/:id/clear` + `POST /api/bom/:id/*`), and CSV export. |
| **Stage 8** | Documentation & Onboarding | **Complete** | Standalone dark/print-friendly HTML docs served at `/docs/*`: `index.html`, `admin.html`, `developer.html`, `user.html`, `docs.css`. Multi-dev tracker in `/BUILD_PROGRESS.md`. |
| **Stage 9** | Production Hardening & Database | **Planned** | Replace in-memory `server/store.js` with PostgreSQL (or Cloud SQL / Drizzle), set `DISABLE_DEMO_ACCESS=true`, rotate `JWT_SECRET_KEY`, configure `PLATFORM_ADMIN_SECRET`, move JWT out of `localStorage` to `HttpOnly` cookie or memory, add automated API/UI tests. |

---

## Module Ownership Map (Avoid Merge Conflicts)

Assign clear owners or branches per area when multiple developers work in parallel:

| Module / Path | Purpose | Safe Parallel Boundary |
| --- | --- | --- |
| `server/index.js`, `server/auth.js` | Express bootstrap, `/docs` static mount, JWT & RBAC helpers | Coordinate before editing; changes affect every route. |
| `server/store.js`, `server/csvLoader.js` | Seed data, in-memory collections, CSV loader | Coordinate schema changes; future Postgres replacement goes here. |
| `server/routes/users.js`, `server/routes/companies.js` | Auth, demo quick-session, company details, join code, team roles | Keep response shapes backward-compatible with `UserMenu.jsx` and `LoginPage.jsx`. |
| `server/routes/projects.js`, `server/routes/drawings.js`, `server/routes/drawingProducts.js`, `server/routes/templates.js` | Projects, drawings, revisions, templates, placed products | Independent from material catalogs. |
| `server/routes/laminates.js`, `server/routes/cores.js`, `server/routes/products.js`, `server/routes/bom.js` | Catalogs, library products, code-based BOMs | Keep string-code references intact in BOM payloads. |
| `frontend/src/api/client.js` | Single HTTP & session helper (`sl_token`, `sl_user`, `sl_signed_out`) | Central contract between UI and Express; coordinate changes. |
| `frontend/src/tokens.css`, `frontend/src/index.css` | Design system variables & base typography | Do **not** hardcode colors or redefine tokens in feature CSS. |
| `frontend/src/pages/ProjectsPage/*` | Projects list, drawing explorer, `UserMenu` Admin/Settings modals | Safe to split by component (`components/`, `hooks/`). |
| `frontend/src/components/ProjectSetup.jsx` & `ProjectSetup.css` | Project-level material & hardware setup | Safe to implement one sub-tab at a time. |
| `frontend/src/pages/Workspace.jsx`, `components/PaperSpace.jsx`, `components/panels/*` | CAD workspace & left-rail panels | Safe to implement one panel at a time (`Walls`, `Subassemblies`, `Parts`, `Hardware`, `Materials`). |
| `docs/*` | Standalone HTML documentation | Update whenever routes, roles, or UI flows change. |
| `backend/*`, `data/seeds/*` | Original Python reference & CSV seeds | **Read-only** unless explicitly migrating seed data. |

---

## Multi-Developer Stability Rules

1. **API Contract Stability:** Never rename or remove existing JSON fields or HTTP status codes on `/api/*` without updating every consumer in `frontend/src/` and documenting it in `/docs/developer.html`.
2. **Express 5 Routing:** Do not use wildcard `app.get('*', ...)`. Keep the SPA fallback middleware (`app.use((req, res, next) => ...)`) in `server/index.js`.
3. **RBAC & Anti-Enumeration:** Always enforce `requireAuth`, `checkSameCompany`, `checkNotViewer`, or `checkPlatformAdmin` on new routes. Return `404` for cross-company non-admin access, `403` for disallowed writes, and never return `password_hash`.
4. **BOM References:** Always reference laminates, cores, and materials by string **CODE**, never by numeric database ID/foreign key.
5. **Design Tokens:** Use variables from `frontend/src/tokens.css` rather than introducing ad-hoc hex colors or unrelated restyles.
6. **Avoid `window.alert` / `window.open`:** Use in-app modals/dialogs and standard `<a target="_blank" rel="noopener noreferrer">` links so embedded preview frames work smoothly.
7. **Sync Docs:** Any PR adding a role rule, API route, env var, or major UI flow must update both this file (`BUILD_PROGRESS.md`) and the matching `/docs/*.html` guide.

---

## Pre-Merge Regression Checklist

Run before merging changes into the main branch:

- [ ] `npm run build` succeeds (`frontend/dist` compiles cleanly).
- [ ] `npm run lint` introduces **no new errors** in modified files (note: 20 pre-existing upstream lint warnings/errors exist in untouched files; do not add more).
- [ ] Server starts cleanly on port `3000` and `/api/health` responds with loaded CSV seed counts (390 laminates, 1,820 variants).
- [ ] Demo session check passes when `DISABLE_DEMO_ACCESS` is not `true` (`GET /api/users/demo-status`, `POST /api/users/quick-session`), and returns `404` when `DISABLE_DEMO_ACCESS=true`.
- [ ] RBAC smoke checks pass:
  - `viewer` receives `403` on write routes and `GET /api/companies/:id/users`.
  - `owner` / `admin` sees only their own company's users & projects (no `password_hash` exposed).
  - `scriptedlines_admin` can read across both seeded companies (`Thunder Bay Millwork` and `Northstar Custom Millwork`) and is blocked (`403`) from cross-company writes.
- [ ] Standalone docs load with HTTP `200`: `/docs/index.html`, `/docs/admin.html`, `/docs/developer.html`, `/docs/user.html`, `/docs/docs.css`.
- [ ] SPA routes `/` and `/projects` return HTML with `<title>ScriptedLines</title>`.

---

## Production Readiness & Security Checklist

Before deploying outside local/demo development:

- [ ] Set `DISABLE_DEMO_ACCESS=true` so `/api/users/demo-status` and `/api/users/quick-session` are completely disabled (`404`).
- [ ] Set a strong random `JWT_SECRET_KEY` (minimum 32 bytes) in environment configuration.
- [ ] Set `PLATFORM_ADMIN_SECRET` if creating `scriptedlines_admin` accounts via registration.
- [ ] Replace in-memory `server/store.js` with persistent PostgreSQL / Cloud SQL (data currently resets on server restart).
- [ ] Move JWT storage from `localStorage` (`sl_token`) to `HttpOnly; Secure; SameSite` cookies or in-memory state with refresh tokens.
- [ ] Replace `window.open` print export in `PaperSpace.jsx` with a direct PDF/print flow compatible with sandboxed iframes.
- [ ] Remove or rotate seeded demo credentials before opening public registration.

---

## Known Pre-Existing Items (Upstream Repo)

- `frontend/src` carries **20 pre-existing ESLint issues** from the imported repo (primarily `react-hooks/set-state-in-effect` in `ProjectSetup.jsx`, `useDrawings.js`, `useProjects.js`, `Workspace.jsx`; `no-unused-vars` in `PartsPanel.jsx`, `WallsPanel.jsx`, `ProjectsPage.jsx`, `Workspace.jsx`; `no-useless-escape` in `LoginPage.jsx`, `RegisterPage.jsx`). Clean up opportunistically when editing those files—do not mix unrelated lint refactors into feature PRs.
- `owner` and `admin` roles currently enforce identical permissions.
- `backend/geometry/elevation.py` and `backend/geometry/plan.py` are empty stubs.

---

## Changelog

### 2026-12-26 — Unified Products, Compliance Presets & CADCraft ↔ Paper Space Sync
- Seeded **8 Compliance Presets** (`LEED`, `FSC`, `FR Class A`, and combined `LEED+FSC+FR`) in `server/store.js` backed by real core substrate codes (`MDF-19-STD`, `MDF-19-MR`, `MDF-19-FR`, `PB-19-STD`, `PLY-18-BB`).
- Extended `/api/products` with `?compliance=leed|fsc|fr|carb_p2|custom` filtering, flat `products` array, and company-scoped custom preset CRUD (`POST /api/products`, `PUT /api/products/:id`, `DELETE /api/products/:id`) enforcing RBAC (`viewer` blocked with `403`, built-in seeds protected).
- Extended `/api/drawings/:id/products` to persist & return `core_code`, `compliance_leed`, `compliance_fsc`, `compliance_fr`, and `compliance_carb_p2`, and updated `GET /api/cadcraft/:projectId/import-drawing/:drawingId` to render `[LEED·FSC·FR] CORE` annotation badges and `productMeta` on CAD entities.
- Added compliance filter chips (`All`, `LEED`, `FSC`, `FR`, `Custom`), badges, live refresh (`sl:products-updated`), inline custom deletion, and **Save as Custom Preset** to both **Paper Space** (`ProductsPanel.jsx`, `ProductGraphic.jsx`, `PaperSpace.jsx`, `Workspace.jsx`) and **CADCraft Studio** (`CadProductsPanel.jsx`, `CadCraftStudio.jsx`), with automatic side-by-side sync from CADCraft straight onto the linked Paper Space sheet.

### 2026-12-26 — Upstream Web View, Proactive AI Suggestions & End-to-End Pipeline
- Added **Built-in Studio | Upstream Web** switcher inside CADCraft Studio with live GitHub `main`-branch commit/release tracking (`GET /api/cadcraft/upstream/status`), configurable `CADCRAFT_WEB_URL`, and `storytold/cadcraft`'s native `?host=parent` `postMessage` DXF bridge (`UpstreamCadView.jsx`).
- Added **Proactive AI Suggestions** (`POST /api/cadcraft/:projectId/ai-suggest`) with optional Auto-Analyze on minor edits and one-click **Apply Fix** cards executing CAD operations with Undo.
- Added the **Pipeline & Compliance** project tab (`ProjectPipelineTab.jsx`, `server/routes/pipeline.js`): Requirements & AI Generate, Draft/Review Version Control with geometric Diff & Restore, live **LEED / FSC / FR / CARB P2** compliance scorecard & evidence checklist, shareable Client Review links, Client Feedback loop linked straight into CADCraft AI, and multi-gate Approvals & Final Release Lock with full audit log.
- Added public **Client Review Portal** (`/client-review/:token`, `ClientReviewPage.jsx`) with safe React SVG preview, compliance badges, comment form, and Approve / Request Changes actions.

### 2026-12-26 — CADCraft Studio (Web AutoCAD-like + AI Co-Drafting)
- Added a custom **CADCraft Studio** tab inside every project (`Drawings` | `CADCraft Studio`) plus fullscreen route `/cadcraft/:projectId` and quick `CAD` / `CADCraft` buttons in Drawing lists and the Workspace top bar.
- Built a fast HTML5 `<canvas>` 2D vector engine (`CadCanvas.jsx`, `geometry.js`, `commands.js`, `dxf.js`) modeled after `storytold/cadcraft`'s command-driven workflow (ribbon toolbar, Layers Manager, Properties Inspector, Entities List, Model/Layout1 toggle, adaptive grid, OSNAP, ORTHO, window/crossing selection, and hot grips with `Space` mode cycling).
- Added zero-dependency ASCII DXF import/export, SVG & iframe-safe printable HTML exports, and ScriptedLines drawing importer (`GET /api/cadcraft/:projectId/import-drawing/:drawingId`).
- Added server-side Gemini AI Co-Drafter (`server/gemini.js`, `POST /api/cadcraft/:projectId/ai` using `@google/genai` `gemini-helium`) issuing structured JSON CAD operations executed identically to manual user edits with one-click Undo. Requires `GEMINI_API_KEY` in environment secrets.
- Enforced RBAC and tenant isolation (`viewer` and cross-company `scriptedlines_admin` are read-only with `403` on writes).

### 2026-12-25 — End-to-End Interactive Paper Space & Workspace
- Fixed product placement modal so adding dimensions persists to `POST /api/drawings/:id/products` and renders real-scale millwork SVGs directly on the sheet.
- Added `ProductGraphic.jsx` supporting **Elevation**, **Plan**, and **Section** views with toe-kick, door swings, drawer stacks, shelves, pulls, codes, and dimensions.
- Enabled interactive drag/move (with grid & neighbor snapping), corner-handle resizing, rotate 90° (`R`), hinge flip, duplicate, delete (`Del`), undo/redo (`Ctrl+Z`/`Ctrl+Y`), multi-page sheets, and live corner Title Block.
- Enabled active CAD tools: `Line`, `Rectangle`, `Circle`, `Wall`, `Text`, `Linear Dimension`, `Grid`, `Snap`, plus iframe-safe `SVG` and `Print` HTML downloads.
- Wired live Right Panel tabs: **Info** (editable Paper Size & Scale), **Products** (list + inline Inspector), **BOM** (live calculator, server sync, CSV export), **Hardware**, **Notes**, and **Title Block**.
- Enforced `checkNotViewer` and `issued` drawing lock checks on `drawingProducts.js` and `bom.js`, and enriched returned drawing products with library metadata (`name`, `product_code`, `svg_type`).

### 2026-12-25 — Admin/User Setup, Docs & Progress Tracker
- Added full seeded multi-role accounts under `Thunder Bay Millwork` (`DEMO2026`), second tenant `Northstar Custom Millwork` (`NORTH2026`), and `ScriptedLines Internal` (`scriptedlines_admin`).
- Added `DISABLE_DEMO_ACCESS`-gated `GET /api/users/demo-status` and `POST /api/users/quick-session`.
- Added `GET /api/companies/:id/users` (same-company `owner`/`admin` only, strips `password_hash`).
- Wired `Account Settings`, `Company Admin / Info` (Details, Join Code, Team & Roles), `Switch Role (Demo)`, and `Documentation` link in `UserMenu.jsx`.
- Added auto quick-login to `owner` in `RequireAuth.jsx` with explicit sign-out respect (`sl_signed_out`).
- Mounted `/docs` static directory in `server/index.js` and authored `/docs/index.html`, `/docs/admin.html`, `/docs/developer.html`, `/docs/user.html`, and `/docs/docs.css`.
- Created this tracker (`/BUILD_PROGRESS.md`).

### 2026-12-25 — Initial GitHub Import Migration
- Migrated `patelavis/scriptedlines` from separate FastAPI + Vite apps into a single Node.js 22 / Express 5 + Vite server on port `3000`.
- Ported all 10 FastAPI routers to `server/routes/*.js` with HS256 JWT auth, `bcryptjs` hashing, and RFC-4180 CSV loading of Formica seeds (390 laminates, 1,820 variants).
- Verified health, auth, projects, drawings, products, laminates search, cores, and SPA fallback via smoke tests.
