import express from "express";
import cors from "cors";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import {
  dailyGames,
  playableGames,
  dailyOpenings,
  playableOpenings
} from "./data.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ARCHIVE_PATH = path.join(__dirname, "archive.json");
const app = express();

const OPENING_ARCHIVE_PATH = path.join(__dirname, "opening-archive.json");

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

// Serve openings
app.use("/openings", express.static(path.join(__dirname, "openings")));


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

const DAILY_TZ = "America/Chicago"; // <-- change this

function ymdInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const y = parts.find(p => p.type === "year").value;
  const m = parts.find(p => p.type === "month").value;
  const d = parts.find(p => p.type === "day").value;
  return `${y}-${m}-${d}`; // YYYY-MM-DD
}

// stable "day number" since START_DATE, but based on TZ date string
const START_DAY_KEY = ymdInTimeZone(new Date("2025-01-01T00:00:00Z"), DAILY_TZ);

function dayNumberFromKey(key) {
  // key is YYYY-MM-DD
  const [y, m, d] = key.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

const START_DAY_NUM = dayNumberFromKey(START_DAY_KEY);

function tzDayIndexNow() {
  const key = ymdInTimeZone(new Date(), DAILY_TZ);
  return dayNumberFromKey(key) - START_DAY_NUM;
}

function getTodaysGame() {
  const todayKey = tzDayKeyNow();
  const index = ((tzDayIndexFromKey(todayKey) % dailyGames.length) + dailyGames.length) % dailyGames.length;
  return dailyGames[index];
}

function getYesterdaysGame() {
  const todayKey = tzDayKeyNow();
  const yesterdayKey = addDaysToDayKey(todayKey, -1);
  const index = ((tzDayIndexFromKey(yesterdayKey) % dailyGames.length) + dailyGames.length) % dailyGames.length;
  return dailyGames[index];
}


function addDaysToDayKey(dayKey, deltaDays) {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return ymdInTimeZone(dt, "UTC"); // returns YYYY-MM-DD
}

function tzDayKeyNow() {
  return ymdInTimeZone(new Date(), DAILY_TZ);
}

function tzDayIndexFromKey(dayKey) {
  return dayNumberFromKey(dayKey) - START_DAY_NUM;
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
      archive.unshift(yesterday);
      await writeArchive(archive);
    }
  });

  return archiveWriteLock;
}
function getTodaysOpening() {
  const todayKey = tzDayKeyNow();
  const index = ((tzDayIndexFromKey(todayKey) % dailyOpenings.length) + dailyOpenings.length) % dailyOpenings.length;
  return dailyOpenings[index];
}

function getYesterdaysOpening() {
  const todayKey = tzDayKeyNow();
  const yesterdayKey = addDaysToDayKey(todayKey, -1);
  const index = ((tzDayIndexFromKey(yesterdayKey) % dailyOpenings.length) + dailyOpenings.length) % dailyOpenings.length;
  return dailyOpenings[index];
}


async function readOpeningArchive() {
  try {
    const raw = await fs.readFile(OPENING_ARCHIVE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeOpeningArchive(list) {
  await fs.writeFile(OPENING_ARCHIVE_PATH, JSON.stringify(list, null, 2), "utf8");
}

let openingArchiveWriteLock = Promise.resolve();

async function ensureYesterdaysOpeningArchived() {
  openingArchiveWriteLock = openingArchiveWriteLock.then(async () => {
    const yesterday = getYesterdaysOpening();
    const archive = await readOpeningArchive();

    const exists = archive.some(g => String(g.id) === String(yesterday.id));
    if (!exists) {
      archive.unshift(yesterday);
      await writeOpeningArchive(archive);
    }
  });

  return openingArchiveWriteLock;
}

app.get("/api/opening/daily", async (req, res) => {
  await ensureYesterdaysOpeningArchived();

  const game = getTodaysOpening();
  res.json({
    clipId: game.id,
    dayKey: ymdInTimeZone(new Date(), DAILY_TZ),  // ✅ ADD THIS
    audioUrl: `${baseUrl(req)}${game.audioUrl}`,
    imageUrl: `${baseUrl(req)}${(game.imageUrl || "/images/opening-default.jpg")}`, // ✅ ADD
    maxGuesses: game.stages.length - 1,
    answer: game.answer,
    stages: game.stages
  });
});


app.get("/api/opening/playable", async (req, res) => {
  await ensureYesterdaysOpeningArchived();

  const today = getTodaysOpening();
  const archive = await readOpeningArchive();

  const combined = [...playableOpenings, ...archive].filter(
    g => String(g.id) !== String(today.id)
  );

  const seen = new Set();
  const unique = combined.filter(g => {
    const key = String(g.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  res.json(unique.map(g => ({
    id: g.id,
    imageUrl: `${baseUrl(req)}${(g.imageUrl || "/images/opening-default.jpg")}`
  })));
});

app.get("/api/opening/playable/:id", async (req, res) => {
  await ensureYesterdaysOpeningArchived();

  const archive = await readOpeningArchive();
  const combined = [...playableOpenings, ...archive];

  const game = combined.find(g => String(g.id) === String(req.params.id));
  if (!game) return res.status(404).json({ error: "Opening not found" });

  res.json({
    clipId: game.id,
        imageUrl: `${baseUrl(req)}${(game.imageUrl || "/images/opening-default.jpg")}`, // ✅ add this

    audioUrl: `${baseUrl(req)}${game.audioUrl}`,
    maxGuesses: game.stages.length - 1,
    answer: game.answer,
    stages: game.stages
  });
});


// API: daily game
app.get("/api/game/daily", async (req, res) => {
  await ensureYesterdaysDailyArchived();

  const game = getTodaysGame();
  res.json({
    frameId: game.id,
    dayKey: ymdInTimeZone(new Date(), DAILY_TZ),  // ✅ add this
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

app.post("/api/opening/guess", async (req, res) => {
  const { guess, guesses, mode, gameId } = req.body; // mode is "daily"|"playable" like your frame code

  if (typeof guess !== "string") return res.status(400).json({ error: "Missing guess" });
  if (typeof guesses !== "number") return res.status(400).json({ error: "Missing guesses number" });

  let game;

  if (mode === "daily") {
    game = getTodaysOpening();
  } else if (mode === "playable") {
    await ensureYesterdaysOpeningArchived();
    const archive = await readOpeningArchive();
    const combined = [...playableOpenings, ...archive];
    game = combined.find(g => String(g.id) === String(gameId));
  } else {
    return res.status(400).json({ error: "Invalid mode" });
  }

  if (!game) return res.status(404).json({ error: "Opening not found" });

  const normalized = guess.toLowerCase().trim();
  const correct = Array.isArray(game.aliases) && game.aliases.includes(normalized);

  if (correct) return res.json({ correct: true, answer: game.answer });

  return res.json({
    correct: false,
    revealStage: Math.min(guesses + 1, game.stages.length - 1)
  });
});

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

