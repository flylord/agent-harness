# Katalog projekata u monitoru

## Namera

`local_project_manager` postaje deo agent-harness-a. Kad Human otvori projekat u monitoru, vidi njegovu stranicu iz kataloga: putanju, stack, Docker servise, portove, adrese i opis. Za sada samo čitanje.

## Ciljevi

- Katalog (`project_docs/` i `tools/`) živi u repou, u novom direktorijumu `catalog/`.
- Prozor projekta u monitoru prikazuje odgovarajuću stranicu kataloga, formatiranu.

## Van opsega

- Izmena podataka kataloga iz monitora.
- Korišćenje kataloga od strane agenta tokom runa.
- Preglednik celog `project_docs` stabla (Solr, scrapper beleške). Kasnije se može dodati na isti mehanizam.
- Rust desktop čitač (`desktop/`) se ne prenosi.

## Pristupi

- **A, izabrano:** server čita Markdown stranicu i vraća je, monitor je prikazuje. Jedan izvor podataka, `collect.py` i skill i dalje pišu Markdown.
- B: uvoz u SQLite kao polja. Odbačeno: parser i dva izvora koja se razilaze.
- C: ceo `project_docs` kao preglednik. Odbačeno za sada kao veći posao. Gradi se na A.

## Dizajn

- **Kopiranje:** `local_project_manager/{project_docs,tools,docs}` ide u `catalog/`. `.obsidian`, `.pytest_cache`, `desktop/` i `__pycache__` se ne kopiraju. Original ostaje dok Human ne potvrdi da sve radi.
- **Putanje:** `CACHE` i `SELF` u `catalog/tools/catalog/collect.py` (i `render.py` ako ih ima) i putanje u `~/.claude/skills/project-catalog/SKILL.md` pokazuju na `agent-harness/catalog/`. Koren `ROOT` ostaje `/home/flylord/projects`. `SELF` postaje `agent-harness`.
- **Uparivanje:** stranica čija linija `**Putanja:** \`...\`` je jednaka `repoPath` projekta, posle normalizacije završne kose crte. Bez nove kolone u bazi.
- **API:** `GET /api/projects/:pmProjectId/catalog` vraća `{ markdown, file }` ili `404` kad stranice nema. Direktorijum kataloga se čita pri svakom zahtevu, bez keša: stranica ima desetak fajlova.
- **Monitor:** prozor projekta dobija dva taba, "Podešavanja" (postojeća forma) i "Katalog". Katalog se renderuje preko `react-markdown` sa `remark-gfm` (tabele), bez sirovog HTML-a. Bez stranice: poruka "Projekat nije u katalogu".
- **Testovi:** uparivanje putanje i ruta (200 i 404) u `app.test.ts`.
- **Dokumentacija:** `.project_docs/api.md`, `modules/monitor.md`, `directory-structure.md` i `CLAUDE.md` (komanda za `collect.py`).

## Odluke Claude-a

- Ime direktorijuma `catalog/` i tabovi u postojećem prozoru.
- `react-markdown` + `remark-gfm` kao nove zavisnosti monitora.
- `docs/superpowers` iz starog projekta ide u `catalog/docs/` da se ne meša sa specovima harness-a.
