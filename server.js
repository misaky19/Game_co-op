const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");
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
    radius: 5,
    speed: 430,
    lifetimeMs: 1400,
    cooldownMs: 260
};

const PROGRESSION = {
    baseXpToNext: 30,
    xpGrowth: 18,
    healthPerLevel: 20,
    attackPerLevel: 1,
    baseDamage: 2,
    baseProjectiles: 1
};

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

function tryMove(mapDefinition, entity, dx, dy, deltaSeconds, radius = PLAYER.radius, speed = PLAYER.speed) {
    const length = Math.hypot(dx, dy);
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

    return Math.hypot(entity.x - previousX, entity.y - previousY) > 0.01;
}

function publicPlayer(player) {
    return {
        id: player.id,
        name: player.name,
        x: Number(player.x.toFixed(3)),
        y: Number(player.y.toFixed(3)),
        direction: player.direction,
        moving: player.moving,
        health: player.health,
        maxHealth: player.maxHealth,
        appearance: player.appearance,
        level: player.level,
        xp: player.xp,
        xpToNext: getXpToNextLevel(player.level),
        kills: player.kills,
        damage: player.damage,
        projectileCount: player.projectileCount,
        pendingLevelUps: player.pendingLevelUps
        ,stamina: Math.round(player.stamina)
        ,maxStamina: SPRINT.maxStamina
    };
}

function publicNpc(npc, viewerId) {
    return {
        id: npc.id,
        name: npc.name,
        x: Number(npc.x.toFixed(3)),
        y: Number(npc.y.toFixed(3)),
        radius: NPC_DEFAULTS.radius,
        color: npc.color,
        following: npc.followingPlayerId === viewerId
    };
}

function publicEnemy(enemy) {
    if (enemy.health <= 0) return null;

    return {
        id: enemy.id,
        name: enemy.type.name,
        x: Number(enemy.x.toFixed(3)),
        y: Number(enemy.y.toFixed(3)),
        state: enemy.state,
        health: enemy.health,
        maxHealth: enemy.type.health,
        type: enemy.typeId,
        ai: enemy.type.ai,
        radius: enemy.type.radius,
        color: enemy.type.color,
        shape: enemy.type.shape
    };
}

function publicProjectile(projectile) {
    return {
        id: projectile.id,
        x: Number(projectile.x.toFixed(3)),
        y: Number(projectile.y.toFixed(3)),
        color: projectile.color || "#f9d65c"
    };
}

function getXpToNextLevel(level) {
    return PROGRESSION.baseXpToNext + Math.max(0, level - 1) * PROGRESSION.xpGrowth;
}

function getEnemyXpReward(enemy) {
    return Math.max(5, Math.round(enemy.type.health * 4 + enemy.type.damage));
}

function grantXp(player, amount) {
    if (!player || amount <= 0) return false;

    player.xp += amount;
    player.kills += 1;

    let leveledUp = false;
    while (player.xp >= getXpToNextLevel(player.level)) {
        player.xp -= getXpToNextLevel(player.level);
        player.level += 1;
        player.pendingLevelUps += 1;
        leveledUp = true;
    }

    return leveledUp;
}

function applyLevelReward(player, reward) {
    if (!player || player.pendingLevelUps <= 0) return false;

    if (reward === "health") {
        player.maxHealth += PROGRESSION.healthPerLevel;
        player.health = Math.min(player.maxHealth, player.health + PROGRESSION.healthPerLevel);
    } else if (reward === "attack") {
        player.damage += PROGRESSION.attackPerLevel;
    } else if (reward === "projectiles") {
        player.projectileCount += 1;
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
    player.damage = PROGRESSION.baseDamage;
    player.projectileCount = PROGRESSION.baseProjectiles;
    player.pendingLevelUps = 0;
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
        tilesets: mapDefinition.tilesets || [],
        layers: mapDefinition.layers || [],
        animations: mapDefinition.animations || {},
        walls: mapDefinition.walls || [],
        exits: mapDefinition.exits || [],
        playableBounds: mapDefinition.playableBounds || null,
        visuals: mapDefinition.visuals || {}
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

    const visibleEnemies = Array.from(mapState.enemies.values(), publicEnemy)
        .filter(Boolean);
    const payload = {
        type: "players",
        serverTime: Date.now(),
        players: Array.from(mapState.players.values(), publicPlayer),
        enemies: visibleEnemies,
        projectiles: Array.from(mapState.projectiles.values(), publicProjectile)
    };
    for (const player of mapState.players.values()) {
        if (player.socket.readyState === WebSocket.OPEN) {
            player.socket.send(JSON.stringify({
                ...payload,
                npcs: Array.from(mapState.npcs.values(), npc => publicNpc(npc, player.id))
            }));
        }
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
            targetPlayer.input.dx = 0;
            targetPlayer.input.dy = 0;
            send(targetPlayer.socket, {
                type: "progress_reset",
                player: publicPlayer(targetPlayer)
            });
            broadcastSystemMessage({ players: mapState.players }, `${targetPlayer.name} ha caÃ­do y volverÃ¡ pronto.`);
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
    player.input.dx = 0;
    player.input.dy = 0;
    player.transitionLockedUntil = now + 500;
    send(player.socket, {
        type: "scene",
        mapId: initialMapState.definition.id,
        map: publicMap(initialMapState.definition)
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

function updateProjectiles(mapState, deltaSeconds, now) {
    for (const [projectileId, projectile] of mapState.projectiles) {
        if (now >= projectile.expiresAt) {
            mapState.projectiles.delete(projectileId);
            continue;
        }

        const moved = tryMove(
            mapState.definition,
            projectile,
            projectile.dx,
            projectile.dy,
            deltaSeconds,
            PROJECTILE.radius,
            PROJECTILE.speed
        );

        if (!moved || isBlocked(mapState.definition, projectile.x, projectile.y, PROJECTILE.radius)) {
            mapState.projectiles.delete(projectileId);
            continue;
        }

        let hitEnemy = null;
        for (const enemy of mapState.enemies.values()) {
            if (enemy.health <= 0) continue;

            if (Math.hypot(projectile.x - enemy.x, projectile.y - enemy.y) <= PROJECTILE.radius + enemy.type.radius) {
                hitEnemy = enemy;
                break;
            }
        }

        if (hitEnemy) {
            hitEnemy.health -= projectile.damage;
            mapState.projectiles.delete(projectileId);

            if (hitEnemy.health <= 0) {
                hitEnemy.health = 0;
                hitEnemy.respawnAt = hitEnemy.summoned
                    ? Infinity
                    : now + hitEnemy.type.respawnDelayMs;

                const owner = mapState.players.get(projectile.ownerId);
                if (owner) {
                    const leveledUp = grantXp(owner, getEnemyXpReward(hitEnemy));
                    if (leveledUp) {
                        send(owner.socket, {
                            type: "level_up",
                            level: owner.level,
                            pendingLevelUps: owner.pendingLevelUps
                        });
                    }
                }
            }
        }
    }
}

function createProjectile(player, mapState, dx, dy, angleOffset) {
    const cos = Math.cos(angleOffset);
    const sin = Math.sin(angleOffset);
    const shotDx = dx * cos - dy * sin;
    const shotDy = dx * sin + dy * cos;
    const projectileId = createId();
    const now = Date.now();

    mapState.projectiles.set(projectileId, {
        id: projectileId,
        ownerId: player.id,
        x: player.x + shotDx * (PLAYER.radius + 8),
        y: player.y + shotDy * (PLAYER.radius + 8),
        dx: shotDx,
        dy: shotDy,
        damage: player.damage,
        color: "#f9d65c",
        expiresAt: now + PROJECTILE.lifetimeMs
    });
}

function createNpcProjectile(npc, mapState, target) {
    const distance = Math.hypot(target.x - npc.x, target.y - npc.y);
    if (distance < 1) return;
    const dx = (target.x - npc.x) / distance;
    const dy = (target.y - npc.y) / distance;
    const id = createId();
    mapState.projectiles.set(id, {
        id,
        ownerId: npc.id,
        x: npc.x + dx * (NPC_DEFAULTS.radius + 6),
        y: npc.y + dy * (NPC_DEFAULTS.radius + 6),
        dx, dy, damage: 1, color: "#71d7ff",
        expiresAt: Date.now() + PROJECTILE.lifetimeMs
    });
}

function shootProjectiles(player, mapState, dx, dy) {
    const count = Math.max(1, player.projectileCount);
    const step = count === 1 ? 0 : Math.min(0.16, 0.72 / (count - 1));
    const startAngle = -step * (count - 1) / 2;

    for (let index = 0; index < count; index++) {
        createProjectile(player, mapState, dx, dy, startAngle + step * index);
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
    player.input.dx = 0;
    player.input.dy = 0;
    player.transitionLockedUntil = Date.now() + 500;

    send(player.socket, {
        type: "scene",
        mapId: targetMap.id,
        map: publicMap(targetMap)
    });

    return true;
}

function checkMapTransition(world, player) {
    if (Date.now() < player.transitionLockedUntil) return false;

    const mapState = world.maps.get(player.mapId);
    const exit = (mapState.definition.exits || []).find(candidate =>
        circleIntersectsRect(player.x, player.y, PLAYER.radius, candidate)
    );

    return exit ? transitionPlayer(world, player, exit) : false;
}

function serveFileFromRoot(req, res, rootDirectory, requestPath) {
    const normalized = path.posix.normalize(requestPath);
    if (normalized.includes("..")) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
    }

    const safePath = decodeURIComponent(normalized).replace(/^\/+/, "");
    const filePath = path.join(rootDirectory, safePath);
    const resolvedRoot = path.resolve(rootDirectory);
    const resolvedFile = path.resolve(filePath);

    if (resolvedFile !== resolvedRoot && !resolvedFile.startsWith(resolvedRoot + path.sep)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
    }

    fs.stat(resolvedFile, (error, stat) => {
        if (error || !stat.isFile()) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Not found");
            return;
        }

        const extension = path.extname(resolvedFile).toLowerCase();

        res.writeHead(200, {
            "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
            "Cache-Control": "no-cache"
        });

        fs.createReadStream(resolvedFile).pipe(res);
    });
}

function serveStatic(req, res) {
    let requestPath = req.url.split("?")[0];
    if (requestPath === "/") requestPath = "/index.html";

    if (requestPath.startsWith("/maps/")) {
        serveFileFromRoot(req, res, MAPS_DIRECTORY, requestPath.slice("/maps/".length));
        return;
    }

    serveFileFromRoot(req, res, path.join(__dirname, "public"), requestPath);
}

const server = http.createServer((req, res) => {
    if (req.url === "/maps") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(Array.from(mapDefinitions.values(), publicMapOption)));
        return;
    }

    if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        const playerCount = Array.from(worlds.values())
            .reduce((total, world) => total + world.players.size, 0);
        res.end(JSON.stringify({ ok: true, players: playerCount, worlds: worlds.size }));
        return;
    }
    serveStatic(req, res);
});

const wss = new WebSocket.Server({ server });

wss.on("connection", socket => {
    let playerId = null;
    let world = null;
    socket.isAlive = true;

    socket.on("pong", () => {
        socket.isAlive = true;
    });

    send(socket, { type: "connected" });

    socket.on("message", rawMessage => {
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
                damage: PROGRESSION.baseDamage,
                projectileCount: PROGRESSION.baseProjectiles,
                pendingLevelUps: 0,
                deadUntil: 0,
                input: { dx: 0, dy: 0, sprint: false },
                stamina: SPRINT.maxStamina,
                npcTrust: {},
                lastChat: 0,
                lastShot: 0,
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
                map: publicMap(mapState.definition)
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
            const dx = Number(message.dx);
            const dy = Number(message.dy);
            if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;

            player.input.dx = clamp(dx, -1, 1);
            player.input.dy = clamp(dy, -1, 1);
            player.input.sprint = Boolean(message.sprint);
            return;
        }

        if (message.type === "interact_npc") {
            const mapState = world.maps.get(player.mapId);
            const npc = mapState.npcs.get(String(message.npcId || ""));
            if (!npc || Math.hypot(player.x - npc.x, player.y - npc.y) > 62) return;
            send(socket, { type: "npc_details", npc: {
                id: npc.id, name: npc.name, message: npc.message, history: npc.history,
                personality: npc.personality, trust: player.npcTrust[npc.id] || 0, requiredTrust: NPC_DEFAULTS.followConfidence,
                following: npc.followingPlayerId === player.id
            }});
            return;
        }

        if (message.type === "npc_talk" || message.type === "npc_follow") {
            const mapState = world.maps.get(player.mapId);
            const npc = mapState.npcs.get(String(message.npcId || ""));
            if (!npc || Math.hypot(player.x - npc.x, player.y - npc.y) > 62) return;
            if (message.type === "npc_talk") player.npcTrust[npc.id] = Math.min(NPC_DEFAULTS.followConfidence, (player.npcTrust[npc.id] || 0) + 1);
            const trust = player.npcTrust[npc.id] || 0;
            if (message.type === "npc_follow" && trust >= NPC_DEFAULTS.followConfidence && (!npc.followingPlayerId || npc.followingPlayerId === player.id)) npc.followingPlayerId = player.id;
            send(socket, { type: "npc_details", npc: {
                id: npc.id, name: npc.name, message: npc.message, history: npc.history,
                personality: npc.personality, trust, requiredTrust: NPC_DEFAULTS.followConfidence,
                following: npc.followingPlayerId === player.id
            }});
            return;
        }

        if (message.type === "shoot") {
            const mapState = world.maps.get(player.mapId);
            const now = Date.now();
            if (player.health <= 0 || now - player.lastShot < PROJECTILE.cooldownMs) return;

            const dx = Number(message.dx);
            const dy = Number(message.dy);
            const length = Math.hypot(dx, dy);
            if (!Number.isFinite(length) || length < 0.1) return;

            player.lastShot = now;
            shootProjectiles(player, mapState, dx / length, dy / length);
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
    const deltaSeconds = Math.min((now - lastTick) / 1000, 0.1);
    lastTick = now;

    for (const world of worlds.values()) {
        for (const player of world.players.values()) {
            let mapState = world.maps.get(player.mapId);
            if (updatePlayerRespawn(mapState, player, now)) {
                mapState = world.maps.get(player.mapId);
            }

            if (player.health <= 0) {
                player.moving = false;
                continue;
            }

            const { dx, dy } = player.input;
            player.moving = Math.abs(dx) > 0 || Math.abs(dy) > 0;
            const sprinting = player.moving && player.input.sprint && player.stamina >= SPRINT.minimumToStart;
            if (sprinting) player.stamina = Math.max(0, player.stamina - SPRINT.drainPerSecond * deltaSeconds);
            else player.stamina = Math.min(SPRINT.maxStamina, player.stamina + SPRINT.recoverPerSecond * deltaSeconds);

            if (player.moving) {
                if (Math.abs(dx) > Math.abs(dy)) {
                    player.direction = dx > 0 ? "right" : "left";
                } else {
                    player.direction = dy > 0 ? "down" : "up";
                }

                tryMove(mapState.definition, player, dx, dy, deltaSeconds, PLAYER.radius, PLAYER.speed * (sprinting ? SPRINT.multiplier : 1));
            }

            checkMapTransition(world, player);
        }

        for (const mapState of world.maps.values()) {
            if (mapState.players.size === 0) continue;

            updateEnemyRespawns(mapState, now);

            for (const enemy of mapState.enemies.values()) {
                updateEnemy(mapState, enemy, deltaSeconds, now);
            }

            updateNpcs(mapState, deltaSeconds, now);

            updateProjectiles(mapState, deltaSeconds, now);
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
