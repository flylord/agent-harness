# Novi monitor UI: dizajn

## Namera

Human je otvorio monitor posle dodavanja projekta i nije mogao da sazna šta aplikacija radi ni šta sledeće treba da uradi. Ta informacija postoji samo u `.project_docs/` i kodu, a Human ne čita fajlove na disku da bi koristio aplikaciju. Novi UI mora sam da kaže šta agent radi, da li trenutno radi, zašto ne radi i šta treba kliknuti da proradi.

Uspeh: Human otvori monitor, pročita jednu rečenicu i status, i bez pitanja Claude-a podesi projekat i pusti agenta na prvi task.

## Ciljevi

- Početna strana objašnjava proizvod u jednoj rečenici i prikazuje status agenta sa razlogom kad ne radi i dugmetom koje ga rešava.
- Projekat je centar: kartica po projektu, a u projektu tabla sa taskovima po fazama.
- Podešavanje projekta je čarobnjak u 3 koraka sa vidljivim napretkom.
- Svako polje u formama ima jednu rečenicu ispod koja kaže šta radi i šta će se desiti.
- Prazni ekrani kažu šta uraditi i imaju dugme za to.

## Ne cilj

- Promena logike uzimanja taskova, schedulera, runa ili gita.
- Izmene u PM aplikaciji.
- Pravljenje ili premeštanje taskova u PM-u iz monitora.
- Autentifikacija, više korisnika.

## Anti ciljevi

- Pojmovi "linija", "lane" i "harness" vidljivi u UI-ju. Koristi se "lista za agenta" i "agent".
- Ekran koji ne kaže zašto je prazan.
- Tekst pomoći koji zahteva čitanje dokumentacije van aplikacije.

## Ograničenja

- Ostaje stack monitora: React, React Query, React Router, Tailwind, Headless UI (`Select`), `Modal`, `DataTable`. Tekst na srpskom.
- Model ostaje isti: jedna lista za agenta je jedna linija u bazi (`lanes`). Projekat može imati više listi za agenta, UI to podržava, ali čarobnjak pravi prvu.
- Server sluša samo na `127.0.0.1`, bez novih zavisnosti od spoljnih servisa.

## Pristupi

1. Samo objašnjenja na postojeće ekrane. Najbrže, ali ostaju tri nepovezana taba i pojam linije, što je uzrok zbunjenosti. Odbačeno.
2. Novi UI oko projekta sa tablom, statusom i čarobnjakom. Izabrao Human.
3. Sve u PM-u, monitor samo za logove. Traži izmene u drugom projektu. Odbačeno.

## Dizajn

### Navigacija

Tri stavke: **Početna** (`/`), **Istorija rada** (`/runs`, postojeća lista runova), **Podešavanja** (`/settings`). Stare rute `/lanes` i `/projects` preusmeravaju na `/`. `/runs/:id` ostaje.

### Početna (`/`)

```
Agent sam uzima taskove iz PM liste koju mu dodeliš, piše kod na posebnoj
grani i vraća task u tvoju listu za pregled. Merge radiš ti.

[●] Agent je isključen.                                  [Uključi agenta]

Projekti                                                 [+ Dodaj projekat]
┌ B2B ───────────────────────────────────────────────────────────────┐
│ Nema liste za agenta. Agent ovde ništa ne uzima.        [Nastavi]  │
└────────────────────────────────────────────────────────────────────┘
┌ Drugi projekat ────────────────────────────────────────────────────┐
│ Čeka 2 · Radi 1 · Za pregled 3 · Blokirano 0            [Otvori]   │
└────────────────────────────────────────────────────────────────────┘
```

**Status agenta** se računa na klijentu iz `/api/settings`, `/api/lanes`, `/api/runs`, prvi uslov koji važi pobeđuje:

| Uslov | Tekst | Dugme |
| --- | --- | --- |
| `enabled` false | Agent je isključen. Ne uzima nijedan task. | Uključi agenta |
| nema nijedne uključene liste za agenta | Agent je uključen, ali nema listu iz koje uzima. | Podesi projekat |
| `pausedUntil` u budućnosti | Pauziran do HH:MM zbog limita Claude naloga. | nema |
| van `workingHours` | Van radnog vremena (od-do). Nastavlja u HH:MM. | Promeni radno vreme |
| postoji `running` run | Radi na N taskova. | link na run |
| inače | Spreman. Proverava liste na svaka 2 minuta. | nema |

Uključivanje šalje postojeći `PUT /api/settings { enabled: true }`.

**Kartica projekta**: projekat bez ijedne liste za agenta prikazuje "Nema liste za agenta" i dugme "Nastavi" koje otvara formu za dodavanje liste za agenta. Inače prikazuje brojeve po kolonama table i "Otvori". (Claude-ova odluka: čarobnjak ne čuva napola popunjene korake, pa međustanja nema.)

Prazno stanje bez projekata: rečenica "Dodaj prvi projekat: poveži PM projekat sa lokalnim git repoom." i dugme.

### Čarobnjak projekta (modal ili strana `/projects/:id/setup`, odluka graditelja)

Napredak "Korak N od 3" na vrhu. Svako polje ima rečenicu pomoći ispod.

1. **Projekat i repo**: PM projekat (`Select` iz `/api/pm/projects`), putanja do lokalnog git repoa ("Agent radi u zasebnom folderu unutar ovog repoa, tvoje fajlove ne dira."), osnovna grana ("Grana od koje agent pravi svoju granu za svaki task."), komanda provere ("Važi za ceo projekat. Pokreće se posle agenta. Ako padne, task se vraća i blokira. Prazno: bez provere, uspeh čim agent nešto izmeni.").
2. **Liste u PM-u**: lista za agenta ("Agent uzima SVE taskove iz ove liste, redom odozgo. Preporuka: napravi u PM-u posebnu listu, npr. Agent."), lista dok radi ("Agent premešta task ovde čim počne."), lista za pregled ("Ovde stiže task kad agent završi; ti pregledaš granu i mergeuješ."). Tri liste moraju biti različite i nijedna završna lista; isto pravilo kao u postojećoj validaciji servera.
3. **Kako radi**: model, effort ("Veći effort: sporije i skuplje, temeljnije."), prekidač "Lista uključena".

Na kraju: sažetak "Kad staviš task u listu X, agent ga uzima u roku od 2 minuta." i, ako je agent globalno isključen, dugme "Uključi agenta".

Čuvanje (Claude-ova odluka, jer `PUT /api/projects` traži obe statusne liste): koraci drže podatke samo u stanju forme; dugme "Sačuvaj" na kraju koraka 3 šalje `PUT /api/projects`, pa `POST /api/lanes` (ili `PUT` pri izmeni). Ako linija padne posle uspešnog projekta, forma ostaje otvorena na koraku 3 sa greškom servera. Naziv linije graditelj izvodi iz imena PM liste. Projekat je "podešen" kad postoji red u `projects` i bar jedna linija tog projekta.

"Podešavanja projekta" otvaraju čarobnjak sa popunjenim vrednostima; za projekat sa više listi za agenta koraci 2 i 3 se odnose na prvu, a ostale se menjaju na strani projekta.

**Dodaj još jednu listu** (Claude-ova odluka) otvara malu formu, ne čarobnjak: lista za agenta, model, effort, uključena. Liste "dok radi" i "za pregled" su zajedničke za projekat i ne biraju se ponovo.

### Strana projekta (`/projects/:id`)

Zaglavlje: ime, repo, grana, dugme "Podešavanja projekta" (otvara čarobnjak na koraku 1 sa popunjenim vrednostima), tab "Katalog" (postojeći `ProjectCatalog`).

Tabla sa četiri kolone, iz `/api/pm/projects/:id/lists` (već vraća taskove), `/api/lanes`, `/api/blocks`, `/api/runs`:

- **Čeka agenta**: taskovi iz listi za agenta koji nisu blokirani i nemaju `running` run, redom po poziciji, grupisani po listi kad ih ima više. Prvi u svakoj listi nosi oznaku "sledeći". Rečenica iznad: "Agent uzima odozgo, jedan po jedan po listi."
- **Radi**: taskovi sa `running` runom ovog projekta, link na uživo log. Taskovi koji stoje u listi "dok radi" bez `running` runa (npr. Human ih je tamo stavio ručno) se ne prikazuju: nisu agentovi.
- **Za pregled**: taskovi iz liste za pregled, uz poslednji run (grana, link).
- **Blokirano**: taskovi iz `/api/blocks` ovog projekta, razlog i dugme "Odblokiraj" ("Agent će ga ponovo uzeti, u istom folderu i grani.").

Task je u tačno jednoj koloni, prednost: Radi, pa Blokirano, pa Za pregled, pa Čeka agenta (Claude-ova odluka).

Prazne kolone imaju rečenicu, npr. "Prebaci task u listu Agent u PM-u da bi ga agent uzeo."

Ispod table: liste za agenta ovog projekta sa modelom, effortom, uključenošću i dugmetom "Dodaj još jednu listu".

Osvežavanje na 10 s; kolona Radi na 5 s kao danas.

### Podešavanja (`/settings`)

Glavni prekidač sa objašnjenjem, radno vreme ("Van ovog vremena agent ne uzima nove taskove; započeti završava."), prikaz pauze. Blokirani taskovi sele na strane projekata; ovde ostaje samo spisak blokiranih taskova čiji se projekat ne može odrediti (linija obrisana), sa dugmetom "Odblokiraj" (Claude-ova odluka).

### Istorija rada

Postojeća `RunsPage` i `RunPage`, uz rečenicu ispod naslova i ime projekta u tabeli.

## Server

Bez novih ruta u osnovi. Ako graditelj nađe da blokovi nemaju projekat (`blocks` čuva samo `pm_task_id` i `run_id`), projekat se izvodi preko runa i njegove linije na klijentu; nova ruta samo ako to ne može.

## Ostavljeno graditelju

- Modal ili zasebna strana za čarobnjak.
- Raspored kartica i kolona, boje statusa, ikonice.
- Naziv linije koji se upisuje u bazu.
- Kako izračunati "Nastavlja u HH:MM" i "Pauziran do HH:MM" (lokalno vreme). `pausedUntil` je u Unix sekundama, ne milisekundama.
- Projekat bloka se nalazi preko `run_id`, pa `runs.lane_id`, pa linije.
- Testovi: logika statusa i razvrstavanja taskova u kolone kao čiste funkcije sa unit testovima.
