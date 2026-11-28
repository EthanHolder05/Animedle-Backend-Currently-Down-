Animedle

Animedle is a browser-based anime guessing game inspired by Wordle. Players identify anime series using visual and audio clues across multiple game modes.

Live Website: https://animehubdle.com

Features

Anime by Frame: Identify an anime series using screenshots from the show.

Anime Opening: Identify an anime using its opening sequence.

Daily rotating challenges.

Additional playable games.

Interactive guessing system.

Persistent game state using browser local storage.

Technologies

HTML5

CSS3

JavaScript

Node.js

Express.js

REST APIs

Local Storage

Architecture

Animedle uses a client-server architecture.

Frontend

Renders the user interface and game modes.

Handles user input and guessing mechanics.

Displays anime images and opening sequences.

Manages client-side game state.

Backend

Built with Node.js and Express.

Provides API endpoints for retrieving game data.

Handles daily game selection and playable game requests.

Processes guess submissions.

API Endpoints

Method

Endpoint

Description

GET

/api/game/daily

Retrieves the daily game.

GET

/api/game/playable

Retrieves available playable games.

GET

/api/game/playable/:id

Retrieves a specific playable game.

POST

/api/guess

Processes a submitted guess.

Installation

Prerequisites

Node.js

npm

Setup

Clone the repository:

git clone https://github.com/YOUR-USERNAME/animedle.git
cd animedle

Install dependencies:

npm install

Start the backend server using the configured npm start script.

The backend defaults to port 3000, unless overridden by the PORT environment variable.

Configure the frontend API connection to point to the local backend.

Deployment

Frontend: Vercel

Backend: Render

Development

Animedle was developed as a full-stack web application, involving frontend development, backend API implementation, game logic, state management, and deployment.
