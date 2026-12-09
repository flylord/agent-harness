# Katalog projekata u monitoru: plan implementacije

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prozor projekta u monitoru prikazuje stranicu iz kataloga projekata, koji se seli u repo.

**Architecture:** `local_project_manager` se kopira u `catalog/`. Harness čita `catalog/project_docs/project_catalog/*.md`, pronalazi stranicu po liniji `**Putanja:**` jednakoj `repoPath` i vraća Markdown preko nove rute. Monitor ga renderuje u tabu "Katalog".

**Tech Stack:** Node/TypeScript, Fastify, vitest, React 19, `react-markdown`, `remark-gfm`, Python 3 (alati kataloga).

**Spec:** `docs/superpowers/specs/2026-12-09-project-catalog-in-monitor-design.md`

## Global Constraints

- Katalog je samo za čitanje iz monitora.
- `desktop/`, `.obsidian`, `.pytest_cache`, `__pycache__` se ne kopiraju. Original `local_project_manager` se ne briše.
- Ruta: `GET /api/projects/:pmProjectId/catalog` vraća `{ markdown: string, file: string }`, `404` kad stranice ili projekta nema.
- Bez sirovog HTML-a u renderu (`react-markdown` default, bez `rehype-raw`).
- Bez komentara u kodu, bez crta kao interpunkcije ni u tekstu ni u commit porukama.
- Posle izmene koda: `pnpm -C app build` kad je dirnut monitor, pa `scripts/app-manager.sh restart` i `status`.

## Review Focus

- `repoPath` sa završnom kosom crtom ili stranica sa završnom kosom crtom: i dalje se poklapaju (test u Task 2).
- Fajlovi koji nisu stranice projekta (`!index.md`, `portovi.md`, `.data/`): nikad se ne vraćaju kao poklapanje (test u Task 2).
- Direktorijum kataloga ne postoji: ruta vraća `404`, server ne pada (test u Task 2).
- `:pmProjectId` nije broj ili projekat ne postoji: `404` (test u Task 2).
- Stranica bez linije `**Putanja:**`: preskače se bez greške (test u Task 2).

---

### Task 1: Prenos kataloga i putanje alata

**Files:**
- Create: `catalog/` (kopija `project_docs/`, `tools/`, `docs/` iz `/home/flylord/projects/local_project_manager`)
- Modify: `catalog/tools/catalog/collect.py:15-16`, `catalog/tools/catalog/test_collect.py:147`
- Modify: `~/.claude/skills/project-catalog/SKILL.md` (linije 3 i 8, i svaka druga pojava `local_project_manager`)

- [ ] **Step 1: Kopiranje**

```bash
cd /home/flylord/projects/agent-harness
mkdir catalog && cp -a /home/flylord/projects/local_project_manager/{project_docs,tools,docs} catalog/
find catalog -name '__pycache__' -o -name '.pytest_cache' | xargs rm -rf
```

- [ ] **Step 2: Putanje u `collect.py`**

`CACHE = ROOT / "agent-harness/catalog/project_docs/project_catalog/.data/projects.json"`, `SELF = "agent-harness"`. U `test_collect.py:147` zameni `local_project_manager/x.md` sa `agent-harness/x.md`.

- [ ] **Step 3: Testovi alata**

Run: `cd catalog/tools/catalog && python3 -m pytest -q`
Expected: svi PASS.

- [ ] **Step 4: Skill**

U `SKILL.md` svaku `/home/flylord/projects/local_project_manager/` zameni sa `/home/flylord/projects/agent-harness/catalog/`. Provera: `grep -c local_project_manager ~/.claude/skills/project-catalog/SKILL.md` daje `0`.

- [ ] **Step 5: Commit**

```bash
git add catalog
git commit -m "chore: move project catalog into catalog/"
```

### Task 2: Ruta za stranicu kataloga

**Files:**
- Create: `app/packages/harness/src/catalog/findPage.ts`, `app/packages/harness/src/catalog/findPage.test.ts`
- Modify: `app/packages/harness/src/server/app.ts` (`ServerDeps`, nova ruta posle `/api/projects` rute), `app/packages/harness/src/main.ts`
- Test: `app/packages/harness/src/server/app.test.ts`

**Interfaces:**
- Produces: `findCatalogPage(dir: string, repoPath: string): { markdown: string; file: string } | null`, `file` je ime fajla (npr. `b2b.md`). `ServerDeps.catalogDir: string | null`.

- [ ] **Step 1: Failing testovi za `findCatalogPage`** (tmp direktorijum preko `mkdtempSync`)

- `returns the page whose Putanja matches repoPath`: `b2b.md` sadrži `**Putanja:** \`/p/b2b\``, `findCatalogPage(dir, '/p/b2b')` daje `{ file: 'b2b.md', markdown: <ceo sadržaj> }`.
- `ignores trailing slash on either side`: stranica `/p/b2b/`, upit `/p/b2b` i obrnuto, oba vraćaju `b2b.md`.
- `skips pages without Putanja and non md files`: `!index.md` bez linije, `.data/projects.json`, upit vraća `null`.
- `returns null when dir does not exist`.

- [ ] **Step 2: Run** `pnpm -C app test findPage` Expected: FAIL, modul ne postoji.

- [ ] **Step 3: Implementacija** u `findPage.ts`: `readdirSync` samo `*.md` fajlova, regex `/^\*\*Putanja:\*\* `([^`]+)`/m`, poređenje posle uklanjanja završnog `/`. `ENOENT` direktorijuma vraća `null`.

- [ ] **Step 4: Run** `pnpm -C app test findPage` Expected: PASS.

- [ ] **Step 5: Failing testovi rute** u `app.test.ts` (`catalogDir` je tmp direktorijum, projekat sačuvan preko `store`)

- `GET /api/projects/:id/catalog returns the matching page`: 200, `body.file === 'b2b.md'`.
- `returns 404 when no page matches`, `returns 404 for unknown project`, `returns 404 for non numeric id`, `returns 404 when catalogDir is null`.

- [ ] **Step 6: Implementacija rute**: `store.getProject(Number(id))`, pa `findCatalogPage(catalogDir, project.repoPath)`, inače `HttpError(404, 'Projekat nije u katalogu')`. U `main.ts`: `catalogDir: join(repoRoot, 'catalog/project_docs/project_catalog')`. Postojeći pozivi `buildServer` u testovima dobijaju `catalogDir: null`.

- [ ] **Step 7: Run** `pnpm -C app test` Expected: svi PASS.

- [ ] **Step 8: Commit**

```bash
git add app/packages/harness/src/catalog app/packages/harness/src/server app/packages/harness/src/main.ts
git commit -m "feat(server): serve project catalog page"
```

### Task 3: Tab "Katalog" u prozoru projekta

**Files:**
- Create: `app/packages/monitor/src/pages/ProjectCatalog.tsx`
- Modify: `app/packages/monitor/src/lib/api.ts`, `app/packages/monitor/src/pages/ProjectsPage.tsx:225-228`, `app/packages/monitor/package.json`

**Interfaces:**
- Consumes: ruta iz Task 2.
- Produces: `api.projectCatalog(pmProjectId: number): Promise<{ markdown: string; file: string }>`, `ProjectCatalog({ pmProjectId }: { pmProjectId: number }): ReactElement`.

- [ ] **Step 1: Zavisnosti** `pnpm -C app/packages/monitor add react-markdown remark-gfm`

- [ ] **Step 2: `api.projectCatalog`** preko postojećeg `request`, `queryKey: ['catalog', pmProjectId]`.

- [ ] **Step 3: `ProjectCatalog.tsx`**: `useQuery`, `404` prikazuje "Projekat nije u katalogu.", ostale greške kroz postojeći `Loading`. Render `<ReactMarkdown remarkPlugins={[remarkGfm]}>`. Tabele, naslovi, `code` stilizovani Tailwind klasama kroz `components` prop, uz dark varijante kao ostatak monitora. Tabela u `overflow-x-auto` omotaču.

- [ ] **Step 4: Tabovi** u `ProjectsPage.tsx`: kad je `editing` postavljen, Headless UI `TabGroup` sa "Podešavanja" (postojeći `ProjectForm`) i "Katalog" (`ProjectCatalog`). Za `creating` nema tabova.

- [ ] **Step 5: Build i provera**

Run: `pnpm -C app build && scripts/app-manager.sh restart && scripts/app-manager.sh status`
Expected: build bez grešaka, servis `active (running)`. U monitoru otvori projekat koji ima stranicu u katalogu: tab "Katalog" pokazuje tabelu portova.

- [ ] **Step 6: Commit**

```bash
git add app/packages/monitor app/pnpm-lock.yaml
git commit -m "feat(monitor): show catalog page in project modal"
```

### Task 4: Dokumentacija

**Files:**
- Modify: `.project_docs/api.md`, `.project_docs/modules/monitor.md`, `.project_docs/directory-structure.md`, `CLAUDE.md`

- [ ] **Step 1:** `api.md` dobija rutu, `monitor.md` tab "Katalog", `directory-structure.md` direktorijum `catalog/`, `CLAUDE.md` komandu `python3 catalog/tools/catalog/collect.py` i put do kataloga.
- [ ] **Step 2:** `ugrep -c -P '[\x{2013}\x{2014}]'` na svim izmenjenim fajlovima daje 0 novih pojava.
- [ ] **Step 3: Commit** samo ovih hunkova (`git add -p`, fajlovi već imaju tuđe nekomitovane izmene).

```bash
git commit -m "docs: document project catalog"
```
