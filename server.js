const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const WebSocket = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const TICK_RATE = 20;
const TICK_MS = 1000 / TICK_RATE;

const PLAYER = {
    radius: 16,
    speed: 180,
    maxHealth: 100,
    respawnDelayMs: 1800,
    maxNameLength: 16,
    maxChatLength: 160,
    chatCooldownMs: 700
};

const ENEMY = {
    radius: 14,
    speed: 62,
    chaseSpeed: 92,
    maxHealth: 10,
    respawnDelayMs: 60000,
    aggroRadius: 170,
    leashRadius: 260,
    patrolRadius: 105,
    contactDamage: 12,
    attackCooldownMs: 850,
    count: 6
};

const PROJECTILE = {
    radius: 5,
    speed: 430,
    lifetimeMs: 1400,
    damage: 1,
    cooldownMs: 260
};

const ENEMY_ZONES = [
    { x: 250, y: 210 },
    { x: 950, y: 210 },
    { x: 250, y: 590 },
    { x: 950, y: 590 },
    { x: 380, y: 400 },
    { x: 820, y: 400 }
];

const WORLD_PASSWORD_LENGTH = 6;

const APPEARANCE_COLORS = {
    clothing: new Set(["#536dfe", "#e05a6f", "#42b883", "#e0a458", "#b86bce"]),
    skin: new Set(["#e5b58c", "#c9855b", "#8f573f", "#f0c7a4"]),
    hair: new Set(["#3b2d27", "#171717", "#d6a33d", "#a94b3c", "#d9d9d9"])
};

const MAP = {
    width: 1200,
    height: 800,
    spawn: { x: 600, y: 400 },
    walls: [
        { x: 120, y: 100, w: 220, h: 40 },
        { x: 860, y: 100, w: 220, h: 40 },
        { x: 120, y: 660, w: 220, h: 40 },
        { x: 860, y: 660, w: 220, h: 40 },
        { x: 120, y: 100, w: 40, h: 180 },
        { x: 1040, y: 100, w: 40, h: 180 },
        { x: 120, y: 520, w: 40, h: 180 },
        { x: 1040, y: 520, w: 40, h: 180 },
        { x: 430, y: 260, w: 340, h: 40 },
        { x: 430, y: 500, w: 340, h: 40 }
    ]
};

const worlds = new Map();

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

function randomBetween(min, max) {
    return min + Math.random() * (max - min);
}

function createEnemy(zone) {
    const angle = Math.random() * Math.PI * 2;
    const distance = randomBetween(0, ENEMY.patrolRadius * 0.65);

    return {
        id: createId(),
        x: zone.x + Math.cos(angle) * distance,
        y: zone.y + Math.sin(angle) * distance,
        spawnX: zone.x + Math.cos(angle) * distance,
        spawnY: zone.y + Math.sin(angle) * distance,
        homeX: zone.x,
        homeY: zone.y,
        targetX: zone.x,
        targetY: zone.y,
        state: "patrol",
        health: ENEMY.maxHealth,
        respawnAt: 0,
        lastAttack: 0
    };
}

function createWorldEnemies() {
    return new Map(
        ENEMY_ZONES.slice(0, ENEMY.count).map(zone => {
            const enemy = createEnemy(zone);
            return [enemy.id, enemy];
        })
    );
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

function circleIntersectsRect(cx, cy, radius, rect) {
    const closestX = clamp(cx, rect.x, rect.x + rect.w);
    const closestY = clamp(cy, rect.y, rect.y + rect.h);
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < radius * radius;
}

function isBlocked(x, y, radius = PLAYER.radius) {
    if (x - radius < 0) return true;
    if (y - radius < 0) return true;
    if (x + radius > MAP.width) return true;
    if (y + radius > MAP.height) return true;
    return MAP.walls.some(wall => circleIntersectsRect(x, y, radius, wall));
}

function isSpawnAvailable(world, x, y) {
    if (isBlocked(x, y)) return false;
    for (const player of world.players.values()) {
        if (Math.hypot(player.x - x, player.y - y) < PLAYER.radius * 3) return false;
    }
    return true;
}

function findSpawnPosition(world) {
    const candidates = [
        [600,400],[560,400],[640,400],[600,360],[600,440],
        [520,400],[680,400],[520,360],[680,360],[520,440],[680,440]
    ];
    for (const [x, y] of candidates) {
        if (isSpawnAvailable(world, x, y)) return { x, y };
    }
    return MAP.spawn;
}

function tryMove(entity, dx, dy, deltaSeconds, radius = PLAYER.radius, speed = PLAYER.speed) {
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

    if (!isBlocked(nextX, entity.y, radius)) entity.x = nextX;
    if (!isBlocked(entity.x, nextY, radius)) entity.y = nextY;

    entity.x = clamp(entity.x, radius, MAP.width - radius);
    entity.y = clamp(entity.y, radius, MAP.height - radius);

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
        maxHealth: PLAYER.maxHealth,
        appearance: player.appearance
    };
}

function publicEnemy(enemy) {
    if (enemy.health <= 0) return null;

    return {
        id: enemy.id,
        x: Number(enemy.x.toFixed(3)),
        y: Number(enemy.y.toFixed(3)),
        state: enemy.state,
        health: enemy.health,
        maxHealth: ENEMY.maxHealth
    };
}

function publicProjectile(projectile) {
    return {
        id: projectile.id,
        x: Number(projectile.x.toFixed(3)),
        y: Number(projectile.y.toFixed(3))
    };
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

function broadcastPlayers(world) {
    const visibleEnemies = Array.from(world.enemies.values(), publicEnemy)
        .filter(Boolean);

    broadcast(world, {
        type: "players",
        serverTime: Date.now(),
        players: Array.from(world.players.values(), publicPlayer),
        enemies: visibleEnemies,
        projectiles: Array.from(world.projectiles.values(), publicProjectile)
    });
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

function choosePatrolTarget(enemy) {
    for (let attempt = 0; attempt < 8; attempt++) {
        const angle = Math.random() * Math.PI * 2;
        const distance = randomBetween(25, ENEMY.patrolRadius);
        const targetX = enemy.homeX + Math.cos(angle) * distance;
        const targetY = enemy.homeY + Math.sin(angle) * distance;

        if (!isBlocked(targetX, targetY, ENEMY.radius)) {
            enemy.targetX = targetX;
            enemy.targetY = targetY;
            return;
        }
    }

    enemy.targetX = enemy.homeX;
    enemy.targetY = enemy.homeY;
}

function findClosestPlayer(world, enemy) {
    let closestPlayer = null;
    let closestDistance = Infinity;

    for (const player of world.players.values()) {
        if (player.health <= 0) continue;

        const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
        if (distance < closestDistance) {
            closestPlayer = player;
            closestDistance = distance;
        }
    }

    return { player: closestPlayer, distance: closestDistance };
}

function updateEnemy(world, enemy, deltaSeconds, now) {
    if (enemy.health <= 0) return;

    const distanceFromHome = Math.hypot(enemy.x - enemy.homeX, enemy.y - enemy.homeY);
    const { player: targetPlayer, distance: playerDistance } = findClosestPlayer(world, enemy);
    const canChase = targetPlayer &&
        playerDistance <= ENEMY.aggroRadius &&
        Math.hypot(targetPlayer.x - enemy.homeX, targetPlayer.y - enemy.homeY) <= ENEMY.leashRadius;

    if (canChase) {
        enemy.state = "chase";
        const moved = tryMove(
            enemy,
            targetPlayer.x - enemy.x,
            targetPlayer.y - enemy.y,
            deltaSeconds,
            ENEMY.radius,
            ENEMY.chaseSpeed
        );

        if (!moved) {
            enemy.state = "patrol";
            choosePatrolTarget(enemy);
        }
    } else {
        if (enemy.state === "chase" || distanceFromHome > ENEMY.leashRadius) {
            enemy.state = "patrol";
            enemy.targetX = enemy.homeX;
            enemy.targetY = enemy.homeY;
        }

        if (Math.hypot(enemy.x - enemy.targetX, enemy.y - enemy.targetY) < 12) {
            choosePatrolTarget(enemy);
        }

        const moved = tryMove(
            enemy,
            enemy.targetX - enemy.x,
            enemy.targetY - enemy.y,
            deltaSeconds,
            ENEMY.radius,
            ENEMY.speed
        );

        if (!moved) choosePatrolTarget(enemy);
    }

    if (targetPlayer && playerDistance <= PLAYER.radius + ENEMY.radius && now - enemy.lastAttack >= ENEMY.attackCooldownMs) {
        enemy.lastAttack = now;
        targetPlayer.health = Math.max(0, targetPlayer.health - ENEMY.contactDamage);

        if (targetPlayer.health === 0) {
            targetPlayer.deadUntil = now + PLAYER.respawnDelayMs;
            targetPlayer.input.dx = 0;
            targetPlayer.input.dy = 0;
            broadcastSystemMessage(world, `${targetPlayer.name} ha caído y volverá pronto.`);
        }
    }
}

function updateEnemyRespawns(world, now) {
    for (const enemy of world.enemies.values()) {
        if (enemy.health > 0 || now < enemy.respawnAt) continue;

        enemy.x = enemy.spawnX;
        enemy.y = enemy.spawnY;
        enemy.targetX = enemy.homeX;
        enemy.targetY = enemy.homeY;
        enemy.state = "patrol";
        enemy.health = ENEMY.maxHealth;
        enemy.respawnAt = 0;
    }
}

function updatePlayerRespawn(world, player, now) {
    if (player.health > 0 || now < player.deadUntil) return;

    const spawn = findSpawnPosition(world);
    player.x = spawn.x;
    player.y = spawn.y;
    player.health = PLAYER.maxHealth;
    player.deadUntil = 0;
    broadcastSystemMessage(world, `${player.name} ha vuelto al mundo.`);
}

function updateProjectiles(world, deltaSeconds, now) {
    for (const [projectileId, projectile] of world.projectiles) {
        if (now >= projectile.expiresAt) {
            world.projectiles.delete(projectileId);
            continue;
        }

        const moved = tryMove(
            projectile,
            projectile.dx,
            projectile.dy,
            deltaSeconds,
            PROJECTILE.radius,
            PROJECTILE.speed
        );

        if (!moved || isBlocked(projectile.x, projectile.y, PROJECTILE.radius)) {
            world.projectiles.delete(projectileId);
            continue;
        }

        let hitEnemy = null;
        for (const enemy of world.enemies.values()) {
            if (enemy.health <= 0) continue;

            if (Math.hypot(projectile.x - enemy.x, projectile.y - enemy.y) <= PROJECTILE.radius + ENEMY.radius) {
                hitEnemy = enemy;
                break;
            }
        }

        if (hitEnemy) {
            hitEnemy.health -= PROJECTILE.damage;
            world.projectiles.delete(projectileId);

            if (hitEnemy.health <= 0) {
                hitEnemy.health = 0;
                hitEnemy.respawnAt = now + ENEMY.respawnDelayMs;
            }
        }
    }
}

function serveStatic(req, res) {
    let requestPath = req.url.split("?")[0];
    if (requestPath === "/") requestPath = "/index.html";

    const normalized = path.posix.normalize(requestPath);
    if (normalized.includes("..")) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
    }

    const filePath = path.join(__dirname, "public", normalized);

    fs.stat(filePath, (error, stat) => {
        if (error || !stat.isFile()) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Not found");
            return;
        }

        const extension = path.extname(filePath).toLowerCase();

        res.writeHead(200, {
            "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
            "Cache-Control": "no-cache"
        });

        fs.createReadStream(filePath).pipe(res);
    });
}

const server = http.createServer((req, res) => {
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
                    enemies: createWorldEnemies(),
                    projectiles: new Map()
                };
                worlds.set(password, world);
            }

            playerId = createId();
            const spawn = findSpawnPosition(world);

            const player = {
                id: playerId,
                name: sanitizeName(message.name),
                appearance: sanitizeAppearance(message.appearance),
                x: spawn.x,
                y: spawn.y,
                direction: "down",
                moving: false,
                health: PLAYER.maxHealth,
                deadUntil: 0,
                input: { dx: 0, dy: 0 },
                lastChat: 0,
                lastShot: 0,
                socket
            };

            world.players.set(playerId, player);

            send(socket, {
                type: "welcome",
                id: playerId,
                worldPassword: mode === "create" ? world.password : null,
                map: {
                    width: MAP.width,
                    height: MAP.height,
                    walls: MAP.walls
                }
            });

            broadcastPlayers(world);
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
            return;
        }

        if (message.type === "shoot") {
            const now = Date.now();
            if (player.health <= 0 || now - player.lastShot < PROJECTILE.cooldownMs) return;

            const dx = Number(message.dx);
            const dy = Number(message.dy);
            const length = Math.hypot(dx, dy);
            if (!Number.isFinite(length) || length < 0.1) return;

            player.lastShot = now;
            const projectileId = createId();
            world.projectiles.set(projectileId, {
                id: projectileId,
                x: player.x + dx / length * (PLAYER.radius + 8),
                y: player.y + dy / length * (PLAYER.radius + 8),
                dx: dx / length,
                dy: dy / length,
                expiresAt: now + PROJECTILE.lifetimeMs
            });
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

        if (world.players.size === 0) {
            worlds.delete(world.password);
            return;
        }

        broadcastPlayers(world);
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
        updateEnemyRespawns(world, now);

        for (const player of world.players.values()) {
            updatePlayerRespawn(world, player, now);

            if (player.health <= 0) {
                player.moving = false;
                continue;
            }

            const { dx, dy } = player.input;
            player.moving = Math.abs(dx) > 0 || Math.abs(dy) > 0;

            if (player.moving) {
                if (Math.abs(dx) > Math.abs(dy)) {
                    player.direction = dx > 0 ? "right" : "left";
                } else {
                    player.direction = dy > 0 ? "down" : "up";
                }

                tryMove(player, dx, dy, deltaSeconds);
            }
        }

        for (const enemy of world.enemies.values()) {
            updateEnemy(world, enemy, deltaSeconds, now);
        }

        updateProjectiles(world, deltaSeconds, now);

        /*
         * Enemy contact can happen after movement, so test it again here
         * before broadcasting the authoritative state for this tick.
         */
        for (const player of world.players.values()) {
            updatePlayerRespawn(world, player, now);
        }

        broadcastPlayers(world);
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
