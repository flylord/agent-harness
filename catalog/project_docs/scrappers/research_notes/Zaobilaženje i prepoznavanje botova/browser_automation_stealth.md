# Browser automation stealth tools and how each is detected (defensive notes, state late 2026)

## JS level stealth plugins: puppeteer-extra-plugin-stealth, playwright-stealth

### Takeaway
These plugins patch browser APIs from JavaScript (getters wrapped in Proxy, faked toString), so they leave artifacts in the JS engine itself, and they do nothing about the CDP protocol leaks. The original plugin looks unmaintained (license years 2018 to 2023) and is described as less widely used in 2025.

### Cited Findings
- Evasion modules named in the repo: user-agent-override (UA, language, platform), navigator.vendor, navigator.webdriver, iframe.contentWindow, media.codecs, chrome.runtime, navigator.plugins, webgl.vendor, window.outerdimensions, console.debug; user-agent and accept-language modules removed as obsolete. Latest changelog release v2.4.7, no date, license "2018 - 2023": [puppeteer-extra stealth README](https://github.com/berstend/puppeteer-extra/tree/master/packages/puppeteer-extra-plugin-stealth)
- Stealth wraps getters such as navigator.languages in a Proxy and patches toString() to look native; Proxies can leak indirectly through error stack traces or exception types; the plugin is "less widely used today" (article dated 2025-06-11): [Castle: from Puppeteer stealth to Nodriver](https://castle.io/blog/from-puppeteer-stealth-to-nodriver-how-anti-detect-frameworks-evolved-to-evade-bot-detection)
- Overriding console objects is not a reliable defense, since checks can detect Proxy usage or its side effects: [rebrowser blog on Runtime.Enable](https://rebrowser.net/blog/how-to-fix-runtime-enable-cdp-detection-of-puppeteer-playwright-and-other-automation-libraries)
- DataDome published a dedicated article on detecting puppeteer-extra-plugin-stealth, but it returned HTTP 403 to fetching, so its contents are not captured here: [DataDome](https://datadome.co/threat-research/detecting-headless-chrome-puppeteer-extra-plugin-stealth/)

### Inferences
- Generic patch detectors worth implementing in the tracker: compare `Function.prototype.toString` output of patched getters against native form, inspect property descriptors on `Navigator.prototype` (own property on the instance instead of prototype getter is suspicious), force errors inside getters and inspect stack frames for Proxy/anonymous frames, and compare values in a Web Worker against the main thread (JS patches injected into pages usually do not reach workers). These are standard techniques (CreepJS style) but this note did not fetch a primary source confirming each one; treat as design guidance to verify.
- Because stealth runs on stock Puppeteer/Playwright, all CDP and framework leaks in the next sections still apply.

### Gaps
- playwright-stealth (Python port) evasion list and maintenance were not fetched.
- CreepJS source ("lies" detection) was not fetched; no citation for the worker mismatch check specifically.

## CDP level leaks and the patched drivers (undetected-chromedriver, nodriver, zendriver, Selenium-Driverless, rebrowser-patches, patchright, SeleniumBase UC, botasaurus)

### Takeaway
In 2025 to 2026 the strongest client side signals against Chromium automation are protocol side effects: Runtime.enable serialization, framework injected globals and stack names, and the CDP mouse coordinate bug. Patched drivers (rebrowser, patchright, nodriver family) remove most of these; what remains is isTrusted/coordinate input artifacts, InitScript timing, and cross layer inconsistency.

### Cited Findings
- Runtime.Enable makes the browser emit Runtime.consoleAPICalled; page JS detects it in a few lines; used by Cloudflare Turnstile and DataDome; public since June 2024; affects Puppeteer, Playwright and Selenium; open DevTools also triggers it (timing can distinguish): [rebrowser blog](https://rebrowser.net/blog/how-to-fix-runtime-enable-cdp-detection-of-puppeteer-playwright-and-other-automation-libraries)
- Concrete check: create `new Error()`, define a `stack` getter, `console.log(e)`; the getter fires only when CDP serializes console args. False positive: humans with DevTools open: [Castle: detect Playwright](https://castle.io/blog/how-to-detect-headless-chrome-bots-instrumented-with-playwright)
- Playwright default globals: `window.__playwright__binding__`, `window.__pwInitScripts`; functions from exposeFunction/exposeBinding carry an `__installed` boolean and their toString contains "exposeBindingHandle supports a single argument": [Castle: detect Playwright](https://castle.io/blog/how-to-detect-headless-chrome-bots-instrumented-with-playwright)
- Puppeteer adds `//# sourceURL=pptr:...` to evaluated scripts; Playwright runs them via `UtilityScript`; a page reading `new Error().stack` during that code sees the names. Utility world name `__puppeteer_utility_world__` + version, which rebrowser says is not detectable from page scripts. rebrowser-patches fix all three, plus navigator.webdriver and `--enable-automation`; maintained, tested against Puppeteer 25.16.0 (2026-10-22) and Playwright 1.64.1 (2026-10-14): [rebrowser-patches README](https://github.com/rebrowser/rebrowser-patches)
- Patchright: avoids Runtime.enable (isolated contexts), disables Console API entirely, adds `--disable-blink-features=AutomationControlled`, drops `--enable-automation`, `--disable-popup-blocking`, `--disable-component-update`, `--disable-default-apps`, `--disable-extensions`. Chromium only. InitScripts are injected via Routes into HTML responses and are detectable by timing (authors call it low risk). Claims to pass Brotector (with CDP-Patches), Cloudflare, Kasada, Akamai, DataDome, Fingerprint.com, CreepJS: [patchright README](https://github.com/Kaliiiiiiiiii-Vinyzu/patchright)
- Brotector checks: navigator.webdriver; runtime.enabled (Runtime/Console.enable, or DevTools); Input.cordinatesLeak (crbug 1477537); window.cdc (chromedriver); Input.untrusted (isTrusted); canvasMouseVisualizer; UAOverride (empty getHighEntropyValues); SeleniumScriptInjection; PWinitScript (Playwright 1.46.1+); stack.signature (injected JS in stack traces of hooks); pdfStyle (Puppeteer/flag, possible false positives); popupCrash (crbug 340836884, crashes Playwright/Puppeteer): [brotector](https://github.com/kaliiiiiiiiii/brotector)
- CDP input coordinate bug: CDP input commands set screenX/screenY equal to pageX/pageY (crbug 1477537), which never happens for real input except fullscreen: [CDP-Patches](https://github-cdn.pages.dev/Kaliiiiiiiiii-Vinyzu/CDP-Patches). Cloudflare Turnstile used it from about February 2025 (iframe click screenX/Y under 100 instead of hundreds); a Google fix existed in September 2025 but was not merged at article time: [webscraper.io](https://webscraper.io/blog/google-patches-100-precise-cloudflare-turnstile-bot-check)
- CDP Input.dispatchMouseEvent produces `isTrusted = true`, so isTrusted alone does not catch CDP clicks (it catches JS dispatched events): [DEV Community, SmartCaptcha](https://dev.to/ameobius/bypass-yandex-smartcaptcha-with-cdp-mouse-events-2bf4)
- cside reports catching Playwright/browserless by cursor movement models even with curved paths: [cside](https://cside.com/blog/catching-playwright-and-browserless-bots-by-the-cursor)
- undetected-chromedriver: patched chromedriver binary to randomize the `cdc_` key, later prevents injection; suppresses navigator.webdriver and cdc_ (vendor test, uc 3.5.5): [ScrapingBee](https://www.scrapingbee.com/blog/undetected-chromedriver-python-tutorial-avoiding-bot-detection/); cdc_ reappeared per Selenium connection in a SeleniumBase issue: [SeleniumBase #2213](https://www.github.com/seleniumbase/SeleniumBase/issues/2213)
- nodriver drops chromedriver and Selenium and talks CDP over WebSocket, successor to uc: [Scrapfly nodriver](https://scrapfly.io/blog/posts/nodriver-tutorial). Castle describes nodriver as eliminating CDP usage and Selenium-Driverless as avoiding webdriver indicators, with no detection signals named: [Castle](https://castle.io/blog/from-puppeteer-stealth-to-nodriver-how-anti-detect-frameworks-evolved-to-evade-bot-detection)

### Inferences
- Castle's "eliminates all CDP" claim for nodriver conflicts with Scrapfly's description that it talks CDP over WebSocket; the latter matches the tool's design. Treat nodriver as CDP based without Runtime.enable style leaks, still exposed to the coordinate bug and behavioral checks.
- For zendriver (nodriver fork) the same profile likely applies; botasaurus and SeleniumBase UC wrap uc style patching, so cdc_/Selenium injection and CDP input checks are the relevant tests.
- Once crbug 1477537 is fixed in stable Chrome, the coordinate check will stop working; monitor Chrome versions.

### Gaps
- No primary detection writeups found for zendriver, botasaurus, SeleniumBase UC specifically.
- Status of the crbug 1477537 fix in current Chrome stable not verified.
- No reliable published detection for a correctly configured patchright or rebrowser session beyond InitScript timing and behavior.

## Headless Chrome, new vs old headless

### Takeaway
Since the late 2022 codebase unification, new headless matches headful fingerprints except minor quirks; the remaining cheap tells are default UA/Client Hints and headers, plus environment (software GPU) and cross layer mismatch.

### Cited Findings
- Unification in November 2022 made fingerprint based headless detection much less effective: [Castle](https://castle.io/blog/from-puppeteer-stealth-to-nodriver-how-anti-detect-frameworks-evolved-to-evade-bot-detection)
- Server side: `HeadlessChrome` in User-Agent and in `sec-ch-ua` (even when UA changed); Chrome UA without `Accept-Language`: [Castle: detect Playwright](https://castle.io/blog/how-to-detect-headless-chrome-bots-instrumented-with-playwright)
- DataDome: CDP detection works on headful and headless; few inconsistencies remain after UA and webdriver patching: [DataDome CDP signal](https://datadome.co/threat-research/how-new-headless-chrome-the-cdp-signal-are-impacting-bot-detection/)
- Mismatch signal: UA claiming Chrome on Windows with WebGL SwiftShader, or TLS fingerprint of a Linux build: [cside](https://cside.com/blog/headless-browser-detection)

### Inferences
- Old headless (`--headless=old`, now chrome-headless-shell) lacks many features; checks for missing plugins/permissions quirks are outdated against new headless.
- For a Go collector: compare UA, sec-ch-ua, Accept-Language and TLS (JA4) fingerprint per request; that layer is untouched by JS stealth.

### Gaps
- No fetched source enumerating the "minor quirks" left in new headless in 2026.

## Non Chrome headless (Lightpanda, jsdom, HtmlUnit)

### Takeaway
Little published research. Lightpanda reportedly identifies itself and yields identical fingerprints across sessions; such engines lack large API surfaces, so feature presence checks are expected to be strong.

### Cited Findings
- Lightpanda Cloud sessions identified as Lightpanda; same FingerprintJS visitor ID across 19 sessions; no cookies kept (single vendor test): [Gologin review](https://gologin.com/blog/lightpanda-review/)
- Lightpanda is CDP compatible with Playwright/Puppeteer and ships no stealth: [Scrapfly](https://scrapfly.io/compare/lightpanda-alternative)

### Inferences
- Missing rendering (canvas, WebGL, layout metrics), absent APIs, and engine mismatch with the claimed UA should flag these. Not verified by a source.

### Gaps
- No sources fetched for jsdom or HtmlUnit detection.

## Firefox automation (Marionette, WebDriver BiDi) and Camoufox

### Takeaway
Stock Firefox sets navigator.webdriver true whenever Marionette or BiDi is active; CDP support was removed in Firefox 141. Camoufox spoofs at C++ level and admits it remains detectable through consistency and engine checks.

### Cited Findings
- navigator.webdriver true when Marionette and/or WebDriver BiDi run: [Bug 1696425](https://bugzilla.mozilla.org/show_bug.cgi?id=1696425); triggers listed by MDN: [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/webdriver); set for Remote Agent since Firefox 101: [Bug 1719505](https://bugzilla.mozilla.org/show_bug.cgi?id=1719505); BiDi only after CDP removal in Firefox 141: [Firefox remote docs](https://firefox-source-docs.mozilla.org/remote)
- Camoufox: spoofs navigator, headers, screen, WebGL params, WebGPU, fonts, voices, timezone/locale/geo from proxy IP, WebRTC candidates; driver code in isolated world; webdriver false. Leaves canvas pixels/text widths/audio stock. Says it "can still be detected": SpiderMonkey engine behavior cannot look like Chromium, cross OS canvas readback looks random (like LibreWolf/Tor), software rendering reads as server, `instantAnimations` detectable: [camoufox README](https://github.com/daijro/camoufox)

### Inferences
- Detection approach: engine identification (SpiderMonkey vs V8 behaviors) versus claimed UA, and consistency of canvas/font/GPU with claimed OS.

### Gaps
- No Fingerprint.com, Kasada or HUMAN posts fetched on Camoufox.
