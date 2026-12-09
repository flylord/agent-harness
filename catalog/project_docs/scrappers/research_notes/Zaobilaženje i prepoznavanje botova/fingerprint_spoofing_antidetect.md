# Fingerprint spoofing, anti detect browsers and real device farms (defensive view)

## Anti detect browsers: how they spoof and how they get caught

### Takeaway
Anti detect browsers (Multilogin, GoLogin, AdsPower, Dolphin Anty, Kameleo, Octo, Incogniton, Undetectable, Hidemium) give every profile a controlled set of values and route it through its own proxy. Detection does not try to prove that one value is fake. It looks for values that contradict each other, for native function tampering, and for code the tool injects. Tools that patch Chromium at compile time leave far fewer traces than tools that patch through JavaScript.

### Cited Findings
- Techniques: overwriting values such as the user agent, returning controlled per profile output for canvas, WebGL, audio and font enumeration, sometimes randomised; driving many profiles through Selenium; running them inside VMs; giving each profile a proxy whose IP matches the claimed location: [Fingerprint.com](https://fingerprint.com/blog/anti-detect-browser-detection/)
- Fingerprint.com detection layers: an anomaly score for how rare a browser signature is, an ML score trained on known anti detect tools, contradictions between the claimed OS and the rendering, APIs or fonts, CDP control detection, timezone vs IP location, OS vs network traffic (TCP), VM detection, device rarity. A persistent visitor ID can survive while tampering is flagged: [Fingerprint.com](https://fingerprint.com/blog/anti-detect-browser-detection/)
- Fingerprint.com's advice: assume any single signal can be faked, and score consistency across several independent layers: [Fingerprint.com](https://fingerprint.com/blog/anti-detect-browser-detection/)
- Many anti detect browsers inject their fingerprint changing JavaScript with the CDP command `Page.evaluateOnNewDocument`: [Castle](https://blog.castle.io/how-to-detect-scripts-injected-via-cdp-in-chrome-2/)
- JavaScript level spoofing is easier to detect than changes compiled into Chromium, because it has side effects: [Castle, Hidemium](https://blog.castle.io/detecting-hidemium-fingerprinting-inconsistencies-in-anti-detect-browsers/)
- Version and platform feature detection: Hidemium deletes APIs to mimic another OS. On real Chrome 134 on macOS, `navigator.share` and `navigator.canShare` both exist, so a missing one is a tell: [Castle, Hidemium](https://blog.castle.io/detecting-hidemium-fingerprinting-inconsistencies-in-anti-detect-browsers/)
- Undetectable, Safari or Firefox profiles: the script overrides `eval.toString` but not `Function.prototype.toString` itself, so calling toString on toString exposes it. Chromium profiles: the injected script runs even without visible lies; wrapping `document.getElementsByTagName`, adding an iframe and throwing an error yields a stack with the tool's `ready` and `iframeCheck` functions. Castle rates this as highly accurate, but it is tool specific: [Castle, Undetectable](https://castle.io/blog/anti-detect-browser-analysis-how-to-detect-the-undetectable-browser)
- Canvas noise detection (Castle): (1) draw known colours such as `rgba(0,127,255,1)` and read pixels back; any mismatch means the output was altered; (2) `Object.setPrototypeOf(fn, fn)` throws a "Cyclic" error on a native function, while a Proxy override does not throw; plain `toString` checks fail against Proxy overrides; (3) calling `getImageData` with invalid arguments gives an error stack that can show `chrome-extension://` URLs of the injecting extension: [Castle](https://castle.io/blog/detecting-noise-in-canvas-fingerprinting)
- Noise is applied only when a script reads the canvas, not at rest. Firefox, Brave and Samsung Internet add noise on purpose as a privacy feature, so noise alone is not proof of fraud: [Castle](https://castle.io/blog/detecting-noise-in-canvas-fingerprinting)
- Random noise on every read changes the hash each time; reading the same canvas twice exposes it: [DEV Community](https://dev.to/tanwydd/how-your-canvas-fingerprint-gets-you-caught-and-why-random-noise-makes-it-worse-3ba1)
- FP-Inconsistent (UC Davis, 2024): 20 bot services, about 500k requests to a honey site behind DataDome and BotD. Evasion rates were 52.93% against DataDome and 44.56% against BotD. Data driven rules for pairs of attributes that conflict, and for one attribute changing over time, cut evasion by about 48.11% and 44.95%. Tor was flagged because IP geolocation did not match timezone: [arXiv 2406.07647](https://arxiv.org/abs/2406.07647)

### Inferences
- For a JS tracker the cheapest high value checks are: repeated canvas or audio render in one session (hash must be stable), known colour pixel readback, Proxy and toString tamper tests on canvas, WebGL, navigator getters, main thread vs Web Worker values, and API presence that must match the claimed browser version and OS.
- On the server: claimed OS vs TCP/IP stack (p0f style), timezone vs IP geolocation, `Accept-Language` vs IP country, and datacenter or proxy ASN.
- A well built anti detect browser using a real Chromium fork and a real device profile, with a matching residential proxy, can pass all consistency checks. What still links its profiles together is the shared operator: same rare hardware under many "devices", identical behaviour, velocity, and account graph clustering.

### Gaps
- No primary source found per product (Multilogin, GoLogin, AdsPower, Dolphin, Kameleo, Octo, Incogniton) about its spoofing internals. Vendor claims that they use "real fingerprint databases" and kernel level spoofing were not verified.
- The specific conflicting attribute pairs in FP-Inconsistent are in the full paper, not retrieved.
- CSS media queries vs JS values, and font enumeration vs claimed OS, are standard tests but no primary source was fetched in this session.

## Fingerprint generation libraries

### Takeaway
Apify fingerprint-suite and its Python port BrowserForge sample header and JS fingerprints from a Bayesian network trained on real traffic, so the combinations are statistically plausible. Injection still happens through JavaScript, so the tamper checks above still apply.

### Cited Findings
- fingerprint-suite consists of header-generator, fingerprint-generator, fingerprint-injector and generative-bayesian-network; the generator covers both HTTP headers and JS APIs: [GitHub apify/fingerprint-suite](https://github.com/apify/fingerprint-suite)
- BrowserForge is a Python reimplementation that uses a Bayesian generative network to mimic real traffic and needs a model download: [GitHub daijro/browserforge](https://github.com/daijro/browserforge)
- A Rust port embeds the three Bayesian networks of `apify_fingerprint_datapoints` 0.15.0: [docs.rs opentele2-browser](https://docs.rs/opentele2-browser)

### Inferences
- Plausible joint distributions defeat simple pair rules, but a sampled fingerprint does not match what the real hardware renders (canvas, WebGL output, GPU limits, fonts). Rendering based checks remain the strongest test against these.

### Gaps
- No source found measuring how detectable fingerprint-injector is in 2025 to 2026.

## Detector side techniques (CreepJS, FingerprintJS)

### Takeaway
CreepJS is the reference for "lie detection": tampered prototypes and toString, and disagreement between window and worker scope.

### Cited Findings
- CreepJS compares main window values with Web Worker values; many spoofers patch only the main thread navigator. It has a `hasToStringProxy` check and a `hasBadWebGL` check comparing main thread and worker WebGL renderer: [CreepJS docs mirror](https://docsearch.algolia.com/mcp/docs/repo/abrahamjuliot/creepjs), [GitHub CreepJS](https://github.com/abrahamjuliot/creepjs)
- toString discussion in the CreepJS project: [CreepJS #151](https://www.github.com/abrahamjuliot/creepjs/discussions/151)

### Inferences
- Copy CreepJS ideas, not its scoring: weights in secondary blogs are unconfirmed.

### Gaps
- WebGPU, speech voices, media devices and client hints were not researched with sources in this session.

## Real device farms, emulator farms and browser as a service

### Takeaway
Hosted browsers (Browserbase, Bright Data, ZenRows and others) were all detectable in an April 2026 test, mostly through hosting IP, Linux TCP while claiming Windows, and injected JavaScript. Real phone farms run real hardware and real browsers, so per session fingerprint checks fail; only cross session signals (clustering, velocity, network, behaviour) work, and a low volume farm on residential or mobile IPs is practically undetectable per request.

### Cited Findings
- April 2026 survey of 11 hosted stealth browsers with server checks (headers, TCP) and JS: all detectable. Bright Data best (3 rule hits, DigitalOcean hosting), Browserbase 12 (AWS hosting, code injection, CAPTCHA solver), ZenRows 6 (Linux TCP while claiming Windows), Browserless 10, Steel 15 (Puppeteer traces), Spider 16 (CDP, egress IP changed mid session), Anchor 17 (private Chrome extension). Common weaknesses: Linux TCP vs claimed OS, hosting leaks, injected JavaScript: [incoherency.co.uk](https://incoherency.co.uk/blog/stories/stealth-browser-survey-april-2026.html)
- ScrapeOps Feb 2026 benchmark scored Bright Data Scraping Browser 93.33 with static timezones and a language mismatch as weaknesses: [ScrapeOps](https://scrapeops.io/proxy-providers/stealth-browser-fingerprint-benchmark/)
- Bright Data says it emulates full browser environments, varies timing and navigation and generates a unique TLS fingerprint per request (vendor claim): [Bright Data docs](https://docs.brightdata.com/concepts/how-bright-data-handles-blocking)
- Device farms run on real hardware; emulator checks alone do not catch them. Signals: repeated low variance device attributes, shared IP ranges or fast IP rotation with constant device traits, bursty velocity, no warm up, physical proximity clustering. Hard: proxies and mobile IP pools, reset devices, human like scripted behaviour, low spread out volume: [Fingerprint.com device farms](https://fingerprint.com/blog/how-to-detect-device-farm-fraud/)
- Emulators leak inconsistencies in build, graphics and sensors; scripted ADB or Appium sessions often lack normal sensor activity; graph detection links many accounts to few devices: [SEON](https://seon.io/resources/device-farm-emulator-ring-detection/), [Zimperium](https://zimperium.com/blog/prevent-mobile-bot-abuse-a-guide-for-app-security-teams)

### Inferences
- Reliable for the tracker against BaaS: ASN of cloud providers, TCP OS vs UA, CDP and injected script traces, static timezone vs IP.
- Not reliably detectable: a real Android phone in a farm, driven by a human or by ADB tap injection, on a mobile carrier IP, at low volume. In a browser only tracker (no native app, no sensor access beyond what the web exposes) there is no per session signal that separates it from a real user. Only aggregate business signals (account graph, velocity, repeat content) remain.
- Also not reliably detectable: a well configured compiled Chromium anti detect profile with a matching residential proxy and human operator.

### Gaps
- No source on detecting Appium or ADB driven browsers specifically from web JS (for example touch event properties).
- Scrapingbee and Zyte API were not in the tested set; no data found.
