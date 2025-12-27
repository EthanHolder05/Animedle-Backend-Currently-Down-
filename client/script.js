/***********************
 * Config / Globals
 ***********************/
let guesses = 0;
let revealStages = [];
let correctAnswer = "";
let maxGuesses = 4;

let currentMode = "daily";      // "daily" | "playable"
let currentGameId = null;       // playable id
let currentFrameId = null;      // frameId returned from server (daily + playable)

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
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
});

function hardResetFrameVisuals() {
  // Hide instantly (beats timing issues)
  frame.classList.remove("ready");
  frame.style.opacity = "0";

  // Force a cropped state immediately so "won" state can't leak
  frame.style.clipPath = "inset(30% 30% 30% 30%)";

  // Remove old source so previous fully-revealed image can't render
  frame.onload = null;
  frame.removeAttribute("src");
}

function loadFrameImage(url, clipStage) {
  // Apply crop BEFORE the image can display
  frame.style.clipPath = `inset(${clipStage.join("% ")}%)`;

  // Hide while loading
  frame.classList.add("loading");

  // Clear old listeners
  frame.onload = null;
  frame.onerror = null;

  // Add new listeners (guaranteed to run once)
  frame.addEventListener("load", () => {
    frame.classList.remove("loading");
  }, { once: true });

  frame.addEventListener("error", () => {
    frame.classList.remove("loading");
    console.error("Image failed to load:", url);
    status.textContent = "Image failed to load (bad URL or blocked host).";
  }, { once: true });

  // Set src LAST
  frame.src = url;
}

/***********************
 * Persistent Game State
 ***********************/
const STATE_KEY = "anime_dle_state_v1";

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
  hardResetFrameVisuals();
frame.style.opacity = ""; // optional cleanup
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
hardResetFrameVisuals();
frame.style.opacity = ""; // optional cleanup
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
        const saved = getGameState("playable", g.id);
        if (saved && saved.ended) {
          card.classList.add("completed");
          badge.textContent = ""; // ✅ remove the ?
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
  hardResetFrameVisuals();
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

  // Hide image immediately and clear previous src to prevent “old image” flash
  frame.classList.remove("ready");
  frame.onload = null;
  frame.classList.remove("ready");
  frame.removeAttribute("src");

  fetch(url)
    .then(res => res.json())
    .then(data => {
      currentFrameId = data.frameId;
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
          won: true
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
        won: false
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

  const ended = (stageIndex === revealStages.length - 1);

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
    revealIndex: stageIndex,
    ended,
    won: false
  });

  loadPlayableList();
};

/***********************
 * Initial view
 ***********************/
// Start at main menu
menu.style.display = "block";
animeFrame.style.display = "none";

// If you want Anime Frame open by default, uncomment:
// openAnimeBtn.click();
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && ["s", "u"].includes(e.key.toLowerCase())) {
    e.preventDefault();
  }
});
