// Many fans watch the demo match together, and some of them lose network.
// Checks that everybody gets every ball, in order, within 1 second.
//
//   npm run loadtest                                  50 fans on your computer
//   npm run loadtest -- https://your-app.example 200  200 fans on a live site

const site = (process.argv[2] ?? 'http://localhost:4000').replace(/\/$/, '');
const fanCount = Number(process.argv[3] ?? 50);
const WATCH_MS = 30_000;
const OFFLINE_FROM_MS = 8_000;
const OFFLINE_FOR_MS = 8_000;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const { matches } = await (await fetch(`${site}/api/matches`)).json();
const start = matches.find((match) => match.id === 'demo').lastSeq;

function newFan() {
  const fan = { got: [], offline: false, connect, socket: null };
  function connect() {
    const since = fan.got.at(-1)?.seq ?? start;
    const socket = new WebSocket(`${site.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`);
    fan.socket = socket;
    fan.connectedAt = Date.now();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type !== 'ball') return;
      const madeAt = Date.parse(message.createdAt);
      // A replayed ball is old on purpose, so it does not count for speed.
      fan.got.push({ seq: message.seq, at: Date.now(), delay: Date.now() - madeAt, live: madeAt > fan.connectedAt });
    };
  }
  return fan;
}

console.log(`${fanCount} fans join ${site}. This takes ${WATCH_MS / 1000} seconds.`);
const fans = Array.from({ length: fanCount }, newFan);
fans.forEach((fan) => fan.connect());

// Every fifth fan goes into a tunnel.
const tunnel = fans.filter((_, i) => i % 5 === 0);
await wait(OFFLINE_FROM_MS);
tunnel.forEach((fan) => fan.socket.close());
await wait(OFFLINE_FOR_MS);
tunnel.forEach((fan) => fan.connect());
await wait(WATCH_MS - OFFLINE_FROM_MS - OFFLINE_FOR_MS);
fans.forEach((fan) => fan.socket.close());

const last = Math.min(...fans.map((fan) => fan.got.at(-1)?.seq ?? 0));
const expected = Array.from({ length: Math.max(0, last - start) }, (_, i) => start + 1 + i).join();
const wrong = fans.filter((fan) => fan.got.map((ball) => ball.seq).filter((seq) => seq <= last).join() !== expected);
const delays = fans.flatMap((fan) => fan.got.filter((ball) => ball.live).map((ball) => ball.delay)).sort((a, b) => a - b);
const spreads = expected.split(',').map((seq) => {
  const times = fans.filter((fan) => !tunnel.includes(fan)).map((fan) => fan.got.find((ball) => ball.seq === Number(seq))?.at);
  return Math.max(...times) - Math.min(...times);
});

console.log(`Balls ${start + 1} to ${last}: ${last - start} balls`);
console.log(`Fans with a gap, repeat or wrong order: ${wrong.length}`);
console.log(`Fans who lost network and got every missed ball: ${tunnel.filter((fan) => !wrong.includes(fan)).length} of ${tunnel.length}`);
console.log(`Time from bowled to on the phone: middle ${delays[Math.floor(delays.length / 2)]} ms, slowest ${delays.at(-1)} ms`);
console.log(`Between the first and last fan for the same ball: at most ${Math.max(...spreads)} ms`);

const passed = last - start >= 8 && wrong.length === 0 && delays.at(-1) < 1000;
console.log(passed ? 'PASSED' : 'FAILED');
process.exit(passed ? 0 : 1);
