---
last_commit: 2026-11-12
---
# solr_cli
<!-- auto:start -->
**Putanja:** `/home/flylord/projects/solr_cli`

**Stack:** pytest
<!-- auto:end -->

## Kratak pregled

solr_terminal: terminalska verzija Query ekrana iz Solr Admin web UI, za samostalni Solr 9 i 10. Full screen Textual aplikacija za Humana: prijava, izbor core-a, popunjavanje upitne forme i čitanje odgovora, bez browsera.

## Šta je urađeno

- **Login ekran**: Solr URL, korisnik i lozinka (Basic Auth, maskirano polje); vrednosti mogu doći iz flagova ili `SOLR_URL`, `SOLR_USER`, `SOLR_PASSWORD`.
- **Izbor core-a** iz `/admin/cores?action=STATUS`.
- **Upitna forma kao u web UI**: `qt`, `q`, `q.op`, `fq` (više), `sort`, `start`, `rows`, `fl`, `df`, paramsets (`useParams`), `wt`, `indent`, `debugQuery`, `defType` sa dismax i edismax poljima, sekcije hl, facet, spatial i spellcheck, raw parametri i JSON Query.
- **Prikaz odgovora**: URL zahteva i sirov odgovor, skrolabilan, JSON obojen kao tekst.
- Python 3.12, Textual i httpx; testovi sa pytest, pytest-asyncio i respx.

## Pokretanje

```bash
uv sync
uv run solr_terminal --url http://localhost:8983/solr --user <korisnik>
uv run pytest
```

Tasteri: `F5` ili `Ctrl+Enter` izvršava upit, `F6` prebacuje formu i odgovor, `Ctrl+Q` izlaz.

## Adrese

- Test: nije nađeno.
- Produkcija: nije nađeno (lokalni CLI alat, nema servera).

## Posebno

- Ime paketa i komande je `solr_terminal`, a direktorijuma `solr_cli`.
- Samo čitanje: nema indeksiranja ni brisanja, nema SolrCloud kolekcija, nema Solr 8 i starijih.
- Ništa se ne čuva između pokretanja: nema config fajla, istorije ni sačuvane lozinke.
- Odgovor se prikazuje tačno kako ga Solr vrati; uvlačenje dolazi od `indent` parametra.
- Polja forme su preuzeta iz `query.html` web UI-ja (isti u Solr 9 i 10); referenca u `docs/reference/`.
- Licenca GPL-3.0-or-later.
