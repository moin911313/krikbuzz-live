# Krikbuzz Live

A real-time cricket match centre: live score, ball-by-ball feed, predictions, fan chat and AI.

## Run it on your computer

You need Node 22 or newer and Postgres.

```
npm install
npm run db:start
npm run dev
```

Open http://localhost:5173

`npm run db:start` makes a separate database for this project on port 5433 and writes a `.env` file.
To use your own Postgres instead, copy `.env.example` to `.env` and set `DATABASE_URL`.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server (4000) and the website (5173) |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the types |
| `npm run loadtest` | 50 fans watch together, 10 of them lose network. Add a link to test a live site |
| `npm run db:stop` | Stops the project database and keeps its data |

## Put it online

One free Render service runs everything. The database is on Supabase.

1. Supabase: make a project in Singapore. Copy the **Session pooler** address and put your password in it.
2. Render: choose New, then Blueprint, and pick this repository. It reads `render.yaml`.
3. Render asks for `DATABASE_URL` and `GEMINI_API_KEY`. It makes `JWT_SECRET` and `ADMIN_PASSWORD` itself.

The first start makes all the tables. Optional: put the Supabase certificate in `DATABASE_CA`.

## Logins

A test fan for the live site, https://krikbuzz-live-m7q2.onrender.com:

| Role | Email | Password |
|---|---|---|
| Fan | `fan@krikbuzz.test` | `12345678` |

Anyone can sign up, and every new account is a fan. The server creates one admin when it starts,
using `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

## Feature status

| Feature | Status |
|---|---|
| Project setup and health check | Done |
| Database tables and demo match | Done |
| Login and roles | Done |
| Ball simulator, score and `balls?since=` | Done |
| Realtime WebSocket with replay of missed balls | Done |
| Match page: phone first, keyboard and screen reader support | Done |
| Predictions and leaderboard | Done |
| Fan chat with AI moderation | Done |
| AI commentary, checked against the ball data | Done |
| Ask the match, with checked numbers | Done |
| Online on Render and Supabase | Done: https://krikbuzz-live-m7q2.onrender.com |
| Tests for the required API contract | Done |
| Innings summary with 3 highlights from AI, checked | Done |
| Bonus: wicket notifications, also when the app is closed | Done |
| Bonus: installable app, scorecard works offline (PWA) | Done |
| Bonus: ask the match by voice, and hear the answer | Done, in browsers with speech recognition |
| [ARCHITECTURE.md](ARCHITECTURE.md): diagrams, data model, trade-offs | Done |

## AI usage log

| Date | Tool | Used for |
|---|---|---|
| 23 Dec 2026 | Claude Code | Planning, project setup, health check, database tables and their tests |
| 24 Dec 2026 | Claude Code | Sign-up, login, roles, login limit and their tests |
| 24 Dec 2026 | Claude Code | Cricket rules, ball simulator, balls API and their tests |
| 24 Dec 2026 | Claude Code | WebSocket hub, replay of missed balls, load test |
| 24 Dec 2026 | Claude Code | Match page, reconnecting client, login form |
| 24 Dec 2026 | Claude Code | Predictions: locking, scoring, live leaderboard |
| 24 Dec 2026 | Claude Code | Fan chat, message limit, moderation with Gemini Decision 2 |
| 24 Dec 2026 | Claude Code | AI commentary with Gemini Flash-Lite, a check for invented facts, chat cleanup |
| 24 Dec 2026 | Claude Code | Ask the match: facts counted from the balls, checked AI answers |
| 24 Dec 2026 | Claude Code | One server for website and API, Render setup, encrypted database access |
| 24 Dec 2026 | Claude Code | Page design for phone and desktop, accessibility audit and fixes |
| 26 Dec 2026 | Claude Code | Going online, live 50-fan test, contract tests, ARCHITECTURE.md |
| 26 Dec 2026 | Claude Code | Offline app: service worker, saved scorecard, tests in Chrome without network |
| 26 Dec 2026 | Claude Code | Voice for Ask the match |
| 26 Dec 2026 | Claude Code | Innings summary and wicket notifications |
