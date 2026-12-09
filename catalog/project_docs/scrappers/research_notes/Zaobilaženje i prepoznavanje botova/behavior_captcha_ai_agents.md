# Behavioral evasion, CAPTCHA solving and AI browser agents: detection for e-commerce analytics

Context: a browser tracker sends product views, searches and cart events to a Go collector. Notes are defensive. Each section gives the evasion, the client and server signals, and what cannot be reliably detected.

## Behavioral simulation (mouse, typing, scrolling) and its detection

### Takeaway
Generated trajectories (Bezier, ghost-cursor, diffusion models) defeat simple heuristics, and CDP-injected input is `isTrusted=true`, so `isTrusted` only catches naive `dispatchEvent` bots. Most real automation today, AI agents included, produces almost no mouse data at all, which is itself the strongest signal; a well-trained generator on a real browser is not reliably detectable from mouse data alone.

### Cited Findings
- Events sent through CDP `Input.dispatchMouseEvent` are marked `isTrusted=true` by the browser, unlike events built with the `MouseEvent` constructor; straight-line, constant-velocity movement is still rejected by behavioral checks ([DEV Community](https://dev.to/ameobius/bypass-yandex-smartcaptcha-with-cdp-mouse-events-2bf4)).
- A January 2026 research note says detection is layered (behavioral, environmental, network) and rates `navigator.webdriver` as unreliable; one V8 error-getter CDP detection trick stopped working in May 2025 ([Zylos](https://zylos.ai/research/cdp-istrusted-research)). Non-authoritative source.
- BeCAPTCHA-Mouse uses neuromotor features plus GAN-generated synthetic trajectories and reports about 93% accuracy against highly realistic bot trajectories from a single path; fusing with classic mouse features raised accuracy by more than 36% relative ([arXiv 2005.00890](https://arxiv.org/abs/2005.00890v1)).
- SapiAgent (IEEE Access 2021) generates trajectories with deep autoencoders that are more human-like than Bezier curves ([CAS catalog](https://katalog.lib.cas.cz/KNAV/EdsRecord/edsdoj,edsdoj.6857df127af459a9d7def2db945fbf3)).
- DMTG (diffusion trajectory generator) benchmarks against Bezier and ghost-cursor and tests CNN, LSTM and TCN discriminators; it describes ghost-cursor as using Fitts' law for velocity ([arXiv 2410.18233](https://arxiv.org/pdf/2410.18233)).
- FP-Agent: agents teleport the pointer to targets (no continuous mousemove), paste text or set values via change events, and scroll in discrete jumps; humans have much higher and more variable inter-key and hold latencies ([FP-Agent, arXiv 2605.01247](https://arxiv.org/html/2605.01247v1)).
- Akamai (August 2026): 63.2% of agentic requests had zero mouse events, 35.8% had fewer than their model's minimum, only 1.0% had enough for the existing mouse model, which flagged under 1% of them; agents show long irregular pauses of several seconds between clicks ([Akamai](https://www.akamai.com/blog/security-research/2026/aug/identifying-agentic-automation-behavioral-telemetry)).
- Akamai's proof of concept (masked autoencoder transformer, about 44k parameters, pretrained on about 3.5M unlabeled sequences, MLP on 2,190 labeled Comet, Atlas and Claude Chrome sequences) reached ROC-AUC 0.981 but PR-AUC only 0.661, and agentic sessions overlap with sparse human sessions such as one click and leave ([Akamai](https://www.akamai.com/blog/security-research/2026/aug/identifying-agentic-automation-behavioral-telemetry)).

### Inferences
- Client signals worth collecting cheaply in the tracker: count of mousemove/pointermove before each click, whether the click point was preceded by movement near it, `isTrusted` (catches only crude bots), key hold and inter-key timing distribution, paste vs typed input, scroll event granularity, `pointerType`, focus and visibility changes, time from page load to first interaction.
- Server side (Go collector): per session inter-event timing entropy, too regular or zero dwell between product views, event sequences impossible for a UI (cart add with no prior view event), event rate per IP/ASN.
- A low PR-AUC at realistic base rates means behavioral scores should be a risk feature, not a block rule, for analytics filtering.
- Not reliably detectable: a trained generator (diffusion, GAN) driving a real Chrome via OS-level input; and short human sessions look like bots, so false positives are unavoidable.

### Gaps
- No source found on using `getCoalescedEvents()` (pointer event coalescing) as a bot signal; it is plausible (CDP input produces no coalesced sub-events) but unverified.
- No independent peer-reviewed test of ghost-cursor or WindMouse against commercial detectors was found.

## CAPTCHA solving services (reCAPTCHA v2/v3, hCaptcha, Turnstile, Private Access Tokens)

### Takeaway
Solver tokens are real tokens: server-side verification cannot tell a farm-solved token from a user-solved one. Defenders can only enforce token hygiene (single use, 2 minute expiry, hostname and action match) and correlate the token with the session that submits it.

### Cited Findings
- reCAPTCHA tokens are valid for two minutes and can be verified only once, to prevent replay ([Google](https://developers.google.com/recaptcha/docs/verify/)).
- v3 returns a score from 0.0 (likely bot) to 1.0 (likely good); sites should verify the action name and the hostname in the siteverify response and pick thresholds after observing traffic ([Google reCAPTCHA v3](https://developers.google.com/recaptcha/docs/v3)).
- An object-detection solver for reCAPTCHA v2 image challenges reached 83.25% success and was compared economically with human solving services ([Hossen et al.](https://arxiv.org/pdf/2104.03366v1.pdf)).
- DataDome cites a 2019 Columbia study where reinforcement learning got bots scored as human on reCAPTCHA v3 in 70.78% of cases ([DataDome](https://datadome.co/guides/captcha/how-does-recaptcha-work/)). Competitor source.
- Score-based CAPTCHAs produce false positives and false negatives ([Friendly Captcha](https://friendlycaptcha.com/insights/recaptcha-v3/)).
- Turnstile: widget runs browser checks and yields a token that the server validates with Siteverify using a secret key ([Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/get-started)).
- Private Access Tokens let Apple attest the device via blind signatures, reducing data collection; Cloudflare calls PAT an optimization that reduces challenge steps ([Cloudflare PAT docs](https://developers.cloudflare.com/cloudflare-challenges/reference/private-access-tokens/); [Cloudflare blog](https://blog.cloudflare.com/eliminating-captchas-on-iphones-and-macs-using-new-standard)).

### Inferences
- Signals of solver use: delay between widget render and token submission that matches solver latency (tens of seconds for v2), token issued for an IP or UA different from the submitting session (only visible with Enterprise or vendor data), challenge solved with zero interaction events in the tracker, token used on the wrong action.
- PAT proves a genuine Apple device, not a human; a device farm or an agent on a Mac passes.
- Not reliably detectable: a human solver farm token, or a token obtained by a real browser that the bot then drives.

### Gaps
- No primary data found on hCaptcha or CapSolver-specific detection, nor on how often solver tokens pass v3 thresholds today. Solver vendor claims were excluded as marketing.

## AI browser agents (Operator / ChatGPT agent, Claude in Chrome, Computer Use, browser-use, Skyvern, Comet, Mariner)

### Takeaway
Cloud agents can be identified when they sign requests (ChatGPT agent uses Web Bot Auth); unsigned agents are Chromium and look like Chrome to fingerprinting but betray themselves behaviorally (no mouse stream, pasted text, jump scrolls). An agent driving the user's own logged-in browser shares that user's IP, cookies and fingerprint and is only weakly detectable through behavior.

### Cited Findings
- ChatGPT agent (cloud browser) sends `Signature-Agent: "https://chatgpt.com"` plus `Signature` and `Signature-Input` headers (RFC 9421); keys at `https://chatgpt.com/.well-known/http-message-signatures-directory`. Cloudflare tags it `chatgpt-agent`, Vercel as `chatgpt-operator`, Akamai and HUMAN as "ChatGPT Agent" ([OpenAI help](https://help.openai.com/en/articles/11845367-chatgpt-agent-allowlisting)).
- Cloudflare "signed agents" (August 28, 2025): agents directed by end users whose platform signs with Web Bot Auth; initial list included ChatGPT agent, Block's Goose, Browserbase, Anchor Browser and Cloudflare Browser Rendering; listed in Cloudflare Radar ([Cloudflare blog](https://blog.cloudflare.com/signed-agents/)).
- IETF webbotauth working group draft (draft-ietf-webbotauth-httpsig-protocol, latest found -01): requests signed with HTTP Message Signatures; Signature-Agent URL is the identity anchor where keys are fetched; the draft notes signatures can be replayed; the earlier individual draft recommended expiry of at most 24 hours, tag `web-bot-auth`, JWK thumbprint key id and an optional nonce ([IETF -01](https://www.ietf.org/ietf-ftp/internet-drafts/draft-ietf-webbotauth-httpsig-protocol-01.html); [datatracker](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/)).
- FP-Agent studied Atlas, ChatGPT Agent, Claude for Chrome, Comet, Manus, Browser Use and Skyvern versus 56 humans: browser fingerprint F1 about 0.80, behavioral F1 about 0.999, combined 1.0; on held-out tasks behavioral F1 drops to about 0.63, combined about 0.93 to 0.97; useful signal after about 1 minute combined. Only OpenAI's traffic carried a signed identity. In their Cloudflare test only Manus was fully blocked. Skyvern overrides screen resolution and timezone; ChatGPT Agent's fingerprint changed over time ([FP-Agent](https://arxiv.org/html/2605.01247v1)).
- HUMAN: Atlas and Comet are Chromium and nearly identical to Chrome under basic fingerprinting; Comet's internal extension leaves DOM artifacts during agent actions, Atlas hides control behind out-of-process IPC; UA filters, IP heuristics and robots.txt are ineffective against Atlas ([HUMAN](https://humansecurity.com/learn/blog/chatgpt-atlas-vs-perplexity-comet-agentic-browsers/); [HUMAN Atlas](https://www.humansecurity.com/ai-agent/chatgpt-atlas/)). Vendor source.
- HUMAN found the agents rely on Selenium, Playwright or Puppeteer, most often Playwright; April 2026 share of AI agent traffic: Comet 48.12%, Atlas 21.33% ([HUMAN state of agentic traffic](https://www.humansecurity.com/learn/blog/state-of-agentic-traffic-april-26/)).
- Akamai notes OpenAI announced discontinuing Atlas after their research ([Akamai](https://www.akamai.com/blog/security-research/2026/aug/identifying-agentic-automation-behavioral-telemetry)).

### Inferences
- Go collector can verify Web Bot Auth itself: parse `Signature-Input`, fetch and cache the key directory from the Signature-Agent URL, verify Ed25519 over the covered components, check `created`/`expires`. This works only on requests that reach the collector from the agent's browser; beacons sent by JS inside a cloud browser may or may not carry the signature (unverified), so also record the signature on page loads if the shop's server can forward it.
- Tracker signals: zero pointer movement before clicks, value set without keydown, scrollIntoView-style jumps, multi-second constant pauses, DOM nodes injected by agent extensions (Comet), data center ASN for cloud agents.
- Not reliably detectable: Claude in Chrome, Comet or Atlas acting in the user's real logged-in profile on a residential IP; only behavioral features remain, and they degrade on unseen tasks.

### Gaps
- No primary documentation fetched on Anthropic Computer Use / Claude in Chrome identification, Google Project Mariner, or Skyvern headers; no evidence any of them sign requests.
- Whether the Signature header is attached to subresource and `fetch`/`sendBeacon` requests from ChatGPT agent was not confirmed.

## Good bot verification

### Takeaway
Verify crawlers by forward-confirmed reverse DNS or published IP lists, never by user agent.

### Cited Findings
- Googlebot: reverse DNS must end in googlebot.com, google.com or googleusercontent.com, then forward lookup must return the same IP; at scale match against published CIDR JSON lists (googlebot.json, plus separate lists for user-triggered fetchers) ([Google](https://developers.google.com/search/docs/crawling-indexing/verifying-googlebot)).
- Bingbot: reverse DNS ending in search.msn.com plus forward confirm ([Bing blog 2012](https://blogs.bing.com/webmaster/2012/08/31/how-to-verify-that-bingbot-is-bingbot)); since November 2021 Bing publishes bing.com/toolbox/bingbot.json and a verify tool ([Search Engine Land](https://searchengineland.com/microsoft-list-of-bingbot-ip-addresses-released-376039)).
- Cloudflare verified bots and signed agents are listed publicly in Radar; verified bots may authenticate with Web Bot Auth ([Cloudflare](https://blog.cloudflare.com/signed-agents/); [Cloudflare IP validation](https://developers.cloudflare.com/bots/reference/bot-verification/ip-validation)).

### Inferences
- Crawlers rarely run the tracker JS, so for analytics they matter mostly when they execute JS (Google renders pages); cache IP list JSON in the collector and refresh daily.
- robots.txt is advisory only and gives no detection value against bad bots.

### Gaps
- No source fetched on robots.txt compliance rates of AI crawlers.

## Commerce specific bot patterns

### Takeaway
OWASP OAT taxonomy names the commerce threats; detection is mostly server-side sequence and velocity analysis on cart and checkout events.

### Cited Findings
- OAT-021 Denial of Inventory: carts filled and never checked out, causing stock-outs; differs from OAT-005 Scalping, where goods are actually acquired; also called hoarding or hold-all ([OWASP OAT-021](https://owasp.org/www-project-automated-threats-to-web-applications/assets/oats/EN/OAT-021_Denial_of_Inventory.html)).
- OAT-005 Scalping: obtaining limited goods by unfair methods; OAT-001 Carding: many payment authorisation attempts to validate stolen cards; the project lists 21 threats OAT-001 to OAT-021 ([F5 overview](https://community.f5.com/t/bots-fraud-and-the-owasp-automated-threats-project-overview/69568)).

### Inferences
- Signals for the collector: add-to-cart for one SKU at max quantity repeated across sessions; cart add with no product view; cart hold duration matching reservation timeout then abandonment; checkout within seconds of a drop; many accounts from one ASN or device fingerprint; systematic catalog traversal with constant dwell (price scraping); many small failed payments (carding, visible only if checkout events are tracked).
- Price scrapers often skip JS entirely, so they appear in server logs but not in tracker data; comparing server page views to tracker views per IP is a cheap scraper signal.

### Gaps
- No quantitative benchmark data (abandonment rates, velocity thresholds) found; DataDome and HUMAN commerce reports were not fetched.
