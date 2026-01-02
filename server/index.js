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
async function getOrCreateDaily(table, dayKey, computeGame) {
  // Try fetch
  const { rows } = await pool.query(
    `SELECT game FROM ${table} WHERE day_key = $1 LIMIT 1`,
    [dayKey]
  );
  if (rows.length) return rows[0].game;

  // Compute once + store
  const game = computeGame(dayKey);
  await archiveByDayKey(table, dayKey, game);

  // Read back (in case of race)
  const { rows: rows2 } = await pool.query(
    `SELECT game FROM ${table} WHERE day_key = $1 LIMIT 1`,
    [dayKey]
  );
  return rows2[0]?.game ?? game;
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

const dayKey = tzDayKeyNow();
const game = await getOrCreateDaily(
  "archived_openings",
  dayKey,
  (k) => gameForDayKey(k, dailyOpenings)
);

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

  const todayKey = tzDayKeyNow();
  const todayGame = getTodaysOpening();

  const { rows } = await pool.query(
    `SELECT day_key, game FROM archived_openings ORDER BY day_key DESC`
  );

  const archivedPlayable = rows
    .filter(r => r.day_key !== todayKey)
    .map(r => ({
      id: r.day_key,
      imageUrl: `${baseUrl(req)}${(r.game.imageUrl || "/images/opening-default.jpg")}`
    }));

  const curatedPlayable = playableOpenings
    .filter(g => String(g.id) !== String(todayGame.id))
    .map(g => ({
      id: String(g.id),
      imageUrl: `${baseUrl(req)}${(g.imageUrl || "/images/opening-default.jpg")}`
    }));

  const combined = [...archivedPlayable, ...curatedPlayable];

  const seen = new Set();
  const unique = combined.filter(g => {
    if (seen.has(g.id)) return false;
    seen.add(g.id);
    return true;
  });

  res.json(unique);
});



app.get("/api/opening/playable/:id", async (req, res) => {
  await ensureArchivedUpToYesterday_Openings();

  const key = String(req.params.id);

  if (isDayKey(key)) {
    const { rows } = await pool.query(
      `SELECT game FROM archived_openings WHERE day_key = $1 LIMIT 1`,
      [key]
    );

    if (!rows.length) {
      return res.status(404).json({ error: "Archived opening not found" });
    }

    const game = rows[0].game;

    return res.json({
      clipId: game.id,
      dayKey: key,
      imageUrl: `${baseUrl(req)}${(game.imageUrl || "/images/opening-default.jpg")}`,
      audioUrl: `${baseUrl(req)}${game.audioUrl}`,
      maxGuesses: game.stages.length - 1,
      answer: game.answer,
      stages: game.stages
    });
  }

  const game = playableOpenings.find(g => String(g.id) === key);
  if (!game) {
    return res.status(404).json({ error: "Opening not found" });
  }

  res.json({
    clipId: game.id,
    dayKey: null,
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
  await ensureArchivedUpToYesterday_Openings();
  const dayKey = tzDayKeyNow();

  game = await getOrCreateDaily(
    "archived_openings",
    dayKey,
    (k) => gameForDayKey(k, dailyOpenings)
  );
} else if (mode === "playable") {
  await ensureArchivedUpToYesterday_Openings();

  const key = String(gameId);

  if (isDayKey(key)) {
    const { rows } = await pool.query(
      `SELECT game FROM archived_openings WHERE day_key = $1 LIMIT 1`,
      [key]
    );
    game = rows[0]?.game;
  } else {
    game = playableOpenings.find(g => String(g.id) === key);
  }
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

const dayKey = tzDayKeyNow();
const game = await getOrCreateDaily(
  "archived_frames",
  dayKey,
  (k) => gameForDayKey(k, dailyGames)
);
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

  const todayKey = tzDayKeyNow();
  const todayGame = getTodaysGame();

  // archived_frames rows including day_key
  const { rows } = await pool.query(
    `SELECT day_key, game
     FROM archived_frames
     ORDER BY day_key DESC`
  );

  // archive items become playable with id = day_key
  const archivedPlayable = rows
    .filter(r => r.day_key !== todayKey)
    .map(r => ({
      id: r.day_key, // ✅ dayKey id
      kind: "archive",
      imageUrl: `${baseUrl(req)}${r.game.imageUrl}`
    }));

  // curated playables keep numeric ids
  const curatedPlayable = playableGames
    .filter(g => String(g.id) !== String(todayGame.id))
    .map(g => ({
      id: String(g.id),
      kind: "curated",
      imageUrl: `${baseUrl(req)}${g.imageUrl}`
    }));

  const combined = [...archivedPlayable, ...curatedPlayable];

  // dedupe by id
  const seen = new Set();
  const unique = combined.filter(x => {
    if (seen.has(x.id)) return false;
    seen.add(x.id);
    return true;
  });

  res.json(unique);
});


app.get("/api/game/playable/:id", async (req, res) => {
  await ensureArchivedUpToYesterday_Frames();

  const key = String(req.params.id);

  // Archived daily by dayKey
  if (isDayKey(key)) {
    const { rows } = await pool.query(
      `SELECT game FROM archived_frames WHERE day_key = $1 LIMIT 1`,
      [key]
    );
    const game = rows[0]?.game;
    if (!game) return res.status(404).json({ error: "Archived daily not found" });

    return res.json({
      frameId: game.id,
      dayKey: key, // ✅ important for client save key
      imageUrl: `${baseUrl(req)}${game.imageUrl}`,
      maxGuesses: game.revealStages.length - 1,
      answer: game.answer,
      revealStages: game.revealStages
    });
  }

  // Curated playable by numeric id
  const game = playableGames.find(g => String(g.id) === key);
  if (!game) return res.status(404).json({ error: "Game not found" });

  res.json({
    frameId: game.id,
    dayKey: null,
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
  await ensureArchivedUpToYesterday_Frames();
  const dayKey = tzDayKeyNow();

  game = await getOrCreateDaily(
    "archived_frames",
    dayKey,
    (k) => gameForDayKey(k, dailyGames)
  );
} else if (mode === "playable") {
  await ensureArchivedUpToYesterday_Frames();

  const key = String(gameId);

  if (isDayKey(key)) {
    const { rows } = await pool.query(
      `SELECT game FROM archived_frames WHERE day_key = $1 LIMIT 1`,
      [key]
    );
    game = rows[0]?.game;
  } else {
    game = playableGames.find(g => String(g.id) === key);
  }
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
