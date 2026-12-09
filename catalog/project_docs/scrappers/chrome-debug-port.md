# Chrome preko debug porta (ponude, job-crawler)

Pojmovi (CDP, webdriver, WebGL, ...) su objašnjeni u [bot-detection.md](bot-detection.md#pojmovi).

Ovako scraperi u `ponude` (`scripts/start-chrome.sh`, `app/api/src/cli/homepages-fetch.ts`) i u `cv/CLIs/job-crawler` pokreću browser.

## Pokretanje

```bash
google-chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-scraper-profile \
  --no-first-run \
  --disable-backgrounding-occluded-windows \
  --disable-renderer-backgrounding \
  --disable-background-timer-throttling &
```

- Pravi Google Chrome iz sistema, sa prozorom. Nije headless.
- Poseban profil u `/tmp/chrome-scraper-profile`, odvojen od ličnog profila.
- Tri `--disable-*background*` opcije sprečavaju da Chrome uspori tabove koji nisu u fokusu. Bez njih tajmeri i renderovanje u pozadinskim tabovima stanu, pa paralelni tabovi ne rade.
- `--remote-debugging-port=9222` otvara CDP (Chrome DevTools Protocol) na `http://127.0.0.1:9222`. `/json/version` vraća `webSocketDebuggerUrl`.

## Kačenje

```ts
const { webSocketDebuggerUrl } = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const browser = await puppeteer.connect({ browserWSEndpoint: webSocketDebuggerUrl, defaultViewport: null });
```

- `puppeteer-core` (bez preuzetog Chromium-a) se kači na Chrome koji već radi. Ne pokreće ga.
- `defaultViewport: null`: koristi stvarnu veličinu prozora, bez emulacije 800x600.
- Jedan Chrome, fiksan broj tabova (`FETCH_CONCURRENCY`), tab se ponovo koristi. Između sajtova `Network.clearBrowserCookies` i `Storage.clearDataForOrigin`.
- `browser.disconnect()` na kraju, ne `close()`: Chrome ostaje da radi.

## Zašto ovako, a ne `puppeteer.launch` ili Playwright

Izmereno na lokalnoj probnoj strani (vidi [bot-detection.md](bot-detection.md), tabela). Chrome pokrenut ovako izgleda isto kao Chrome koji je čovek otvorio:

- `navigator.webdriver` je `false`. Kod `puppeteer.launch` i kod Playwright-a je `true`, i sa prozorom i bez njega.
- Nema `--enable-automation`, nema `HeadlessChrome` u User-Agent-u ni u `sec-ch-ua`.
- Pravi GPU u WebGL-u (`NVIDIA ... RTX 5060`), ne `SwiftShader`.
- Pravi Google Chrome, pa su TLS otisak i `sec-ch-ua` (`"Google Chrome";v="157"`) isti kao kod korisnika.
- Profil se čuva između pokretanja i može se ručno otvoriti, prijaviti, prihvatiti kolačiće.
- Ako se Node skripta sruši, Chrome i dalje radi. Sledeći run se samo zakači.

## Tragovi koji ostaju

- Port 9222 je otvoren na localhost-u. Sajt ga ne vidi spolja, ali lokalni softver može.
- Puppeteer na svakom tabu uključuje CDP domene (`Runtime`, `Network`, `Page`). Stari trik za otkrivanje `Runtime.enable` (getter na `Error.stack` u `console.debug`) u Chrome 157 nije reagovao ni u jednom testu.
- Ponašanje: nema miša, skrolovanja ni tastature, stranice se otvaraju brzo jedna za drugom, mnogo sajtova sa iste IP adrese.
- Kod `cdp-puppeteer` probe `innerWidth` (3006) je bio veći od `outerWidth` (3005). Kod običnog Chrome-a nije. Sitna anomalija, nije proverena dalje.

## Opasnosti

- `pkill -f chrome-scraper-profile` iz `start-chrome.sh` ubija sve procese sa tim tekstom u komandnoj liniji, uključujući shell koji ga je pokrenuo ako sadrži isti tekst.
- Novi browser context po sajtu, bez zatvaranja, ostavlja hiljade procesa. Koristiti fiksne tabove.
