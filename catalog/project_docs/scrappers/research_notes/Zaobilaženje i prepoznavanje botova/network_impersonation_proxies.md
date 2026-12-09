# Network layer bot evasion and detection: TLS, HTTP/2, impersonation tools, proxies

Scope note: defensive. Each section names what the evader controls and which server side signals still remain. Research budget was small (about 12 tool calls), so many points sit in Inferences or Gaps rather than Cited Findings.

## TLS fingerprinting (JA3, JA3N, JA4, JA4+) and how to compute it in nginx or Go

### Takeaway
JA3 is effectively dead for Chrome since extension order randomization (2022/2023); JA4 sorts ciphers and extensions, so it is stable across permutation and is the fingerprint to compute. In a self hosted stack the cleanest options are the FoxIO nginx module (needs patched nginx and OpenSSL) or terminating TLS in Go and computing JA4 from the ClientHello.

### Cited Findings
- Chrome permutes TLS extension order; Fastly estimates nearly 15 factorial possible orderings, so almost every Chrome connection gets a unique JA3 hash. Source: [Fastly](https://fastly.com/blog/a-first-look-at-chromes-tls-clienthello-permutation-in-the-wild)
- Stamus Networks: JA3 fingerprints lost value as browsers adopted extension randomization. Source: [Stamus Networks](https://stamus-networks.com/blog/ja3-fingerprints-fade-browsers-embrace-tls-extension-randomization)
- JA3N (sorted extension JA3) is suggested by curl_cffi docs as a permutation tolerant variant; the same docs argue ja3 plus extra fields reproduce what JA4 captures (opinion of an impersonation vendor). Source: [curl_cffi JA4 doc](https://curl-cffi.readthedocs.io/en/latest/impersonate/ja4.html)
- Cloudflare: JA4 resists extension randomization and adds fields such as ALPN that JA3 lacked. Source: [Cloudflare JA4 signals](https://blog.cloudflare.com/ja4-signals/)
- JA4 format `a_b_c`, e.g. `t13d1516h2_8daaf6152771_e5627efa2ab1`. Section a: transport (t TCP, q QUIC, d DTLS), TLS version (highest supported_versions value), SNI present (d) or not (i), cipher count and extension count (GREASE excluded), first and last char of first ALPN. Section b: sorted cipher list, SHA256 truncated to 12 hex. Section c: sorted extensions excluding SNI and ALPN, plus signature algorithms in original order, SHA256 truncated to 12. GREASE ignored everywhere. Source: [FoxIO JA4 technical details](https://github.com/FoxIO-LLC/ja4/blob/main/technical_details/JA4.md)
- JA4+ family examples: JA4S server `t130200_1302_a56c5b993250`, JA4H HTTP client `ge11cn020000_9ed1ff1f7b03_cd8dafe26982`, JA4T TCP client `64240_2-1-3-1-1-4_1460_8` (window size, TCP options, MSS, window scale), JA4X certificate. Source: [FoxIO ja4 repo](https://github.com/FoxIO-LLC/ja4)
- Licensing: JA4 (TLS client) is BSD 3 Clause; JA4S, JA4H, JA4T, JA4X, JA4L, JA4SSH are under FoxIO License 1.1, which allows internal business use but not monetization without an OEM license. Source: [FoxIO ja4 repo](https://github.com/FoxIO-LLC/ja4)
- Implementations listed by FoxIO: Wireshark plugin, Zeek package, `ja4-nginx-module`, Go `exaring/ja4plus` (JA4) and `driftnet-io/go-ja4x` (JA4X). Source: [FoxIO ja4 repo](https://github.com/FoxIO-LLC/ja4)
- `ja4-nginx-module` exposes nginx variables per fingerprint for logs or upstream headers; it requires a patch to nginx core (fork `ja4-one-nginx`) and a patched OpenSSL (`ja4-openssl`). Sources: [ja4-nginx-module](https://github.com/FoxIO-LLC/ja4-nginx-module), [ja4-one-nginx](https://gh.hhj520.top/FoxIO-LLC/ja4-one-nginx)
- Older JA3 option for nginx: `nginx-ssl-ja3`. Source: [Cleafy nginx-ssl-ja3](https://github.com/Cleafy/nginx-ssl-ja3)
- Go: `GergelyGombai/ja4plus` takes `*tls.ClientHelloInfo` and is called inside `tls.Config.GetConfigForClient`, returning nil config so the handshake continues. Source: [pkg.go.dev ja4plus](https://pkg.go.dev/github.com/GergelyGombai/ja4plus)
- Go alternatives that read raw ClientHello bytes: `psanford/tlsfingerprint` (peeks ClientHello without consuming it), `voukatas/go-ja4` (JA4 and JA4S, handles TCP segmentation), `helloprint` (net.Listener wrapper), `lum8rjack/go-ja4h` (JA4H). Sources: [tlsfingerprint](https://pkg.go.dev/github.com/psanford/tlsfingerprint), [go-ja4](https://pkg.go.dev/github.com/voukatas/go-ja4), [helloprint](https://pkg.go.dev/github.com/Easonliuliang/helloprint), [go-ja4h](https://pkg.go.dev/github.com/lum8rjack/go-ja4h)
- `fingerproxy` (Go) is an HTTPS reverse proxy that computes JA3, JA4 and the Akamai HTTP/2 fingerprint and forwards them to the backend as `X-JA3-Fingerprint`, `X-JA4-Fingerprint`, `X-HTTP2-Fingerprint`. Source: [fingerproxy](https://github.com/wi1dcard/fingerproxy)
- Apache Traffic Server has a JA4 plugin. Source: [ATS docs](https://docs.trafficserver.apache.org/ja/latest/admin-guide/plugins/ja4_fingerprint.en.html)

### Inferences
- For the user's stack (nginx in front, Go collector behind), TLS terminates at nginx, so the Go collector never sees the ClientHello. Options: (1) build nginx with the FoxIO patches and pass `$http_ssl_ja4` style variables to the collector as headers; (2) put a Go terminator such as fingerproxy in front (or behind nginx in stream/TCP passthrough mode) so Go sees raw bytes; (3) passively sniff port 443 with Zeek or a pcap tool and join on connection tuple.
- `tls.ClientHelloInfo` in Go stdlib exposes parsed fields; whether it contains the full extension list depends on Go version (recent Go added an `Extensions` field). Raw byte peeking libraries avoid this uncertainty. Not verified against the current Go release.
- JA4 alone does not identify a bot: impersonation libraries copy browser JA4 exactly. Its value is consistency checks (JA4 says Chrome, UA says Chrome, HTTP/2 fingerprint says Chrome, JA4T says the claimed OS).
- If nginx terminates TLS for sites behind Cloudflare, the ClientHello seen is Cloudflare's, not the client's. Then only Cloudflare provided fields (Bot Management JA3/JA4 fields, Enterprise only) are usable.

### Gaps
- Did not verify the exact nginx variable names exposed by ja4-nginx-module or whether it computes JA4H.
- Did not verify which Go version added raw extensions to `ClientHelloInfo`.
- FoxIO License terms for a self hosted commercial product (the user's bot detection) need legal reading: internal use vs selling detection as a service is a real boundary.

## HTTP/2 and HTTP/3/QUIC fingerprinting

### Takeaway
The Akamai HTTP/2 fingerprint (SETTINGS | WINDOW_UPDATE | PRIORITY | pseudo header order) separates browser families cleanly and is cheap to compute in a Go HTTP/2 terminator; nginx does not expose these frames. HTTP/3 fingerprinting exists (JA4 has a `q` transport) but tooling is thin.

### Cited Findings
- Akamai Black Hat EU 2017 "Passive Fingerprinting of HTTP2 Clients" proposed the format `SETTINGS[;] | WINDOW_UPDATE | PRIORITY[,] | pseudo header order`. Source: [Black Hat slides](https://www.blackhat.com/docs/eu-17/materials/eu-17-Shuster-Passive-Fingerprinting-Of-HTTP2-Clients.pdf)
- Example Chrome 120+ value: `1:65536;2:0;3:1000;4:6291456;5:16384;6:262144|15663105|0|m,s,a,p`; Firefox WINDOW_UPDATE 12517377 vs Chrome 15663105. Chrome pseudo header order is m,s,a,p (method, scheme, authority, path). Source: third party Rust library docs, [specters](https://docs.rs/specters/4.1.8/src/specter/fingerprint/http2.rs.html) (not primary; verify against live browsers)
- Variants exist: Scrapfly appends HEADERS frame details and a second WINDOW_UPDATE, so implementations differ. Source: [Scrapfly HTTP/2 fingerprint](https://scrapfly.io/web-scraping-tools/http2-fingerprint)
- fingerproxy computes the Akamai HTTP/2 fingerprint in Go. Source: [fingerproxy](https://github.com/wi1dcard/fingerproxy)
- JA4 has transport `q` for QUIC, so the same JA4 applies to HTTP/3 ClientHellos. Source: [FoxIO JA4 technical details](https://github.com/FoxIO-LLC/ja4/blob/main/technical_details/JA4.md)
- Open source curl_cffi provides TLS and HTTP/2 impersonation; HTTP/3 impersonation is in the commercial version only. Source: [curl_cffi](https://github.com/lexiforest/curl_cffi)

### Inferences
- Many scraping libraries (Python requests, httpx default, Go net/http with HTTP/1.1) never negotiate h2. A client sending a Chrome UA over HTTP/1.1 to a site where real Chrome uses h2 is a strong, free signal; nginx exposes `$server_protocol` for this.
- If the user offers HTTP/3 (Alt-Svc), real Chrome will migrate to QUIC on repeat visits; clients that never use h3 despite Alt-Svc become a weak signal. Tools that impersonate h2 but not h3 leave this gap.

### Gaps
- No primary source for current (2026) Chrome/Firefox/Safari Akamai strings; values drift with browser releases and must be collected from own traffic.
- No sourced information on QUIC transport parameter fingerprinting tools.

## Impersonation tools and what they still leak

### Takeaway
curl-impersonate, curl_cffi, tls-client, utls and similar reproduce browser TLS and HTTP/2 fingerprints well. They do not touch the TCP/IP stack (JA4T, p0f, TTL), and consistency between UA, sec-ch-ua, header order, and fingerprint is up to the user, which is where they fail.

### Cited Findings
- curl_cffi is a Python binding for curl-impersonate covering browser TLS and HTTP/2 fingerprints. Source: [curl_cffi](https://github.com/lexiforest/curl_cffi)
- Header order matters: a Chrome claim with Accept-Encoding at the end of the header list is a statistical anomaly. Source: [dev.to article](https://dev.to/deepak_mishra_35863517037/http2-and-header-consistency-the-holy-grail-of-stealth-3ej5) (blog, low authority)
- p0f analyzes the TCP SYN to guess client OS; commercial WAFs reportedly weight TLS and HTTP/2 over p0f because NAT and proxies alter TTL and window sizes. Source: same [dev.to article](https://dev.to/deepak_mishra_35863517037/http2-and-header-consistency-the-holy-grail-of-stealth-3ej5) (unverified claim)
- JA4T captures TCP window size, TCP option order, MSS and window scale from the SYN. Source: [FoxIO ja4 repo](https://github.com/FoxIO-LLC/ja4)

### Inferences
- What these tools get right: cipher list, extension set, GREASE, ALPN, HTTP/2 SETTINGS and pseudo header order for the profiles they ship.
- What remains detectable server side:
  - Profile staleness: tools ship fixed browser versions. JA4 or h2 fingerprint of Chrome N combined with UA claiming Chrome N+3 is a mismatch.
  - UA vs sec-ch-ua vs sec-ch-ua-platform vs JA4T OS: a Linux SYN (TTL near 64, Linux option order) claiming Windows Chrome. Windows uses initial TTL 128.
  - Missing or wrong sec-fetch-* headers, cookie behaviour, no follow up subresource fetches (this belongs to request pattern signals).
  - MSS below 1460 suggests tunnels, VPN or PPPoE; combined with datacenter ASN it is strong.
- When the scraper runs behind a residential proxy, TCP is terminated by the proxy exit node, so JA4T/p0f describe the exit device (often Android or Windows home PC), not the scraper. TLS remains end to end through CONNECT proxies, so JA4 still describes the scraper's library. This split (JA4 says Chrome desktop, JA4T says Android/Linux router) is a useful signal.
- Real browsers driven by automation (Playwright, patched Chromium) have genuine network fingerprints; network layer detection cannot catch them. Detection must move to JS and behaviour.

### Gaps
- Did not fetch the lwthiker curl-impersonate README, bogdanfinn tls-client, utls, rnet/primp, got-scraping or hrequests docs; their per tool limits are unsourced here.
- No source found for computing JA4T in nginx; it needs a SYN capture (libpcap, eBPF, or Linux `TCP_SAVE_SYN`/`TCP_SAVED_SYN` socket options in a Go listener). Not verified.

## Proxies: datacenter, residential, mobile; detection

### Takeaway
Datacenter proxies are easy (ASN databases). Residential proxies need commercial feeds (Spur and similar) plus behavioural and latency signals; Cloudflare shows ML on latency and behaviour works at scale but IP blocking causes collateral damage. Mobile CGNAT IPs are effectively not blockable by IP because many real users share them.

### Cited Findings
- Spur identifies residential proxy traffic using service fingerprints, ASN ownership and behavioural indicators; delivered via API, on prem feeds, or session enrichment. Source: [Spur residential proxy detection](https://spur.us/platform/residential-proxy-detection)
- Spur: a legitimate ISP's ranges can carry a residential proxy classification without the ISP knowing; detection alone should not trigger a block. Source: [Spur FAQ](https://docs.spur.us/knowledgebase/faqs/how-does-spur-detect-vpns-residential-proxies-and-isp-proxies)
- Spur on proxy SDKs embedded in apps. Source: [Spur FAQ](https://docs.spur.us/knowledgebase/faqs/are-proxy-sdks-primarily-found-in-unofficial-or-malicious-applications)
- CGNAT: carriers route many customers through one public IP; binary IP verdicts cause false positives on mobile carriers. Sources: [Spur FAQ](https://docs.spur.us/knowledgebase/faqs/why-are-residential-proxies-more-difficult-to-detect-than-traditional-vpns), [dev.to guide](https://dev.to/mateen993/how-to-detect-residential-proxies-in-your-application-27c0)
- Cloudflare (June 2024, model v8): latency from extra hops worked in lab but gave false positives at Internet scale (satellite links with performance enhancing proxies); final model combines latency and behavioural features per request. Stats: more than 17 million unique residential proxy IPs per hour across more than 45,000 ASNs in 237 countries; 95% correct on one distributed attack; about 4 in 5 requests from active residential proxy IPs were benign direct traffic. Source: [Cloudflare blog](https://blog.cloudflare.com/residential-proxy-bot-detection-using-machine-learning/)
- Cloudflare (September 2025): 11 billion requests over 7 days from millions of IPs linked to residential or commercial proxy networks; per customer ML models. Source: [Cloudflare per customer bot defenses](https://blog.cloudflare.com/per-customer-bot-defenses)

### Inferences
- Self hosted feasible signals, cheapest first:
  - ASN type via MaxMind GeoLite2 ASN or IPinfo free data in the Go collector (datacenter = hosting ASN).
  - Commercial proxy feed (Spur, IP2Proxy, IPinfo privacy) as a score input, never a hard block, given the 4 in 5 benign figure above.
  - Timezone and language from JS vs IP geolocation (needs client side collector).
  - RTT: TCP handshake RTT (from `TCP_INFO` in Go via `syscall`/`golang.org/x/sys/unix`) vs RTT measured in browser (WebSocket ping). A large gap indicates a relay. Cloudflare's result says treat it as a feature, not a rule.
  - JA4T/TTL OS vs UA OS, as above.
- WebRTC leak and open port scanning are client side or active techniques; WebRTC needs JS, port scanning of visitors raises legal and ethical issues and was not researched.
- Mobile CGNAT and residential SDK exit nodes on real consumer devices: no reliable IP or network layer detection; only per session behaviour and rate limits keyed on something other than IP.

### Gaps
- No pricing or accuracy comparison for IPinfo, MaxMind, Spur, IP2Proxy found.
- No sourced data on ISP (static residential) proxy detection specifics.

## Rate and request pattern signals

### Takeaway
Not researched in depth in this pass; Cloudflare's residential proxy work confirms behaviour across IPs (not per IP) is what catches distributed attacks.

### Cited Findings
- Many residential proxy IPs send only a few requests, so Cloudflare uses behavioural features beyond single IPs. Source: [Cloudflare blog](https://blog.cloudflare.com/residential-proxy-bot-detection-using-machine-learning/)

### Inferences
- Aggregate rate keys that survive IP rotation: JA4, JA4 plus h2 fingerprint plus UA tuple, path patterns (catalog enumeration in ID order), absence of asset fetches, session cookie absence, request timing regularity. All computable in the Go collector from nginx access logs enriched with fingerprints.

### Gaps
- No sourced thresholds or published false positive rates for rate based rules.
