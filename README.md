# Animedle

**Animedle** is a web-based anime guessing game inspired by Wordle, where players identify anime series through visual and audio clues. The application features multiple game modes, daily challenges, and an interactive guessing experience.

**Live Application:** [https://animehubdle.com](https://animehubdle.com)

## Overview

Animedle combines anime trivia with the mechanics of daily guessing games. Players can test their knowledge across different game modes, each offering a unique approach to identifying anime series.

## Features

### Game Modes

- **Anime by Frame:** Identify an anime series using screenshots from individual episodes. Images are progressively revealed to provide visual clues.
- **Anime Opening:** Identify an anime series using its opening sequence.

### Gameplay

- Daily challenges with date-based game rotation.
- Additional playable games beyond the daily challenge.
- Interactive guess submission and validation.
- Dynamic image rendering and cropping.
- Persistent game state through browser local storage.

## Technology Stack

| Technology | Implementation |
|---|---|
| HTML5 | Application structure |
| CSS3 | Styling and responsive interface |
| JavaScript | Frontend functionality and game logic |
| Node.js | Backend runtime |
| Express.js | REST API development |
| Local Storage | Client-side state persistence |
| Vercel | Frontend deployment |
| Render | Backend deployment |

## Application Architecture

Animedle follows a client-server architecture, separating the frontend interface from backend game functionality.

**Frontend**
- Renders the application interface and game modes.
- Manages user interactions and guess submissions.
- Displays visual and audio-based anime clues.
- Maintains player progress and game state.

**Backend**
- Provides REST API endpoints through Express.js.
- Manages daily game selection and playable game retrieval.
- Processes incoming guess requests.
- Supports date-based rotation of daily challenges.

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/game/daily` | Retrieves the current daily challenge. |
| GET | `/api/game/playable` | Retrieves available playable games. |
| GET | `/api/game/playable/:id` | Retrieves a specific playable game by ID. |
| POST | `/api/guess` | Processes a submitted guess. |

## Local Development

### Requirements

- Node.js
- npm

### Installation

Clone the repository:

```bash
git clone https://github.com/YOUR-USERNAME/animedle.git
cd animedle
```

Install project dependencies:

```bash
npm install
```

Start the backend server using the start script configured in `package.json`.

The backend uses port `3000` by default and supports configuration through the `PORT` environment variable.

Configure the frontend to communicate with your local backend instance.

## Deployment

The application is deployed using separate hosting services for the frontend and backend.

- **Frontend:** Vercel
- **Backend:** Render

This separation allows the frontend application and backend API to be deployed and maintained independently.

## Project Highlights

Animedle demonstrates practical experience in:

- Full-stack web application development.
- REST API design and implementation.
- Client-server communication.
- Interactive frontend development.
- Dynamic content rendering and image manipulation.
- Client-side state management.
- Date-based content selection.
- Application deployment and hosting.
