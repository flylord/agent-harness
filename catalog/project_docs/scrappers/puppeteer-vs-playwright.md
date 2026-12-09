# Kako puppeteer i Playwright pokreću browser

Pojmovi su objašnjeni u [bot-detection.md](bot-detection.md#pojmovi).

Verzije u testu: `puppeteer-core` 24.43.1, `playwright-core` 1.65.0, Google Chrome 157, Playwright Chromium 158. Opcije ispod su pročitane iz `ps` dok je browser radio (`botlab/` skripte).

## Tri načina

| | `puppeteer.connect` na port 9222 | `puppeteer.launch` | Playwright `chromium.launch` |
|---|---|---|---|
| Ko pokreće Chrome | čovek ili `start-chrome.sh` | puppeteer | Playwright |
| Binarni fajl | sistemski Google Chrome | `executablePath` (ovde sistemski Chrome) | sopstveni Chromium build, za headless `chromium_headless_shell` |
| Veza | WebSocket na `--remote-debugging-port=9222` | WebSocket, `--remote-debugging-port=0` (slučajan port) | `--remote-debugging-pipe` (pipe, bez porta) |
| Profil | stalni, `/tmp/chrome-scraper-profile` | privremeni `puppeteer_dev_chrome_profile-*` | privremeni `playwright_chromiumdev_profile-*` |
| `--enable-automation` | ne | da | ne u listi opcija, ali `navigator.webdriver` je ipak `true` |
| Headless | ne | `--headless=new` (pravi Chrome bez prozora) | `--headless` u posebnom headless shell-u |

## Puppeteer launch, bitne opcije

- `--enable-automation`: postavlja `navigator.webdriver = true` i traku "Chrome is being controlled by automated test software".
- `--headless=new`, `--ozone-platform=headless`, `--ozone-override-screen-size=800,600`: ekran 800x600, prozor 780x580.
- `--use-angle=swiftshader-webgl`: WebGL renderuje softverski, pa renderer glasi `SwiftShader`.
- `--disable-extensions`, `--disable-sync`, `--disable-background-networking`, `--metrics-recording-only`, `--password-store=basic`, `--use-mock-keychain`.

## Playwright launch, bitne opcije

- `--remote-debugging-pipe`: komunikacija preko pipe-a, nema otvorenog porta.
- `--headless`, `--hide-scrollbars`, `--mute-audio`, `--no-sandbox`, `--enable-unsafe-swiftshader`.
- `--blink-settings=primaryHoverType=2,...,primaryPointerType=4`: lažira tip pokazivača.
- Dugačka `--disable-features=...` lista.
- `--enable-automation` se ne vidi u komandnoj liniji, a `navigator.webdriver` je `true`. Kako ga Playwright postavlja (verovatno preko CDP-a) nisam proverio.
- Headless shell (Chromium 158): `navigator.plugins.length` je 0, `window.chrome` je `undefined`, `Notification.permission` je `denied`, nema `Accept-Language` zaglavlja, `sec-ch-ua` sadrži `"HeadlessChrome"`.
- Sa `channel: 'chrome'` Playwright pokreće sistemski Google Chrome, `sec-ch-ua` je onda kao kod korisnika, ali `webdriver` ostaje `true`.

## Zašto ponude koristi puppeteer i debug port

- Kači se na pravi Chrome koji radi sa prozorom: bez `webdriver`, bez headless razlika, sa pravim GPU-om i stalnim profilom.
- Playwright `connectOverCDP` postoji i radi na isti port, ali je Playwright pravljen za testove i sam pokreće browser. Puppeteer je za ovaj način direktniji i lakši (`puppeteer-core` bez preuzimanja browsera).
- Jedan dugovečni Chrome i fiksni tabovi umesto browsera po zadatku.
