# Architecture

Krikbuzz Live is one Node program and one Postgres database. The program serves the website and the
API, bowls the demo match, and sends every ball to every fan. Everything important is in the
database, so the program can restart at any moment without losing a ball.

## Overview

```mermaid
flowchart TB
  fan["Fan's browser<br/>React"]
  uptime["UptimeRobot<br/>every 5 minutes"]

  subgraph render["Render, Singapore: one Node server"]
    api["REST API<br/>auth, matches, predictions, chat, ask"]
    hub["WebSocket hub<br/>/ws"]
    sim["Simulator<br/>one ball every 2.5 seconds"]
    com["Commentator"]
  end

  db[("Postgres<br/>Supabase, Singapore")]
  ai["Gemini"]

  fan -->|"page, login, predict, chat, ask"| api
  hub -->|"balls, commentary, chat, leaderboard"| fan
  uptime -->|"/api/health"| api
  sim -->|"1. save the ball"| db
  sim -->|"2. send it"| hub
  sim -->|"3. do not wait"| com
  com -->|"save checked lines"| db
  com -->|"send checked lines"| hub
  hub -->|"read missed balls"| db
  api --> db
  api -->|"new chat message"| hub
  com --> ai
  api -->|"moderation, ask"| ai
```

| Part | File |
|---|---|
| Start-up, connects all parts | `server/src/index.ts` |
| Rules of cricket, no database | `server/src/cricket.ts` |
| Bowls and saves balls | `server/src/simulator.ts` |
| Open connections, replay | `server/src/hub.ts` |
| Predictions, points, leaderboard | `server/src/predictions.ts` |
| Chat and moderation | `server/src/chat.ts`, `server/src/moderation.ts` |
| AI commentary and its check | `server/src/commentary.ts`, `server/src/commentaryCheck.ts` |
| Ask the match and its check | `server/src/facts.ts`, `server/src/ask.ts` |
| Reconnecting browser client | `web/src/connectToMatch.ts` |
| Innings summary | `server/src/summary.ts` |
| Wicket notifications | `server/src/push.ts`, `web/src/pushAlerts.ts`, `web/public/sw.js` |
| Works without internet | `web/public/sw.js`, `web/src/savedMatch.ts` |
| Voice for Ask the match | `web/src/useVoice.ts` |

## Life of one ball

1. The simulator locks the match row, picks an outcome, and applies the rules of cricket.
2. In **one transaction** it saves the ball, the new match state and, at the end of an over, the points.
3. After the commit, the hub sends the ball to every fan. It already has a simple line of commentary.
4. The commentator collects three balls, or fewer if a wicket falls, and asks the AI for one line each.
5. Lines that pass our check are saved and then sent. They replace the simple lines on the page.

The order is always **save, then send**. A fan never sees a ball that the database does not have.

## Data model

```mermaid
erDiagram
  matches ||--o{ balls : has
  matches ||--o{ predictions : has
  matches ||--o{ chat_messages : has
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : writes

  users {
    bigint id PK
    text email UK
    text password_hash
    text role "fan or admin"
  }
  matches {
    text id PK "demo"
    int last_seq "newest ball"
    int game_no "current game"
    jsonb sim_state "what the next ball needs"
  }
  balls {
    text match_id PK
    int seq PK
    int game_no
    smallint over_no
    smallint ball_no "legal balls so far"
    smallint total_runs "score after this ball"
    text commentary
  }
  predictions {
    text match_id PK
    int game_no PK
    smallint innings PK
    smallint over_no PK
    bigint user_id PK
    text bucket
    smallint points "empty until the over ends"
  }
  chat_messages {
    bigint id PK
    text match_id
    bigint user_id
    text text
  }
```

- **`seq` only goes up**, also after a restart or a new game. A fan's last `seq` is all we need to
  know what they missed. The key `(match_id, seq)` makes a repeated ball impossible.
- **`game_no`** separates the games of the endless demo. Without it, over 3 of today's second game
  would look like over 3 of the first, and fans could not predict it again.
- **Every ball stores the score after it.** The scoreboard needs only the newest ball. The price is
  a few repeated numbers in each row.
- **Two small tables more:** `innings_summaries` has one report per innings, and `push_subscriptions`
  has the phones that want wicket alerts for the current game.
- **Old data is deleted.** We keep 5 games of balls and 1,000 chat messages per match. Without this
  the demo would add about 35,000 rows a day.

## How a fan gets missed balls

```mermaid
sequenceDiagram
  participant F as Fan
  participant H as Hub
  participant D as Database
  Note over F: Last ball was 120, then no network
  F->>H: /ws?matchId=demo&since=120
  H->>H: Add the fan to the room
  H->>D: Balls after 120
  Note over H: Ball 131 is bowled now, so the hub notes "look again"
  D-->>H: 121 to 130
  H-->>F: 121 to 130
  H->>D: Balls after 130
  D-->>H: 131
  H-->>F: 131, then live balls
```

The hub remembers the last `seq` it sent to each fan. If a new ball is exactly the next one, it is
sent. In every other case the hub reads the missing balls from the database first. So there is no
gap, no repeat and no wrong order.

**Join first, then read.** In the other order, a ball bowled between the two steps would reach the
fan only with the next ball.

A phone can lose its network without closing the connection. The browser reconnects after 10 seconds
of silence, with growing and random waits. The server pings every 25 seconds and drops connections
that did not answer the ping before.

## Without internet

- **The website:** a service worker keeps a copy of the page and its files. It asks the server first
  and uses the copy only when the network fails or needs more than 4 seconds. So an update is never
  hidden behind an old copy.
- **The scorecard:** the browser saves the last 60 balls as they arrive. Offline, it shows them with
  the time of the last ball and never as "Live".
- **Back online:** the browser asks for everything after the last saved ball, with the same replay as
  above. If too many balls are missing, it starts again from the newest ones.

API answers are never kept by the service worker, because an old answer could look new.

## Wicket notifications

The WebSocket reaches only open pages. For everybody else we use Web Push: the browser gives the phone
a private address at Google, Apple, Mozilla or Microsoft, we save it, and send each wicket there. The
service worker wakes up and shows it.

- **Only for one game.** The demo has a wicket about once a minute, forever. So alerts are off until
  the fan asks, and the server deletes the address when the game ends.
- **Only known push services.** Our server sends requests to an address that a visitor gives us.
  Without a list of allowed hosts, they could point it at any computer.
- **An alert expires after 2 minutes**, because an old wicket is no news. A phone that is gone is deleted.
- **The keys** that sign the messages are made once and stay in the database.

## Predictions

- **Locking:** saving a guess and bowling a ball both lock the match row, so one waits for the other.
  A guess cannot slip in while the first ball of the over is being saved.
- **One guess per over:** this is the primary key of the table, so ten requests at once still save one.
- **Scoring:** points are written in the transaction that saves the last ball of the over. An over is
  never scored twice or forgotten.

## How we stop the AI from inventing things

The AI never decides a score and never does arithmetic. It only writes sentences, and our code checks
each one before a fan sees it.

| | What the AI gets | What we check | If the check fails |
|---|---|---|---|
| **Commentary** | Bowler, batter and result of the ball. No score. | No digits, no milestones, only the players of this ball, the right runs and wicket | The simple line stays |
| **Ask the match** | Facts counted by our code, each with an id | Every number and player name must be in the facts the AI picked | The fan gets those facts |
| **Innings summary** | The same kind of facts, about one innings | Numbers and names against the facts each sentence names, and who won | Our own simple report stays |

If no fact fits a question, the fan gets a fixed refusal. In our first trial the AI wrote "takes a
single to reach fifty", which nobody had told it. That is why the check exists.

**The limit of this:** the checks cover numbers, names, runs and wickets. An odd phrase or an opinion
can still pass.

**Voice** uses the speech recognition and the voice of the browser. A spoken question becomes text and
goes through the same route and the same checks. Our server never gets sound, but some browsers, such
as Chrome, send it to their own speech service.

**Moderation** has two steps. A word list blocks known abuse at once. Then the AI gives a probability
of abuse, and we block from 0.5. If the AI does not answer in 2.5 seconds, the word list decides alone.

**Free limits:** one call covers three balls, and we call only while somebody is watching. Commentary
and Ask can use two models, and each has its own limit. Without any AI, the match, chat and common
questions still work.

## Security

- Passwords are stored as Argon2id hashes. Tokens are signed and last 7 days.
- The role is read from the database on every request. It is not in the token, and sign-up ignores it.
- Login allows 10 wrong tries in 15 minutes for one email from one address.
- SQL always uses parameters, and every input is checked before it is used.
- Secrets are only in environment variables. The AI gets the text of a message, never a name or email.

## Trade-offs

| We chose | Instead of | Because | The price |
|---|---|---|---|
| One server for everything | Separate services | Simple, free, no messages between services | The parts cannot grow separately |
| Postgres only | Postgres and Redis | One server does not need Redis | A second server needs it, see below |
| `ws` with plain JSON | Socket.IO | The contract asks for plain messages | We wrote reconnect and replay ourselves |
| Block chat until the AI answers | Show first, remove later | Abuse is never shown | A message can take up to 2.5 seconds longer |
| Allow chat when the AI is down | Close the chat | Fans can keep talking | Clever abuse can pass for a while |
| Rate limits in memory | In the database | Fast, no extra queries | They reset when the server restarts |
| Free hosting | Paid hosting | No cost | Small server, and it needs a visit every 5 minutes to stay awake |

**Encryption without identity:** the connection to the database is always encrypted. The server checks
the identity of the database only if `DATABASE_CA` is set.

## What we measured

50 fans on the live site for 30 seconds, 10 of them offline for 8 seconds (`npm run loadtest`):

| Database in | Middle | Slowest | Result |
|---|---|---|---|
| Ireland | 1,033 ms | 1,437 ms | Failed |
| Singapore, beside the server | 340 ms | 614 ms | Passed |
| Singapore, second run | 393 ms | 422 ms | Passed |

All balls arrived in order in every run. One ball needs several questions to the database, so the
distance between server and database counted several times.

## What breaks first at 100,000 fans

**Sending.** One ball is about 460 bytes. For 100,000 fans, one process would have to write 100,000
messages every 2.5 seconds, about 18 MB per second, and keep 100,000 connections open.

In this order, we would:

1. **Run more servers** behind a load balancer that supports WebSockets.
2. **Connect them with Redis pub/sub.** The server that bowls a ball publishes it, and every server
   sends it to its own fans. If Redis loses a message, the next ball shows the gap and the hub reads
   the missing ball from the database.
3. **Move the rate limits to Redis**, because fans would be spread over many servers.
4. **Keep recent balls in memory.** After a restart 100,000 fans reconnect together, and each one
   would ask the database for almost the same balls. The random waits in the browser already spread
   them out a little.
5. **Run the simulator and commentator as their own service**, so AI work never slows down sending.

Bowling is already safe with many servers: the lock on the match row means that only one of them
bowls each ball. Redis is not built yet.
