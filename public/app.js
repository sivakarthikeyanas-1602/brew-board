
// Brew Board in the browser
const grid = document.querySelector('#grid');
const board = document.querySelector('#board');
const statusLine = document.querySelector('#status');
const REFRESH_MS = 10000;

let voterId = localStorage.getItem('voterId');

if (!voterId) {
  voterId = crypto.randomUUID();
  localStorage.setItem('voterId', voterId);
}

let coffees = [];

function showStatus(text) {
  statusLine.textContent = text;
}

async function loadCoffees() {
  try {
    const res = await fetch('/api/coffees', {
      headers: { 'X-Voter-Id': voterId }
    });

    if (!res.ok) throw new Error(`Server answered ${res.status}`);

    coffees = await res.json();
    renderGrid();

    showStatus(`Updated ${new Date().toLocaleTimeString()}`);
  } catch {
    showStatus('Could not load the coffees. Retrying soon...');
  }
}

function renderGrid() {
  grid.replaceChildren(...coffees.map((c) => {
    const li = document.createElement('li');
    li.className = `coffee roast-${c.roast.toLowerCase()}`;

    const roast = document.createElement('span');
    roast.className = 'roast';
    roast.textContent = `${c.roast} roast`;

    const name = document.createElement('h3');
    name.textContent = c.name;

    const origin = document.createElement('p');
    origin.className = 'origin';
    origin.textContent = c.origin;

    const notes = document.createElement('p');
    notes.className = 'notes';
    notes.textContent = c.notes;

    const foot = document.createElement('div');
    foot.className = 'coffee-foot';

    const price = document.createElement('span');
    price.className = 'price';
    price.textContent = `₹${c.priceInr} / 250 g`;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vote';
    button.dataset.id = c.id;
    button.disabled = c.myVote;
    button.setAttribute('aria-pressed', String(c.myVote));
    button.setAttribute(
      'aria-label',
      c.myVote ? `You voted for ${c.name}` : `Vote for ${c.name}`
    );

    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.setAttribute('aria-hidden', 'true');

    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = c.votes;

    button.append(arrow, count);
    foot.append(price, button);
    li.append(roast, name, origin, notes, foot);

    return li;
  }));
}

// TODO 4 completed
async function loadLeaderboard() {
  const boardNote = document.querySelector('#board-note');

  try {
    const res = await fetch('/api/leaderboard');

    if (!res.ok) throw new Error(`Server answered ${res.status}`);

    const leaderboard = await res.json();

    board.replaceChildren(
      ...leaderboard.map((coffee) => {
        const li = document.createElement('li');

        const rank = document.createElement('span');
        rank.textContent = `#${coffee.rank}`;

        const name = document.createElement('span');
        name.textContent = coffee.name;

        const votes = document.createElement('span');
        votes.textContent = `${coffee.votes} votes`;

        li.append(rank, name, votes);
        return li;
      })
    );

    boardNote.textContent = '';
  } catch {
    boardNote.textContent = 'Could not load the leaderboard. Please try again.';
  }
}

// TODO 3 completed
grid.addEventListener('click', async (event) => {
  const button = event.target.closest('button.vote');

  if (!button || button.disabled) return;

  const coffee = coffees.find(
    (c) => c.id === Number(button.dataset.id)
  );

  if (!coffee) return;

  coffee.votes += 1;
  coffee.myVote = true;
  renderGrid();

  try {
    const res = await fetch(`/api/coffees/${coffee.id}/vote`, {
      method: 'POST',
      headers: {
        'X-Voter-Id': voterId
      }
    });

    if (res.status === 409) {
      await loadCoffees();
      await loadLeaderboard();
      showStatus('You have already voted for this coffee.');
      return;
    }

    if (!res.ok) throw new Error(`Server answered ${res.status}`);

    const data = await res.json();

    coffee.votes = data.votes;
    coffee.myVote = true;

    renderGrid();
    await loadLeaderboard();
  } catch {
    coffee.votes -= 1;
    coffee.myVote = false;
    renderGrid();

    showStatus('Vote failed. Please try again.');
  }
});

// Refresh data every 10 seconds
setInterval(() => {
  if (!document.hidden) {
    loadCoffees();
    loadLeaderboard();
  }
}, REFRESH_MS);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    loadCoffees();
    loadLeaderboard();
  }
});

loadCoffees();
loadLeaderboard();
