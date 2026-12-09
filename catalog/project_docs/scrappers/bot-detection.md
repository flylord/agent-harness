# Kako se botovi prepoznaju

Cilj: znati šta zaštita može da vidi, za sopstvenu zaštitu i za `commerce_inteligence`. Deo o Cloudflare-u je opis javno poznatog ponašanja, nije provereno iznutra. Tabela merenja i eksperiment su provereni.

## Pojmovi

- **webdriver**: WebDriver je standard za upravljanje browserom iz programa (Selenium, chromedriver). `navigator.webdriver` je JS svojstvo koje browser postavi na `true` kad njime upravlja program, na primer kad je pokrenut sa `--enable-automation`. Sajt ga pročita jednom linijom, zato je to prva provera svake zaštite. Kod čovekovog Chrome-a je `false`.
- **CDP (Chrome DevTools Protocol)**: protokol preko kog DevTools (F12) razgovara sa Chrome-om. Komande su JSON poruke preko WebSocket-a ili pipe-a: "otvori URL", "izvrši ovaj JS", "daj mi sve mrežne zahteve", "obriši kolačiće". Puppeteer i Playwright su biblioteke koje šalju te komande. `--remote-debugging-port=9222` otvara CDP na portu, pa se bilo koji program može zakačiti na već pokrenut Chrome.
- **Runtime**: domen CDP-a za izvršavanje JavaScript-a u stranici (`Runtime.evaluate`) i praćenje konzole. `Runtime.enable` ga uključuje, i od tada Chrome šalje programu sve što stranica ispiše u konzolu. Na tome je zasnovan trik za otkrivanje: kad neko sluša konzolu, Chrome mora da pretvori objekat iz `console.debug` u tekst i usput pozove getter koji je zaštita podmetnula. U Chrome 157 trik u testu nije radio.
- **WebGL**: JS API za 3D grafiku u browseru, crta preko grafičke kartice. Sajt može da pita koja kartica crta (`UNMASKED_RENDERER_WEBGL`, ovde `NVIDIA GeForce RTX 5060`), ili da nacrta sliku i izračuna otisak, jer svaka kartica i drajver crtaju malo drugačije.
- **SwiftShader**: Google-ova softverska grafička kartica, crta WebGL na procesoru bez prave kartice. Koristi se na serverima, u Docker-u i u headless Chrome-u. Kad WebGL prijavi `SwiftShader`, to je jak znak da stranicu ne gleda čovek za pravim računarom.
- **window.chrome**: objekat koji postoji samo u Chrome-u i browserima na Chromium-u (`chrome.loadTimes`, `chrome.app`). Firefox i Safari ga nemaju. U Playwright headless shell-u je `undefined` iako User-Agent kaže Chrome, i ta kontradikcija ga odaje.

## JA4+ otisci

Skup otisaka mrežnog saobraćaja firme FoxIO, naslednik JA3. Svaki opisuje jedan sloj veze kao kratak string koji se može porediti, grupisati i staviti na crnu listu. Licenca je u istraživanju potvrđena; opisi ostalih otisaka su iz znanja, nisu provereni u FoxIO dokumentaciji.

Licenca: JA4 (TLS klijent) je BSD, slobodan za sve. Ostali su pod FoxIO License 1.1: besplatni za sopstvenu upotrebu, za prodaju kao deo proizvoda traže OEM licencu.

- **JA4**: TLS ClientHello. TLS verzija, broj šifri i ekstenzija (sortirane, pa Chrome-ovo mešanje redosleda ne smeta), ALPN (`h2` ili `http/1.1`), da li šalje SNI. Primer: `t13d1516h2_8daaf6152771_02713d6af862`. Otkriva `requests`, Go ili curl koji glume Chrome.
- **JA4H**: HTTP zahtev. Metoda, HTTP verzija, ima li kolačića i referer-a, broj zaglavlja, prvi jezik iz `Accept-Language`, heš imena zaglavlja po redosledu, heš imena kolačića. Otkriva klijente koji šalju zaglavlja drugim redom ili drugim skupom nego pravi browser.
- **JA4T**: TCP SYN klijenta. Veličina TCP prozora, redosled TCP opcija, MSS, window scale. Otkriva operativni sistem i mrežu (Windows, Linux i macOS se razlikuju; VPN i tunel smanjuju MSS). Klasika: UA kaže Windows, a TCP je Linux server. curl_cffi i slični ovo ne menjaju.
- **JA4TS**: isto kao JA4T, za SYN-ACK servera.
- **JA4S**: TLS ServerHello. Za prepoznavanje servera i C2 infrastrukture, nebitno za botove.
- **JA4X**: kako je napravljen X.509 sertifikat (redosled polja). Prepoznaje alate koji generišu sertifikate, uglavnom malware.
- **JA4L**: kašnjenje veze iz vremena između paketa, procena fizičke udaljenosti klijenta. Hvata IP koji tvrdi da je u Srbiji dok je klijent daleko iza proxy-ja.
- **JA4SSH**: obrazac SSH saobraćaja (interaktivno ili prenos fajla). Nebitno za web.
- **JA4D**: DHCP otisak uređaja u lokalnoj mreži. Nebitno za web.

Za commerce_inteligence:

- **JA4 i JA4H** se računaju na sopstvenom serveru: nginx modul ili Go proxy kao `fingerproxy`, jer collector iza nginx-a ne vidi TLS. Iza Cloudflare-a koristiti Cloudflare-ove vrednosti, jer TLS vezu tamo otvara Cloudflare.
- **JA4T** traži sirove TCP pakete (`TCP_SAVED_SYN` ili eBPF). Kako se to radi u Go-u nije potvrđeno.
- **JA4L** pomaže protiv proxy-ja, ali daje lažne uzbune na satelitskim i mobilnim vezama.

## Slojevi signala

### 1. Mreža, pre bilo kakvog HTML-a

- **IP adresa**: ugled (datacentar, VPN, proxy, poznati botnet), broj zahteva u vremenu, broj različitih sajtova sa iste adrese. Cloudflare vidi saobraćaj ka milionima sajtova, pa zna da je jedna IP adresa otvorila hiljade njegovih sajtova za sat vremena.
- **TLS otisak (JA3, JA4)**: redosled šifri, ekstenzija i krivih u TLS ClientHello. `curl`, Python `requests`, Go `net/http` imaju drugačiji otisak od Chrome-a, čak i kad lažu User-Agent.
- **HTTP/2 otisak**: SETTINGS okvir, redosled pseudo zaglavlja, prioriteti.
- **Zaglavlja**: redosled, `Accept-Language`, `sec-ch-ua*`, `sec-fetch-*`. Headless Playwright nije slao `Accept-Language`.

### 2. JavaScript u browseru

Izmereno probnom stranom `botlab/probe.html`:

| Način | webdriver | HeadlessChrome u UA | plugins | window.chrome | WebGL | prozor |
|---|---|---|---|---|---|---|
| običan Chrome | false | ne | 5 | object | NVIDIA | stvarni |
| `puppeteer.connect` na 9222 | false | ne | 5 | object | NVIDIA | stvarni |
| sirovi CDP tab (`/json/new`, bez puppeteer-a) | false | ne | 5 | object | NVIDIA | stvarni |
| `puppeteer.launch` headless | **true** | **da** | 5 | object | **SwiftShader** | **800x600** |
| `puppeteer.launch` sa prozorom | **true** | ne | 5 | object | NVIDIA | **800x600** |
| Playwright Chromium headless | **true** | **da** | **0** | **undefined** | **SwiftShader** | 1280x720 |
| Playwright Chromium sa prozorom | **true** | ne | 5 | object | NVIDIA | 1280x720 |
| Playwright `channel: chrome` sa prozorom | **true** | ne | 5 | object | NVIDIA | 1280x720 |
| Lightpanda 1.0.3 (`lightpanda serve`, puppeteer `connect`) | false | ne, ali UA je `Lightpanda/1.0` | **0** | **undefined** | **nema WebGL** | 800x600 |

### Lightpanda

Lightpanda nije Chrome. To je poseban headless browser (Zig, V8 za JS), bez renderovanja, koji govori CDP, pa se puppeteer kači na njega (`lightpanda serve --host 127.0.0.1 --port 9333`, `puppeteer.connect({ browserWSEndpoint: 'ws://127.0.0.1:9333' })`). OIDL ga koristi preko `lightpanda mcp` (`LightpandaFetcher.php`). Izmereno lokalno:

- Sam se predstavlja: `User-Agent: Lightpanda/1.0`, `sec-ch-ua: "Lightpanda";v="1"`, `sec-ch-ua-full-version-list: "Lightpanda";v="1.0.3"`. `--user-agent` ne sme da sadrži "Mozilla" i `Sec-Ch-Ua` se šalje uvek, pa se ne može lažno predstaviti kao Chrome.
- `navigator.webdriver` je `false`.
- `plugins` i `mimeTypes` 0, `window.chrome` ne postoji, `webgl` kontekst je `null`, nema `RTCPeerConnection`, `navigator.mediaDevices`, `navigator.getBattery`.
- `hardwareConcurrency` 4 i `deviceMemory` 8 su fiksne vrednosti (mašina ima 12 jezgara).
- Ekran 800x600, a `screen.availHeight` 1040: dostupna visina veća od ekrana, kontradikcija.
- `devicePixelRatio` 1, `maxTouchPoints` 0, nema događaja miša.
- `canvas` 2D postoji i `toDataURL` vraća PNG; da li stvarno crta nije provereno.
- Zaglavlje `Accept: */*` i na zahtevu iz `fetch`, `Accept-Language: en-US,en;q=0.9`.

Za zaštitu: Lightpanda se prepoznaje već po UA i `sec-ch-ua`, bez JS-a. Ko ga koristi pošteno se predstavlja; blokirati ga ili ne je odluka vlasnika sajta.

Ostalo što se proverava u JS-u:

- `navigator.webdriver`, `HeadlessChrome` u `userAgent` i `sec-ch-ua`.
- `navigator.plugins`, `mimeTypes`, `languages`, `hardwareConcurrency`, `deviceMemory`.
- `Notification.permission` u odnosu na `navigator.permissions.query({name:'notifications'})`. Kod Playwright headless: `denied` naspram `prompt`, kontradikcija.
- WebGL renderer (`SwiftShader` znači bez GPU-a), canvas i audio otisak.
- Odnos `innerWidth` i `outerWidth`, veličina ekrana, `screen.availHeight`.
- Promenljive koje alati ostave na `window` (`cdc_*` od chromedriver-a, `__playwright*`, `__pw*`). U testu nijedna nije nađena.
- Otkrivanje CDP-a: `console.debug(objekat)` sa getter-om na `stack`; kad DevTools klijent sluša (`Runtime.enable`), Chrome serijalizuje objekat i pozove getter. U Chrome 157 trik nije reagovao ni kod puppeteer-a. Zaštite koriste novije varijante, nisu testirane.
- Lažirani API-ji: stealth dodaci prepisuju `navigator.webdriver`, pa `Function.prototype.toString` na getter-u ne vraća `[native code]`, ili `Object.getOwnPropertyDescriptor` otkrije da je svojstvo na pogrešnom mestu.

### 3. Ponašanje

- Pokreti miša, skrol, tastatura, fokus prozora, vreme do prvog događaja.
- Navigacija: direktan ulaz na dubok URL bez referrer-a, nema učitavanja slika, stranice brže nego što čovek čita.
- Ritam: isti razmaci između zahteva, istovremeni zahtevi ka istom sajtu.

### 4. Izazov (challenge)

Cloudflare "Just a moment..." strana pokreće JS proveru i postavlja `cf_clearance` kolačić. Turnstile je verzija koja ponekad traži klik. Ako provera ne prođe, strana se ponavlja ili vraća 403.

## Eksperiment: dva "blokirana" sajta

- **najam-satora-hr.com**: nije Cloudflare, `server: hcdn` (Hostinger CDN). Ranije je dao 403 tokom masovnog run-a. Kasnije vraća 200 i sa `curl`-om i sa sirovim CDP tabom. Zaključak: privremeno ograničenje, verovatno po broju zahteva, ne prepoznavanje automatizacije.
- **malizakladi.si**: Cloudflare. `curl` dobija 403. Sirovi CDP tab bez puppeteer-a i posle 25 sekundi ostaje na "Just a moment...". **Običan Chrome bez debug porta, novi profil, takođe ostaje na "Just a moment..."** posle 30 sekundi (istorija pokazuje i URL sa `__cf_chl_rt_tk`). Zaključak: blokira bez obzira na automatizaciju. Uzrok je pravilo vlasnika sajta ili ugled IP adrese posle masovnog run-a, ili Turnstile koji čeka klik. Koji od ta tri nije utvrđeno; provera bi bila poseta sa druge IP adrese.

Uklanjanje uzroka automatizacije ovde nema efekta, jer i čovekov Chrome ne prolazi.

## Šta primeniti u commerce_inteligence

`commerce_inteligence` ima tracker skriptu u browseru i Go collector. Signali po mestu gde se mogu skupiti:

**Tracker (browser), uz svaki događaj ili jednom po sesiji:**
- `webdriver`, `HeadlessChrome` u UA, `plugins.length`, `typeof window.chrome`.
- WebGL renderer (`SwiftShader`, `llvmpipe`), veličina prozora i ekrana, `outerWidth` 0.
- Kontradikcija `Notification.permission` i `permissions.query`.
- Da li postoji bar jedan `mousemove`, `scroll`, `touchstart` ili `keydown` pre događaja kao što je dodavanje u korpu.
- Provera da li je `navigator.webdriver` getter prepisan (`toString` nije native).

**Collector (server):**
- IP: ASN datacentra (AWS, Hetzner, OVH, Google), broj događaja po IP-u u minuti, broj sesija po IP-u.
- Zaglavlja: nedostaje `Accept-Language`, `sec-ch-ua` sadrži `HeadlessChrome`, UA i `sec-ch-ua` se ne slažu.
- TLS otisak ako nginx ispred collector-a može da ga izračuna (JA4 modul ili prosleđeno zaglavlje od CDN-a).
- Vreme: događaji u razmacima ispod ljudskog, savršeno pravilni razmaci.

**Pravilo:** nijedan signal sam ne dokazuje bota. Naš Chrome preko debug porta prolazi sve JS provere iz tabele, a otkriva ga tek ponašanje i IP. Zato se signali sabiraju u skor po sesiji, a odluka (filtriranje iz analitike, ne blokada) se donosi iznad praga.

## Alat

`botlab/`: `server.mjs` (port 8765, upisuje rezultate i zaglavlja u `results.jsonl`), `probe.html` (provere), `run.mjs <način>` (pokreće jedan od načina iz tabele). Putanje do `puppeteer-core` i `playwright-core` u `run.mjs` pokazuju na `ponude/app`.

## Istraživanje

Sve poznate tehnike zaobilaženja i kako ih prepoznati, sa izvorima: [reports/Zaobilaženje i prepoznavanje botova.md](<reports/Zaobilaženje i prepoznavanje botova.md>). Beleške su u `research_notes/`.
