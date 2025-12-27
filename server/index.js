import express from "express";
import cors from "cors";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { dailyGames, playableGames } from "./data.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ARCHIVE_PATH = path.join(__dirname, "archive.json");
const app = express();
app.use(cors({
  origin: ["https://api.animehubdle.com", "https://www.animehubdle.com"],
  methods: ["GET","POST"]
}));
app.use(express.json());

// Serve client folder
app.use(express.static(path.join(__dirname, "../client")));

// Serve images
app.use("/images", express.static(path.join(__dirname, "images")));

app.set("trust proxy", 1);

// Read archive.json safely
async function readArchive() {
  try {
    const raw = await fs.readFile(ARCHIVE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Write archive.json safely
async function writeArchive(list) {
  await fs.writeFile(ARCHIVE_PATH, JSON.stringify(list, null, 2), "utf8");
}

function baseUrl(req) {
  const proto = req.get("x-forwarded-proto") || req.protocol;
  return `${proto}://${req.get("host")}`;
}
// Daily game (rotates by date)
const START_DATE = new Date("2025-01-01");

function dayIndexFor(date) {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.floor((date - START_DATE) / msPerDay);
}

function getTodaysGame() {
  const today = new Date();
  const index = ((dayIndexFor(today) % dailyGames.length) + dailyGames.length) % dailyGames.length;
  return dailyGames[index];
}

function getYesterdaysGame() {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  const index = ((dayIndexFor(yesterday) % dailyGames.length) + dailyGames.length) % dailyGames.length;
  return dailyGames[index];
}


// Ensure yesterday's daily is in the archive file (no duplicates)
let archiveWriteLock = Promise.resolve();

async function ensureYesterdaysDailyArchived() {
  // serialize writes so multiple requests don't corrupt the file
  archiveWriteLock = archiveWriteLock.then(async () => {
    const yesterday = getYesterdaysGame();
    const archive = await readArchive();

    const exists = archive.some(g => String(g.id) === String(yesterday.id));
    if (!exists) {
      // Store the full game object (so it’s playable later)
      archive.push(yesterday);
      await writeArchive(archive);
    }
  });

  return archiveWriteLock;
}

// API: daily game
app.get("/api/game/daily", async (req, res) => {
  await ensureYesterdaysDailyArchived();

  const game = getTodaysGame();
  res.json({
    frameId: game.id,
    imageUrl: `${baseUrl(req)}${game.imageUrl}`,
    maxGuesses: game.revealStages.length - 1,
    answer: game.answer,
    revealStages: game.revealStages
  });
});


// API: list of playable games
app.get("/api/game/playable", async (req, res) => {
  await ensureYesterdaysDailyArchived();

  const today = getTodaysGame();
  const archive = await readArchive();

  // Combine: curated playable + archive, excluding today's daily
  const combined = [
    ...playableGames,
    ...archive
  ].filter(g => String(g.id) !== String(today.id));

  // Deduplicate by id (in case a game exists in both)
  const seen = new Set();
  const unique = combined.filter(g => {
    const key = String(g.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  res.json(unique.map(g => ({
    id: g.id,
    imageUrl: `${baseUrl(req)}${g.imageUrl}`
  })));
});


// API: fetch a specific playable game by id
app.get("/api/game/playable/:id", async (req, res) => {
  await ensureYesterdaysDailyArchived();

  const archive = await readArchive();
  const combined = [...playableGames, ...archive];

  const game = combined.find(g => String(g.id) === String(req.params.id));
  if (!game) return res.status(404).json({ error: "Game not found" });

  res.json({
    frameId: game.id,
    imageUrl: `${baseUrl(req)}${game.imageUrl}`,
    maxGuesses: game.revealStages.length - 1,
    answer: game.answer,
    revealStages: game.revealStages
  });
});


// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));


app.post("/api/guess", async (req, res) => {
  const { guess, guesses, mode, gameId } = req.body;

  if (typeof guess !== "string") return res.status(400).json({ error: "Missing guess" });
  if (typeof guesses !== "number") return res.status(400).json({ error: "Missing guesses number" });

  let game;

  if (mode === "daily") {
    game = getTodaysGame();
  } else if (mode === "playable") {
    // Include archived dailies in playable guessing
    await ensureYesterdaysDailyArchived();
    const archive = await readArchive();
    const combined = [...playableGames, ...archive];
    game = combined.find(g => String(g.id) === String(gameId));
  } else {
    return res.status(400).json({ error: "Invalid mode" });
  }

  if (!game) return res.status(404).json({ error: "Game not found" });

  const normalized = guess.toLowerCase().trim();
  const correct = Array.isArray(game.aliases) && game.aliases.includes(normalized);

  if (correct) {
    return res.json({ correct: true, answer: game.answer });
  }

  return res.json({
    correct: false,
    revealStage: Math.min(guesses + 1, game.revealStages.length - 1)
  });
});

