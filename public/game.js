const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const canvasWrapper = document.getElementById("canvas-wrapper");

const loginScreen = document.getElementById("login-screen");
const gameScreen = document.getElementById("game-screen");
const loginForm = document.getElementById("login-form");
const playerNameInput = document.getElementById("player-name");
const worldModeInput = document.getElementById("world-mode");
const worldPasswordGroup = document.getElementById("world-password-group");
const worldPasswordInput = document.getElementById("world-password");
const clothingColorInput = document.getElementById("clothing-color");
const skinColorInput = document.getElementById("skin-color");
const hairColorInput = document.getElementById("hair-color");
const connectionMessage = document.getElementById("connection-message");
const connectionStatus = document.getElementById("connection-status");
const playerCount = document.getElementById("player-count");
const playerNameDisplay = document.getElementById("player-name-display");
const healthFill = document.getElementById("health-fill");
const healthValue = document.getElementById("health-value");
const dangerMessage = document.getElementById("danger-message");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const chatMessages = document.getElementById("chat-messages");
const worldPasswordDisplay = document.getElementById("world-password-display");

const joystickContainer = document.getElementById("joystick-container");
const joystickBase = document.getElementById("joystick-base");
const joystickKnob = document.getElementById("joystick-knob");
const fireButton = document.getElementById("fire-button");
const toggleChatBtn = document.getElementById("toggle-chat-btn");
const closeChatBtn = document.getElementById("close-chat-btn");
const chatSidebar = document.getElementById("chat-sidebar");

const keys = new Set();

// Estado del Joystick Virtual
const joystickState = {
    active: false,
    touchId: null,
    dx: 0,
    dy: 0
};

let mouseAim = { dx: 1, dy: 0 };

let socket = null;
let myId = null;
let myName = "";

let map = {
    width: canvas.width,
    height: canvas.height,
    walls: []
};

const players = new Map();
const enemies = new Map();
const projectiles = new Map();

let localHealth = 100;
let localMaxHealth = 100;

let localPlayer = {
    x: 600,
    y: 400,
    direction: "down"
};

let lastFrameTime = performance.now();
let lastInputSent = 0;

const INPUT_INTERVAL = 50;
const REMOTE_SMOOTHING = 12;

// Detección de pantalla táctil / móvil
function initMobileDetection() {
    const isTouchDevice = 'ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(max-width: 768px)').matches;

    if (isTouchDevice) {
        document.body.classList.add("is-touch");
    }

    window.addEventListener("touchstart", () => {
        document.body.classList.add("is-touch");
    }, { once: true, passive: true });
}

initMobileDetection();

// Eventos de Chat en Móvil (Toggle / Close)
if (toggleChatBtn) {
    toggleChatBtn.addEventListener("click", () => {
        chatSidebar.classList.toggle("open");
    });
}

if (closeChatBtn) {
    closeChatBtn.addEventListener("click", () => {
        chatSidebar.classList.remove("open");
    });
}

// Inicialización de Controles Táctiles (Joystick)
function initJoystick() {
    if (!joystickContainer || !joystickBase || !joystickKnob) return;

    function handleStart(clientX, clientY, touchId = null) {
        joystickState.active = true;
        joystickState.touchId = touchId;
        joystickContainer.classList.add("active");
        handleMove(clientX, clientY);
    }

    function handleMove(clientX, clientY) {
        if (!joystickState.active) return;

        const rect = joystickBase.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        const deltaX = clientX - centerX;
        const deltaY = clientY - centerY;

        const distance = Math.hypot(deltaX, deltaY);
        const maxRadius = rect.width / 2;

        const deadzone = 6;

        if (distance < deadzone) {
            joystickState.dx = 0;
            joystickState.dy = 0;
            joystickKnob.style.transform = `translate(0px, 0px)`;
            return;
        }

        const clampedDistance = Math.min(distance, maxRadius);
        const normX = deltaX / distance;
        const normY = deltaY / distance;

        joystickState.dx = normX * (clampedDistance / maxRadius);
        joystickState.dy = normY * (clampedDistance / maxRadius);

        const knobX = normX * clampedDistance;
        const knobY = normY * clampedDistance;

        joystickKnob.style.transform = `translate(${knobX}px, ${knobY}px)`;
    }

    function handleEnd() {
        joystickState.active = false;
        joystickState.touchId = null;
        joystickState.dx = 0;
        joystickState.dy = 0;
        joystickContainer.classList.remove("active");
        joystickKnob.style.transform = `translate(0px, 0px)`;
    }

    // Touch Events
    joystickContainer.addEventListener("touchstart", event => {
        event.preventDefault();
        if (joystickState.active) return;

        const touch = event.changedTouches[0];
        handleStart(touch.clientX, touch.clientY, touch.identifier);
    }, { passive: false });

    window.addEventListener("touchmove", event => {
        if (!joystickState.active) return;

        for (let i = 0; i < event.changedTouches.length; i++) {
            const touch = event.changedTouches[i];
            if (touch.identifier === joystickState.touchId) {
                event.preventDefault();
                handleMove(touch.clientX, touch.clientY);
                break;
            }
        }
    }, { passive: false });

    window.addEventListener("touchend", event => {
        if (!joystickState.active) return;

        for (let i = 0; i < event.changedTouches.length; i++) {
            const touch = event.changedTouches[i];
            if (touch.identifier === joystickState.touchId) {
                handleEnd();
                break;
            }
        }
    });

    window.addEventListener("touchcancel", event => {
        if (!joystickState.active) return;

        for (let i = 0; i < event.changedTouches.length; i++) {
            const touch = event.changedTouches[i];
            if (touch.identifier === joystickState.touchId) {
                handleEnd();
                break;
            }
        }
    });

    // Mouse Events (Para probar joystick con ratón en escritorio)
    let isMouseDown = false;

    joystickContainer.addEventListener("mousedown", event => {
        if (event.button !== 0) return;
        isMouseDown = true;
        handleStart(event.clientX, event.clientY);
    });

    window.addEventListener("mousemove", event => {
        if (isMouseDown && joystickState.active) {
            handleMove(event.clientX, event.clientY);
        }
    });

    window.addEventListener("mouseup", () => {
        if (isMouseDown) {
            isMouseDown = false;
            handleEnd();
        }
    });
}

initJoystick();

function sendShoot(direction) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;

    socket.send(JSON.stringify({
        type: "shoot",
        dx: direction.dx,
        dy: direction.dy
    }));
}

function getNearestEnemyDirection() {
    let nearestEnemy = null;
    let nearestDistance = Infinity;

    for (const enemy of enemies.values()) {
        const distance = Math.hypot(
            enemy.renderX - localPlayer.x,
            enemy.renderY - localPlayer.y
        );

        if (distance < nearestDistance) {
            nearestEnemy = enemy;
            nearestDistance = distance;
        }
    }

    if (!nearestEnemy) return null;

    const dx = nearestEnemy.renderX - localPlayer.x;
    const dy = nearestEnemy.renderY - localPlayer.y;
    const length = Math.hypot(dx, dy);

    return length > 0 ? { dx: dx / length, dy: dy / length } : null;
}

fireButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    event.stopPropagation();

    if (document.body.classList.contains("is-touch")) {
        const direction = getNearestEnemyDirection();
        if (direction) sendShoot(direction);
    }
});

canvas.addEventListener("mousedown", event => {
    if (event.button !== 0 || document.body.classList.contains("is-touch")) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const targetX = (event.clientX - rect.left) * scaleX;
    const targetY = (event.clientY - rect.top) * scaleY;
    const dx = targetX - localPlayer.x;
    const dy = targetY - localPlayer.y;
    const length = Math.hypot(dx, dy);

    if (length < 1) return;

    mouseAim = { dx: dx / length, dy: dy / length };
    sendShoot(mouseAim);
});

worldModeInput.addEventListener("change", () => {
    const joiningWorld = worldModeInput.value === "join";
    worldPasswordGroup.classList.toggle("hidden", !joiningWorld);
    worldPasswordInput.required = joiningWorld;

    if (!joiningWorld) worldPasswordInput.value = "";
});

loginForm.addEventListener("submit", event => {
    event.preventDefault();

    const name = playerNameInput.value.trim().slice(0, 16);
    if (!name) return;

    const mode = worldModeInput.value;
    const worldPassword = worldPasswordInput.value.trim().toUpperCase();
    const appearance = {
        clothing: clothingColorInput.value,
        skin: skinColorInput.value,
        hair: hairColorInput.value
    };

    if (mode === "join" && !worldPassword) return;

    myName = name;
    connect(mode, worldPassword, appearance);
});

chatForm.addEventListener("submit", event => {
    event.preventDefault();
    sendChat();
});

window.addEventListener("keydown", event => {
    const target = event.target;
    const isTextField = target instanceof HTMLElement && (
        target.matches("input, textarea, select") ||
        target.isContentEditable
    );

    if (isTextField) return;

    const key = event.key.toLowerCase();

    if ([
        "arrowup", "arrowdown", "arrowleft", "arrowright",
        "w", "a", "s", "d"
    ].includes(key)) {
        event.preventDefault();
    }

    if (
        key === "enter" &&
        document.activeElement !== chatInput &&
        !gameScreen.classList.contains("hidden")
    ) {
        event.preventDefault();
        chatInput.focus();
        return;
    }

    keys.add(key);
});

window.addEventListener("keyup", event => {
    keys.delete(event.key.toLowerCase());
});

window.addEventListener("blur", () => keys.clear());

function getWebSocketUrl() {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}`;
}

function connect(mode, worldPassword, appearance) {
    connectionMessage.textContent = "Conectando...";
    connectionStatus.textContent = "Conectando...";
    connectionStatus.style.color = "#e0b66b";

    socket = new WebSocket(getWebSocketUrl());

    socket.addEventListener("open", () => {
        connectionMessage.textContent = "Conectado. Entrando al mundo...";

        socket.send(JSON.stringify({
            type: "join",
            name: myName,
            mode,
            password: worldPassword,
            appearance
        }));
    });

    socket.addEventListener("message", event => {
        let message;

        try {
            message = JSON.parse(event.data);
        } catch {
            return;
        }

        handleServerMessage(message);
    });

    socket.addEventListener("close", () => {
        if (gameScreen.classList.contains("hidden")) return;

        connectionStatus.textContent = "Desconectado";
        connectionStatus.style.color = "#ff8f8f";
        connectionMessage.textContent =
            "Conexión perdida. Recarga la página para volver a entrar.";
    });

    socket.addEventListener("error", () => {
        connectionMessage.textContent =
            "No se ha podido conectar con el servidor.";
    });
}

function handleServerMessage(message) {
    if (message.type === "connected") return;

    if (message.type === "error") {
        connectionMessage.textContent = message.message;
        if (socket) socket.close();
        return;
    }

    if (message.type === "welcome") {
        myId = message.id;

        if (message.map) map = message.map;

        loginScreen.classList.add("hidden");
        gameScreen.classList.remove("hidden");

        playerNameDisplay.textContent = `Jugador: ${myName}`;
        connectionStatus.textContent = "Conectado";
        connectionStatus.style.color = "#77df9a";

        if (message.worldPassword) {
            worldPasswordDisplay.textContent = `${message.worldPassword}`;
            worldPasswordDisplay.classList.remove("hidden");
        }

        return;
    }

    if (message.type === "players") {
        updatePlayersFromServer(message.players);
        updateEnemiesFromServer(message.enemies || []);
        updateProjectilesFromServer(message.projectiles || []);
        return;
    }

    if (message.type === "chat") {
        addChatMessage(message.message);
    }
}

function updatePlayersFromServer(serverPlayers) {
    const receivedIds = new Set();

    for (const serverPlayer of serverPlayers) {
        receivedIds.add(serverPlayer.id);

        let player = players.get(serverPlayer.id);

        if (!player) {
            player = {
                ...serverPlayer,
                serverX: serverPlayer.x,
                serverY: serverPlayer.y,
                renderX: serverPlayer.x,
                renderY: serverPlayer.y
            };

            players.set(serverPlayer.id, player);
        } else {
            player.serverX = serverPlayer.x;
            player.serverY = serverPlayer.y;
            player.direction = serverPlayer.direction;
            player.moving = serverPlayer.moving;
            player.name = serverPlayer.name;
            player.appearance = serverPlayer.appearance;
            player.health = serverPlayer.health;
            player.maxHealth = serverPlayer.maxHealth;
        }

        if (serverPlayer.id === myId) {
            localHealth = serverPlayer.health;
            localMaxHealth = serverPlayer.maxHealth;
            updateHealthDisplay();

            const distance = Math.hypot(
                localPlayer.x - serverPlayer.x,
                localPlayer.y - serverPlayer.y
            );

            if (distance > 100) {
                localPlayer.x = serverPlayer.x;
                localPlayer.y = serverPlayer.y;
            } else {
                localPlayer.x += (serverPlayer.x - localPlayer.x) * 0.08;
                localPlayer.y += (serverPlayer.y - localPlayer.y) * 0.08;
            }

            localPlayer.direction = serverPlayer.direction;
        }
    }

    for (const id of players.keys()) {
        if (!receivedIds.has(id)) players.delete(id);
    }

    playerCount.textContent =
        `${players.size} ${players.size === 1 ? "jugador" : "jugadores"}`;
}

function updateEnemiesFromServer(serverEnemies) {
    const receivedIds = new Set();

    for (const serverEnemy of serverEnemies) {
        receivedIds.add(serverEnemy.id);

        let enemy = enemies.get(serverEnemy.id);
        if (!enemy) {
            enemy = {
                ...serverEnemy,
                serverX: serverEnemy.x,
                serverY: serverEnemy.y,
                renderX: serverEnemy.x,
                renderY: serverEnemy.y
            };
            enemies.set(serverEnemy.id, enemy);
        } else {
            enemy.serverX = serverEnemy.x;
            enemy.serverY = serverEnemy.y;
            enemy.state = serverEnemy.state;
            enemy.health = serverEnemy.health;
            enemy.maxHealth = serverEnemy.maxHealth;
        }
    }

    for (const id of enemies.keys()) {
        if (!receivedIds.has(id)) enemies.delete(id);
    }
}

function updateProjectilesFromServer(serverProjectiles) {
    const receivedIds = new Set();

    for (const serverProjectile of serverProjectiles) {
        receivedIds.add(serverProjectile.id);

        let projectile = projectiles.get(serverProjectile.id);
        if (!projectile) {
            projectile = {
                ...serverProjectile,
                serverX: serverProjectile.x,
                serverY: serverProjectile.y,
                renderX: serverProjectile.x,
                renderY: serverProjectile.y
            };
            projectiles.set(serverProjectile.id, projectile);
        } else {
            projectile.serverX = serverProjectile.x;
            projectile.serverY = serverProjectile.y;
        }
    }

    for (const id of projectiles.keys()) {
        if (!receivedIds.has(id)) projectiles.delete(id);
    }
}

function updateHealthDisplay() {
    const healthPercent = Math.max(0, Math.min(100, localHealth / localMaxHealth * 100));
    healthFill.style.width = `${healthPercent}%`;
    healthValue.textContent = `${localHealth} / ${localMaxHealth}`;
    dangerMessage.classList.toggle("hidden", localHealth > 0);
}

function getInput() {
    let dx = 0;
    let dy = 0;

    // Entrada de Teclado
    if (keys.has("arrowleft") || keys.has("a")) dx -= 1;
    if (keys.has("arrowright") || keys.has("d")) dx += 1;
    if (keys.has("arrowup") || keys.has("w")) dy -= 1;
    if (keys.has("arrowdown") || keys.has("s")) dy += 1;

    // Entrada de Joystick Virtual
    if (joystickState.active) {
        dx += joystickState.dx;
        dy += joystickState.dy;
    }

    const length = Math.hypot(dx, dy);

    if (length > 1) {
        dx /= length;
        dy /= length;
    }

    return { dx, dy };
}

function update(delta) {
    if (!myId || !socket || socket.readyState !== WebSocket.OPEN) return;

    const input = getInput();

    const moving =
        Math.abs(input.dx) > 0 ||
        Math.abs(input.dy) > 0;

    // Predicción local.
    if (moving) {
        const speed = 180;

        localPlayer.x += input.dx * speed * delta;
        localPlayer.y += input.dy * speed * delta;

        localPlayer.x = Math.max(16, Math.min(map.width - 16, localPlayer.x));
        localPlayer.y = Math.max(16, Math.min(map.height - 16, localPlayer.y));

        if (Math.abs(input.dx) > Math.abs(input.dy)) {
            localPlayer.direction = input.dx > 0 ? "right" : "left";
        } else {
            localPlayer.direction = input.dy > 0 ? "down" : "up";
        }
    }

    // Enviamos intención, no posición.
    const now = performance.now();

    if (now - lastInputSent >= INPUT_INTERVAL) {
        socket.send(JSON.stringify({
            type: "input",
            dx: input.dx,
            dy: input.dy
        }));

        lastInputSent = now;
    }

    // Suavizado de jugadores remotos.
    for (const player of players.values()) {
        if (player.id === myId) continue;

        const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);

        player.renderX +=
            (player.serverX - player.renderX) * smoothing;

        player.renderY +=
            (player.serverY - player.renderY) * smoothing;
    }

    for (const enemy of enemies.values()) {
        const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);
        enemy.renderX += (enemy.serverX - enemy.renderX) * smoothing;
        enemy.renderY += (enemy.serverY - enemy.renderY) * smoothing;
    }

    for (const projectile of projectiles.values()) {
        const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);
        projectile.renderX += (projectile.serverX - projectile.renderX) * smoothing;
        projectile.renderY += (projectile.serverY - projectile.renderY) * smoothing;
    }
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const camera = getCameraTranslation();
    ctx.save();
    ctx.translate(camera.x, camera.y);

    drawWorld();

    for (const enemy of enemies.values()) {
        drawEnemy(enemy);
    }

    for (const projectile of projectiles.values()) {
        drawProjectile(projectile);
    }

    const orderedPlayers = Array.from(players.values())
        .sort((a, b) => {
            const ay = a.id === myId ? localPlayer.y : a.renderY;
            const by = b.id === myId ? localPlayer.y : b.renderY;
            return ay - by;
        });

    for (const player of orderedPlayers) {
        if (player.id === myId) {
            drawPlayer({
                ...player,
                x: localPlayer.x,
                y: localPlayer.y,
                direction: localPlayer.direction
            });
        } else {
            drawPlayer({
                ...player,
                x: player.renderX,
                y: player.renderY
            });
        }
    }

    ctx.restore();
}

function getCameraTranslation() {
    if (!document.body.classList.contains("is-touch")) {
        return { x: 0, y: 0 };
    }

    const canvasRect = canvas.getBoundingClientRect();
    const wrapperRect = canvasWrapper.getBoundingClientRect();
    const scale = canvasRect.height / canvas.height;
    const visibleWorldWidth = scale > 0
        ? wrapperRect.width / scale
        : canvas.width;
    const visibleWorldHeight = canvas.height;

    const minCameraX = Math.min(visibleWorldWidth / 2, map.width / 2);
    const maxCameraX = Math.max(map.width - visibleWorldWidth / 2, map.width / 2);
    const minCameraY = Math.min(visibleWorldHeight / 2, map.height / 2);
    const maxCameraY = Math.max(map.height - visibleWorldHeight / 2, map.height / 2);

    const cameraX = Math.max(minCameraX, Math.min(maxCameraX, localPlayer.x));
    const cameraY = Math.max(minCameraY, Math.min(maxCameraY, localPlayer.y));

    return {
        x: canvas.width / 2 - cameraX,
        y: canvas.height / 2 - cameraY
    };
}

function drawEnemy(enemy) {
    const x = enemy.renderX;
    const y = enemy.renderY;

    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.beginPath();
    ctx.ellipse(x, y + 13, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = enemy.state === "chase" ? "#ff536b" : "#b23a48";
    ctx.beginPath();
    ctx.arc(x, y, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffccd2";
    ctx.beginPath();
    ctx.arc(x - 5, y - 3, 3, 0, Math.PI * 2);
    ctx.arc(x + 5, y - 3, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#401822";
    ctx.fillRect(x - 7, y + 4, 14, 3);

    const healthText = `${enemy.health} / ${enemy.maxHealth}`;
    ctx.font = "bold 11px system-ui";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
    ctx.fillRect(x - 25, y - 31, 50, 14);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(healthText, x, y - 21);
}

function drawProjectile(projectile) {
    ctx.fillStyle = "#f8d66d";
    ctx.beginPath();
    ctx.arc(projectile.renderX, projectile.renderY, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 238, 158, 0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
}

function drawWorld() {
    ctx.fillStyle = "#5d9650";
    ctx.fillRect(0, 0, map.width, map.height);

    ctx.fillStyle = "#659c57";

    for (let y = 0; y < map.height; y += 32) {
        for (let x = 0; x < map.width; x += 32) {
            if ((x / 32 + y / 32) % 2 === 0) {
                ctx.fillRect(x, y, 32, 32);
            }
        }
    }

    ctx.fillStyle = "#c4a36f";
    ctx.fillRect(0, 370, map.width, 60);
    ctx.fillRect(570, 0, 60, map.height);

    ctx.fillStyle = "#d0b37f";
    ctx.beginPath();
    ctx.arc(600, 400, 110, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#778da6";
    ctx.beginPath();
    ctx.arc(600, 400, 30, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#a9d6df";
    ctx.beginPath();
    ctx.arc(600, 400, 21, 0, Math.PI * 2);
    ctx.fill();

    for (const wall of map.walls) drawWall(wall);

    const trees = [
        [70,70], [400,100], [800,80], [1140,70],
        [70,350], [1130,350], [70,730], [400,730],
        [800,730], [1140,730]
    ];

    for (const [x, y] of trees) drawTree(x, y);
}

function drawWall(wall) {
    ctx.fillStyle = "#4c3c36";
    ctx.fillRect(wall.x, wall.y, wall.w, wall.h);

    ctx.fillStyle = "#6c564a";
    ctx.fillRect(
        wall.x + 5,
        wall.y + 5,
        wall.w - 10,
        wall.h - 10
    );
}

function drawTree(x, y) {
    ctx.fillStyle = "#60452f";
    ctx.fillRect(x - 7, y + 12, 14, 28);

    ctx.fillStyle = "#315f35";
    ctx.beginPath();
    ctx.arc(x, y, 27, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#3e7740";

    ctx.beginPath();
    ctx.arc(x - 10, y - 8, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x + 12, y - 6, 17, 0, Math.PI * 2);
    ctx.fill();
}

function drawPlayer(player) {
    const x = player.x;
    const y = player.y;

    ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
    ctx.beginPath();
    ctx.ellipse(x, y + 15, 16, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = player.appearance?.clothing || "#536dfe";

    ctx.fillRect(x - 11, y - 6, 22, 25);

    ctx.fillStyle = player.appearance?.skin || "#e5b58c";
    ctx.beginPath();
    ctx.arc(x, y - 18, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = player.appearance?.hair || "#3b2d27";
    ctx.beginPath();
    ctx.arc(x, y - 22, 10, Math.PI, Math.PI * 2);
    ctx.fill();

    ctx.font = "bold 13px system-ui";
    ctx.textAlign = "center";

    const textWidth = ctx.measureText(player.name).width;

    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(
        x - textWidth / 2 - 5,
        y - 55,
        textWidth + 10,
        18
    );

    ctx.fillStyle = "#ffffff";
    ctx.fillText(player.name, x, y - 41);
}

function sendChat() {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;

    const text = chatInput.value.trim().slice(0, 160);
    if (!text) return;

    socket.send(JSON.stringify({
        type: "chat",
        text
    }));

    chatInput.value = "";
    chatInput.focus();
}

function addChatMessage(message) {
    const element = document.createElement("div");
    element.className = "chat-message";

    if (message.system) {
        element.classList.add("system");
        element.textContent = message.text;
    } else {
        const name = document.createElement("span");
        name.className = "chat-name";
        name.textContent = `${message.name}:`;

        const text = document.createElement("span");
        text.className = "chat-text";
        text.textContent = ` ${message.text}`;

        element.appendChild(name);
        element.appendChild(text);
    }

    chatMessages.appendChild(element);

    while (chatMessages.children.length > 100) {
        chatMessages.removeChild(chatMessages.firstChild);
    }

    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function gameLoop(now) {
    const delta = Math.min(
        (now - lastFrameTime) / 1000,
        0.05
    );

    lastFrameTime = now;

    update(delta);
    draw();

    requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);
