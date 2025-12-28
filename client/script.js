/***********************
 * Config / Globals
 ***********************/

const RESET_VERSION_KEY = "animedle_reset_version";
const RESET_VERSION = 1; // bump this to reset again later

(function oneTimeReset(){
  const seen = Number(localStorage.getItem(RESET_VERSION_KEY) || "0");
  if (seen >= RESET_VERSION) return;

  localStorage.removeItem("anime_dle_state_v1"); // old broken data
  localStorage.removeItem("anime_dle_state_v2"); // if you used it briefly

  localStorage.setItem(RESET_VERSION_KEY, String(RESET_VERSION));
})();




let guesses = 0;
let revealStages = [];
let correctAnswer = "";
let maxGuesses = 4;
let currentDayKey = null;       // for frame daily
let openingDayKey = null;       // for opening daily
let currentDailyDayKey = null;

let currentMode = "daily";      // "daily" | "playable"
let currentGameId = null;       // playable id
let currentFrameId = null;      // frameId returned from server (daily + playable)

let openingGuesses = 0;
let openingStages = [];      // e.g. [{ start:0, end:1 }, { start:0, end:3 }, ...]
let openingAnswer = "";
let openingMaxGuesses = 4;

let openingMode = "daily";   // "daily" | "playable"
let openingGameId = null;
let openingClipId = null;    // server id for the opening clip
let openingImageUrl = ""; // store current opening image for reveal


const serverURL = "https://api.animehubdle.com"; 
/***********************
 * DOM
 ***********************/
const menu = document.getElementById("menu");
const animeFrame = document.getElementById("anime-frame");
const openAnimeBtn = document.getElementById("open-anime-frame");
const backToMenuBtn = document.getElementById("back-to-menu");

const hub = document.getElementById("hub");
const dailyBtn = document.getElementById("daily-btn");
const playableList = document.getElementById("playable-list");

const gameCard = document.getElementById("game-card");
const frame = document.getElementById("frame");
const input = document.getElementById("guess");
const status = document.getElementById("status");
const submitBtn = document.getElementById("submit");
const skipBtn = document.getElementById("skip");
const backBtn = document.getElementById("back-btn");

const fxWin = document.getElementById("fx-win");
const fxLose = document.getElementById("fx-lose");

const openOpeningBtn = document.getElementById("open-anime-opening");
const openingView = document.getElementById("anime-opening");
const openingBackToMenuBtn = document.getElementById("opening-back-to-menu");

const openingHub = document.getElementById("opening-hub");
const openingDailyBtn = document.getElementById("opening-daily-btn");
const openingPlayableList = document.getElementById("opening-playable-list");

const openingGameCard = document.getElementById("opening-game-card");
const openingAudio = document.getElementById("opening-audio");
const openingPlayBtn = document.getElementById("opening-play");
const openingReplayBtn = document.getElementById("opening-replay");

const openingInput = document.getElementById("opening-guess");
const openingSubmitBtn = document.getElementById("opening-submit");
const openingSkipBtn = document.getElementById("opening-skip");
const openingBackBtn = document.getElementById("opening-back-btn");

const openingStatus = document.getElementById("opening-status");
const openingResult = document.getElementById("opening-result");

const openingRevealBox = document.getElementById("opening-reveal-box");
const openingRevealImg = document.getElementById("opening-reveal-img");
const openingRevealTitle = document.getElementById("opening-reveal-title");


document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
});


function loadFrameImage(url, clipStage) {
  // Hide + prevent clip-path animation from old (possibly fully revealed) state
  frame.classList.remove("ready");
  frame.classList.add("loading");
  frame.classList.add("no-clip-anim");

  // Apply crop immediately, without animating from previous clip
  const inset = `inset(${clipStage.join("% ")}%)`;
  frame.style.clipPath = inset;
  frame.style.webkitClipPath = inset;

  // Reset handlers and cancel any in-flight request
  frame.onload = null;
  frame.onerror = null;
  frame.src = "";

  frame.onload = () => {
    frame.classList.remove("loading");
    frame.classList.add("ready");

    // Re-enable clip-path animation AFTER the new cropped image is visible
    requestAnimationFrame(() => {
      frame.classList.remove("no-clip-anim");
    });
  };

  frame.onerror = () => {
    frame.classList.remove("loading");
    frame.classList.remove("ready");
    frame.classList.remove("no-clip-anim");
    console.error("Image failed to load:", url);
    status.textContent = "Image failed to load (bad URL or blocked host).";
  };

  // Set src last
  frame.src = url;
}




/***********************
 * Persistent Game State
 ***********************/
const STATE_KEY = "anime_dle_state_v2";

function readAllState() {
  try {
    return JSON.parse(localStorage.getItem(STATE_KEY)) || {};
  } catch {
    return {};
  }
}

function writeAllState(obj) {
  localStorage.setItem(STATE_KEY, JSON.stringify(obj));
}

function makeStateId(mode, id) {
  return `${mode}:${String(id)}`;
}

function getGameState(mode, id) {
  const all = readAllState();
  return all[makeStateId(mode, id)] || null;
}

function setGameState(mode, id, state) {
  const all = readAllState();
  all[makeStateId(mode, id)] = state;
  writeAllState(all);
}

/***********************
 * FX helpers
 ***********************/
function triggerWinFX() {
  if (!fxWin) return;

  fxWin.classList.remove("active");
  void fxWin.offsetWidth;
  fxWin.classList.add("active");

  gameCard.classList.remove("win-pop");
  void gameCard.offsetWidth;
  gameCard.classList.add("win-pop");
}

function triggerLoseFX() {
  if (!fxLose) return;

  fxLose.classList.remove("active");
  void fxLose.offsetWidth;
  fxLose.classList.add("active");

  frame.classList.add("lose-dim");
  setTimeout(() => frame.classList.remove("lose-dim"), 600);
}

function hideOpeningReveal() {
  if (openingRevealBox) openingRevealBox.style.display = "none";
  if (openingRevealImg) openingRevealImg.src = "";
}

function showOpeningReveal() {
  if (!openingRevealBox || !openingRevealImg) return;

  if (openingRevealTitle);
  openingRevealImg.src = openingImageUrl;
  openingRevealBox.style.display = "block";
}


/***********************
 * Navigation (Menu <-> Anime Frame)
 ***********************/
openAnimeBtn.onclick = () => {
  menu.style.display = "none";
  animeFrame.style.display = "block";
  hub.style.display = "flex";
  gameCard.style.display = "none";
  loadPlayableList();
};

backToMenuBtn.onclick = () => {
  animeFrame.style.display = "none";
  menu.style.display = "block";
  hub.style.display = "flex";
  gameCard.style.display = "none";
refreshMenuStats();

};

/***********************
 * Enter-to-submit
 ***********************/
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    submitBtn.click();
  }
});

/***********************
 * Hub
 ***********************/
dailyBtn.onclick = () => startGame("daily");

backBtn.onclick = () => {
  // Don't reset state; just hide game and show hub
  gameCard.style.display = "none";
  hub.style.display = "flex";

  // Reset only UI visuals
  frame.classList.remove("shake", "correct-glow", "lose-dim");
  status.textContent = "";
  input.value = "";
  input.disabled = false;
  submitBtn.disabled = false;
  skipBtn.disabled = false;

  // Reload playable list so "Completed" badges update immediately
  loadPlayableList();
};

/***********************
 * Playable list loader
 ***********************/
function loadPlayableList() {
  fetch(`${serverURL}/api/game/playable`)
    .then(res => res.json())
    .then(games => {
      playableList.innerHTML = "";

      games.forEach(g => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "playable-card";
        card.onclick = () => startGame(g.id);

        const img = document.createElement("img");
        img.src = g.imageUrl;
        img.className = "playable-thumb";
        img.alt = "Mystery anime";

        const badge = document.createElement("div");
        badge.className = "playable-badge";
        badge.textContent = "?";

        // If completed, reveal thumb + show completed badge
        const completed = isFramePlayableCompleted(g.id);
if (completed) {
  card.classList.add("completed");
  badge.textContent = "";
}


        card.appendChild(img);
        card.appendChild(badge);
        playableList.appendChild(card);
      });
    })
    .catch(err => {
      console.error("Failed to load playable list:", err);
    });
}

/***********************
 * Game start (daily or playable)
 ***********************/
function startGame(id) {
  hub.style.display = "none";
  gameCard.style.display = "block";
  // Determine mode/id
  if (id === "daily") {
    currentMode = "daily";
    currentGameId = null;
  } else {
    currentMode = "playable";
    currentGameId = id;
  }

  const url =
    id === "daily"
      ? `${serverURL}/api/game/daily`
      : `${serverURL}/api/game/playable/${id}`;

  // Reset UI (do NOT reset saved game state)
  frame.classList.remove("shake", "correct-glow", "lose-dim", "ready");
  status.textContent = "";
  input.value = "";
  input.disabled = false;
  submitBtn.disabled = false;
  skipBtn.disabled = false;

  frame.classList.remove("ready");
frame.classList.add("no-clip-anim");
frame.style.clipPath = "inset(100% 100% 100% 100%)";
frame.style.webkitClipPath = "inset(100% 100% 100% 100%)";

  fetch(url)
    .then(res => res.json())
    .then(data => {
      currentFrameId = data.frameId;
      currentDayKey = data.dayKey || null;

correctAnswer = data.answer;
revealStages = data.revealStages;
maxGuesses = revealStages.length - 1;

const stateKey = (currentMode === "daily") ? currentFrameId : currentGameId;
const saved = getGameState(currentMode, stateKey);

const revealIndex = saved ? (saved.revealIndex ?? 0) : 0;
const stage = revealStages[Math.min(revealIndex, revealStages.length - 1)];

loadFrameImage(data.imageUrl, stage);





      // Restore end-state if needed
      if (saved) {
        guesses = saved.guesses ?? 0;

        if (saved.ended) {
          input.disabled = true;
          submitBtn.disabled = true;
          skipBtn.disabled = true;

          if (saved.won) {
            frame.style.clipPath = "inset(0 0 0 0)";
            frame.classList.add("correct-glow");
            status.textContent = `Correct! ${correctAnswer}`;
          } else {
            status.textContent = `Game over! The answer was: ${correctAnswer}`;
          }
        } else {
          status.textContent = `Guesses: ${guesses}/${maxGuesses}`;
        }
      } else {
        // Fresh start
        guesses = 0;
      }
    })
    .catch(err => {
      console.error("Failed to start game:", err);
      status.textContent = "Error loading game. Check server/URL.";
      frame.classList.remove("ready");
    });
}


/***********************
 * Guess handling
 ***********************/
submitBtn.onclick = () => {
  if (input.disabled || submitBtn.disabled) return;

  const guess = input.value.trim();
  if (!guess) return;

  if (guesses >= maxGuesses) return;

  fetch(`${serverURL}/api/guess`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guess,
      guesses,
      mode: currentMode,
      gameId: currentGameId
    })
  })
    .then(res => res.json())
    .then(data => {
      const stateKey = (currentMode === "daily") ? currentFrameId : currentGameId;

      // Correct
      if (data.correct) {
        frame.style.clipPath = "inset(0 0 0 0)";
        frame.classList.add("correct-glow");
        status.textContent = `Correct! ${correctAnswer}`;

        input.disabled = true;
        submitBtn.disabled = true;
        skipBtn.disabled = true;

        setGameState(currentMode, stateKey, {
      guesses,
      revealIndex: revealStages.length - 1,
      ended: true,
      won: true,
      dayKey: currentMode === "daily" ? currentDayKey : null
});


        triggerWinFX();
        loadPlayableList(); // update completed badges if playable
        input.value = "";
        return;
      }

      // Wrong
      guesses++;
      const revealIndex = data.revealStage;
      const stage = revealStages[Math.min(revealIndex, revealStages.length - 1)];
      frame.style.clipPath = `inset(${stage.join("% ")}%)`;

      frame.classList.remove("shake");
      void frame.offsetWidth;
      frame.classList.add("shake");

      const ended = (revealIndex === revealStages.length - 1);

      if (ended) {
        status.textContent = `Game over! The answer was: ${correctAnswer}`;
        input.disabled = true;
        submitBtn.disabled = true;
        skipBtn.disabled = true;

        triggerLoseFX();
      } else {
        status.textContent = `Wrong guess (${guesses}/${maxGuesses})`;
      }

      setGameState(currentMode, stateKey, {
  guesses,
  revealIndex,
  ended,
  won: false,
  dayKey: currentMode === "daily" ? currentDayKey : null
});


      loadPlayableList();
      input.value = "";
    })
    .catch(err => {
      console.error("Guess failed:", err);
      status.textContent = "Server error. Check console.";
    });
};

/***********************
 * Skip handling
 ***********************/
skipBtn.onclick = () => {
  if (skipBtn.disabled || input.disabled) return;
  if (guesses >= maxGuesses) return;

  guesses++;

  const stageIndex = Math.min(guesses, revealStages.length - 1);
  const stage = revealStages[stageIndex];
  frame.style.clipPath = `inset(${stage.join("% ")}%)`;

  frame.classList.remove("shake");
  void frame.offsetWidth;
  frame.classList.add("shake");

  const ended = (guesses >= maxGuesses) || (stageIndex === revealStages.length - 1);

  if (ended) {
    status.textContent = `Game over! The answer was: ${correctAnswer}`;
    input.disabled = true;
    submitBtn.disabled = true;
    skipBtn.disabled = true;
    triggerLoseFX();
  } else {
    status.textContent = `Skipped (${guesses}/${maxGuesses})`;
  }

  const stateKey = (currentMode === "daily") ? currentFrameId : currentGameId;

  setGameState(currentMode, stateKey, {
    guesses,
    revealIndex: stageIndex,   // ✅ THIS is what you meant
    ended,
    won: false
  });

  loadPlayableList();
};


// ANIME OPENING STUFF

openOpeningBtn.onclick = () => {
  menu.style.display = "none";
  openingView.style.display = "block";
  openingHub.style.display = "flex";
  openingGameCard.style.display = "none";
    hideOpeningReveal();
  loadOpeningPlayableList();
};

openingBackToMenuBtn.onclick = () => {
  openingView.style.display = "none";
  menu.style.display = "block";
  openingHub.style.display = "flex";
  openingGameCard.style.display = "none";
    hideOpeningReveal();

  stopOpeningAudio();
  refreshMenuStats();
};

openingDailyBtn.onclick = () => startOpeningGame("daily");

openingBackBtn.onclick = () => {
  openingGameCard.style.display = "none";
  openingHub.style.display = "flex";
    hideOpeningReveal();

  stopOpeningAudio();

  openingResult.textContent = "";
  openingStatus.textContent = "";
  openingInput.value = "";
  openingInput.disabled = false;
  openingSubmitBtn.disabled = false;
  openingSkipBtn.disabled = false;

  loadOpeningPlayableList();
};

function stopOpeningAudio() {
  if (!openingAudio) return;
  openingAudio.pause();
  openingAudio.currentTime = 0;
}

function playOpeningSnippet(stageIndex) {
  const stage = openingStages[Math.min(stageIndex, openingStages.length - 1)];
  if (!stage) return;

  // Seek to start and play; stop at end
  openingAudio.currentTime = stage.start;

  const endTime = stage.end;
  const onTimeUpdate = () => {
    if (openingAudio.currentTime >= endTime) {
      openingAudio.pause();
      openingAudio.removeEventListener("timeupdate", onTimeUpdate);
    }
  };

  openingAudio.addEventListener("timeupdate", onTimeUpdate);
  openingAudio.play().catch(err => {
    console.error("Audio play blocked:", err);
    openingStatus.textContent = "Tap Play again (browser blocked playback).";
  });
}

openingPlayBtn.onclick = () => {
  // play current unlocked stage
  const stateKey = (openingMode === "daily") ? openingClipId : openingGameId;
  const saved = getGameState("opening_" + openingMode, stateKey);
  const revealIndex = saved ? (saved.revealIndex ?? 0) : 0;
  playOpeningSnippet(revealIndex);
};

openingReplayBtn.onclick = () => openingPlayBtn.onclick();



function loadOpeningPlayableList() {
  fetch(`${serverURL}/api/opening/playable`)
    .then(res => res.json())
    .then(games => {
      openingPlayableList.innerHTML = "";

      games.forEach(g => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "playable-card";
        card.onclick = () => startOpeningGame(g.id);

        // You can keep using a blurred thumb, or use a generic icon image.
        const img = document.createElement("img");
        img.src = g.imageUrl;           // or a generic "music note" image
        img.className = "playable-thumb";
        img.alt = "Mystery opening";

        const badge = document.createElement("div");
        badge.className = "playable-badge";
        badge.textContent = "?";

       const completed = isOpeningPlayableCompleted(g.id);
if (completed) {
  card.classList.add("completed");
  badge.textContent = "";
}


        card.appendChild(img);
        card.appendChild(badge);
        openingPlayableList.appendChild(card);
      });
    })
    .catch(err => console.error("Failed to load opening list:", err));
}

function isDayKey(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
}

// FRAME: find if a daily is completed, supporting both legacy numeric id and dayKey id.
function isFrameDailyCompleted(dailyIdOrDayKey) {
  // try direct
  const a = getGameState("daily", dailyIdOrDayKey);
  if (a && a.ended) return true;

  // if we were given a numeric id, also try dayKey variant if you stored it that way
  // (you can only do this if your backend returns dayKey somewhere; otherwise skip)
  // So we just fall back to checking any daily:* that ended for that id isn't possible safely.
  return false;
}

// OPENING daily completed check
function isOpeningDailyCompleted(dailyIdOrDayKey) {
  const mode = "opening_daily";
  const a = getGameState(mode, dailyIdOrDayKey);
  return !!(a && a.ended);
}

// PLAYABLE checks are simple:
function isFramePlayableCompleted(id) {
  const st = getGameState("playable", id);
  return !!(st && st.ended);
}

function isOpeningPlayableCompleted(id) {
  const st = getGameState("opening_playable", id);
  return !!(st && st.ended);
}


function startOpeningGame(id) {
  openingHub.style.display = "none";
  openingGameCard.style.display = "block";
  hideOpeningReveal();
  stopOpeningAudio();

  if (id === "daily") {
    openingMode = "daily";
    openingGameId = null;
  } else {
    openingMode = "playable";
    openingGameId = id;
  }

  // Reset UI
  openingResult.textContent = "";
  openingStatus.textContent = "";
  openingInput.value = "";
  openingInput.disabled = false;
  openingSubmitBtn.disabled = false;
  openingSkipBtn.disabled = false;

  const url =
    id === "daily"
      ? `${serverURL}/api/opening/daily`
      : `${serverURL}/api/opening/playable/${id}`;

  fetch(url)
    .then(res => res.json())
    .then(data => {
      openingClipId = data.clipId;
      openingDayKey = data.dayKey || null;

      openingAnswer = data.answer;
      openingStages = data.stages;  // [{start,end},...]
      openingMaxGuesses = openingStages.length - 1;
      openingImageUrl = data.imageUrl;
openingDayKey = data.dayKey; // ✅ store it

      // Load audio
      openingAudio.src = data.audioUrl;
      openingAudio.load();

      const stateKey = (openingMode === "daily") ? openingClipId : openingGameId;
      const saved = getGameState("opening_" + openingMode, stateKey);

      const revealIndex = saved ? (saved.revealIndex ?? 0) : 0;
      openingGuesses = saved ? (saved.guesses ?? 0) : 0;

      if (saved && saved.ended) {
        openingInput.disabled = true;
        openingSubmitBtn.disabled = true;
        openingSkipBtn.disabled = true;
        showOpeningReveal();


        if (saved.won) {
          openingResult.textContent = `Correct! ${openingAnswer}`;
        } else {
          openingResult.textContent = `Game over! The answer was: ${openingAnswer}`;
        }
      } else {
        const stage = openingStages[Math.min(revealIndex, openingStages.length - 1)];
        openingStatus.textContent = `Current Stage: ${stage.end - stage.start}s snippet | Guesses: ${openingGuesses}/${openingMaxGuesses}`;
      }
    })
    .catch(err => {
      console.error("Failed to start opening game:", err);
      openingResult.textContent = "Error loading opening game.";
    });
}

// GUESS/SKIP HANDLING

openingSubmitBtn.onclick = () => {
  if (openingInput.disabled || openingSubmitBtn.disabled) return;

  const guess = openingInput.value.trim();
  if (!guess) return;
  if (openingGuesses >= openingMaxGuesses) return;

  fetch(`${serverURL}/api/opening/guess`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
  guess,
  guesses: openingGuesses,
  mode: openingMode,          // "daily" or "playable"
  gameId: openingGameId       // null for daily, id for playable
})
  })
    .then(res => res.json())
    .then(data => {
      const stateKey = (openingMode === "daily") ? openingClipId : openingGameId;

      if (data.correct) {
        openingResult.textContent = `Correct! ${openingAnswer}`;
        openingInput.disabled = true;
        openingSubmitBtn.disabled = true;
        openingSkipBtn.disabled = true;

        setGameState("opening_" + openingMode, stateKey, {
          guesses: openingGuesses,
          revealIndex: openingStages.length - 1,
          ended: true,
          won: true,
          dayKey: openingMode === "daily" ? openingDayKey : null

        });

        if (fxWin) { fxWin.classList.remove("active"); void fxWin.offsetWidth; fxWin.classList.add("active"); }

        loadOpeningPlayableList();
        openingInput.value = "";
        showOpeningReveal();

        return;
      }

      openingGuesses++;
      const revealIndex = data.revealStage; // server decides next stage
      const stage = openingStages[Math.min(revealIndex, openingStages.length - 1)];

      const ended = (revealIndex === openingStages.length - 1);
      if (ended) {
        openingResult.textContent = `Game over! The answer was: ${openingAnswer}`;
        openingInput.disabled = true;
        openingSubmitBtn.disabled = true;
        openingSkipBtn.disabled = true;
        showOpeningReveal();

        if (fxLose) { fxLose.classList.remove("active"); void fxLose.offsetWidth; fxLose.classList.add("active"); }

      } else {
        openingStatus.textContent = `Current Stage: ${stage.end - stage.start}s snippet | Wrong (${openingGuesses}/${openingMaxGuesses})`;
      }

      setGameState("opening_" + openingMode, stateKey, {
        guesses: openingGuesses,
        revealIndex,
        ended,
        won: false,
        dayKey: openingMode === "daily" ? openingDayKey : null

      });

      loadOpeningPlayableList();
      openingInput.value = "";
    })
    .catch(err => {
      console.error("Opening guess failed:", err);
      openingResult.textContent = "Server error.";
    });
};

openingSkipBtn.onclick = () => {
  if (openingSkipBtn.disabled || openingInput.disabled) return;
  if (openingGuesses >= openingMaxGuesses) return;

  openingGuesses++;
  const revealIndex = Math.min(openingGuesses, openingStages.length - 1);
  const stage = openingStages[revealIndex];

  const ended = (revealIndex === openingStages.length - 1);
  if (ended) {
    openingResult.textContent = `Game over! The answer was: ${openingAnswer}`;
    openingInput.disabled = true;
    openingSubmitBtn.disabled = true;
    openingSkipBtn.disabled = true;
    showOpeningReveal();

    if (fxLose) { fxLose.classList.remove("active"); void fxLose.offsetWidth; fxLose.classList.add("active"); }

  } else {
    openingStatus.textContent = `Current Stage: ${stage.end - stage.start}s snippet | Skipped (${openingGuesses}/${openingMaxGuesses})`;
  }

  const stateKey = (openingMode === "daily") ? openingClipId : openingGameId;

  setGameState("opening_" + openingMode, stateKey, {
    guesses: openingGuesses,
    revealIndex,
    ended,
    won: false,
    dayKey: openingMode === "daily" ? openingDayKey : null

  });

  loadOpeningPlayableList();
};

openingInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    openingSubmitBtn.click();
  }
});

// ===== MENU STATS BOOT =====
document.addEventListener("DOMContentLoaded", () => {
  try {
    refreshMenuStats();
  } catch (e) {
    console.error("Stats failed to render:", e);
  }
});

/***********************
 * Initial view
 ***********************/
// Start at main menu
menu.style.display = "block";
animeFrame.style.display = "none";

const DAILY_TZ = "America/Chicago"; // MUST match backend

function getTzOffsetMinutes(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);

  const tz = parts.find(p => p.type === "timeZoneName")?.value || "GMT+0";
  // tz like "GMT-5" or "GMT-05:00"
  const m = tz.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  const hh = parseInt(m[2], 10);
  const mm = parseInt(m[3] || "0", 10);
  return sign * (hh * 60 + mm);
}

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
  return { y: Number(y), m: Number(m), d: Number(d) };
}

function instantOfMidnightInTZ(y, m, d, timeZone) {
  // initial guess: midnight UTC of that date
  let guess = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  // compute offset at that instant
  const offsetMin = getTzOffsetMinutes(guess, timeZone);
  // actual instant of midnight in TZ = UTC midnight - offset
  return new Date(guess.getTime() - offsetMin * 60000);
}

function nextResetInstant(timeZone) {
  const now = new Date();
  const { y, m, d } = ymdInTimeZone(now, timeZone);

  const todayMidnight = instantOfMidnightInTZ(y, m, d, timeZone);
  const tomorrow = new Date(todayMidnight.getTime() + 24 * 60 * 60 * 1000);
  const tParts = ymdInTimeZone(tomorrow, timeZone);

  return instantOfMidnightInTZ(tParts.y, tParts.m, tParts.d, timeZone);
}

function formatCountdown(ms) {
  ms = Math.max(0, ms);
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h}h ${String(m).padStart(2,"0")}m ${String(s).padStart(2,"0")}s`;
}

function startDailyCountdown(elId, label) {
  const el = document.getElementById(elId);
  if (!el) return;

  function tick() {
    const reset = nextResetInstant(DAILY_TZ);
    const msLeft = reset.getTime() - Date.now();
    el.textContent = `${label}: ${formatCountdown(msLeft)}`;
  }

  tick();
  setInterval(tick, 1000);
}

// call these once on page load
startDailyCountdown("daily-countdown", "Next frame in");
startDailyCountdown("opening-countdown", "Next opening in");

/***********************
 * Main Menu Stats + Countdown (no hub required)
 ***********************/

function readAllStateSafe() {
  try {
    return JSON.parse(localStorage.getItem("anime_dle_state_v1")) || {};
  } catch {
    return {};
  }
}

function parseDayKeyFromStateId(stateId) {
  // expects keys like "daily:2025-12-27" or "opening_daily:2025-12-27"
  const parts = String(stateId).split(":");
  const id = parts[1] || "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(id)) return id;
  return null;
}

function dayKeyToUTCDate(dayKey) {
  const [y,m,d] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function computeStreaksFromSortedDayKeys(sortedUniqueDayKeys) {
  // sortedUniqueDayKeys: ["YYYY-MM-DD", ...] already sorted ascending, unique
  if (!sortedUniqueDayKeys || sortedUniqueDayKeys.length === 0) {
    return { streak: 0, bestStreak: 0 };
  }

  let bestStreak = 1;
  let run = 1;

  // Best streak over all time
  for (let i = 1; i < sortedUniqueDayKeys.length; i++) {
    const prev = dayKeyToUTCDate(sortedUniqueDayKeys[i - 1]);
    const cur = dayKeyToUTCDate(sortedUniqueDayKeys[i]);
    const diffDays = Math.round((cur - prev) / 86400000);

    if (diffDays === 1) {
      run++;
      bestStreak = Math.max(bestStreak, run);
    } else {
      run = 1;
    }
  }

  // Current streak (count back from most recent)
  let streak = 1;
  for (let i = sortedUniqueDayKeys.length - 1; i > 0; i--) {
    const cur = dayKeyToUTCDate(sortedUniqueDayKeys[i]);
    const prev = dayKeyToUTCDate(sortedUniqueDayKeys[i - 1]);
    const diffDays = Math.round((cur - prev) / 86400000);

    if (diffDays === 1) streak++;
    else break;
  }

  return { streak, bestStreak };
}

function computeStats(modeKind) {
  // modeKind: "frame" or "opening"
  const all = readAllStateSafe();

  const completedSet = new Set();
  const winSet = new Set();
  const dailyWinDays = new Set();

  // Detect if user has any "new" daily keys (YYYY-MM-DD).
  // If yes, we ignore legacy numeric daily keys to avoid double-counting.
  let hasFrameDayKeys = false;
  let hasOpeningDayKeys = false;

  for (const key of Object.keys(all)) {
    if (modeKind === "frame" && key.startsWith("daily:") && /^\d{4}-\d{2}-\d{2}$/.test(key.split(":")[1] || "")) {
      hasFrameDayKeys = true;
    }
    if (modeKind === "opening" && key.startsWith("opening_daily:") && /^\d{4}-\d{2}-\d{2}$/.test(key.split(":")[1] || "")) {
      hasOpeningDayKeys = true;
    }
  }

  for (const [key, st] of Object.entries(all)) {
    if (!st || typeof st !== "object") continue;

    const isOpening = key.startsWith("opening_");
    if (modeKind === "opening" && !isOpening) continue;
    if (modeKind === "frame" && isOpening) continue;

    // Only count ended games
    if (!st.ended) continue;

    // Normalize the key we count, so duplicates collapse into one.
    let countKey = null;

    if (modeKind === "frame") {
      // expected:
      // daily:YYYY-MM-DD  (new)
      // daily:123         (legacy)
      // playable:101
      if (key.startsWith("daily:")) {
        const idPart = key.split(":")[1] || "";
        const isDayKey = /^\d{4}-\d{2}-\d{2}$/.test(idPart);

        if (hasFrameDayKeys && !isDayKey) {
          // ignore legacy numeric daily keys if we have any dayKeys
          continue;
        }
        countKey = isDayKey ? `daily:${idPart}` : `daily_legacy:${idPart}`;
      } else if (key.startsWith("playable:")) {
        const idPart = key.split(":")[1] || "";
        countKey = `playable:${idPart}`;
      } else {
        // unknown key format, ignore
        continue;
      }
    } else {
      // OPENING mode
      // expected:
      // opening_daily:YYYY-MM-DD  (new)
      // opening_daily:12          (legacy)
      // opening_playable:201
      if (key.startsWith("opening_daily:")) {
        const idPart = key.split(":")[1] || "";
        const isDayKey = /^\d{4}-\d{2}-\d{2}$/.test(idPart);

        if (hasOpeningDayKeys && !isDayKey) {
          continue;
        }
        countKey = isDayKey ? `opening_daily:${idPart}` : `opening_daily_legacy:${idPart}`;
      } else if (key.startsWith("opening_playable:")) {
        const idPart = key.split(":")[1] || "";
        countKey = `opening_playable:${idPart}`;
      } else {
        continue;
      }
    }

    // Count completed/wins uniquely
    completedSet.add(countKey);

    if (st.won) {
      winSet.add(countKey);

      // streak: only dayKey dailies qualify
      if (modeKind === "frame" && countKey.startsWith("daily:")) {
        dailyWinDays.add(countKey.split(":")[1]);
      }
      if (modeKind === "opening" && countKey.startsWith("opening_daily:")) {
        dailyWinDays.add(countKey.split(":")[1]);
      }
    }
  }

  // streak (only works with YYYY-MM-DD entries)
  let streak = 0;
  if (dailyWinDays.size > 0) {
    const sorted = Array.from(dailyWinDays).sort();
    let i = sorted.length - 1;
    let cur = dayKeyToUTCDate(sorted[i]);
    streak = 1;

    while (i > 0) {
      const prev = dayKeyToUTCDate(sorted[i - 1]);
      const diffDays = Math.round((cur - prev) / 86400000);
      if (diffDays === 1) {
        streak++;
        cur = prev;
        i--;
      } else break;
    }
  }

  return {
    streak,
    wins: winSet.size,
    completed: completedSet.size
  };
}




function renderStatsBlock(elId, title, stats) {
  const el = document.getElementById(elId);
  if (!el) return;

  el.innerHTML = `
    <div class="panel" style="padding:14px; border-radius:18px;">
      <div style="font-weight:900; margin-bottom:10px; opacity:.95;">${title}</div>

      <div class="stats-grid">
        <div class="stat-pill">
          <div class="stat-icon">🔥</div>
          <div class="stat-meta">
            <div class="stat-value">${stats.streak}</div>
            <div class="stat-label">Daily streak</div>
          </div>
        </div>

        <div class="stat-pill">
          <div class="stat-icon">🏆</div>
          <div class="stat-meta">
            <div class="stat-value">${stats.wins}</div>
            <div class="stat-label">Wins</div>
          </div>
        </div>

        <div class="stat-pill">
          <div class="stat-icon">✅</div>
          <div class="stat-meta">
            <div class="stat-value">${stats.completed}</div>
            <div class="stat-label">Completed</div>
          </div>
        </div>
      </div>
    </div>
  `;
}


function refreshMenuStats() {
  renderStatsBlock("stats-panel", "Anime by Frame", computeStats("frame"));
  renderStatsBlock("opening-stats-panel", "Anime by Opening", computeStats("opening"));
}


document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && ["s", "u"].includes(e.key.toLowerCase())) {
    e.preventDefault();
  }
});

document.addEventListener("DOMContentLoaded", () => {
  refreshMenuStats();
});

