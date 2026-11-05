# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

N3DAXA RPG Online: a multiplayer 2D RPG (Node.js + `ws` + HTML Canvas). There is no database, no build step, no bundler, and no tests or linter. All state lives in memory and is lost on restart. Code comments, UI text and server messages are in Spanish; keep new user-facing text in Spanish.

## Commands

```bash
npm install
npm start          # node server.js, http://localhost:3000 (PORT env var overrides)
```

`npm run dev` is the same as `start` and does not auto-reload, so restart the server after changing `server.js`, `maps/` or `enemy-types/`. Maps and enemy types are read **only at startup**. Client files in `public/` only need a browser refresh. Add `?debug` to the game URL to draw player collision circles.

At startup the server prints `[MAPAS]` warnings for broken teleports (missing target map or entry), maps with no exits, and maps that no other map links to. Check them after editing maps.

Deployment is on Render (`render.yaml`): build `npm install`, start `npm start`, health check `GET /health`. Custom domain: game.n3daxa.es.

## Architecture

### Server (`server.js`, single file)
- **One HTTP server plus a WebSocket server on the same port.** HTTP routes:
  - `/maps`: the lobby's list of map options.
  - `/health`: player and world counts.
  - `/mapdata/<id>.json?v=<hash>`: a map's tile layers (see below).
  - `/maps/*`: files from `maps/`.
  - Everything else is served from `public/`.

  Static files get an ETag (so unchanged files come back as 304) and are gzipped if they are text. The WebSocket uses `maxPayload` (4 KB), `perMessageDeflate` and a per-socket message rate limit (`NETWORK`).
- **Worlds**: `worlds` is a Map keyed by a 6-character password. Each world has its own copy of every map (`createMapStates`). A map's enemies and NPCs are created only when a player first enters it (`ensureMapEntities`). The world is deleted when its last player leaves.
- **Authoritative 20 Hz loop** (`gameLoop`): enemy AI, NPCs, projectiles, respawns and transitions run only on maps that have players. Each tick, `broadcastMapState` sends a `state` message: one JSON string shared by everyone on the map, plus each player's own `you` object. Snapshots use short keys (`i`, `x`, `y`, `h`, ...). Static enemy data is sent once in `welcome` as `enemyTypes`. To send a new field, add it to the matching `public*` serializer *and* to the client's `update*FromServer`.
- **Enemy AI** is a strategy table, `enemyBehaviors`, keyed by `ai`. Valid `ai` and `shape` values are whitelisted in `ENEMY_AI_TYPES` and `ENEMY_SHAPES`, so a new one must be added there and in the client's `drawEnemy`.
- Tuning constants are at the top of the file: `PLAYER`, `SPRINT`, `MOVEMENT`, `NETWORK`, `NPC_DEFAULTS`, `PROJECTILE`, `PROGRESSION`, `WEAPONS`, `ENEMY_TYPE_DEFAULTS`.

### Player movement (deterministic prediction, read before touching movement)
- The client sends **fixed 1/60 s steps**, not positions: `{type:"input", s: seq, e: epoch, c: [[dx, dy, sprint, steps], ...]}`. dx and dy are rounded to 2 decimals before both the client and the server use them.
- The server queues these messages and runs them whole in `processPlayerMovement`. It never processes more movement than real time allows (`moveBudgetMs`, which blocks speed hacks). It replies with `you.ack`, the last sequence number it processed.
- The client keeps unacknowledged inputs. On each `state` message it resets to the server's exact `you.x`, `you.y` and `you.stamina`, then replays its pending inputs (`updateOwnState`). Any leftover error fades out through `errorX`/`errorY`.
- **`tryMove`/`stepPlayer` in `server.js` and `tryMoveLocal`/`stepLocalPlayer` in `game.js` must stay identical**, or the player rubber-bands. Use `Math.sqrt`, not `Math.hypot`, because `hypot` can return different results in different JS engines. The client gets its physics constants from `welcome.physics`.
- `resetPlayerMovement` increments `player.epoch` on teleport, death and respawn. That discards inputs still in flight, and the client snaps to the server position when it sees the new epoch.
- After arriving on a map, the player must step off any exit before an exit can fire again (`exitArmed`). This stops players bouncing back and forth between two teleports.

### Weapons, progression and NPC followers
- **Weapon types** live in the `WEAPONS` table in `server.js`: `orb` (Bolitas), `rune` (Runa) and `burst` (Estallido).
  - Each entry has an `unlockLevel`, a `maxRank`, a `cooldownMs`, a `stats(rank)` function and a `describe(stats)` function that writes the text for the level-up panel.
  - A player has `weapon` (the selected one), `weaponRanks` (`{id: rank}`, where a missing key means locked) and `weaponCooldowns`.
  - `grantXp` unlocks weapons as the player levels up. `fireWeapon` contains the behaviour of each weapon.
  - To add a weapon, add an entry to `WEAPONS` and a branch in `fireWeapon`. The client gets the weapon list in `welcome.weapons` and builds the weapon bar from it.
- **Level-up rewards** are built on the server by `getRewardOptions`: `health`, or `upgrade:<weaponId>` for each unlocked weapon that isn't at max rank.
  - They are sent in `you.rewardOptions` while `pendingLevelUps > 0`. The client draws the buttons from that list, so the server is the only place that decides what can be chosen.
  - Dying resets level, weapons and ranks (`resetPlayerProgression`).
- **Combat entities**, per map state:
  - `projectiles`: each has a `kind` of `orb`, `burst` or `npc`. They move in sub-steps so they don't pass through small enemies, and a `burst` calls `explode` when it hits something or runs out of range.
  - `zones`: placed runes that hit everything in their radius every `pulseMs`, handled by `updateZones`.
  - `effects`: explosions, which are visual only.
  - All damage goes through `damageEnemy`, which handles kills, XP and the `level_up` message.
  - Zones and effects carry server timestamps. The client draws them on the interpolated timeline (`drawZones`/`drawEffects`), so they line up with the projectiles.
- **NPC followers**: one handler covers `interact_npc`, `npc_talk`, `npc_follow` and `npc_stop`. `npc_stop` makes the NPC wait where it is and works from any distance if it is your follower. In the NPC panel, the follow button toggles between "Pedir que me siga" and "Espera aquí".
- Client controls: click to shoot (a rune is placed at the cursor, capped at `range`), keys 1–3 or Q to switch weapon. On mobile, the fire button aims at the nearest enemy and a column of weapon buttons sits above "CORRER".

### Content loading
- `enemy-types/*.json`: one enemy type per file. Missing fields fall back to `ENEMY_TYPE_DEFAULTS`. `validateMapEnemyTypes` checks at startup that every enemy type a map references exists.
- `maps/` (top level only, not recursive): **every** `.js` and `.json` file is loaded as a map, including leftovers like `ejemplomapa1_old.js`, which then appears in the lobby. A duplicate id throws and stops the server. Two formats go through `normalizeMapDefinition`:
  1. **Simple JSON** (e.g. `pradera.json`): pixel coordinates; `walls`, `spawn`, `entries`, `exits` and `enemies` arrays.
  2. **Editor export** (`.js` that sets `window.gameMapData`): tile-based.
     - The server runs these files in a `vm` sandbox. `normalizeExternalMap` turns `entities` into spawn points, entries keyed by entity id, exits, enemies (`enemy`/`mob`/`boss`) and NPCs.
     - Exits come from `teleport` entities, with `targetMap` plus `targetEntityID` (or `targetEntry`) attributes; a trailing `.js` on `targetMap` is stripped.
     - Editor exports are `"window.gameMapData = " + JSON.stringify(data, null, 2) + ";"`. Scripts can load, change and rewrite them byte-identically.
- **Tile layers never travel over the WebSocket.** At startup, `buildAllMapRenderData` turns each map's layers into a compact payload:
  - Each layer is a grid encoded as runs: `runs = [code, count, ...]`, where `code = 1 + tileset*2^20 + sy*1024 + sx`. Animated tiles go in a separate `anim` array.
  - The payload is gzipped and served at a URL that includes a content hash, so browsers can cache it forever.
  - `publicMap` sends only walls, exits and bounds, plus the `render` URL and `prefetch` URLs for the maps you can teleport to. The client decodes this in `buildMapRender`.
- `maps/map_editor/` is a standalone browser tile editor at `/maps/map_editor/index.html`. Save its exports directly into `maps/`.

### Client (`public/game.js`, single file, no framework)
- The lobby fetches `/maps` (`loadMapOptions`), then the client opens a WebSocket. `handleServerMessage` dispatches on `welcome`, `scene` (map change, includes `you`), `state`, `npc_details`, `level_up`, `reward_applied`, `progress_reset`, `chat` and `error`.
- Remote players, enemies, NPCs and projectiles are drawn by **snapshot interpolation**:
  - Each entity keeps a buffer of `{t, x, y}` samples.
  - They are drawn at `serverTime − net.interpDelay`.
  - The delay adapts to measured jitter, between 75 and 450 ms, so poor mobile networks stay smooth.
- The own player is drawn at `localPlayer.renderX/Y`, interpolated between simulation steps. The camera and sprites are snapped to screen pixels (`snapToScreen`) so they don't jitter.
- Tile maps are drawn as 256-px chunks, each cached in its own canvas (`getChunkCanvas`, LRU of `MAX_CACHED_CHUNKS`). Large maps never need one huge canvas.
- The player sprite is a 3×4 sheet of 16×17 frames, tinted with the player's appearance colors. Touch controls turn on automatically on mobile.
