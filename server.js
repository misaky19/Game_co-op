const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");
const zlib = require("zlib");
const WebSocket = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;

const PLAYER = {
    radius: 6,
    speed: 180,
    maxHealth: 100,
    respawnDelayMs: 1800,
    maxNameLength: 16,
    maxChatLength: 160,
    chatCooldownMs: 700
};

const SPRINT = {
    multiplier: 1.55,
    maxStamina: 100,
    drainPerSecond: 28,
    recoverPerSecond: 18,
    minimumToStart: 8
};

const NPC_DEFAULTS = {
    radius: 10,
    speed: 145,
    followDistance: 38,
    followConfidence: 3,
    assistRange: 150,
    attackRange: 34,
    damage: 2,
    attackCooldownMs: 900,
    color: "#76b8d8"
};

const PROJECTILE = {
    radius: 3,
    speed: 430,
    lifetimeMs: 1400
};

const PROGRESSION = {
    baseXpToNext: 30,
    xpGrowth: 18,
    healthPerLevel: 20
};

// Tipos de disparo. Cada uno se desbloquea en un nivel y tiene su propio
// rango de mejora (rank) que el jugador sube al elegir recompensas.
// stats(rank) calcula los valores del disparo para ese rango.
const WEAPONS = {
    orb: {
        name: "Bolitas",
        icon: "●",
        unlockLevel: 1,
        maxRank: 8,
        cooldownMs: 260,
        stats: rank => ({
            damage: 2 + Math.floor((rank - 1) / 2),
            count: Math.min(7, 1 + Math.floor(rank / 2))
        }),
        describe: stats => `${stats.damage} daño · ${stats.count} ${stats.count === 1 ? "bolita" : "bolitas"}`
    },
    rune: {
        name: "Runa",
        icon: "✦",
        unlockLevel: 3,
        maxRank: 6,
        cooldownMs: 1600,
        range: 170,          // distancia máxima a la que se puede colocar
        maxActive: 2,        // runas activas a la vez por jugador
        stats: rank => ({
            damage: 1 + Math.floor(rank / 2),
            radius: 38 + (rank - 1) * 7,
            pulses: 6,
            pulseMs: 500,
            armMs: 350
        }),
        describe: stats => `${stats.damage} daño/pulso · radio ${stats.radius}`
    },
    burst: {
        name: "Estallido",
        icon: "✸",
        unlockLevel: 5,
        maxRank: 6,
        cooldownMs: 850,
        speed: 340,
        lifetimeMs: 900,
        stats: rank => ({
            damage: 3 + (rank - 1),
            radius: 34 + (rank - 1) * 6
        }),
        describe: stats => `${stats.damage} daño en área · radio ${stats.radius}`
    }
};
const WEAPON_IDS = Object.keys(WEAPONS);
const EFFECT_LIFETIME_MS = 900;

// Movimiento por pasos fijos: cliente y servidor ejecutan exactamente la misma
// simulación (stepPlayer) con pasos de MOVE_STEP_MS, lo que permite que el
// cliente prediga su posición y la reconcilie sin tirones.
const MOVEMENT = {
    stepMs: 1000 / 60,
    maxStepsPerMessage: 60,      // como mucho 1 s de movimiento por mensaje
    maxQueuedMessages: 40,
    initialBudgetMs: 200,        // margen para absorber jitter de red
    maxBudgetMs: 1000,           // impide acelerar enviando pasos acumulados
    idleTimeoutMs: 250           // sin inputs: el jugador deja de animarse
};

const NETWORK = {
    maxPayloadBytes: 4 * 1024,
    messagesPerSecond: 80,       // por encima se ignoran los mensajes
    abusiveMessagesPerSecond: 300 // por encima se cierra la conexión
};

// Codificación de tiles en los datos de dibujo (ver buildMapRenderPayload).
const TILE_CODE_TILESET = 1048576;
const TILE_CODE_ROW = 1024;

const WORLD_PASSWORD_LENGTH = 6;
const MAPS_DIRECTORY = path.join(__dirname, "maps");
const ENEMY_TYPES_DIRECTORY = path.join(__dirname, "enemy-types");
const ENEMY_AI_TYPES = new Set(["patrol-chase", "patrol-only", "stationary", "boss-summoner"]);
const ENEMY_SHAPES = new Set(["guardian", "wanderer", "sentinel", "boss"]);

const ENEMY_TYPE_DEFAULTS = {
    health: 6,
    damage: 8,
    radius: 14,
    speed: 60,
    chaseSpeed: 90,
    aggroRadius: 160,
    leashRadius: 240,
    patrolRadius: 100,
    attackCooldownMs: 1000,
    respawnDelayMs: 60000,
    color: "#b23a48",
    shape: "guardian"
};

const APPEARANCE_COLORS = {
    clothing: new Set(["#536dfe", "#e05a6f", "#42b883", "#e0a458", "#b86bce"]),
    skin: new Set(["#e5b58c", "#c9855b", "#8f573f", "#f0c7a4"]),
    hair: new Set(["#3b2d27", "#171717", "#d6a33d", "#a94b3c", "#d9d9d9"])
};

const worlds = new Map();
const mapDefinitions = loadMapDefinitions();
const enemyTypes = loadEnemyTypes();
validateMapEnemyTypes();
validateMapLinks();
const mapRenderData = buildAllMapRenderData();

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml"
};

function createId() {
    return crypto.randomBytes(6).toString("hex");
}

function readJsonFile(filePath) {
    return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function loadMapDefinitions() {
    const definitions = new Map();

    for (const fileName of fs.readdirSync(MAPS_DIRECTORY)) {
        if (!fileName.endsWith(".js") && !fileName.endsWith(".json")) continue;

        const filePath = path.join(MAPS_DIRECTORY, fileName);
        const source = fileName.endsWith(".js")
            ? loadExternalMapFile(filePath)
            : readJsonFile(filePath);
        const definition = normalizeMapDefinition(source, fileName);

        if (!definition.id || !definition.name || !definition.width || !definition.height) {
            throw new Error(`Mapa invalido: ${fileName}`);
        }

        if (definitions.has(definition.id)) {
            throw new Error(`Id de mapa duplicado: ${definition.id}`);
        }

        definitions.set(definition.id, definition);
    }

    if (definitions.size === 0) throw new Error("No hay mapas configurados en la carpeta maps.");
    return definitions;
}

function loadExternalMapFile(filePath) {
    const code = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    const sandbox = { window: {} };
    vm.runInNewContext(code, sandbox, {
        filename: filePath,
        timeout: 1000
    });

    if (!sandbox.window.gameMapData || typeof sandbox.window.gameMapData !== "object") {
        throw new Error(`El mapa ${path.basename(filePath)} no define window.gameMapData.`);
    }

    return sandbox.window.gameMapData;
}

function normalizeMapId(value) {
    return String(value || "")
        .trim()
        .replace(/\.js$/i, "")
        .replace(/[^a-zA-Z0-9_-]/g, "_");
}

function encodeMapAssetPath(assetPath) {
    return String(assetPath || "")
        .split(/[\\/]+/)
        .filter(Boolean)
        .map(encodeURIComponent)
        .join("/");
}

function parseTileKey(key) {
    const [tileX, tileY] = String(key).split(",").map(Number);
    if (!Number.isFinite(tileX) || !Number.isFinite(tileY)) return null;
    return { tileX, tileY };
}

function tileCenter(key, tileSize) {
    const tile = parseTileKey(key);
    if (!tile) return null;
    return {
        x: tile.tileX * tileSize + tileSize / 2,
        y: tile.tileY * tileSize + tileSize / 2
    };
}

function normalizeRect(rect, tileSize) {
    return {
        x: Number(rect.x) || 0,
        y: Number(rect.y) || 0,
        w: Number(rect.w ?? rect.width ?? tileSize) || tileSize,
        h: Number(rect.h ?? rect.height ?? tileSize) || tileSize
    };
}

function resolveEnemyType(entityType, attributes = {}) {
    const requestedType = attributes.enemyType ?? attributes.type;
    if (typeof requestedType === "string") return requestedType;
    if (entityType === "boss") return "jefe_ruinas";
    if (entityType === "mob") return "wanderer";
    if (requestedType === 2) return "sentinel";
    return "guardian";
}

function getExternalMapTileBounds(source) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const layer of source.layers || []) {
        if (!layer || layer.visible === false || !layer.data) continue;

        for (const key of Object.keys(layer.data)) {
            const tile = parseTileKey(key);
            if (!tile) continue;

            minX = Math.min(minX, tile.tileX);
            minY = Math.min(minY, tile.tileY);
            maxX = Math.max(maxX, tile.tileX);
            maxY = Math.max(maxY, tile.tileY);
        }
    }

    if (!Number.isFinite(minX)) {
        return {
            minX: 0,
            minY: 0,
            maxX: Math.max(0, (Number(source.width) || 1) - 1),
            maxY: Math.max(0, (Number(source.height) || 1) - 1)
        };
    }

    return { minX, minY, maxX, maxY };
}

function findExternalMapSpawn(source, bounds, tileSize) {
    const rawCollisions = source.rawCollisions || {};
    const occupiedTiles = new Set();

    for (const layer of source.layers || []) {
        if (!layer || layer.visible === false || !layer.data) continue;
        for (const key of Object.keys(layer.data)) occupiedTiles.add(key);
    }

    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    let bestTile = null;
    let bestDistance = Infinity;

    for (const key of occupiedTiles) {
        if (rawCollisions[key]) continue;

        const tile = parseTileKey(key);
        if (!tile) continue;

        const distance = Math.hypot(tile.tileX - centerX, tile.tileY - centerY);
        if (distance < bestDistance) {
            bestTile = tile;
            bestDistance = distance;
        }
    }

    if (!bestTile) {
        bestTile = {
            tileX: bounds.minX,
            tileY: bounds.minY
        };
    }

    return {
        x: bestTile.tileX * tileSize + tileSize / 2,
        y: bestTile.tileY * tileSize + tileSize / 2
    };
}

function normalizeMapDefinition(source, fileName) {
    if (source.layers || source.tilesets || source.collisions || source.rawCollisions) {
        return normalizeExternalMap(source, fileName);
    }

    const id = normalizeMapId(source.id || fileName);
    const width = Number(source.width) || 1200;
    const height = Number(source.height) || 800;

    return {
        id,
        name: source.name || source.mapName || id,
        tileSize: Number(source.tileSize) || 32,
        gridWidth: source.gridWidth || null,
        gridHeight: source.gridHeight || null,
        width,
        height,
        tilesets: source.tilesets || [],
        layers: source.layers || [],
        animations: source.animations || {},
        walls: (source.walls || source.collisions || []).map(rect => normalizeRect(rect, 32)),
        rawCollisions: source.rawCollisions || {},
        spawn: source.spawn || { x: width / 2, y: height / 2 },
        entries: source.entries || {},
        exits: (source.exits || []).map(exit => ({
            x: Number(exit.x) || 0,
            y: Number(exit.y) || 0,
            w: Number(exit.w ?? exit.width ?? 32) || 32,
            h: Number(exit.h ?? exit.height ?? 32) || 32,
            targetMap: normalizeMapId(exit.targetMap || id),
            targetEntry: exit.targetEntry || "spawn"
        })),
        enemies: source.enemies || [],
        npcs: source.npcs || [],
        visuals: source.visuals || {},
        worldInfo: source.worldInfo || {}
    };
}

function normalizeExternalMap(source, fileName) {
    const tileSize = Number(source.tileSize) || 16;
    const bounds = getExternalMapTileBounds(source);
    const gridWidth = Number(source.width) || bounds.maxX + 1;
    const gridHeight = Number(source.height) || bounds.maxY + 1;
    const playableBounds = {
        x: bounds.minX * tileSize,
        y: bounds.minY * tileSize,
        w: (bounds.maxX - bounds.minX + 1) * tileSize,
        h: (bounds.maxY - bounds.minY + 1) * tileSize
    };
    const id = normalizeMapId(source.id || fileName);
    const entries = {};
    const enemies = [];
    const exits = [];
    const npcs = [];
    let spawn = null;

    for (const [cell, entity] of Object.entries(source.entities || {})) {
        const position = tileCenter(cell, tileSize);
        if (!position || !entity || typeof entity !== "object") continue;

        const attributes = entity.attributes || {};
        if (entity.id) entries[entity.id] = position;

        if (entity.type === "spawn") {
            spawn = position;
            entries.spawn = position;
            continue;
        }

        if (entity.type === "teleport") {
            exits.push({
                x: position.x - tileSize / 2,
                y: position.y - tileSize / 2,
                w: tileSize,
                h: tileSize,
                targetMap: normalizeMapId(attributes.targetMap || id),
                targetEntry: attributes.targetEntry || attributes.entity_ID || attributes.targetEntityID || "spawn"
            });
            continue;
        }

        if (["enemy", "mob", "boss"].includes(entity.type)) {
            enemies.push({
                type: resolveEnemyType(entity.type, attributes),
                x: position.x,
                y: position.y,
                patrolRadius: Number(attributes.patrol_radius ?? attributes.patrolRadius) || undefined
            });
        }
        if (entity.type === "npc") {
            npcs.push({
                ...attributes,
                id: attributes.id || entity.id || `npc_${cell}`,
                x: position.x,
                y: position.y
            });
        }
    }

    for (const entry of source.entries || []) {
        if (!entry || !entry.id) continue;
        entries[entry.id] = {
            x: Number(entry.x) || 0,
            y: Number(entry.y) || 0
        };
    }

    for (const exit of source.exits || []) {
        if (!exit) continue;
        exits.push({
            x: Number(exit.x) || 0,
            y: Number(exit.y) || 0,
            w: Number(exit.w ?? exit.width ?? tileSize) || tileSize,
            h: Number(exit.h ?? exit.height ?? tileSize) || tileSize,
            targetMap: normalizeMapId(exit.targetMap || id),
            targetEntry: exit.targetEntry || "spawn"
        });
    }

    return {
        id,
        name: source.name || source.mapName || id,
        tileSize,
        gridWidth,
        gridHeight,
        width: gridWidth * tileSize,
        height: gridHeight * tileSize,
        tilesets: (source.tilesets || []).map(tileset => ({
            id: tileset.id,
            name: tileset.name,
            src: /^(data:|blob:|https?:\/\/|\/)/i.test(String(tileset.src || tileset.name || ""))
                ? String(tileset.src || tileset.name)
                : `/maps/${encodeMapAssetPath(tileset.src || tileset.name)}`
        })),
        layers: source.layers || [],
        animations: source.animations || {},
        walls: (source.collisions || []).map(rect => normalizeRect(rect, tileSize)),
        rawCollisions: source.rawCollisions || {},
        spawn: spawn || entries.spawn || findExternalMapSpawn(source, bounds, tileSize),
        entries,
        exits,
        enemies,
        npcs: source.npcs || npcs,
        playableBounds,
        visuals: source.visuals || {},
        worldInfo: source.worldInfo || {}
    };
}

function loadEnemyTypes() {
    const types = new Map();

    for (const fileName of fs.readdirSync(ENEMY_TYPES_DIRECTORY)) {
        if (!fileName.endsWith(".json")) continue;

        const filePath = path.join(ENEMY_TYPES_DIRECTORY, fileName);
        const definition = readJsonFile(filePath);

        if (!definition.id || !definition.name || !definition.ai) {
            throw new Error(`Tipo de enemigo invalido: ${fileName}`);
        }

        if (types.has(definition.id)) {
            throw new Error(`Id de tipo de enemigo duplicado: ${definition.id}`);
        }

        if (!ENEMY_AI_TYPES.has(definition.ai)) {
            throw new Error(`IA de enemigo no soportada en ${fileName}: ${definition.ai}`);
        }

        const type = {
            ...ENEMY_TYPE_DEFAULTS,
            ...definition,
            shape: ENEMY_SHAPES.has(definition.shape) ? definition.shape : ENEMY_TYPE_DEFAULTS.shape
        };

        for (const key of [
            "health", "damage", "radius", "speed", "chaseSpeed", "aggroRadius",
            "leashRadius", "patrolRadius", "attackCooldownMs", "respawnDelayMs"
        ]) {
            if (!Number.isFinite(type[key]) || type[key] < 0) {
                throw new Error(`Parametro numerico invalido en ${fileName}: ${key}`);
            }
        }

        types.set(type.id, type);
    }

    if (types.size === 0) throw new Error("No hay tipos de enemigos configurados.");
    return types;
}

function validateMapEnemyTypes() {
    for (const mapDefinition of mapDefinitions.values()) {
        for (const enemyDefinition of mapDefinition.enemies || []) {
            if (!enemyTypes.has(enemyDefinition.type)) {
                throw new Error(
                    `El mapa ${mapDefinition.id} referencia un tipo inexistente: ${enemyDefinition.type}`
                );
            }
        }
    }
}

// Avisa (sin detener el servidor) de teletransportes que no llevan a ningún
// sitio y de mapas sin salida o inalcanzables desde otros mapas.
function validateMapLinks() {
    const reachable = new Set();

    for (const mapDefinition of mapDefinitions.values()) {
        for (const exit of mapDefinition.exits || []) {
            const target = mapDefinitions.get(exit.targetMap);
            if (!target) {
                console.warn(`[MAPAS] ${mapDefinition.id}: teletransporte en (${exit.x}, ${exit.y}) apunta a un mapa inexistente "${exit.targetMap}".`);
            } else if (!target.entries?.[exit.targetEntry]) {
                console.warn(`[MAPAS] ${mapDefinition.id}: teletransporte en (${exit.x}, ${exit.y}) apunta a "${exit.targetMap}#${exit.targetEntry}", pero ese punto de entrada no existe.`);
            } else if (target.id !== mapDefinition.id) {
                reachable.add(target.id);
            }
        }
    }

    for (const mapDefinition of mapDefinitions.values()) {
        if ((mapDefinition.exits || []).length === 0) {
            console.warn(`[MAPAS] ${mapDefinition.id}: no tiene ninguna salida.`);
        }
        if (!reachable.has(mapDefinition.id)) {
            console.warn(`[MAPAS] ${mapDefinition.id}: ningún otro mapa lleva hasta aquí (solo accesible desde el menú).`);
        }
    }
}

// Los datos de dibujo (capas de tiles) se sirven por HTTP comprimidos y
// cacheables en vez de enviarse por WebSocket en cada cambio de mapa.
// Formato compacto por capa: rejilla (x, y, w, h) recorrida por filas y
// codificada por tramos: runs = [codigo, repeticiones, ...], donde
// codigo = 0 (vacío) o 1 + tileset * 2^20 + sy * 1024 + sx.
// Los tiles animados van aparte: anim = [x, y, idAnimacion, ...].
// Así map3 (50.000 tiles casi iguales) pasa de ~2,3 MB a unos pocos KB.

function buildMapRenderPayload(mapDefinition) {
    const tilesets = (mapDefinition.tilesets || []).filter(tileset => tileset && tileset.id);
    const tilesetIndex = new Map(tilesets.map((tileset, index) => [tileset.id, index]));
    const layers = [];

    for (const layer of mapDefinition.layers || []) {
        if (!layer || layer.visible === false || !layer.data) continue;
        const codes = new Map();
        const anim = [];
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        for (const [key, tile] of Object.entries(layer.data)) {
            const position = parseTileKey(key);
            if (!position || !tile) continue;

            if (tile.animationId) {
                anim.push(position.tileX, position.tileY, tile.animationId);
                continue;
            }

            const index = tilesetIndex.get(tile.tilesetId);
            const sx = Number(tile.x) || 0;
            const sy = Number(tile.y) || 0;
            if (index === undefined || sx < 0 || sy < 0 || sx >= TILE_CODE_ROW || sy >= TILE_CODE_ROW) continue;

            codes.set(`${position.tileX},${position.tileY}`, 1 + index * TILE_CODE_TILESET + sy * TILE_CODE_ROW + sx);
            minX = Math.min(minX, position.tileX);
            minY = Math.min(minY, position.tileY);
            maxX = Math.max(maxX, position.tileX);
            maxY = Math.max(maxY, position.tileY);
        }

        if (codes.size === 0 && anim.length === 0) continue;

        const grid = { x: 0, y: 0, w: 0, h: 0, runs: [] };
        if (codes.size > 0) {
            grid.x = minX;
            grid.y = minY;
            grid.w = maxX - minX + 1;
            grid.h = maxY - minY + 1;
            let previous = null;
            let count = 0;
            for (let y = minY; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) {
                    const code = codes.get(`${x},${y}`) || 0;
                    if (code === previous) {
                        count += 1;
                    } else {
                        if (previous !== null) grid.runs.push(previous, count);
                        previous = code;
                        count = 1;
                    }
                }
            }
            grid.runs.push(previous, count);
        }

        layers.push({ ...grid, anim });
    }

    if (layers.length === 0) return null;

    return {
        tileSize: mapDefinition.tileSize,
        tilesets: tilesets.map(tileset => ({ id: tileset.id, src: tileset.src || tileset.name })),
        animations: mapDefinition.animations || {},
        layers
    };
}

function buildAllMapRenderData() {
    const result = new Map();

    for (const mapDefinition of mapDefinitions.values()) {
        const payload = buildMapRenderPayload(mapDefinition);
        if (!payload) continue;

        const raw = Buffer.from(JSON.stringify(payload));
        const version = crypto.createHash("sha1").update(raw).digest("hex").slice(0, 12);
        result.set(mapDefinition.id, {
            version,
            etag: `"${version}"`,
            url: `/mapdata/${encodeURIComponent(mapDefinition.id)}.json?v=${version}`,
            raw,
            gzip: zlib.gzipSync(raw, { level: 9 })
        });
    }

    return result;
}

function randomBetween(min, max) {
    return min + Math.random() * (max - min);
}

function createEnemy(enemyDefinition, mapDefinition = null) {
    const type = enemyTypes.get(enemyDefinition.type);
    if (!type) throw new Error(`Tipo de enemigo no encontrado: ${enemyDefinition.type}`);

    const radius = type.radius || ENEMY_TYPE_DEFAULTS.radius;
    const bounds = mapDefinition ? getMovementBounds(mapDefinition) : null;
    const homeX = mapDefinition
        ? clamp(enemyDefinition.x, bounds.x + radius, bounds.x + bounds.w - radius)
        : enemyDefinition.x;
    const homeY = mapDefinition
        ? clamp(enemyDefinition.y, bounds.y + radius, bounds.y + bounds.h - radius)
        : enemyDefinition.y;
    const patrolRadius = enemyDefinition.patrolRadius ?? type.patrolRadius;
    const angle = Math.random() * Math.PI * 2;
    const distance = randomBetween(0, patrolRadius * 0.65);
    const rawSpawnX = homeX + Math.cos(angle) * distance;
    const rawSpawnY = homeY + Math.sin(angle) * distance;
    const spawnX = mapDefinition
        ? clamp(rawSpawnX, bounds.x + radius, bounds.x + bounds.w - radius)
        : rawSpawnX;
    const spawnY = mapDefinition
        ? clamp(rawSpawnY, bounds.y + radius, bounds.y + bounds.h - radius)
        : rawSpawnY;

    return {
        id: createId(),
        x: spawnX,
        y: spawnY,
        spawnX,
        spawnY,
        homeX,
        homeY,
        targetX: homeX,
        targetY: homeY,
        patrolRadius,
        state: "patrol",
        typeId: type.id,
        type,
        health: type.health,
        respawnAt: 0,
        lastAttack: 0,
        nextSummonAt: Date.now() + (type.summonCooldownMs || 0),
        spawnedBy: enemyDefinition.spawnedBy || null,
        summoned: Boolean(enemyDefinition.summoned)
    };
}

function createWorldEnemies(mapDefinition) {
    return new Map((mapDefinition.enemies || []).map(enemyDefinition => {
        const enemy = createEnemy(enemyDefinition, mapDefinition);
        return [enemy.id, enemy];
    }));
}

function normalizeNpcDefinition(definition, index) {
    const source = definition && typeof definition === "object" ? definition : {};
    const messages = Array.isArray(source.message) ? source.message.filter(item => typeof item === "string") : [];
    return {
        id: String(source.id || source.name || `npc-${index}`).replace(/[^a-zA-Z0-9_-]/g, "_") || `npc-${index}`,
        name: sanitizeName(source.name || `Habitante ${index + 1}`),
        message: messages.slice(0, 12),
        history: typeof source.history === "string" ? source.history.slice(0, 1200) : "",
        personality: Number.isFinite(Number(source.Personality ?? source.personality)) ? Number(source.Personality ?? source.personality) : 0,
        x: Number(source.x) || 0,
        y: Number(source.y) || 0,
        color: typeof source.color === "string" ? source.color : NPC_DEFAULTS.color
    };
}

function createWorldNpcs(mapDefinition) {
    return new Map((mapDefinition.npcs || []).map((definition, index) => {
        const npc = normalizeNpcDefinition(definition, index);
        const bounds = getMovementBounds(mapDefinition);
        npc.homeX = clamp(npc.x, bounds.x + NPC_DEFAULTS.radius, bounds.x + bounds.w - NPC_DEFAULTS.radius);
        npc.homeY = clamp(npc.y, bounds.y + NPC_DEFAULTS.radius, bounds.y + bounds.h - NPC_DEFAULTS.radius);
        npc.x = npc.homeX;
        npc.y = npc.homeY;
        npc.followingPlayerId = null;
        npc.lastAttack = 0;
        return [npc.id, npc];
    }));
}

function createMapStates() {
    return new Map(Array.from(mapDefinitions.values(), mapDefinition => [
        mapDefinition.id,
        {
            definition: mapDefinition,
            players: new Map(),
            enemies: new Map(),
            npcs: new Map(),
            projectiles: new Map(),
            zones: new Map(),     // runas colocadas
            effects: new Map(),   // explosiones (solo visuales)
            entitiesInitialized: false
        }
    ]));
}

function ensureMapEntities(mapState) {
    if (mapState.entitiesInitialized) return;

    mapState.enemies = createWorldEnemies(mapState.definition);
    mapState.npcs = createWorldNpcs(mapState.definition);
    mapState.entitiesInitialized = true;
}

function createWorldPassword() {
    let password;

    do {
        password = crypto.randomBytes(4)
            .toString("hex")
            .slice(0, WORLD_PASSWORD_LENGTH)
            .toUpperCase();
    } while (worlds.has(password));

    return password;
}

function normalizeWorldPassword(value) {
    if (typeof value !== "string") return "";
    return value.trim().toUpperCase().slice(0, WORLD_PASSWORD_LENGTH);
}

function sanitizeName(value) {
    if (typeof value !== "string") return "Jugador";
    const name = value.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, PLAYER.maxNameLength);
    return name || "Jugador";
}

function sanitizeAppearance(value) {
    const appearance = value && typeof value === "object" ? value : {};

    return {
        clothing: APPEARANCE_COLORS.clothing.has(appearance.clothing)
            ? appearance.clothing
            : "#536dfe",
        skin: APPEARANCE_COLORS.skin.has(appearance.skin)
            ? appearance.skin
            : "#e5b58c",
        hair: APPEARANCE_COLORS.hair.has(appearance.hair)
            ? appearance.hair
            : "#3b2d27"
    };
}

function sanitizeChat(value) {
    if (typeof value !== "string") return "";
    return value.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, PLAYER.maxChatLength);
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function getMovementBounds(mapDefinition) {
    const bounds = mapDefinition.playableBounds;
    if (!bounds) {
        return {
            x: 0,
            y: 0,
            w: mapDefinition.width,
            h: mapDefinition.height
        };
    }

    return bounds;
}

function circleIntersectsRect(cx, cy, radius, rect) {
    const closestX = clamp(cx, rect.x, rect.x + rect.w);
    const closestY = clamp(cy, rect.y, rect.y + rect.h);
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < radius * radius;
}

function isBlocked(mapDefinition, x, y, radius = PLAYER.radius) {
    const bounds = getMovementBounds(mapDefinition);
    if (x - radius < bounds.x) return true;
    if (y - radius < bounds.y) return true;
    if (x + radius > bounds.x + bounds.w) return true;
    if (y + radius > bounds.y + bounds.h) return true;
    return (mapDefinition.walls || []).some(wall => circleIntersectsRect(x, y, radius, wall));
}

function isSpawnAvailable(mapState, x, y) {
    if (isBlocked(mapState.definition, x, y)) return false;
    for (const player of mapState.players.values()) {
        if (Math.hypot(player.x - x, player.y - y) < PLAYER.radius * 3) return false;
    }
    return true;
}

function findSpawnPosition(mapState) {
    const spawn = mapState.definition.spawn;
    const candidates = [
        [spawn.x, spawn.y], [spawn.x - 40, spawn.y], [spawn.x + 40, spawn.y],
        [spawn.x, spawn.y - 40], [spawn.x, spawn.y + 40]
    ];
    for (const [x, y] of candidates) {
        if (isSpawnAvailable(mapState, x, y)) return { x, y };
    }
    return spawn;
}

// IMPORTANTE: tryMove y stepPlayer tienen un gemelo exacto en public/game.js
// (predicción del cliente). Si cambias uno, cambia el otro. Se usa Math.sqrt
// y no Math.hypot porque sqrt da el mismo resultado en todos los navegadores.
function tryMove(mapDefinition, entity, dx, dy, deltaSeconds, radius = PLAYER.radius, speed = PLAYER.speed) {
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length > 1) {
        dx /= length;
        dy /= length;
    }

    const previousX = entity.x;
    const previousY = entity.y;
    const distance = speed * deltaSeconds;
    const nextX = entity.x + dx * distance;
    const nextY = entity.y + dy * distance;

    if (!isBlocked(mapDefinition, nextX, entity.y, radius)) entity.x = nextX;
    if (!isBlocked(mapDefinition, entity.x, nextY, radius)) entity.y = nextY;

    const bounds = getMovementBounds(mapDefinition);
    entity.x = clamp(entity.x, bounds.x + radius, bounds.x + bounds.w - radius);
    entity.y = clamp(entity.y, bounds.y + radius, bounds.y + bounds.h - radius);

    const movedX = entity.x - previousX;
    const movedY = entity.y - previousY;
    return movedX * movedX + movedY * movedY > 0.0001;
}

// Un paso fijo de movimiento del jugador. El esprint solo puede empezar con
// al menos SPRINT.minimumToStart de estamina y se mantiene hasta agotarla.
function stepPlayer(mapDefinition, player, dx, dy, sprint) {
    const deltaSeconds = MOVEMENT.stepMs / 1000;
    const moving = dx !== 0 || dy !== 0;

    if (!moving || !sprint || player.stamina <= 0) {
        player.sprinting = false;
    } else if (!player.sprinting && player.stamina >= SPRINT.minimumToStart) {
        player.sprinting = true;
    }

    const speed = PLAYER.speed * (player.sprinting ? SPRINT.multiplier : 1);

    if (player.sprinting) {
        player.stamina = Math.max(0, player.stamina - SPRINT.drainPerSecond * deltaSeconds);
    } else {
        player.stamina = Math.min(SPRINT.maxStamina, player.stamina + SPRINT.recoverPerSecond * deltaSeconds);
    }

    player.moving = moving;
    if (moving) {
        if (Math.abs(dx) > Math.abs(dy)) {
            player.direction = dx > 0 ? "right" : "left";
        } else {
            player.direction = dy > 0 ? "down" : "up";
        }
        tryMove(mapDefinition, player, dx, dy, deltaSeconds, PLAYER.radius, speed);
    }
}

function publicPhysics() {
    return {
        stepMs: MOVEMENT.stepMs,
        radius: PLAYER.radius,
        speed: PLAYER.speed,
        sprintMultiplier: SPRINT.multiplier,
        maxStamina: SPRINT.maxStamina,
        drainPerSecond: SPRINT.drainPerSecond,
        recoverPerSecond: SPRINT.recoverPerSecond,
        minimumToStart: SPRINT.minimumToStart
    };
}

function publicEnemyTypes() {
    const types = {};
    for (const type of enemyTypes.values()) {
        types[type.id] = {
            name: type.name,
            maxHealth: type.health,
            radius: type.radius,
            color: type.color,
            shape: type.shape
        };
    }
    return types;
}

// Valida la lista de comandos de movimiento que envía el cliente:
// [[dx, dy, sprint(0/1), pasos], ...]
function parseMoveCommands(value) {
    if (!Array.isArray(value) || value.length === 0 || value.length > MOVEMENT.maxStepsPerMessage) return null;

    const list = [];
    let steps = 0;

    for (const command of value) {
        if (!Array.isArray(command) || command.length !== 4) return null;
        const dx = Number(command[0]);
        const dy = Number(command[1]);
        const count = Number(command[3]);
        if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isInteger(count) || count < 1) return null;

        steps += count;
        if (steps > MOVEMENT.maxStepsPerMessage) return null;
        list.push([clamp(dx, -1, 1), clamp(dy, -1, 1), command[2] === 1, count]);
    }

    return { list, steps };
}

// Procesa los inputs en cola del jugador sin superar el tiempo real
// transcurrido (evita que un cliente modificado se mueva más rápido).
function processPlayerMovement(world, player, elapsedMs, now) {
    player.moveBudgetMs = Math.min(MOVEMENT.maxBudgetMs, player.moveBudgetMs + elapsedMs);

    while (player.moveQueue.length > 0) {
        const message = player.moveQueue[0];
        const cost = message.steps * MOVEMENT.stepMs;
        if (cost > player.moveBudgetMs) break;

        player.moveQueue.shift();
        player.moveBudgetMs -= cost;
        const epoch = player.epoch;
        const mapDefinition = world.maps.get(player.mapId).definition;

        for (const [dx, dy, sprint, count] of message.commands) {
            for (let step = 0; step < count; step++) {
                stepPlayer(mapDefinition, player, dx, dy, sprint);
            }
        }

        player.lastProcessedSeq = message.seq;
        player.lastMoveAt = now;

        checkMapTransition(world, player);
        // Si ha cambiado de mapa, el resto de la cola ya se ha descartado.
        if (player.epoch !== epoch) break;
    }

    if (now - player.lastMoveAt > MOVEMENT.idleTimeoutMs) player.moving = false;
}

// Invalida los inputs en vuelo (teletransporte, muerte, reaparición): el
// cliente detecta el cambio de "epoch" y se recoloca en la posición del servidor.
function resetPlayerMovement(player) {
    player.epoch += 1;
    player.moveQueue.length = 0;
    player.moving = false;
    player.sprinting = false;
    player.exitArmed = false;
}

function roundCoord(value) {
    return Math.round(value * 10) / 10;
}

// Estado completo del propio jugador. La posición y la estamina van sin
// redondear porque el cliente reproduce sus inputs pendientes desde aquí.
function publicPlayer(player) {
    return {
        x: player.x,
        y: player.y,
        stamina: player.stamina,
        sprinting: player.sprinting,
        epoch: player.epoch,
        ack: player.lastProcessedSeq,
        direction: player.direction,
        health: player.health,
        maxHealth: player.maxHealth,
        level: player.level,
        xp: player.xp,
        xpToNext: getXpToNextLevel(player.level),
        kills: player.kills,
        weapon: player.weapon,
        weaponRanks: player.weaponRanks,
        pendingLevelUps: player.pendingLevelUps,
        // Las opciones de recompensa solo hacen falta mientras haya niveles por elegir.
        rewardOptions: player.pendingLevelUps > 0 ? getRewardOptions(player) : undefined,
        maxStamina: SPRINT.maxStamina
    };
}

// Lista de armas para el cliente (barra de disparos), enviada en "welcome".
function publicWeapons() {
    return WEAPON_IDS.map(id => ({
        id,
        name: WEAPONS[id].name,
        icon: WEAPONS[id].icon,
        unlockLevel: WEAPONS[id].unlockLevel,
        maxRank: WEAPONS[id].maxRank,
        cooldownMs: WEAPONS[id].cooldownMs,
        range: WEAPONS[id].range || null
    }));
}

function getWeaponStats(id, rank) {
    return WEAPONS[id].stats(Math.max(1, rank || 1));
}

// Recompensas disponibles al subir de nivel: vida o potenciar un disparo
// ya desbloqueado (que no esté al máximo).
function getRewardOptions(player) {
    const options = [{
        id: "health",
        label: `+${PROGRESSION.healthPerLevel} vida máxima`,
        detail: `${player.maxHealth} → ${player.maxHealth + PROGRESSION.healthPerLevel}`
    }];

    for (const id of WEAPON_IDS) {
        const rank = player.weaponRanks[id];
        const weapon = WEAPONS[id];
        if (!rank || rank >= weapon.maxRank) continue;
        options.push({
            id: `upgrade:${id}`,
            label: `${weapon.icon} Potenciar ${weapon.name} (Nv ${rank + 1})`,
            detail: weapon.describe(getWeaponStats(id, rank + 1))
        });
    }

    return options;
}

// Versión reducida que reciben todos los jugadores del mapa (20 veces/s).
function publicPlayerSummary(player) {
    return {
        i: player.id,
        n: player.name,
        x: roundCoord(player.x),
        y: roundCoord(player.y),
        d: player.direction,
        m: player.moving ? 1 : 0,
        h: player.health,
        mh: player.maxHealth,
        a: player.appearance
    };
}

function publicNpc(npc) {
    return {
        i: npc.id,
        n: npc.name,
        x: roundCoord(npc.x),
        y: roundCoord(npc.y),
        c: npc.color,
        f: npc.followingPlayerId
    };
}

function publicEnemy(enemy) {
    if (enemy.health <= 0) return null;

    return {
        i: enemy.id,
        t: enemy.typeId,
        x: roundCoord(enemy.x),
        y: roundCoord(enemy.y),
        h: enemy.health,
        s: enemy.state
    };
}

function publicProjectile(projectile) {
    const result = {
        i: projectile.id,
        x: roundCoord(projectile.x),
        y: roundCoord(projectile.y)
    };
    if (projectile.kind === "npc") result.n = 1;
    if (projectile.kind === "burst") result.k = "b";
    return result;
}

function publicZone(zone) {
    return {
        i: zone.id,
        x: roundCoord(zone.x),
        y: roundCoord(zone.y),
        r: zone.radius,
        t: zone.createdAt,
        a: zone.armAt,
        e: zone.expiresAt,
        p: zone.pulseMs
    };
}

function publicEffect(effect) {
    return {
        i: effect.id,
        x: roundCoord(effect.x),
        y: roundCoord(effect.y),
        r: effect.radius,
        t: effect.createdAt
    };
}

function getXpToNextLevel(level) {
    return PROGRESSION.baseXpToNext + Math.max(0, level - 1) * PROGRESSION.xpGrowth;
}

function getEnemyXpReward(enemy) {
    return Math.max(5, Math.round(enemy.type.health * 4 + enemy.type.damage));
}

// Suma experiencia; devuelve los niveles subidos y las armas desbloqueadas.
function grantXp(player, amount) {
    const result = { leveledUp: false, unlocked: [] };
    if (!player || amount <= 0) return result;

    player.xp += amount;
    player.kills += 1;

    while (player.xp >= getXpToNextLevel(player.level)) {
        player.xp -= getXpToNextLevel(player.level);
        player.level += 1;
        player.pendingLevelUps += 1;
        result.leveledUp = true;

        for (const id of WEAPON_IDS) {
            if (!player.weaponRanks[id] && player.level >= WEAPONS[id].unlockLevel) {
                player.weaponRanks[id] = 1;
                result.unlocked.push({ id, name: WEAPONS[id].name, icon: WEAPONS[id].icon });
            }
        }
    }

    return result;
}

function applyLevelReward(player, reward) {
    if (!player || player.pendingLevelUps <= 0 || typeof reward !== "string") return false;

    if (reward === "health") {
        player.maxHealth += PROGRESSION.healthPerLevel;
        player.health = Math.min(player.maxHealth, player.health + PROGRESSION.healthPerLevel);
    } else if (reward.startsWith("upgrade:")) {
        const id = reward.slice("upgrade:".length);
        if (!Object.hasOwn(WEAPONS, id)) return false;
        const weapon = WEAPONS[id];
        const rank = player.weaponRanks[id];
        if (!rank || rank >= weapon.maxRank) return false;
        player.weaponRanks[id] = rank + 1;
    } else {
        return false;
    }

    player.pendingLevelUps -= 1;
    return true;
}

function resetPlayerProgression(player) {
    player.maxHealth = PLAYER.maxHealth;
    player.level = 1;
    player.xp = 0;
    player.kills = 0;
    player.pendingLevelUps = 0;
    player.weapon = "orb";
    player.weaponRanks = { orb: 1 };
}

function send(socket, payload) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function broadcast(world, payload) {
    const data = JSON.stringify(payload);
    for (const player of world.players.values()) {
        const socket = player.socket;
        if (socket.readyState === WebSocket.OPEN) socket.send(data);
    }
}

function publicMap(mapDefinition) {
    return {
        id: mapDefinition.id,
        name: mapDefinition.name,
        tileSize: mapDefinition.tileSize,
        gridWidth: mapDefinition.gridWidth,
        gridHeight: mapDefinition.gridHeight,
        width: mapDefinition.width,
        height: mapDefinition.height,
        walls: mapDefinition.walls || [],
        exits: (mapDefinition.exits || []).map(exit => ({ x: exit.x, y: exit.y, w: exit.w, h: exit.h })),
        playableBounds: mapDefinition.playableBounds || null,
        visuals: mapDefinition.visuals || {},
        // Las capas se descargan aparte por HTTP (gzip + caché del navegador).
        render: mapRenderData.get(mapDefinition.id)?.url || null,
        // Mapas vecinos: el cliente los precarga para que cambiar de mapa sea instantáneo.
        prefetch: Array.from(new Set((mapDefinition.exits || [])
            .map(exit => mapRenderData.get(exit.targetMap)?.url)
            .filter(Boolean)))
    };
}

function publicMapOption(mapDefinition) {
    const details = mapDefinition.worldInfo || {};
    return {
        id: mapDefinition.id,
        name: mapDefinition.name,
        description: details.description || "Un territorio por explorar.",
        difficulty: details.difficulty || "Media",
        type: details.type || "Aventura",
        startingZone: details.startingZone || "Punto de llegada",
        thumbnail: details.thumbnail || null,
        background: mapDefinition.visuals?.background || "#243b55"
    };
}

function broadcastMapState(world, mapId) {
    const mapState = world.maps.get(mapId);
    if (!mapState || mapState.players.size === 0) return;

    // La parte común se serializa una sola vez; a cada jugador solo se le
    // añade su propio estado ("you").
    const shared = JSON.stringify({
        type: "state",
        t: Date.now(),
        players: Array.from(mapState.players.values(), publicPlayerSummary),
        enemies: Array.from(mapState.enemies.values(), publicEnemy).filter(Boolean),
        npcs: Array.from(mapState.npcs.values(), publicNpc),
        projectiles: Array.from(mapState.projectiles.values(), publicProjectile),
        zones: Array.from(mapState.zones.values(), publicZone),
        effects: Array.from(mapState.effects.values(), publicEffect)
    }).slice(0, -1);

    for (const player of mapState.players.values()) {
        if (player.socket.readyState !== WebSocket.OPEN) continue;
        // Si el móvil va atrasado con la red, no apilamos más estados: el
        // siguiente ya traerá la información actualizada.
        if (player.socket.bufferedAmount > 64 * 1024) continue;
        player.socket.send(`${shared},"you":${JSON.stringify(publicPlayer(player))}}`);
    }
}

function broadcastSystemMessage(world, text) {
    broadcast(world, {
        type: "chat",
        message: {
            id: createId(),
            system: true,
            name: "Sistema",
            text,
            timestamp: Date.now()
        }
    });
}

function choosePatrolTarget(mapDefinition, enemy) {
    if (enemy.type.ai === "stationary") return;

    for (let attempt = 0; attempt < 8; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const distance = randomBetween(25, enemy.patrolRadius);
        const targetX = enemy.homeX + Math.cos(angle) * distance;
        const targetY = enemy.homeY + Math.sin(angle) * distance;

        if (!isBlocked(mapDefinition, targetX, targetY, enemy.type.radius)) {
            enemy.targetX = targetX;
            enemy.targetY = targetY;
            return;
        }
    }

    enemy.targetX = enemy.homeX;
    enemy.targetY = enemy.homeY;
}

function findClosestPlayer(mapState, enemy) {
    let closestPlayer = null;
    let closestDistance = Infinity;

    for (const player of mapState.players.values()) {
        if (player.health <= 0) continue;

        const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
        if (distance < closestDistance) {
            closestPlayer = player;
            closestDistance = distance;
        }
    }

    return { player: closestPlayer, distance: closestDistance };
}

const enemyBehaviors = {
    "stationary": {
        update(mapState, enemy) {
            enemy.state = "stationary";
            enemy.targetX = enemy.homeX;
            enemy.targetY = enemy.homeY;
        }
    },
    "patrol-only": {
        update(mapState, enemy, deltaSeconds) {
            enemy.state = "patrol";
            updateEnemyPatrol(mapState, enemy, deltaSeconds);
        }
    },
    "patrol-chase": {
        update(mapState, enemy, deltaSeconds, targetPlayer, playerDistance) {
            const canChase = targetPlayer &&
                playerDistance <= enemy.type.aggroRadius &&
                Math.hypot(targetPlayer.x - enemy.homeX, targetPlayer.y - enemy.homeY) <= enemy.type.leashRadius;

            if (canChase) {
                enemy.state = "chase";
                const moved = tryMove(
                    mapState.definition,
                    enemy,
                    targetPlayer.x - enemy.x,
                    targetPlayer.y - enemy.y,
                    deltaSeconds,
                    enemy.type.radius,
                    enemy.type.chaseSpeed
                );

                if (!moved) {
                    enemy.state = "patrol";
                    choosePatrolTarget(mapState.definition, enemy);
                }
                return;
            }

            if (enemy.state === "chase") {
                enemy.state = "patrol";
                enemy.targetX = enemy.homeX;
                enemy.targetY = enemy.homeY;
            }

            updateEnemyPatrol(mapState, enemy, deltaSeconds);
        }
    },
    "boss-summoner": {
        update(mapState, enemy, deltaSeconds, targetPlayer, playerDistance, now) {
            enemy.state = targetPlayer ? "chase" : "patrol";
            updateBossSummons(mapState, enemy, now);

            if (!targetPlayer) {
                updateEnemyPatrol(mapState, enemy, deltaSeconds);
                return;
            }

            const preferredDistance = enemy.type.preferredDistance || 125;
            const tooCloseDistance = enemy.type.tooCloseDistance || 70;
            let dx = targetPlayer.x - enemy.x;
            let dy = targetPlayer.y - enemy.y;

            if (playerDistance < tooCloseDistance) {
                dx = -dx;
                dy = -dy;
                enemy.state = "retreat";
            } else if (playerDistance < preferredDistance) {
                const side = enemy.id.charCodeAt(0) % 2 === 0 ? 1 : -1;
                const angle = Math.atan2(dy, dx) + Math.PI / 2 * side;
                dx = Math.cos(angle);
                dy = Math.sin(angle);
                enemy.state = "circle";
            }

            const speed = enemy.state === "retreat"
                ? enemy.type.chaseSpeed * 0.85
                : enemy.type.chaseSpeed;

            const moved = tryMove(
                mapState.definition,
                enemy,
                dx,
                dy,
                deltaSeconds,
                enemy.type.radius,
                speed
            );

            if (!moved) choosePatrolTarget(mapState.definition, enemy);
        }
    }
};

function countSummonedEnemies(mapState, boss) {
    let count = 0;
    for (const enemy of mapState.enemies.values()) {
        if (enemy.health > 0 && enemy.spawnedBy === boss.id) count += 1;
    }
    return count;
}

function updateBossSummons(mapState, boss, now) {
    const summonType = boss.type.summonType;
    if (!summonType || !enemyTypes.has(summonType)) return;
    if (now < boss.nextSummonAt) return;

    boss.nextSummonAt = now + (boss.type.summonCooldownMs || 7000);

    const summonLimit = boss.type.summonLimit || 3;
    if (countSummonedEnemies(mapState, boss) >= summonLimit) return;

    const radius = boss.type.summonRadius || 120;
    const summonEnemyType = enemyTypes.get(summonType);

    for (let attempt = 0; attempt < 10; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const distance = randomBetween(boss.type.radius + 32, radius);
        const x = boss.x + Math.cos(angle) * distance;
        const y = boss.y + Math.sin(angle) * distance;

        if (isBlocked(mapState.definition, x, y, summonEnemyType.radius)) continue;

        const summoned = createEnemy({
            type: summonType,
            x,
            y,
            patrolRadius: 70,
            spawnedBy: boss.id,
            summoned: true
        });
        summoned.spawnX = x;
        summoned.spawnY = y;
        summoned.homeX = x;
        summoned.homeY = y;
        summoned.respawnAt = Infinity;
        mapState.enemies.set(summoned.id, summoned);
        return;
    }
}

function updateEnemyPatrol(mapState, enemy, deltaSeconds) {
    const distanceFromHome = Math.hypot(enemy.x - enemy.homeX, enemy.y - enemy.homeY);

    if (distanceFromHome > enemy.type.leashRadius) {
        enemy.targetX = enemy.homeX;
        enemy.targetY = enemy.homeY;
    }

    if (Math.hypot(enemy.x - enemy.targetX, enemy.y - enemy.targetY) < 12) {
        choosePatrolTarget(mapState.definition, enemy);
    }

    const moved = tryMove(
        mapState.definition,
        enemy,
        enemy.targetX - enemy.x,
        enemy.targetY - enemy.y,
        deltaSeconds,
        enemy.type.radius,
        enemy.type.speed
    );

    if (!moved) choosePatrolTarget(mapState.definition, enemy);
}

function updateEnemy(mapState, enemy, deltaSeconds, now) {
    if (enemy.health <= 0) return;

    const { player: targetPlayer, distance: playerDistance } = findClosestPlayer(mapState, enemy);
    enemyBehaviors[enemy.type.ai].update(mapState, enemy, deltaSeconds, targetPlayer, playerDistance, now);

    const attackRange = enemy.type.attackRange || PLAYER.radius + enemy.type.radius;
    if (targetPlayer && playerDistance <= attackRange && now - enemy.lastAttack >= enemy.type.attackCooldownMs) {
        enemy.lastAttack = now;
        targetPlayer.health = Math.max(0, targetPlayer.health - enemy.type.damage);

        if (targetPlayer.health === 0) {
            resetPlayerProgression(targetPlayer);
            targetPlayer.deadUntil = now + PLAYER.respawnDelayMs;
            resetPlayerMovement(targetPlayer);
            send(targetPlayer.socket, {
                type: "progress_reset",
                player: publicPlayer(targetPlayer)
            });
            broadcastSystemMessage({ players: mapState.players }, `${targetPlayer.name} ha caído y volverá pronto.`);
        }
    }
}

function updateNpcs(mapState, deltaSeconds, now) {
    for (const npc of mapState.npcs.values()) {
        const leader = npc.followingPlayerId && mapState.players.get(npc.followingPlayerId);
        if (!leader || leader.health <= 0) { npc.followingPlayerId = null; continue; }
        const distance = Math.hypot(leader.x - npc.x, leader.y - npc.y);
        if (distance > NPC_DEFAULTS.followDistance) {
            tryMove(mapState.definition, npc, leader.x - npc.x, leader.y - npc.y, deltaSeconds, NPC_DEFAULTS.radius, NPC_DEFAULTS.speed);
        }
        let target = null;
        let closest = NPC_DEFAULTS.assistRange;
        for (const enemy of mapState.enemies.values()) {
            if (enemy.health <= 0) continue;
            const enemyDistance = Math.hypot(enemy.x - npc.x, enemy.y - npc.y);
            if (enemyDistance < closest) { target = enemy; closest = enemyDistance; }
        }
        if (target && closest <= NPC_DEFAULTS.assistRange && now - npc.lastAttack >= NPC_DEFAULTS.attackCooldownMs) {
            npc.lastAttack = now;
            createNpcProjectile(npc, mapState, target);
        }
    }
}
function updateEnemyRespawns(mapState, now) {
    for (const [enemyId, enemy] of mapState.enemies) {
        if (enemy.summoned && enemy.health <= 0) {
            mapState.enemies.delete(enemyId);
            continue;
        }

        if (enemy.health > 0 || now < enemy.respawnAt) continue;

        enemy.x = enemy.spawnX;
        enemy.y = enemy.spawnY;
        enemy.targetX = enemy.homeX;
        enemy.targetY = enemy.homeY;
        enemy.state = "patrol";
        enemy.health = enemy.type.health;
        enemy.respawnAt = 0;
    }
}

function updatePlayerRespawn(mapState, player, now) {
    if (player.health > 0 || now < player.deadUntil) return false;

    const initialMapState = player.world.maps.get(player.initialMapId);
    ensureMapEntities(initialMapState);
    const spawn = findSpawnPosition(initialMapState);

    movePlayerFollowers(mapState, initialMapState, player, spawn);

    mapState.players.delete(player.id);
    initialMapState.players.set(player.id, player);
    player.mapId = player.initialMapId;
    player.x = spawn.x;
    player.y = spawn.y;
    player.health = player.maxHealth;
    player.deadUntil = 0;
    player.stamina = SPRINT.maxStamina;
    resetPlayerMovement(player);
    player.transitionLockedUntil = now + 500;
    send(player.socket, {
        type: "scene",
        mapId: initialMapState.definition.id,
        map: publicMap(initialMapState.definition),
        you: publicPlayer(player)
    });
    broadcastSystemMessage({ players: initialMapState.players }, `${player.name} ha vuelto al mundo.`);
    return true;
}

function movePlayerFollowers(fromMapState, toMapState, player, destination) {
    if (!fromMapState || fromMapState === toMapState) return;
    for (const [npcId, npc] of fromMapState.npcs) {
        if (npc.followingPlayerId !== player.id) continue;
        fromMapState.npcs.delete(npcId);
        const offset = (toMapState.npcs.size % 3) * 16;
        npc.x = destination.x - 26 - offset;
        npc.y = destination.y + offset;
        npc.homeX = npc.x;
        npc.homeY = npc.y;
        toMapState.npcs.set(npcId, npc);
    }
}

// Aplica daño a un enemigo y, si muere, da la experiencia a su dueño.
function damageEnemy(mapState, enemy, amount, ownerId, now) {
    if (enemy.health <= 0 || amount <= 0) return;
    enemy.health -= amount;
    if (enemy.health > 0) return;

    enemy.health = 0;
    enemy.respawnAt = enemy.summoned ? Infinity : now + enemy.type.respawnDelayMs;

    const owner = mapState.players.get(ownerId);
    if (!owner) return;

    const { leveledUp, unlocked } = grantXp(owner, getEnemyXpReward(enemy));
    if (leveledUp) {
        send(owner.socket, {
            type: "level_up",
            level: owner.level,
            unlocked,
            player: publicPlayer(owner)
        });
    }
}

// Daño en área (estallido): golpea a todos los enemigos que toquen el círculo.
function explode(mapState, x, y, radius, damage, ownerId, now) {
    for (const enemy of mapState.enemies.values()) {
        if (enemy.health <= 0) continue;
        if (Math.hypot(enemy.x - x, enemy.y - y) <= radius + enemy.type.radius) {
            damageEnemy(mapState, enemy, damage, ownerId, now);
        }
    }

    const id = createId();
    mapState.effects.set(id, { id, x, y, radius, createdAt: now, expiresAt: now + EFFECT_LIFETIME_MS });
}

function findHitEnemy(mapState, x, y, radius) {
    for (const enemy of mapState.enemies.values()) {
        if (enemy.health <= 0) continue;
        if (Math.hypot(x - enemy.x, y - enemy.y) <= radius + enemy.type.radius) return enemy;
    }
    return null;
}

// Fin de un proyectil (impacto, pared o alcance máximo).
function finishProjectile(mapState, projectile, hitEnemy, now) {
    mapState.projectiles.delete(projectile.id);
    if (projectile.kind === "burst") {
        explode(mapState, projectile.x, projectile.y, projectile.blastRadius, projectile.damage, projectile.ownerId, now);
    } else if (hitEnemy) {
        damageEnemy(mapState, hitEnemy, projectile.damage, projectile.ownerId, now);
    }
}

function updateProjectiles(mapState, deltaSeconds, now) {
    for (const projectile of mapState.projectiles.values()) {
        if (now >= projectile.expiresAt) {
            finishProjectile(mapState, projectile, null, now);
            continue;
        }

        // Avance en subpasos de 8 px para no atravesar enemigos pequeños.
        const distance = projectile.speed * deltaSeconds;
        const substeps = Math.max(1, Math.ceil(distance / 8));
        const stepX = projectile.dx * distance / substeps;
        const stepY = projectile.dy * distance / substeps;

        for (let step = 0; step < substeps; step++) {
            const nextX = projectile.x + stepX;
            const nextY = projectile.y + stepY;
            if (isBlocked(mapState.definition, nextX, nextY, projectile.radius)) {
                finishProjectile(mapState, projectile, null, now);
                break;
            }

            projectile.x = nextX;
            projectile.y = nextY;
            const hitEnemy = findHitEnemy(mapState, projectile.x, projectile.y, projectile.radius);
            if (hitEnemy) {
                finishProjectile(mapState, projectile, hitEnemy, now);
                break;
            }
        }
    }
}

// Runas: tras armarse, golpean a los enemigos dentro del radio a cada pulso.
function updateZones(mapState, now) {
    for (const [zoneId, zone] of mapState.zones) {
        while (zone.pulsesLeft > 0 && now >= zone.nextPulseAt) {
            zone.pulsesLeft -= 1;
            zone.nextPulseAt += zone.pulseMs;
            for (const enemy of mapState.enemies.values()) {
                if (enemy.health <= 0) continue;
                if (Math.hypot(enemy.x - zone.x, enemy.y - zone.y) <= zone.radius + enemy.type.radius * 0.5) {
                    damageEnemy(mapState, enemy, zone.damage, zone.ownerId, now);
                }
            }
        }
        if (now >= zone.expiresAt) mapState.zones.delete(zoneId);
    }

    for (const [effectId, effect] of mapState.effects) {
        if (now >= effect.expiresAt) mapState.effects.delete(effectId);
    }
}

function spawnProjectile(mapState, data) {
    const id = createId();
    mapState.projectiles.set(id, { id, ...data });
}

function createNpcProjectile(npc, mapState, target) {
    const distance = Math.hypot(target.x - npc.x, target.y - npc.y);
    if (distance < 1) return;
    const dx = (target.x - npc.x) / distance;
    const dy = (target.y - npc.y) / distance;
    spawnProjectile(mapState, {
        kind: "npc",
        ownerId: npc.id,
        x: npc.x + dx * (NPC_DEFAULTS.radius + 6),
        y: npc.y + dy * (NPC_DEFAULTS.radius + 6),
        dx,
        dy,
        radius: PROJECTILE.radius,
        speed: PROJECTILE.speed,
        damage: 1,
        expiresAt: Date.now() + PROJECTILE.lifetimeMs
    });
}

// Dispara el arma seleccionada. (dx, dy) es la dirección normalizada y
// (targetX, targetY) el punto apuntado, que usa la runa.
function fireWeapon(player, mapState, dx, dy, targetX, targetY, now) {
    const weaponId = player.weapon;
    const weapon = WEAPONS[weaponId];
    const stats = getWeaponStats(weaponId, player.weaponRanks[weaponId]);
    const originX = player.x + dx * (PLAYER.radius + 6);
    const originY = player.y + dy * (PLAYER.radius + 6);

    if (weaponId === "orb") {
        const step = stats.count === 1 ? 0 : Math.min(0.16, 0.72 / (stats.count - 1));
        const startAngle = -step * (stats.count - 1) / 2;
        for (let index = 0; index < stats.count; index++) {
            const angle = startAngle + step * index;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            spawnProjectile(mapState, {
                kind: "orb",
                ownerId: player.id,
                x: originX,
                y: originY,
                dx: dx * cos - dy * sin,
                dy: dx * sin + dy * cos,
                radius: PROJECTILE.radius,
                speed: PROJECTILE.speed,
                damage: stats.damage,
                expiresAt: now + PROJECTILE.lifetimeMs
            });
        }
        return;
    }

    if (weaponId === "burst") {
        spawnProjectile(mapState, {
            kind: "burst",
            ownerId: player.id,
            x: originX,
            y: originY,
            dx,
            dy,
            radius: 4,
            speed: weapon.speed,
            damage: stats.damage,
            blastRadius: stats.radius,
            expiresAt: now + weapon.lifetimeMs
        });
        return;
    }

    if (weaponId === "rune") {
        // Se coloca en el punto apuntado, como mucho a weapon.range del jugador.
        let x = Number.isFinite(targetX) ? targetX : player.x + dx * weapon.range * 0.5;
        let y = Number.isFinite(targetY) ? targetY : player.y + dy * weapon.range * 0.5;
        const distance = Math.hypot(x - player.x, y - player.y);
        if (distance > weapon.range) {
            x = player.x + (x - player.x) / distance * weapon.range;
            y = player.y + (y - player.y) / distance * weapon.range;
        }
        const bounds = getMovementBounds(mapState.definition);
        x = clamp(x, bounds.x, bounds.x + bounds.w);
        y = clamp(y, bounds.y, bounds.y + bounds.h);

        const ownRunes = Array.from(mapState.zones.values()).filter(zone => zone.ownerId === player.id);
        if (ownRunes.length >= weapon.maxActive) mapState.zones.delete(ownRunes[0].id);

        const id = createId();
        const armAt = now + stats.armMs;
        mapState.zones.set(id, {
            id,
            ownerId: player.id,
            x,
            y,
            radius: stats.radius,
            damage: stats.damage,
            pulseMs: stats.pulseMs,
            pulsesLeft: stats.pulses,
            createdAt: now,
            armAt,
            nextPulseAt: armAt,
            expiresAt: armAt + stats.pulseMs * (stats.pulses - 1) + 200
        });
    }
}

function transitionPlayer(world, player, exit) {
    const targetMap = mapDefinitions.get(exit.targetMap);
    const targetMapState = world.maps.get(exit.targetMap);
    const targetEntry = targetMap?.entries?.[exit.targetEntry];

    if (!targetMap || !targetMapState || !targetEntry) return false;

    ensureMapEntities(targetMapState);

    const currentMapState = world.maps.get(player.mapId);
    movePlayerFollowers(currentMapState, targetMapState, player, targetEntry);
    currentMapState.players.delete(player.id);
    targetMapState.players.set(player.id, player);
    player.mapId = targetMap.id;
    player.x = targetEntry.x;
    player.y = targetEntry.y;
    resetPlayerMovement(player);
    player.transitionLockedUntil = Date.now() + 500;

    send(player.socket, {
        type: "scene",
        mapId: targetMap.id,
        map: publicMap(targetMap),
        you: publicPlayer(player)
    });

    return true;
}

function checkMapTransition(world, player) {
    const mapState = world.maps.get(player.mapId);
    const exit = (mapState.definition.exits || []).find(candidate =>
        circleIntersectsRect(player.x, player.y, PLAYER.radius, candidate)
    );

    // Tras llegar a un mapa (a menudo encima del teletransporte de vuelta) hay
    // que salir de la zona antes de que un teletransporte vuelva a activarse.
    // Así se evita el "ping-pong" entre dos mapas.
    if (!player.exitArmed) {
        if (!exit) player.exitArmed = true;
        return false;
    }

    if (Date.now() < player.transitionLockedUntil) return false;
    return exit ? transitionPlayer(world, player, exit) : false;
}

const COMPRESSIBLE_EXTENSIONS = new Set([".html", ".css", ".js", ".json", ".svg"]);
const staticFileCache = new Map();

function sendPlain(res, status, text) {
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(text);
}

function acceptsGzip(req) {
    return /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));
}

// Envía un recurso con ETag (respuesta 304 si el navegador ya lo tiene) y
// gzip si el navegador lo acepta.
function sendCachedBody(req, res, { etag, contentType, cacheControl, raw, gzip }) {
    const headers = {
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
        ETag: etag,
        Vary: "Accept-Encoding"
    };

    if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, headers);
        res.end();
        return;
    }

    const useGzip = gzip && acceptsGzip(req);
    if (useGzip) headers["Content-Encoding"] = "gzip";
    const body = useGzip ? gzip : raw;
    headers["Content-Length"] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
}

function serveFileFromRoot(req, res, rootDirectory, requestPath, cacheControl) {
    let decodedPath;
    try {
        decodedPath = decodeURIComponent(requestPath);
    } catch {
        // URL mal formada (p. ej. "%E0%A4%A"): antes tumbaba el servidor.
        sendPlain(res, 400, "Bad request");
        return;
    }

    if (decodedPath.includes("\0")) {
        sendPlain(res, 400, "Bad request");
        return;
    }

    const safePath = path.posix.normalize(decodedPath).replace(/^\/+/, "");
    const resolvedRoot = path.resolve(rootDirectory);
    const resolvedFile = path.resolve(resolvedRoot, safePath);

    if (resolvedFile !== resolvedRoot && !resolvedFile.startsWith(resolvedRoot + path.sep)) {
        sendPlain(res, 403, "Forbidden");
        return;
    }

    fs.stat(resolvedFile, (error, stat) => {
        if (error || !stat.isFile()) {
            sendPlain(res, 404, "Not found");
            return;
        }

        const extension = path.extname(resolvedFile).toLowerCase();
        const contentType = MIME_TYPES[extension] || "application/octet-stream";
        const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;

        if (req.headers["if-none-match"] === etag) {
            res.writeHead(304, { ETag: etag, "Cache-Control": cacheControl });
            res.end();
            return;
        }

        const cached = staticFileCache.get(resolvedFile);
        if (cached && cached.etag === etag) {
            sendCachedBody(req, res, { ...cached, cacheControl });
            return;
        }

        fs.readFile(resolvedFile, (readError, raw) => {
            if (readError) {
                sendPlain(res, 500, "Error");
                return;
            }

            const entry = {
                etag,
                contentType,
                raw,
                gzip: COMPRESSIBLE_EXTENSIONS.has(extension) && raw.length > 1024
                    ? zlib.gzipSync(raw, { level: 6 })
                    : null
            };
            staticFileCache.set(resolvedFile, entry);
            sendCachedBody(req, res, { ...entry, cacheControl });
        });
    });
}

function serveStatic(req, res, requestPath) {
    if (requestPath === "/") requestPath = "/index.html";

    if (requestPath.startsWith("/maps/")) {
        // Tilesets y sprites: caché de 1 hora (se revalida con ETag).
        serveFileFromRoot(req, res, MAPS_DIRECTORY, requestPath.slice("/maps/".length), "public, max-age=3600");
        return;
    }

    // HTML/JS/CSS: el navegador revalida siempre, pero con ETag recibe un 304 vacío.
    serveFileFromRoot(req, res, path.join(__dirname, "public"), requestPath, "no-cache");
}

function serveMapRenderData(req, res, requestPath) {
    let mapId;
    try {
        mapId = decodeURIComponent(requestPath.slice("/mapdata/".length).replace(/\.json$/, ""));
    } catch {
        sendPlain(res, 400, "Bad request");
        return;
    }

    const data = mapRenderData.get(mapId);
    if (!data) {
        sendPlain(res, 404, "Not found");
        return;
    }

    sendCachedBody(req, res, {
        etag: data.etag,
        contentType: "application/json; charset=utf-8",
        // La URL lleva la versión (?v=hash), así que puede cachearse para siempre.
        cacheControl: "public, max-age=31536000, immutable",
        raw: data.raw,
        gzip: data.gzip
    });
}

const server = http.createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
        sendPlain(res, 405, "Method not allowed");
        return;
    }

    const requestPath = String(req.url || "/").split("?")[0];

    if (requestPath === "/maps") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(Array.from(mapDefinitions.values(), publicMapOption)));
        return;
    }

    if (requestPath === "/health") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        const playerCount = Array.from(worlds.values())
            .reduce((total, world) => total + world.players.size, 0);
        res.end(JSON.stringify({ ok: true, players: playerCount, worlds: worlds.size }));
        return;
    }

    if (requestPath.startsWith("/mapdata/")) {
        serveMapRenderData(req, res, requestPath);
        return;
    }

    serveStatic(req, res, requestPath);
});

const wss = new WebSocket.Server({
    server,
    maxPayload: NETWORK.maxPayloadBytes,
    // Comprime los mensajes del juego (el estado se repite mucho y comprime muy bien).
    perMessageDeflate: {
        zlibDeflateOptions: { level: 4, memLevel: 7 },
        serverMaxWindowBits: 13,
        clientNoContextTakeover: true,
        threshold: 256,
        concurrencyLimit: 10
    }
});

wss.on("connection", socket => {
    let playerId = null;
    let world = null;
    socket.isAlive = true;

    socket.on("pong", () => {
        socket.isAlive = true;
    });

    send(socket, { type: "connected" });

    let rateWindowStart = Date.now();
    let rateWindowCount = 0;

    socket.on("message", rawMessage => {
        const now = Date.now();
        if (now - rateWindowStart >= 1000) {
            rateWindowStart = now;
            rateWindowCount = 0;
        }
        rateWindowCount += 1;
        if (rateWindowCount > NETWORK.abusiveMessagesPerSecond) {
            socket.terminate();
            return;
        }
        if (rateWindowCount > NETWORK.messagesPerSecond) return;

        let message;
        try {
            message = JSON.parse(rawMessage.toString());
        } catch {
            return;
        }

        if (!message || typeof message.type !== "string") return;

        if (message.type === "join") {
            if (playerId) return;

            const mode = message.mode === "join" ? "join" : "create";
            const requestedPassword = normalizeWorldPassword(message.password);

            if (mode === "join") {
                world = worlds.get(requestedPassword);
                if (!world) {
                    send(socket, {
                        type: "error",
                        message: "No existe un mundo con esa contraseña."
                    });
                    return;
                }
            } else {
                const password = createWorldPassword();
                world = {
                    password,
                    players: new Map(),
                    maps: createMapStates(),
                    initialMapId: null
                };
                worlds.set(password, world);
            }

            if (!world.initialMapId) {
                world.initialMapId = typeof message.mapId === "string" && mapDefinitions.has(message.mapId)
                    ? message.mapId
                    : mapDefinitions.keys().next().value;
            }

            const requestedMapId = world.initialMapId;
            const mapState = world.maps.get(requestedMapId);
            ensureMapEntities(mapState);

            playerId = createId();
            const spawn = findSpawnPosition(mapState);

            const player = {
                id: playerId,
                name: sanitizeName(message.name),
                appearance: sanitizeAppearance(message.appearance),
                x: spawn.x,
                y: spawn.y,
                direction: "down",
                moving: false,
                health: PLAYER.maxHealth,
                maxHealth: PLAYER.maxHealth,
                level: 1,
                xp: 0,
                kills: 0,
                weapon: "orb",
                weaponRanks: { orb: 1 },
                weaponCooldowns: {},
                pendingLevelUps: 0,
                deadUntil: 0,
                stamina: SPRINT.maxStamina,
                sprinting: false,
                epoch: 0,
                moveQueue: [],
                moveBudgetMs: MOVEMENT.initialBudgetMs,
                lastProcessedSeq: 0,
                lastReceivedSeq: 0,
                lastMoveAt: 0,
                exitArmed: false,
                npcTrust: {},
                lastChat: 0,
                mapId: requestedMapId,
                initialMapId: world.initialMapId,
                world,
                transitionLockedUntil: 0,
                socket
            };

            world.players.set(playerId, player);
            mapState.players.set(playerId, player);

            send(socket, {
                type: "welcome",
                id: playerId,
                worldPassword: mode === "create" ? world.password : null,
                mapId: requestedMapId,
                map: publicMap(mapState.definition),
                physics: publicPhysics(),
                enemyTypes: publicEnemyTypes(),
                tickRate: TICK_RATE,
                weapons: publicWeapons(),
                you: publicPlayer(player)
            });

            broadcastMapState(world, requestedMapId);
            broadcastSystemMessage(world, `${player.name} ha entrado en el mundo.`);
            console.log(`[JOIN] ${player.name} (${player.id})`);
            return;
        }

        if (!playerId || !world) return;
        const player = world.players.get(playerId);
        if (!player) return;

        if (message.type === "input") {
            // { s: secuencia, e: epoch, c: [[dx, dy, sprint, pasos], ...] }
            const seq = Number(message.s);
            if (!Number.isInteger(seq) || seq <= player.lastReceivedSeq) return;
            player.lastReceivedSeq = seq;

            const commands = parseMoveCommands(message.c);
            // Inputs de antes de un teletransporte/muerte: se confirman pero se descartan.
            if (!commands || message.e !== player.epoch || player.health <= 0) {
                if (player.moveQueue.length === 0) player.lastProcessedSeq = seq;
                return;
            }

            if (player.moveQueue.length >= MOVEMENT.maxQueuedMessages) player.moveQueue.shift();
            player.moveQueue.push({ seq, commands: commands.list, steps: commands.steps });
            return;
        }

        if (message.type === "interact_npc" || message.type === "npc_talk" || message.type === "npc_follow" || message.type === "npc_stop") {
            const mapState = world.maps.get(player.mapId);
            const npc = mapState.npcs.get(String(message.npcId || ""));
            if (!npc) return;

            const isMyFollower = npc.followingPlayerId === player.id;
            // Para despedir a tu acompañante no hace falta estar pegado a él
            // (puede haberse quedado atascado detrás de una pared).
            const nearby = Math.hypot(player.x - npc.x, player.y - npc.y) <= 62;
            if (!nearby && !(message.type === "npc_stop" && isMyFollower)) return;

            if (message.type === "npc_talk") {
                player.npcTrust[npc.id] = Math.min(NPC_DEFAULTS.followConfidence, (player.npcTrust[npc.id] || 0) + 1);
            }

            const trust = player.npcTrust[npc.id] || 0;
            if (message.type === "npc_follow" && trust >= NPC_DEFAULTS.followConfidence && (!npc.followingPlayerId || isMyFollower)) {
                npc.followingPlayerId = player.id;
            }

            if (message.type === "npc_stop" && isMyFollower) {
                // Se queda esperando donde está.
                npc.followingPlayerId = null;
                npc.homeX = npc.x;
                npc.homeY = npc.y;
            }

            send(socket, { type: "npc_details", npc: {
                id: npc.id, name: npc.name, message: npc.message, history: npc.history,
                personality: npc.personality, trust, requiredTrust: NPC_DEFAULTS.followConfidence,
                following: npc.followingPlayerId === player.id,
                followingOther: Boolean(npc.followingPlayerId) && npc.followingPlayerId !== player.id
            }});
            return;
        }

        if (message.type === "select_weapon") {
            const weaponId = String(message.weapon || "");
            if (!Object.hasOwn(WEAPONS, weaponId) || !player.weaponRanks[weaponId]) return;
            player.weapon = weaponId;
            return;
        }

        if (message.type === "shoot") {
            const mapState = world.maps.get(player.mapId);
            const now = Date.now();
            const weapon = WEAPONS[player.weapon];
            const lastShot = player.weaponCooldowns[player.weapon] || 0;
            if (player.health <= 0 || now - lastShot < weapon.cooldownMs) return;

            const dx = Number(message.dx);
            const dy = Number(message.dy);
            const length = Math.hypot(dx, dy);
            if (!Number.isFinite(length) || length < 0.1) return;

            player.weaponCooldowns[player.weapon] = now;
            fireWeapon(player, mapState, dx / length, dy / length, Number(message.tx), Number(message.ty), now);
            return;
        }

        if (message.type === "level_choice") {
            if (applyLevelReward(player, message.reward)) {
                send(socket, {
                    type: "reward_applied",
                    reward: message.reward,
                    player: publicPlayer(player)
                });
            }
            return;
        }

        if (message.type === "chat") {
            const now = Date.now();
            if (now - player.lastChat < PLAYER.chatCooldownMs) return;

            const text = sanitizeChat(message.text);
            if (!text) return;

            player.lastChat = now;

            broadcast(world, {
                type: "chat",
                message: {
                    id: createId(),
                    system: false,
                    playerId: player.id,
                    name: player.name,
                    text,
                    timestamp: now
                }
            });
        }
    });

    socket.on("close", () => {
        if (!playerId || !world) return;

        const player = world.players.get(playerId);
        if (!player) return;

        console.log(`[LEAVE] ${player.name} (${player.id})`);
        world.players.delete(playerId);
        const mapState = world.maps.get(player.mapId);
        mapState.players.delete(playerId);

        if (world.players.size === 0) {
            worlds.delete(world.password);
            return;
        }

        broadcastMapState(world, player.mapId);
        broadcastSystemMessage(world, `${player.name} ha salido del mundo.`);
    });

    socket.on("error", error => {
        console.error("[WS ERROR]", error.message);
    });
});

// Tick fijo: 20 actualizaciones por segundo.
let lastTick = Date.now();

const gameLoop = setInterval(() => {
    const now = Date.now();
    const elapsedMs = now - lastTick;
    const deltaSeconds = Math.min(elapsedMs / 1000, 0.1);
    lastTick = now;

    for (const world of worlds.values()) {
        for (const player of world.players.values()) {
            const mapState = world.maps.get(player.mapId);
            updatePlayerRespawn(mapState, player, now);

            if (player.health <= 0) {
                player.moving = false;
                player.moveQueue.length = 0;
                continue;
            }

            processPlayerMovement(world, player, elapsedMs, now);
        }

        for (const mapState of world.maps.values()) {
            if (mapState.players.size === 0) continue;

            updateEnemyRespawns(mapState, now);

            for (const enemy of mapState.enemies.values()) {
                updateEnemy(mapState, enemy, deltaSeconds, now);
            }

            updateNpcs(mapState, deltaSeconds, now);

            updateProjectiles(mapState, deltaSeconds, now);
            updateZones(mapState, now);
            broadcastMapState(world, mapState.definition.id);
        }
    }
}, TICK_MS);

// Heartbeat.
const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
        if (socket.isAlive === false) {
            socket.terminate();
            continue;
        }

        socket.isAlive = false;
        socket.ping();
    }
}, 30000);

server.on("error", error => {
    if (error.code === "EADDRINUSE") {
        console.error(`El puerto ${PORT} ya esta en uso.`);
        console.error("Cierra el otro servidor o arranca este con otro puerto: $env:PORT=3456; npm start");
        process.exit(1);
    }

    throw error;
});

server.listen(PORT, HOST, () => {
    console.log(`RPG server running on http://${HOST}:${PORT}`);
});

function shutdown() {
    clearInterval(gameLoop);
    clearInterval(heartbeat);
    for (const socket of wss.clients) socket.close();
    server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
