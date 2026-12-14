// check-api.mjs: tests your API from the outside, the way a browser or a reviewer would.
//
//   node check-api.mjs                                   checks http://localhost:3000
//   node check-api.mjs https://your-app.onrender.com      checks your live app
//
// It needs Node.js 20 or newer and no packages. Each line says PASS or FAIL, and a FAIL says what
// came back instead. It sends real requests, so it adds test data (and removes it where your API
// lets it). You do not need to change this file.

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/+$/, '');
const results = [];

async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`  PASS  ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function needs(value, what) {
  if (value === undefined || value === null) throw new Error(`skipped: ${what} did not work, so this cannot be tested yet`);
  return value;
}

// Send one request. body: an object (sent as JSON), a string (sent as it is) or undefined.
async function call(method, path, body, headers = {}) {
  const options = { method, headers: { ...headers }, redirect: 'manual', signal: AbortSignal.timeout(20000) };
  if (body !== undefined) {
    options.headers['Content-Type'] = options.headers['Content-Type'] || 'application/json';
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(BASE + path, options);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, json, text, headers: res.headers };
}

function said(r) {
  const body = r.text.length > 160 ? `${r.text.slice(0, 160)}...` : r.text;
  return `answered ${r.status}${body ? `: ${body}` : ''}`;
}

async function reachable() {
  try {
    await fetch(`${BASE}/`, { signal: AbortSignal.timeout(90000) });
    return true;
  } catch {
    console.log(`Could not reach ${BASE}`);
    console.log('Start your server first (npm run dev in the starter folder), then run this again.');
    console.log('For a live app, check the address. A sleeping free server can take a minute to wake up.');
    return false;
  }
}

// ---------------------------------------------------------------- the checks for this task
const voter = (n) => ({ 'X-Voter-Id': `checker-${n}-${Math.random().toString(36).slice(2, 10)}` });
const A = voter('a');
const B = voter('b');

async function votesFor(id, headers = {}) {
  const r = await call('GET', '/api/coffees', undefined, headers);
  const coffee = Array.isArray(r.json) ? r.json.find((c) => c.id === id) : undefined;
  return coffee;
}

async function run() {
  let target;
  let after;

  await check('The home page loads', async () => {
    const r = await call('GET', '/');
    expect(r.status === 200, `GET / ${said(r)}`);
    expect(/<html/i.test(r.text), 'GET / did not send an HTML page');
  });

  await check('GET /api/coffees answers 200 with 12 coffees and their votes', async () => {
    const r = await call('GET', '/api/coffees');
    expect(r.status === 200, `GET /api/coffees ${said(r)}`);
    expect(Array.isArray(r.json) && r.json.length === 12, `expected a list of 12 coffees, got ${r.text.slice(0, 80)}`);
    for (const c of r.json) {
      expect(typeof c.id === 'number' && typeof c.name === 'string' && typeof c.votes === 'number',
        `every coffee needs a numeric id, a name and a numeric votes count; check ${JSON.stringify(c).slice(0, 120)}`);
    }
    target = [...r.json].sort((a, b) => a.votes - b.votes)[0];     // the checker votes for the least popular
  });

  await check('POST /api/coffees/:id/vote adds one vote', async () => {
    needs(target, 'loading the coffees');
    const r = await call('POST', `/api/coffees/${target.id}/vote`, undefined, A);
    expect(r.status === 200 || r.status === 201, `POST /api/coffees/${target.id}/vote ${said(r)}`);
    expect(r.json && r.json.votes === target.votes + 1, `votes should go from ${target.votes} to ${target.votes + 1}, got ${r.json && r.json.votes}`);
    after = r.json.votes;
  });

  await check('The new count is saved', async () => {
    needs(after, 'voting');
    const c = await votesFor(target.id);
    expect(c && c.votes === after, `GET /api/coffees shows ${c && c.votes} votes, expected ${after}`);
  });

  await check('GET /api/coffees marks myVote for the voter who voted', async () => {
    needs(after, 'voting');
    const mine = await votesFor(target.id, A);
    const theirs = await votesFor(target.id, B);
    expect(mine && mine.myVote === true, 'with voter A\'s X-Voter-Id header, myVote should be true');
    expect(theirs && theirs.myVote === false, 'with another voter\'s header, myVote should be false');
  });

  await check('A second vote from the same voter is refused with 409', async () => {
    needs(after, 'voting');
    const r = await call('POST', `/api/coffees/${target.id}/vote`, undefined, A);
    expect(r.status === 409, `the same voter again ${said(r)}`);
    const c = await votesFor(target.id);
    expect(c.votes === after, `the count changed to ${c.votes}; it should stay ${after}`);
  });

  await check('A vote without an X-Voter-Id header is refused with 400', async () => {
    const r = await call('POST', '/api/coffees/1/vote');
    expect(r.status === 400, `no voter id ${said(r)}`);
  });

  await check('A vote for a coffee that does not exist answers 404', async () => {
    const r = await call('POST', '/api/coffees/9999/vote', undefined, B);
    expect(r.status === 404, `coffee 9999 ${said(r)}`);
  });

  await check('20 votes sent at the same moment are all counted', async () => {
    needs(after, 'voting');
    const requests = Array.from({ length: 20 }, (_, i) => call('POST', `/api/coffees/${target.id}/vote`, undefined, voter(`p${i}`)));
    const answers = await Promise.all(requests);
    const ok = answers.filter((r) => r.status === 200 || r.status === 201).length;
    expect(ok === 20, `${ok} of 20 votes were accepted`);
    const c = await votesFor(target.id);
    expect(c.votes === after + 20, `expected ${after + 20} votes, found ${c.votes}: some votes were lost`);
  });

  await check('GET /api/leaderboard gives the top 5, most votes first', async () => {
    const r = await call('GET', '/api/leaderboard');
    expect(r.status === 200, `GET /api/leaderboard ${said(r)}`);
    expect(Array.isArray(r.json) && r.json.length === 5, `expected 5 rows, got ${r.text.slice(0, 100)}`);
    for (let i = 1; i < r.json.length; i++) {
      expect(r.json[i - 1].votes >= r.json[i].votes, 'the rows are not sorted by votes, high to low');
    }
    expect(r.json.every((row) => typeof row.rank === 'number' && typeof row.name === 'string'),
      'every row needs rank, id, name and votes');
    const all = await call('GET', '/api/coffees');
    const most = Math.max(...all.json.map((c) => c.votes));
    expect(r.json[0].votes === most && r.json[0].rank === 1, 'the first row should be the most-voted coffee, rank 1');
  });

  await check('GET /api/leaderboard?limit=3 gives 3 rows', async () => {
    const r = await call('GET', '/api/leaderboard?limit=3');
    expect(r.status === 200 && Array.isArray(r.json) && r.json.length === 3, `limit=3 ${said(r)}`);
  });

  await check('A limit outside 1 to 12 is refused with 400', async () => {
    for (const bad of ['0', '50', 'abc']) {
      const r = await call('GET', `/api/leaderboard?limit=${bad}`);
      expect(r.status === 400, `limit=${bad} ${said(r)}`);
    }
  });

  await check('An unknown API address answers 404 with JSON', async () => {
    const r = await call('GET', '/api/this-does-not-exist');
    expect(r.status === 404, `GET /api/this-does-not-exist ${said(r)}`);
    expect(r.json !== undefined, 'the 404 answer is not JSON');
  });
}

// ---------------------------------------------------------------- run them
if (await reachable()) {
  console.log(`Checking ${BASE}\n`);
  await run();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed} of ${results.length} checks passed.`);
  if (passed === results.length) {
    console.log('Your API does everything the checker tests. Now work through the test plan in the guide.');
  }
  process.exitCode = passed === results.length ? 0 : 1;
} else {
  process.exitCode = 2;
}
