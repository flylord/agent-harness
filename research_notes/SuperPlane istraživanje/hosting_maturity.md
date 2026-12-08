# SuperPlane: self-hosting, editions, maturity (researched 2026-12-08)

## Self-hosting requirements and where agents run

### Takeaway
The open source (Community) edition installs with Docker Compose on one Linux VM. Agent runners are Docker containers on the same VM, started by Fleet Manager through the host Docker socket. Each runner needs 2 vCPU, 8 GB RAM and 30 GB disk. Kubernetes installs need an Enterprise license.

### Cited Findings
- Verified: there are two options. Single VM uses Docker Compose on one Linux machine. Cloud uses Enterprise on EKS, AKS or GKE with Terraform and Helm. [Overview](https://docs.superplane.com/self-hosting/overview/)
- Verified: "Installing SuperPlane on Kubernetes requires a SuperPlane Enterprise license." [Overview](https://docs.superplane.com/self-hosting/overview/)
- Verified: a single VM install needs a Linux VM on amd64 or arm64 with admin access, plus Docker Engine, Docker Compose v2, Bash, cURL, tar and OpenSSL. The docs name no distribution. [Single VM](https://docs.superplane.com/self-hosting/single-vm/)
- Verified: each concurrent runner needs 2 vCPU, 8 GB memory and 30 GB disk. The default is 1 warm runner and a maximum of 5. At full capacity that is 10 vCPU, 40 GB RAM and 150 GB disk, not counting core services. Core services have no stated figures. [Single VM](https://docs.superplane.com/self-hosting/single-vm/)
- Verified: inbound TCP 80 and 443 must be open. Outbound HTTPS must reach GitHub Releases, ghcr.io and Docker Hub. [Single VM](https://docs.superplane.com/self-hosting/single-vm/)
- Verified: you need a hostname you control, with an A or AAAA record pointing at the VM. The installer requests the HTTPS certificate itself, and the docs do not name the CA. [Single VM](https://docs.superplane.com/self-hosting/single-vm/)
- Verified: runners run on the same VM. Fleet Manager starts runner containers through the host Docker socket. Capacity is set with SUPERPLANE_RUNNER_MAX_CAPACITY and SUPERPLANE_RUNNER_WARM_CAPACITY. The docs warn to install only on a VM you administer. [Single VM](https://docs.superplane.com/self-hosting/single-vm/)
- Verified: the v1.1.0 tarball bundles Fleet Manager v0.1.7 and Runner v0.2.1. Secrets are written to superplane.env. SMTP is optional. A GitHub App is required. [Single VM](https://docs.superplane.com/self-hosting/single-vm/)
- Verified: in cloud installs, runners are VMs started from runner images. AWS uses public AMIs in us-east-1 and Azure uses a community gallery. On GCP you build the image yourself with Packer. [Overview](https://docs.superplane.com/self-hosting/overview/)

### Inferences
- A useful single VM setup with 2 to 5 parallel agents realistically needs 16 to 48 GB of RAM.
- Socket access means a compromised runner or Fleet Manager could take over the host's Docker. Use a dedicated VM.

### Gaps
- No CPU, RAM or disk figures for core services. The database (bundled Postgres or otherwise) is not stated on the pages read.

## Editions and pricing

### Takeaway
The engine is open source under Apache 2.0 and free with community support. Cloud has Pay-as-you-go ($0 plus usage) and Team ($20 per seat per month) plans. Enterprise is custom priced and adds self-hosting on Kubernetes, SSO, audit logs and Enterprise GitHub/GitLab integrations.

### Cited Findings
- Verified: Pay-as-you-go costs $0 per month plus usage, allows up to 10 seats and requires a card. Team costs $20 per seat per month plus usage. Enterprise is custom. Managed models cost API rates plus 10%. Compute is passthrough with no markup. [Pricing](https://superplane.com/pricing)
- Verified: own subscriptions are Codex or Grok Build on Pay-as-you-go. Team adds API keys (Anthropic, OpenAI, OpenRouter). Team and Enterprise can use your own machines. [Pricing](https://superplane.com/pricing)
- Verified: budgets, custom roles and user groups require Team or higher. SSO, provisioning, audit logs, data retention and Enterprise GitHub/GitLab integrations require Enterprise. [Pricing](https://superplane.com/pricing)
- Verified: setup defaults to Community. Enterprise needs a license file or key. [Single VM](https://docs.superplane.com/self-hosting/single-vm/)
- Verified: GitHub reports the license as "NOASSERTION", although the README says Apache 2.0. [GitHub API](https://github.com/superplanehq/superplane); [README](https://raw.githubusercontent.com/superplanehq/superplane/main/README.md)

### Inferences
- The NOASSERTION result suggests the LICENSE file may contain more than plain Apache 2.0, for example a separate license for enterprise code. Check this before relying on it.

### Gaps
- I found no published feature matrix of what the Community self-hosted edition lacks compared with Cloud. Whether SSO and RBAC are missing in Community is not stated.

## Company, history, pivot, activity

### Takeaway
The team says it spent 10+ years building Semaphore CI. The repo was created in May 2025 and launched as an "n8n for DevOps" event-driven control plane. By 1.0 (2026-10-27) it had been repositioned as a software factory for coding agents. The repo is very active.

### Cited Findings
- Verified: the team says it spent "more than ten years building developer tools at Semaphore". The article does not say whether SuperPlane is a Semaphore product. [HackerNoon 1.0](https://hackernoon.com/superplane-10-the-open-source-software-factory-for-teams)
- Verified: the company name is SuperPlane Inc. [EveryDev](https://www.everydev.ai/tools/superplane)
- Unverified: a search snippet said the founders built Semaphore. The EveryDev page I fetched did not say this. The legal relationship to Rendered Text is unconfirmed.
- Verified, pivot: the earlier positioning was "open source DevOps control plane for event-driven workflows", "n8n/Zapier for DevOps" (Show HN). [Show HN mirror](https://frontpage-app.vercel.app/newest/46793814); [DEV.to](https://dev.to/superplane/an-n8n-for-devops-control-plane-superplane-54i4)
- Verified: 1.0 was announced on 2026-10-27 as an "open source, model-agnostic software factory" running from ticket to merged PR. The team says 52% of its own merged PRs in the prior month went through SuperPlane. [HackerNoon](https://hackernoon.com/superplane-10-the-open-source-software-factory-for-teams); [SD Times](https://sdtimes.com/agentic-development/superplane-1-0-an-open-source-software-factory/)
- Verified via the GitHub API on 2026-12-08: created 2025-05-07, 10,341 stars, 736 forks, 377 open issues plus PRs, 77 contributors (first API page), last commit 2026-12-08. [GitHub](https://github.com/superplanehq/superplane)
- Verified, release cadence:
  - v0.0.8 was released on 2025-12-21, with many v0.0.x releases in Dec 2025 and Jan 2026.
  - v1.0.0 was released on 2026-10-27, after rc7 to rc9.
  - v1.1.0 was released on 2026-12-02 and v1.1.1 on 2026-12-08.
  - Runner, fleet-manager and cli are versioned separately.
  [Releases](https://github.com/superplanehq/superplane/releases)

### Inferences
- The runner (v0.3.0) and Fleet Manager (v0.2.0) components are still at 0.x, so the agent execution layer is young even though the core is 1.x.
- Most of the star count likely predates the pivot, from the DevOps control plane era.

### Gaps
- No verified funding or founder names. One unconfirmed directory (f4.fund) lists it.

## Community opinion and known issues

### Takeaway
There is almost no independent opinion. Coverage is mostly launch PR (HackerNoon, SD Times, DevOps.com). I found no Reddit threads, and the Show HN discussion content could not be retrieved. Open bug issues show rough edges in self-hosting and auth.

### Cited Findings
- Verified, open bug issues:
  - #9771: "Self-hosted: invites silently fail when SMTP isn't configured"
  - #9321: "Runner tasks longer than 1h fail on push: GitHub App installation token expires with no refresh"
  - #8429: "Task Archiving takes 15+ seconds"
  - #8435: "Jira connections conflict on webhooks"
  - #9884: "Failed to create an API token"
  [Issues](https://github.com/superplanehq/superplane/issues?q=label%3Abug)
- Verified: the PostHog newsletter is skeptical about whether software factories work reliably, but it does not review SuperPlane specifically. [PostHog](https://posthog.com/newsletter/software-factories)
- Verified: a Show HN post exists, seen only through a mirror. Comments were not visible. [Mirror](https://frontpage-app.vercel.app/newest/46793814)

### Gaps
- Not searched: Reddit, Product Hunt and YouTube had no hits in my searches, and I did not search them directly. HN comment sentiment is unknown.
