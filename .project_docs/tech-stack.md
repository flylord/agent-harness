# Tehnologije

Verzije su opsezi iz `package.json`; tačne verzije su u `app/pnpm-lock.yaml`.

## Runtime

- Node.js 26 (putanja `v26.13.1` u `scripts/agent-harness.service`), ESM (`"type": "module"`)
- TypeScript `^5.9.0`, pokretanje bez kompajliranja preko `tsx` `^4.23.15`
- `node:sqlite` (`DatabaseSync`) za bazu, bez ORM-a
- pnpm workspace (`app/pnpm-workspace.yaml`, `packages/*`)

## harness (`app/packages/harness/package.json`)

- `fastify` `^5.12.8`, `@fastify/static` `^11.0.0`
- `@modelcontextprotocol/sdk` `^1.32.2` (Streamable HTTP klijent)

## monitor (`app/packages/monitor/package.json`)

- `react`, `react-dom` `^19.3.1`, `react-router-dom` `^7.18.7`
- `@tanstack/react-query` `^5.108.6`
- `vite` `^8.4.1`, `@vitejs/plugin-react` `^6.3.1`
- `tailwindcss` i `@tailwindcss/vite` `^4.3.5`
- `jsdom` `^31.0.1` za test okruženje

## Testovi (`app/package.json`)

- `vitest` `^3.2.0`, `@types/node` `^26.0.0`

## Spoljni alati

- `git` (status, commit, snapshot zaštićenih putanja)
- `claude` CLI (ime binarija iz `claudeBin`)
- `bash -lc` za komandu provere projekta
- systemd user servis za produkciju
