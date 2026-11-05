# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

N3DAXA RPG Online: a multiplayer 2D RPG (Node.js + `ws` + HTML Canvas). There is no database, no build step, no bundler, and no tests or linter. All state lives in memory and is lost on restart. Code comments, UI text and server messages are in Spanish; keep new user-facing text in Spanish.

## Commands

```bash
npm install
npm start          # node server.js, http://localhost:3000 (PORT env var overrides)
```

`npm run dev` is the same as `start` and does not auto-reload, so restart the server after changing `server.js`, `maps/` or `enemy-types/`. Maps and enemy types are read **only at startup**. Client files in `public/` only need a browser refresh.

Deployment is on Render (`render.yaml`): build `npm install`, start `npm start`, health check `GET /health`. Custom domain: game.n3daxa.es.

## Architecture

### Server (`server.js`, single file)
- **One HTTP server plus a WebSocket server on the same port.** HTTP routes: `/maps` returns a JSON list of map options for the lobby, `/health` returns player and world counts, `/maps/*` serves static files from `maps/` (tilesets, previews, the map editor), and everything else is served from `public/`.
- **Worlds**: `worlds` is a Map keyed by a 6-character password. A client either `create`s a world (the server generates the password and returns it in `welcome`) or `join`s one by password. Each world holds a separate copy of every map (`createMapStates`), but a map's enemies and NPCs are only created the first time a player enters it (`ensureMapEntities`). A world is deleted when its last player leaves.
- **Authoritative 20 Hz loop** (`gameLoop`): clients only send intents (`input` {dx, dy, sprint}, `shoot`, `interact_npc`, `npc_talk`/`npc_follow`, `level_choice`, `chat`). The server simulates movement and collision (`tryMove`, `isBlocked`, circle-vs-rect checks against `walls`), enemy AI, NPCs, projectiles, respawns and map transitions. Only maps that have players in them are simulated. Each one gets a per-map `players` snapshot via `broadcastMapState`, built with the `public*` serializers. When you add a field the client needs, add it to the matching `publicPlayer`/`publicEnemy`/`publicNpc`/`publicProjectile`/`publicMap` function.
- **Enemy AI** is a strategy table, `enemyBehaviors`, keyed by `ai` (`patrol-chase`, `patrol-only`, `stationary`, `boss-summoner`). Valid `ai` and `shape` values are whitelisted in `ENEMY_AI_TYPES` and `ENEMY_SHAPES`, so a new behavior or shape must be added both there and on the client renderer.
- Gameplay tuning constants are at the top of the file: `PLAYER`, `SPRINT`, `NPC_DEFAULTS`, `PROJECTILE`, `PROGRESSION`, `ENEMY_TYPE_DEFAULTS`.

### Content loading
- `enemy-types/*.json`: one enemy type per file (stats, `ai`, `shape`, `color`). Missing fields fall back to `ENEMY_TYPE_DEFAULTS`. Maps refer to these types by `id`, and `validateMapEnemyTypes` checks the references at startup.
- `maps/` (top level only, not recursive): **every** `.js` and `.json` file is loaded as a map. A duplicate id or a missing required field throws and stops the server. This includes leftover files such as `ejemplomapa1_old.js`. Two formats go through `normalizeMapDefinition`:
  1. **Simple JSON** (e.g. `pradera.json`): pixel coordinates, with `walls`, `spawn`, `exits`, `enemies` and `npcs` arrays.
  2. **Editor export** (`.js` files that set `window.gameMapData = {...}`): tile-based, with `layers` keyed by `"x,y"`, `tilesets`, `collisions`/`rawCollisions` and `entities` keyed by `"x,y"`. The server runs these files in a `vm` sandbox, and `normalizeExternalMap` turns entities into spawn points, exits (`teleport` with `targetMap`/`targetEntry`), enemies (`enemy`/`mob`/`boss`) and NPCs. Relative tileset paths resolve to `/maps/<name>`.
- `maps/map_editor/` is a standalone browser tile editor (served at `/maps/map_editor/index.html`) that exports the `window.gameMapData` `.js` format. Save exported maps directly in `maps/`.

### Client (`public/game.js`, single file, no framework)
- Connects through a lobby (`loadMapOptions` fetches `/maps`), then opens a WebSocket to the same host. `handleServerMessage` dispatches on `message.type` (`welcome`, `scene`, `players`, `npc_details`, `level_up`, `reward_applied`, `progress_reset`, `chat`, `error`).
- Predicts the local player's movement and smooths remote entities toward the server state (`REMOTE_SMOOTHING`). Sends input at most every `INPUT_INTERVAL` (50 ms).
- Renders tile layers and animations from the map definition the server sends. The player sprite is a 3×4 sheet of 16×17 frames, tinted with the player's chosen appearance colors. Touch controls (joystick, fire and sprint buttons) turn on automatically on mobile.
- The message protocol is defined only by the two files together. When you change a message shape, update both the `server.js` handler and the `public/game.js` handler.
