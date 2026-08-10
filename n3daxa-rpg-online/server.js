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
    maxNameLength: 16,
    maxChatLength: 160,
    chatCooldownMs: 700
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

const players = new Map();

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

function sanitizeName(value) {
    if (typeof value !== "string") return "Jugador";
    const name = value.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, PLAYER.maxNameLength);
    return name || "Jugador";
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

function isBlocked(x, y) {
    if (x - PLAYER.radius < 0) return true;
    if (y - PLAYER.radius < 0) return true;
    if (x + PLAYER.radius > MAP.width) return true;
    if (y + PLAYER.radius > MAP.height) return true;
    return MAP.walls.some(wall => circleIntersectsRect(x, y, PLAYER.radius, wall));
}

function isSpawnAvailable(x, y) {
    if (isBlocked(x, y)) return false;
    for (const player of players.values()) {
        if (Math.hypot(player.x - x, player.y - y) < PLAYER.radius * 3) return false;
    }
    return true;
}

function findSpawnPosition() {
    const candidates = [
        [600,400],[560,400],[640,400],[600,360],[600,440],
        [520,400],[680,400],[520,360],[680,360],[520,440],[680,440]
    ];
    for (const [x, y] of candidates) {
        if (isSpawnAvailable(x, y)) return { x, y };
    }
    return MAP.spawn;
}

function tryMove(player, dx, dy, deltaSeconds) {
    const length = Math.hypot(dx, dy);
    if (length > 1) {
        dx /= length;
        dy /= length;
    }

    const distance = PLAYER.speed * deltaSeconds;
    const nextX = player.x + dx * distance;
    const nextY = player.y + dy * distance;

    if (!isBlocked(nextX, player.y)) player.x = nextX;
    if (!isBlocked(player.x, nextY)) player.y = nextY;

    player.x = clamp(player.x, PLAYER.radius, MAP.width - PLAYER.radius);
    player.y = clamp(player.y, PLAYER.radius, MAP.height - PLAYER.radius);
}

function publicPlayer(player) {
    return {
        id: player.id,
        name: player.name,
        x: Number(player.x.toFixed(3)),
        y: Number(player.y.toFixed(3)),
        direction: player.direction,
        moving: player.moving
    };
}

function send(socket, payload) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function broadcast(payload) {
    const data = JSON.stringify(payload);
    for (const socket of wss.clients) {
        if (socket.readyState === WebSocket.OPEN) socket.send(data);
    }
}

function broadcastPlayers() {
    broadcast({
        type: "players",
        serverTime: Date.now(),
        players: Array.from(players.values(), publicPlayer)
    });
}

function broadcastSystemMessage(text) {
    broadcast({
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
        res.end(JSON.stringify({ ok: true, players: players.size }));
        return;
    }
    serveStatic(req, res);
});

const wss = new WebSocket.Server({ server });

wss.on("connection", socket => {
    let playerId = null;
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

            playerId = createId();
            const spawn = findSpawnPosition();

            const player = {
                id: playerId,
                name: sanitizeName(message.name),
                x: spawn.x,
                y: spawn.y,
                direction: "down",
                moving: false,
                input: { dx: 0, dy: 0 },
                lastChat: 0
            };

            players.set(playerId, player);

            send(socket, {
                type: "welcome",
                id: playerId,
                map: {
                    width: MAP.width,
                    height: MAP.height,
                    walls: MAP.walls
                }
            });

            broadcastPlayers();
            broadcastSystemMessage(`${player.name} ha entrado en el mundo.`);
            console.log(`[JOIN] ${player.name} (${player.id})`);
            return;
        }

        if (!playerId) return;
        const player = players.get(playerId);
        if (!player) return;

        if (message.type === "input") {
            const dx = Number(message.dx);
            const dy = Number(message.dy);
            if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;

            player.input.dx = clamp(dx, -1, 1);
            player.input.dy = clamp(dy, -1, 1);
            return;
        }

        if (message.type === "chat") {
            const now = Date.now();
            if (now - player.lastChat < PLAYER.chatCooldownMs) return;

            const text = sanitizeChat(message.text);
            if (!text) return;

            player.lastChat = now;

            broadcast({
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
        if (!playerId) return;

        const player = players.get(playerId);
        if (!player) return;

        console.log(`[LEAVE] ${player.name} (${player.id})`);
        players.delete(playerId);
        broadcastPlayers();
        broadcastSystemMessage(`${player.name} ha salido del mundo.`);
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

    for (const player of players.values()) {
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

    broadcastPlayers();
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
