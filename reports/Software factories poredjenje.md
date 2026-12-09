# Software factories i agent harness

Datum: 2026-12-09. Izvor: deep research (22 izvora, 25 proverenih tvrdnji, 24 potvrđene, 1 odbačena).

## Sažetak

Software factory je automatizovan proces u kome agenti uzimaju tikete ili specifikacije, pišu kod u izolovanom okruženju, prolaze CI i review i šalju promenu na merge. PostHog ga opisuje kao lanac od pet faza: čovek upisuje tiket, agent pravi i testira PR, CI i review odlučuju, odbijeni PR se vraća agentu, a podaci korisnika određuju sledeći krug. Najradikalniji primer je StrongDM. Kod tamo ne piše i ne pregleda čovek. Verifikacija ide preko end to end scenarija koji se često čuvaju van koda, kao holdout skup, a orijentir za trošak je najmanje 1.000 dolara u tokenima po inženjeru dnevno. Empirijske studije na skupu AIDev (oko 33.600 agentskih PR u repozitorijumima sa više od 100 zvezdica) pokazuju da se merge događa u oko 71,5% slučajeva. Najjači korelati neuspeha su pad CI provera, velike promene bez plana i izostanak ljudskog reviewera, dok AI reviewer sam ne zamenjuje čoveka. Tvoj harness (MCP polling PM, lane po listi, claude -p na Max pretplati, worktree po tasku, check komanda, commit koji radi harness, In Review ili blokiran sa komentarom, pauza na rate limit) već pokriva jezgro ovog lanca: unos, izolaciju, verifikaciju i ljudsku kapiju. Najviše mu nedostaju scenariji van dometa agenta, ograničenje veličine i plana pre izvršenja, zaštita od hookova i .mcp.json u worktree, i metrike ishoda. Lights off pristup i potrošnja od 1.000 dolara dnevno ne odgovaraju jednom developeru na pretplati.

## Potvrđeni nalazi

### Pouzdanost: low (glasanje 3-0)

Definicija i arhitektura: software factory je lanac tiket, agent pravi i testira PR, CI i review, merge i deploy, vraćanje odbijenog PR agentu, povratna informacija korisnika. Tvoj harness pokriva prve četiri faze lokalno (PM tiket, worktree, check komanda, In Review kao ljudska kapija, blokiran sa komentarom kao povratak). Nema automatski deploy ni petlju povratne informacije iz produkcije, a za jednog developera je to razumno.

Dokaz: PostHog newsletter navodi pet numerisanih faza. Izvor je vendor blog i opisuje okvir, ne industrijski standard. Poređenje sa harnessom je zaključak izveden iz opisa harnessa u zadatku i nije provereno u kodu.

Izvori: https://posthog.com/newsletter/software-factories

### Pouzdanost: high (glasanje 3-0)

StrongDM primenjuje lights off model: kod ne piše i ne pregleda čovek. PostHog navodi StrongDM kao jednu od retkih firmi koje to javno opisuju. Za tvoj sistem, gde je planiranje ljudsko i In Review je obavezna kapija, ovaj model se ne uklapa i ne treba ga preuzimati.

Dokaz: Na factory.strongdm.ai (Justin McCarthy, februar 2026) stoji: Code must not be written by humans, Code must not be reviewed by humans. Willison prenosi ista pravila i sumnja u pravilo bez reviewa. To je deklarisana politika firme i ne dokazuje kako se sprovodi u praksi.

Izvori: https://www.strongdm.com/blog/the-strongdm-software-factory-building-software-with-ai, https://simonwillison.net/2026/Feb/7/software-factory/, https://posthog.com/newsletter/software-factories

### Pouzdanost: medium (glasanje 2-1 / 3-0)

Verifikacija preko holdout scenarija: StrongDM koristi end to end korisničke scenarije koji se često čuvaju van codebase, da agent ne bi pisao testove koji samo potvrđuju true. Uspeh meri kao udeo putanja koje verovatno zadovoljavaju korisnika, a ocenu daje LLM. Za tvoj harness ovo je najvredniji uvoz: check komanda trenutno izvršava testove iz istog repozitorijuma koje agent može da menja. Skup prihvatnih testova ili scenarija van worktree, koji agent ne vidi, uklonio bi tu rupu.

Dokaz: Citat: often stored outside the codebase (similar to a holdout set in model training). Izvor kaže often, ne always. Da agenti ne vide scenarije sledi iz analogije sa holdout skupom i nije izričito navedeno. Glasovi su 2-1 i 3-0.

Izvori: https://www.strongdm.com/blog/the-strongdm-software-factory-building-software-with-ai, https://simonwillison.net/2026/Feb/7/software-factory/

### Pouzdanost: medium (glasanje 2-1 / 3-0)

Model troška: StrongDM kao orijentir navodi najmanje 1.000 dolara u tokenima po inženjeru dnevno. Willison to preračunava na oko 20.000 dolara mesečno i pita se da li je održivo. Tvoj model (Max pretplata, bez API ključa, pauza do reseta limita) je suprotan pol: fiksan trošak, a usko grlo je rate limit, ne novac.

Dokaz: Citat: If you haven't spent at least $1,000 on tokens today per human engineer, your software factory has room for improvement. To je aspiraciono pravilo, nije izmeren trošak, a 20.000 dolara je Willisonova ekstrapolacija. Ne važi za sve proizvode, jer Copilot, Cursor i Codex imaju i pretplate po korisniku.

Izvori: https://www.strongdm.com/blog/the-strongdm-software-factory-building-software-with-ai, https://simonwillison.net/2026/Feb/7/software-factory/

### Pouzdanost: high (glasanje 3-0)

Claude Code činjenice bitne za tvoj harness. Prvo, --bare ne čita OAuth ni keychain i traži ANTHROPIC_API_KEY ili apiKeyHelper, pa harness na Max pretplati mora da radi bez --bare. Drugo, bez --bare claude -p izvršava hookove iz .claude/settings.json i povezuje MCP servere iz .mcp.json, bez dijaloga za poverenje, i u folderu kome nikad nisi ukazao poverenje. Agent može da upiše takav fajl koji će sledeće pokretanje izvršiti. Treće, claude -p --worktree pravi worktree pod .claude/worktrees/<ime>/ na grani worktree-<ime> i preskače proveru poverenja.

Dokaz: Upozorenje iz dokumentacije je preneto doslovno, a claude --help na ovoj mašini (2026-12-09) potvrđuje ponašanje --bare. Preporuka koja odatle sledi: harness pre pokretanja proverava diff .claude/ i .mcp.json u worktree, ili ih odbija pri commitu. Ovu preporuku nisam testirao.

Izvori: https://docs.claude.com/en/docs/claude-code/headless, https://code.claude.com/docs/en/worktrees.md

### Pouzdanost: high (glasanje 3-0)

Stopa merge za agentske PR: od 33.596 PR u AIDev skupu (repozitorijumi sa više od 100 zvezdica) spojeno je 71,5%, zatvoreno bez merge 21,6%, a otvoreno je ostalo 6,9%. Po agentu: Codex 82,6%, Cursor 65,2%, Claude Code 59,0%, Devin 53,8%, Copilot 43,0%. Druga studija (37.623 PR, decembar 2024 do jul 2025) nalazi da se Codex PR revertuju u 6,1% slučajeva, ljudski u 11,5%, a Devin PR u 14,5%.

Dokaz: Brojevi su provereni doslovno u tri preprinta. Uzorci su neujednačeni (Claude Code ima samo 459 PR, a Codex čini 65% skupa). Codex PR često otvara i spaja isti developer. Podaci su iz 2025, preprinti nisu recenzirani, a jedan rad ima samo jednog autora. Merge stopa meri prihvatanje, ne kvalitet.

Izvori: https://arxiv.org/html/2601.15195, https://arxiv.org/html/2602.19441v1, https://arxiv.org/pdf/2609.17598

### Pouzdanost: high (glasanje 3-0)

Uzroci neuspeha: pad CI provera ima najjaču povezanost sa odbijanjem, i svaka dodatna pala provera smanjuje šanse za merge za oko 15%. Od 600 ručno označenih odbijenih PR, 38% je napustio reviewer, 23% su duplikati, a 17% su padovi CI ili testova. Tvoj harness ovo već delimično rešava, jer pokreće check pre In Review. Vredi dodati proveru duplikata, odnosno da li isti task ili sličan već ima otvorenu granu.

Dokaz: Cliff delta -0,24 je najveći među pet merenih faktora, a odnos šansi je 0,85. Kategorisano je zapravo 562 od 600 PR. Rezultati su korelacioni.

Izvori: https://arxiv.org/html/2601.15195

### Pouzdanost: high (glasanje 3-0)

Veličina i plan: trud reviewa koreliše sa veličinom PR (r oko 0,6), a model na osobinama poznatim u trenutku kreiranja predviđa trud sa AUC 0,958 (vremenska podela) odnosno 0,83 (podela po repozitorijumima). Neplanirane promene preko više komponenti najjače predviđaju napuštanje PR, a navedeni plan štiti. Veće promene i force push smanjuju šansu za merge, a angažovan reviewer je najjači korelat integracije. Za tvoj harness: traži od agenta plan na početku, zapiši ga u komentar taska, i označi ili odbij diff iznad praga u linijama ili fajlovima.

Dokaz: Među dominantnim osobinama je i body_length, dužina opisa PR, koja nije čisto strukturna mera. Stopa ghostinga je 3,8%. Codex ima 10,0%, ali na drugačijoj osnovici, pa se te dve brojke ne mogu direktno porediti.

Izvori: https://arxiv.org/html/2601.00753v2, https://arxiv.org/html/2602.19441v1

### Pouzdanost: high (glasanje 3-0)

AI review ne zamenjuje čoveka: PR koje je pregledao samo agent za review spajaju se u 45,20% slučajeva, a oni koje su pregledali samo ljudi u 68,37%, što je razlika od 23,17 procentnih poena. 60,2% zatvorenih PR sa samo agentskim reviewom ima signal ispod 30%, a 12 od 13 alata ima prosečan signal ispod 60%. Za tebe to znači da AI review može da posluži kao jeftin predfilter, ali ljudska kapija In Review treba da ostane.

Dokaz: Brojke su potvrđene u apstraktu preprinta iz aprila 2026 (3.109 PR). Rezultat je korelacioni, jer PR koji idu samo na agentski review mogu biti drugačiji od ostalih.

Izvori: https://arxiv.org/abs/2604.03196

## Ograničenja

Potvrđene tvrdnje pokrivaju samo StrongDM, PostHog, Claude Code dokumentaciju i četiri arXiv preprinta na skupu AIDev. Nijedna tvrdnja o tome kako Factory.ai Droids, Codex cloud, Copilot coding agent, Devin, Cursor background agents, Sweep ili OpenHands interno biraju modele, izoluju kontejnere ili rade observability nije prošla verifikaciju. Taj deo pitanja je ostao bez potvrđenog odgovora i ovde se ne tvrdi. Empirijski podaci potiču iz 2025, pre današnjih verzija agenata, i obuhvataju samo javne repozitorijume sa više od 100 zvezdica. Svi radovi su nerecenzirani preprinti. Opis harnessa je uzet iz zadatka i nije proveren u kodu. Preporuke (holdout testovi, provera .claude i .mcp.json, prag veličine diffa, obavezan plan) su zaključci izvedeni iz nalaza i nisu testirane. Odbačena tvrdnja: da headless worktree ostaju neočišćeni i sa lockom koji korisnik mora ručno da ukloni (glasanje 0-3).

## Otvorena pitanja

* Kako komercijalni sistemi (Codex cloud, Copilot coding agent, Devin, Factory Droids) tačno izoluju izvršavanje, biraju model po tasku i prijavljuju greške? Nijedna takva tvrdnja nije potvrđena.
* Koliko Max pretplata realno daje paralelnih claude -p poslova pre rate limita, i da li paralelne lane vredi pokretati ili samo stvaraju čekanje?
* Da li LLM ocena scenarija van repozitorijuma, u stilu StrongDM satisfaction, daje pouzdan signal na malim projektima jednog developera?
* Kako najjednostavnije sprečiti da agent u worktree izmeni .claude/settings.json ili .mcp.json kada --bare nije dostupan na pretplati?

## Odbačeno

* Headless -p worktrees are not cleaned up automatically and keep a lock that the user must remove manually. (0-3, https://code.claude.com/docs/en/worktrees.md)

## Izvori

* https://www.strongdm.com/blog/the-strongdm-software-factory-building-software-with-ai (primary)
* https://simonwillison.net/2026/Feb/7/software-factory/ (blog)
* https://posthog.com/newsletter/software-factories (blog)
* https://rywalker.com/research/cloud-coding-agent-platforms (blog)
* https://www.alexcloudstar.com/blog/best-background-coding-agents-2026/ (blog)
* https://techsy.io/en/blog/background-coding-agents-compared (blog)
* https://daily.dev/posts/best-background-coding-agents-2026-compared-gnr3iuzyk (blog)
* https://code.claude.com/docs/en/worktrees.md (primary)
* https://docs.claude.com/en/docs/claude-code/headless (primary)
* https://dev.to/edwardkubiak/git-worktrees-headless-ai-sessions-a-pattern-for-parallel-code-generation-2i5 (unreliable)
* https://dev.to/tomastomas/building-an-automated-rd-team-with-claude-code-agents-and-cicd-part-3-20o6 (blog)
* https://dev.to/sahil_kat/how-to-keep-parallel-coding-agents-from-stepping-on-each-other-e5g (blog)
* https://tessl.io/registry/skills/github/salemaziel/omc-octo-quintet/quintet-headless-worktrees (blog)
* https://amux.io/guides/anthropic-agentic-billing-june-2026/ (blog)
* https://dev.to/vainamoinen/what-anthropics-200-agent-sdk-credit-means-if-you-run-claude-p-in-production-ce2 (blog)
* https://clawdbytes.pages.dev/article/2026-05-14-claude-p-headless-mode-cannot-use-max-limits-will-fall-under-api-plan.html (blog)
* https://www.developersdigest.tech/blog/claude-code-weekly-limit-drain-headless-sdk-cli-metering-2026 (blog)
* https://arxiv.org/html/2601.15195 (primary)
* https://arxiv.org/pdf/2609.17598 (primary)
* https://arxiv.org/abs/2604.03196 (primary)
* https://arxiv.org/html/2602.19441v1 (primary)
* https://arxiv.org/html/2601.00753v2 (primary)
