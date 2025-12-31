import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "./db.js";

import {
  dailyGames,
  playableGames,
  dailyOpenings,
  playableOpenings
} from "./data.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

// Serve openings
app.use("/openings", express.static(path.join(__dirname, "openings")));

app.set("trust proxy", 1);

function baseUrl(req) {
  const proto = req.get("x-forwarded-proto") || req.protocol;
  return `${proto}://${req.get("host")}`;
}

/***********************
 * Time helpers
 ***********************/
const DAILY_TZ = "America/Chicago";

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

function tzDayKeyNow() {
  return ymdInTimeZone(new Date(), DAILY_TZ);
}

function addDaysToDayKey(dayKey, deltaDays) {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return ymdInTimeZone(dt, "UTC"); // YYYY-MM-DD
}

function dayNumberFromKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

// IMPORTANT: make the anchor deterministic (do NOT derive from UTC midnight)
const START_DAY_KEY = "2025-01-01";
const START_DAY_NUM = dayNumberFromKey(START_DAY_KEY);

function tzDayIndexFromKey(dayKey) {
  return dayNumberFromKey(dayKey) - START_DAY_NUM;
}

/***********************
 * Rotation helpers
 ***********************/
function gameForDayKey(dayKey, list) {
  const idx = ((tzDayIndexFromKey(dayKey) % list.length) + list.length) % list.length;
  return list[idx];
}

function getTodaysGame() {
  return gameForDayKey(tzDayKeyNow(), dailyGames);
}

function getTodaysOpening() {
  return gameForDayKey(tzDayKeyNow(), dailyOpenings);
}

// archive herlpers
function isDayKey(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
}

async function getLastArchivedDayKey(table) {
  const { rows } = await pool.query(
    `SELECT day_key FROM ${table} ORDER BY day_key DESC LIMIT 1`
  );
  return rows[0]?.day_key ?? null;
}

async function archiveByDayKey(table, dayKey, game) {
  await pool.query(
    `INSERT INTO ${table} (day_key, game)
     VALUES ($1, $2)
     ON CONFLICT (day_key) DO NOTHING`,
    [dayKey, game]
  );
}

// IMPORTANT: return day_key + game, not just game
async function getArchivedEntries(table) {
  const { rows } = await pool.query(
    `SELECT day_key, game FROM ${table} ORDER BY day_key DESC`
  );
  return rows; // [{day_key, game}, ...]
}

async function getArchivedGameByDayKey(table, dayKey) {
  const { rows } = await pool.query(
    `SELECT game FROM ${table} WHERE day_key = $1 LIMIT 1`,
    [dayKey]
  );
  return rows[0]?.game ?? null;
}

async function ensureArchivedUpToYesterday_Frames() {
  const todayKey = tzDayKeyNow();
  const yesterdayKey = addDaysToDayKey(todayKey, -1);

  const table = "archived_frames";
  const last = await getLastArchivedDayKey(table);

  // First run: backfill last 14 days (excluding today)
  if (!last) {
    let cursor = addDaysToDayKey(yesterdayKey, -13);
    while (cursor <= yesterdayKey) {
      await archiveByDayKey(table, cursor, gameForDayKey(cursor, dailyGames));
      cursor = addDaysToDayKey(cursor, 1);
    }
    return;
  }

  // Catch up day-by-day from last+1
  let cursor = addDaysToDayKey(last, 1);
  while (cursor <= yesterdayKey) {
    await archiveByDayKey(table, cursor, gameForDayKey(cursor, dailyGames));
    cursor = addDaysToDayKey(cursor, 1);
  }
}

async function ensureArchivedUpToYesterday_Openings() {
  const todayKey = tzDayKeyNow();
  const yesterdayKey = addDaysToDayKey(todayKey, -1);

  const table = "archived_openings";
  const last = await getLastArchivedDayKey(table);

  // First run: backfill last 14 days (excluding today)
  if (!last) {
    let cursor = addDaysToDayKey(yesterdayKey, -13);
    while (cursor <= yesterdayKey) {
      await archiveByDayKey(table, cursor, gameForDayKey(cursor, dailyOpenings));
      cursor = addDaysToDayKey(cursor, 1);
    }
    return;
  }

  let cursor = addDaysToDayKey(last, 1);
  while (cursor <= yesterdayKey) {
    await archiveByDayKey(table, cursor, gameForDayKey(cursor, dailyOpenings));
    cursor = addDaysToDayKey(cursor, 1);
  }
}


/***********************
 * OPENING endpoints
 ***********************/
app.get("/api/opening/daily", async (req, res) => {
  await ensureArchivedUpToYesterday_Openings();

  const game = getTodaysOpening();

  res.json({
    clipId: game.id,
    dayKey: tzDayKeyNow(),
    audioUrl: `${baseUrl(req)}${game.audioUrl}`,
    imageUrl: `${baseUrl(req)}${(game.imageUrl || "/images/opening-default.jpg")}`,
    maxGuesses: game.stages.length - 1,
    answer: game.answer,
    stages: game.stages
  });
});


app.get("/api/opening/playable", async (req, res) => {
  await ensureArchivedUpToYesterday_Openings();

  const archiveRows = await getArchivedEntries("archived_openings");

  // Make archived items unique by day_key
  const archivedAsPlayable = archiveRows.map(r => ({
    ...r.game,
    id: r.day_key,           // 👈 KEY FIX: id becomes day_key
    _dayKey: r.day_key
  }));

  // Combine archived + curated
  const combined = [...archivedAsPlayable, ...playableOpenings];

  // Dedup by id (archived ids are day_keys, so no collisions)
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
  await ensureArchivedUpToYesterday_Openings();

  const id = String(req.params.id);

  let game;

  // If it's a dayKey, fetch from archive table
  if (isDayKey(id)) {
    game = await getArchivedGameByDayKey("archived_openings", id);
  } else {
    // Otherwise it's a curated playable id
    game = playableOpenings.find(g => String(g.id) === id);
  }

  if (!game) return res.status(404).json({ error: "Opening not found" });

  res.json({
    clipId: game.id, // keep real opening clip id here
    dayKey: isDayKey(id) ? id : null, // optional, but nice
    imageUrl: `${baseUrl(req)}${(game.imageUrl || "/images/opening-default.jpg")}`,
    audioUrl: `${baseUrl(req)}${game.audioUrl}`,
    maxGuesses: game.stages.length - 1,
    answer: game.answer,
    stages: game.stages
  });
});


app.post("/api/opening/guess", async (req, res) => {
  const { guess, guesses, mode, gameId } = req.body;

  if (typeof guess !== "string") return res.status(400).json({ error: "Missing guess" });
  if (typeof guesses !== "number") return res.status(400).json({ error: "Missing guesses number" });

  let game;

  if (mode === "daily") {
    game = getTodaysOpening();
  } else if (mode === "playable") {
    await ensureArchivedUpToYesterday_Openings();

    const id = String(gameId);

    if (isDayKey(id)) {
      game = await getArchivedGameByDayKey("archived_openings", id);
    } else {
      game = playableOpenings.find(g => String(g.id) === id);
    }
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


/***********************
 * FRAME endpoints
 ***********************/
app.get("/api/game/daily", async (req, res) => {
  await ensureArchivedUpToYesterday_Frames();

  const game = getTodaysGame();
  res.json({
    frameId: game.id,
    dayKey: tzDayKeyNow(),
    imageUrl: `${baseUrl(req)}${game.imageUrl}`,
    maxGuesses: game.revealStages.length - 1,
    answer: game.answer,
    revealStages: game.revealStages
  });
});

app.get("/api/game/playable", async (req, res) => {
  await ensureArchivedUpToYesterday_Frames();

  const archiveRows = await getArchivedEntries("archived_frames");

  // Make archived items unique by day_key
  const archivedAsPlayable = archiveRows.map(r => ({
    ...r.game,
    id: r.day_key,          // 👈 key fix: id becomes day_key
    _dayKey: r.day_key
  }));

  // Combine archived + curated
  const combined = [...archivedAsPlayable, ...playableGames];

  // Dedup by id (now archived ids are day_keys, so no collisions)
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


app.get("/api/game/playable/:id", async (req, res) => {
  await ensureArchivedUpToYesterday_Frames();

  const id = String(req.params.id);

  let game;

  // If it's a dayKey, fetch from archive table
  if (isDayKey(id)) {
    game = await getArchivedGameByDayKey("archived_frames", id);
  } else {
    // Otherwise it's a curated playable id
    game = playableGames.find(g => String(g.id) === id);
  }

  if (!game) return res.status(404).json({ error: "Game not found" });

  res.json({
    frameId: game.id, // keep real game id here
    dayKey: isDayKey(id) ? id : null, // optional
    imageUrl: `${baseUrl(req)}${game.imageUrl}`,
    maxGuesses: game.revealStages.length - 1,
    answer: game.answer,
    revealStages: game.revealStages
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
    await ensureArchivedUpToYesterday_Frames();

    const id = String(gameId);

    if (isDayKey(id)) {
      game = await getArchivedGameByDayKey("archived_frames", id);
    } else {
      game = playableGames.find(g => String(g.id) === id);
    }
  } else {
    return res.status(400).json({ error: "Invalid mode" });
  }

  if (!game) return res.status(404).json({ error: "Game not found" });

  const normalized = guess.toLowerCase().trim();
  const correct = Array.isArray(game.aliases) && game.aliases.includes(normalized);

  if (correct) return res.json({ correct: true, answer: game.answer });

  return res.json({
    correct: false,
    revealStage: Math.min(guesses + 1, game.revealStages.length - 1)
  });
});


/***********************
 * Debug endpoint (optional but useful)
 ***********************/
app.get("/api/debug/archive-status", async (req, res) => {
  const todayKey = tzDayKeyNow();
  const yesterdayKey = addDaysToDayKey(todayKey, -1);

  const lastFrames = await getLastArchivedDayKey("archived_frames");
  const lastOpenings = await getLastArchivedDayKey("archived_openings");

  res.json({ todayKey, yesterdayKey, lastFrames, lastOpenings });
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
