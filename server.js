
// Brew Board: vote for your favourite coffees. Counts update without reloading, and a leaderboard
// shows the top picks. Start it with "npm run dev", then open http://localhost:3000

const path = require('node:path');
const express = require('express');
const { createStore } = require('./store');

const app = express();
const PORT = process.env.PORT || 3000;

const coffees = createStore(
  path.join(__dirname, 'data', 'coffees.json'),
  require('./data/coffees.seed.json')
);

const votes = createStore(
  path.join(__dirname, 'data', 'votes.json'),
  []
);

// Each browser makes up a random voter id and sends it in this header.
const VOTER_ID = /^[A-Za-z0-9-]{8,64}$/;

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Get voter id from request.
function voterOf(req) {
  const id = req.get('X-Voter-Id') || '';
  return VOTER_ID.test(id) ? id : null;
}

// GET /api/coffees
app.get('/api/coffees', (req, res) => {
  const voter = voterOf(req);

  const mine = new Set(
    votes.all()
      .filter((v) => v.voterId === voter)
      .map((v) => v.coffeeId)
  );

  res.json(
    coffees.all().map((c) => ({
      ...c,
      myVote: mine.has(c.id)
    }))
  );
});

// POST /api/coffees/:id/vote
app.post('/api/coffees/:id/vote', (req, res) => {

  // TODO 1: Validate voter ID.
  const voter = voterOf(req);

  if (!voter) {
    return res.status(400).json({
      error: 'Missing or invalid X-Voter-Id header.'
    });
  }

  // Find coffee using numeric ID.
  const coffeeId = Number(req.params.id);
  const coffee = coffees.all().find((c) => c.id === coffeeId);

  if (!coffee) {
    return res.status(404).json({
      error: 'There is no coffee with that id.'
    });
  }

  // Check whether this voter already voted.
  const alreadyVoted = votes.all().some(
    (v) => v.coffeeId === coffeeId && v.voterId === voter
  );

  if (alreadyVoted) {
    return res.status(409).json({
      error: 'You have already voted for this coffee.',
      votes: coffee.votes
    });
  }

  // Increment and save the coffee count.
  const updatedCoffees = coffees.all().map((c) =>
    c.id === coffeeId
      ? { ...c, votes: c.votes + 1 }
      : c
  );

  coffees.save(updatedCoffees);

  // Save the vote record.
  const updatedVotes = votes.all();

  updatedVotes.push({
    coffeeId,
    voterId: voter,
    at: new Date().toISOString()
  });

  votes.save(updatedVotes);

  // Send success response.
  const updatedCoffee = updatedCoffees.find(
    (c) => c.id === coffeeId
  );

  return res.status(200).json({
    id: coffeeId,
    votes: updatedCoffee.votes,
    myVote: true
  });
});

// GET /api/leaderboard?limit=5
app.get('/api/leaderboard', (req, res) => {

  // TODO 2: Validate leaderboard limit.
  const limit = req.query.limit === undefined
    ? 5
    : Number(req.query.limit);

  if (!Number.isInteger(limit) || limit < 1 || limit > 12) {
    return res.status(400).json({
      error: 'Limit must be a whole number from 1 to 12.'
    });
  }

  // Sort by votes (high to low), then name (A to Z).
  const sortedCoffees = coffees.all().sort(
    (a, b) =>
      b.votes - a.votes ||
      a.name.localeCompare(b.name)
  );

  // Assign shared ranks for equal vote counts.
  const leaderboard = sortedCoffees
    .map((coffee, index, list) => ({
      rank:
        index > 0 && coffee.votes === list[index - 1].votes
          ? list[index - 1].rank
          : index + 1,
      id: coffee.id,
      name: coffee.name,
      votes: coffee.votes
    }))
    .slice(0, limit);

  return res.json(leaderboard);
});

// Unknown API route.
app.use('/api', (req, res) => {
  res.status(404).json({
    error: 'There is no API route at this address.'
  });
});

// Error handler.
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;

  if (status >= 500) console.error(err);

  res.status(status).json({
    error: status >= 500
      ? 'Something went wrong on the server.'
      : err.message
  });
});

// Start server.
app.listen(PORT, () => {
  console.log(`Brew Board is running at http://localhost:${PORT}`);
});
