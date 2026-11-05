const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const canvasWrapper = document.getElementById("canvas-wrapper");

const loginScreen = document.getElementById("login-screen");
const gameScreen = document.getElementById("game-screen");
const loginForm = document.getElementById("login-form");
const playerNameInput = document.getElementById("player-name");
const worldModeInput = document.getElementById("world-mode");
const mapSelect = document.getElementById("map-select");
const cameraZoomInput = document.getElementById("camera-zoom");
const cameraZoomValue = document.getElementById("camera-zoom-value");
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
const levelValue = document.getElementById("level-value");
const combatStats = document.getElementById("combat-stats");
const xpFill = document.getElementById("xp-fill");
const xpValue = document.getElementById("xp-value");
const staminaFill = document.getElementById("stamina-fill");
const staminaValue = document.getElementById("stamina-value");
const killsValue = document.getElementById("kills-value");
const dangerMessage = document.getElementById("danger-message");
const levelUpPanel = document.getElementById("level-up-panel");
const levelUpMessage = document.getElementById("level-up-message");
const levelUpButtons = document.querySelectorAll("[data-reward]");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const chatMessages = document.getElementById("chat-messages");
const worldPasswordDisplay = document.getElementById("world-password-display");

const joystickContainer = document.getElementById("joystick-container");
const joystickBase = document.getElementById("joystick-base");
const joystickKnob = document.getElementById("joystick-knob");
const fireButton = document.getElementById("fire-button");
const sprintButton = document.getElementById("sprint-button");
const npcPanel = document.getElementById("npc-panel");
const closeNpcBtn = document.getElementById("close-npc-btn");
const npcName = document.getElementById("npc-name");
const npcMessage = document.getElementById("npc-message");
const npcHistory = document.getElementById("npc-history");
const npcTrust = document.getElementById("npc-trust");
const npcTalkBtn = document.getElementById("npc-talk-btn");
const npcFollowBtn = document.getElementById("npc-follow-btn");
const npcDeclineBtn = document.getElementById("npc-decline-btn");
const toggleChatBtn = document.getElementById("toggle-chat-btn");
const closeChatBtn = document.getElementById("close-chat-btn");
const chatSidebar = document.getElementById("chat-sidebar");
const mapPreviewArt = document.getElementById("map-preview-art");
const mapPreviewImage = document.getElementById("map-preview-image");
const previewMapName = document.getElementById("preview-map-name");
const previewDescription = document.getElementById("preview-description");
const previewDifficulty = document.getElementById("preview-difficulty");
const previewZone = document.getElementById("preview-zone");
const previewWorldType = document.getElementById("preview-world-type");
const previewTypeChip = document.getElementById("preview-type-chip");
const mapPreviewList = document.getElementById("map-preview-list");

const keys = new Set();
const VIEWPORT_WIDTH = 1200;
const VIEWPORT_HEIGHT = 800;
const CAMERA_ZOOM_MIN = 1;
const CAMERA_ZOOM_MAX = 2.5;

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
let mapOptions = [];

let map = {
    width: canvas.width,
    height: canvas.height,
    walls: []
};

const players = new Map();
const enemies = new Map();
const npcs = new Map();
const projectiles = new Map();

let localHealth = 100;
let localMaxHealth = 100;
let localStamina = 100;
let localMaxStamina = 100;
let sprintTouchActive = false;
let activeNpcId = null;
let activeNpcDetails = null;
let npcDialogueIndex = 0;
let localProgression = {
    level: 1,
    xp: 0,
    xpToNext: 30,
    kills: 0,
    damage: 2,
    projectileCount: 1,
    pendingLevelUps: 0
};

let localPlayer = {
    x: 600,
    y: 400,
    direction: "down"
};

let cameraZoom = 2.0; //1.5 antes
let currentCamera = {
    x: 0,
    y: 0,
    zoom: cameraZoom,
    worldX: 0,
    worldY: 0,
    visibleWorldWidth: VIEWPORT_WIDTH / cameraZoom,
    visibleWorldHeight: VIEWPORT_HEIGHT / cameraZoom
};

const tileImageCache = new Map();
const playerSpriteImages = new Map();
const tintedPlayerSpriteCache = new Map();
let currentMapRender = {
    id: null,
    tilesets: new Map(),
    hasTileLayers: false,
    staticCanvas: null,
    staticReady: false,
    animatedTiles: []
};

let lastFrameTime = performance.now();
let lastInputSent = 0;

const INPUT_INTERVAL = 50;
const REMOTE_SMOOTHING = 12;
const PLAYER_SPRITE_COLUMNS = 3;
const PLAYER_SPRITE_ROWS = 4;
const PLAYER_SPRITE_WIDTH = 16;
const PLAYER_SPRITE_HEIGHT = 17;
const PLAYER_SPRITE_SCALE = 1;
const PLAYER_ANIMATION_MS = 140;
const DIRECTION_SPRITE_ROWS = {
    down: 0,
    right: 1,
    up: 2,
    left: 3
};
const PLAYER_PALETTE = {
    clothing: new Map([
        ["#13c51c", 1],
        ["#16961c", 0.72],
        ["#355873", 0.55]
    ]),
    skin: new Map([
        ["#e2ad7e", 1],
        ["#c97c67", 0.86],
        ["#895135", 0.58]
    ]),
    hair: new Map([
        ["#6a4c22", 1.08],
        ["#4a2b00", 0.76],
        ["#321d00", 0.52]
    ])
};
let lastSentInput = { dx: 0, dy: 0, sprint: false };

async function loadMapOptions() {
    try {
        const response = await fetch("/maps");
        if (!response.ok) throw new Error("No se pudieron cargar los mapas");

        const maps = await response.json();
        mapOptions = maps;
        mapSelect.replaceChildren();

        for (const mapOption of maps) {
            const option = document.createElement("option");
            option.value = mapOption.id;
            option.textContent = mapOption.name;
            mapSelect.appendChild(option);
        }
        updateMapPreview(mapSelect.value);
    } catch {
        mapSelect.replaceChildren();
        const option = document.createElement("option");
        option.value = "pradera";
        option.textContent = "Mapa principal";
        mapSelect.appendChild(option);
        mapOptions = [{ id: "pradera", name: "Mapa principal", description: "Un territorio por explorar.", difficulty: "Media", type: "Aventura", startingZone: "Punto de llegada", background: "#5d9650" }];
        updateMapPreview("pradera");
    }
}

function updateMapPreview(mapId) {
    const selected = mapOptions.find(option => option.id === mapId) || mapOptions[0];
    if (!selected) return;
    previewMapName.textContent = selected.name;
    previewDescription.textContent = selected.description;
    previewDifficulty.textContent = `✧ Dificultad: ${selected.difficulty}`;
    previewZone.textContent = `⌖ Zona inicial: ${selected.startingZone}`;
    previewWorldType.textContent = `♜ Tipo: ${selected.type}`;
    previewTypeChip.textContent = selected.type;
    mapPreviewArt.style.background = selected.background;
    mapPreviewImage.src = selected.thumbnail || "";
    mapPreviewImage.hidden = !selected.thumbnail;
    mapPreviewList.replaceChildren(...mapOptions.map(option => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `map-preview-card${option.id === selected.id ? " active" : ""}`;
        button.style.background = option.thumbnail ? `center / cover url(${JSON.stringify(option.thumbnail)})` : option.background;
        button.textContent = option.name;
        button.addEventListener("click", () => { mapSelect.value = option.id; updateMapPreview(option.id); });
        return button;
    }));
}

mapSelect.addEventListener("change", () => updateMapPreview(mapSelect.value));

for (const button of document.querySelectorAll("[data-preview-mode]")) {
    button.addEventListener("click", () => {
        document.querySelectorAll("[data-preview-mode]").forEach(item => item.classList.toggle("active", item === button));
        loginScreen.classList.toggle("preview-mobile", button.dataset.previewMode === "mobile");
    });
}

loadMapOptions();
loadPlayerSprites();

canvas.width = VIEWPORT_WIDTH;
canvas.height = VIEWPORT_HEIGHT;
configureRenderingContext(ctx);
updateCameraZoomFromInput();

if (cameraZoomInput) {
    cameraZoomInput.addEventListener("input", updateCameraZoomFromInput);
}

function clampValue(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function configureRenderingContext(renderContext) {
    renderContext.imageSmoothingEnabled = false;
    renderContext.webkitImageSmoothingEnabled = false;
    renderContext.mozImageSmoothingEnabled = false;
    renderContext.msImageSmoothingEnabled = false;
}

function loadPlayerSprites() {
    for (let row = 0; row < PLAYER_SPRITE_ROWS; row++) {
        for (let column = 0; column < PLAYER_SPRITE_COLUMNS; column++) {
            const key = getPlayerSpriteKey(column, row);
            playerSpriteImages.set(key, loadTileImage(`/maps/sprite_${column}_${row}.png`));
        }
    }
}

function getPlayerSpriteKey(column, row) {
    return `${column},${row}`;
}

function updateCameraZoomFromInput() {
    const requestedZoom = Number(cameraZoomInput?.value);
    cameraZoom = clampValue(
        Number.isFinite(requestedZoom) ? requestedZoom : 1.5,
        CAMERA_ZOOM_MIN,
        CAMERA_ZOOM_MAX
    );

    if (cameraZoomValue) cameraZoomValue.textContent = `${cameraZoom.toFixed(2).replace(/\.?0+$/, "")}x`;
}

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

for (const button of levelUpButtons) {
    button.addEventListener("click", () => {
        sendLevelChoice(button.dataset.reward);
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

function sendLevelChoice(reward) {
    if (!socket || socket.readyState !== WebSocket.OPEN || !reward) return;

    socket.send(JSON.stringify({
        type: "level_choice",
        reward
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
    const screenX = (event.clientX - rect.left) * scaleX;
    const screenY = (event.clientY - rect.top) * scaleY;
    const targetX = (screenX - currentCamera.x) / currentCamera.zoom;
    const targetY = (screenY - currentCamera.y) / currentCamera.zoom;
    const clickedNpc = getNpcAt(targetX, targetY);
    if (clickedNpc) {
        requestNpcInteraction(clickedNpc.id);
        return;
    }
    const dx = targetX - localPlayer.x;
    const dy = targetY - localPlayer.y;
    const length = Math.hypot(dx, dy);

    if (length < 1) return;

    mouseAim = { dx: dx / length, dy: dy / length };
    sendShoot(mouseAim);
});

canvas.addEventListener("pointerup", event => {
    if (!document.body.classList.contains("is-touch")) return;
    const rect = canvas.getBoundingClientRect();
    const targetX = ((event.clientX - rect.left) * canvas.width / rect.width - currentCamera.x) / currentCamera.zoom;
    const targetY = ((event.clientY - rect.top) * canvas.height / rect.height - currentCamera.y) / currentCamera.zoom;
    const clickedNpc = getNpcAt(targetX, targetY);
    if (clickedNpc) requestNpcInteraction(clickedNpc.id);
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
    const mapId = mapSelect.value;
    const worldPassword = worldPasswordInput.value.trim().toUpperCase();
    const appearance = {
        clothing: clothingColorInput.value,
        skin: skinColorInput.value,
        hair: hairColorInput.value
    };

    if (mode === "join" && !worldPassword) return;

    myName = name;
    connect(mode, worldPassword, appearance, mapId);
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

function interactWithNearestNpc() {
    let nearest = null;
    let distance = Infinity;
    for (const npc of npcs.values()) {
        const current = Math.hypot(npc.renderX - localPlayer.x, npc.renderY - localPlayer.y);
        if (current < distance) { nearest = npc; distance = current; }
    }
    if (nearest && distance <= 62) requestNpcInteraction(nearest.id);
}

function getNpcAt(worldX, worldY) {
    for (const npc of npcs.values()) {
        if (Math.hypot(npc.renderX - worldX, npc.renderY - worldY) <= (npc.radius || 10) + 12) return npc;
    }
    return null;
}

function requestNpcInteraction(npcId) {
    if (!socket || socket.readyState !== WebSocket.OPEN || !npcId) return;
    socket.send(JSON.stringify({ type: "interact_npc", npcId }));
}

function sendNpcAction(type) {
    if (!socket || socket.readyState !== WebSocket.OPEN || !activeNpcId) return;
    socket.send(JSON.stringify({ type, npcId: activeNpcId }));
}

window.addEventListener("keydown", event => {
    if (event.key.toLowerCase() === "e" && !event.repeat) interactWithNearestNpc();
});

if (closeNpcBtn) closeNpcBtn.addEventListener("click", () => npcPanel.classList.add("hidden"));
if (npcTalkBtn) npcTalkBtn.addEventListener("click", () => {
    if (!activeNpcDetails || npcDialogueIndex >= activeNpcDetails.message.length - 1) return;
    npcDialogueIndex += 1;
    sendNpcAction("npc_talk");
    showNpcDetails(activeNpcDetails);
});
if (npcFollowBtn) npcFollowBtn.addEventListener("click", () => sendNpcAction("npc_follow"));
if (npcDeclineBtn) npcDeclineBtn.addEventListener("click", () => npcPanel.classList.add("hidden"));
if (sprintButton) {
    const setSprintTouch = active => { sprintTouchActive = active; sprintButton.classList.toggle("active", active); };
    sprintButton.addEventListener("pointerdown", event => { event.preventDefault(); setSprintTouch(true); });
    ["pointerup", "pointercancel", "pointerleave"].forEach(type => sprintButton.addEventListener(type, () => setSprintTouch(false)));
}

window.addEventListener("blur", () => keys.clear());

function getWebSocketUrl() {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}`;
}

function connect(mode, worldPassword, appearance, mapId) {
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
            appearance,
            mapId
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

        setCurrentMap(message.map);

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

    if (message.type === "scene") {
        setCurrentMap(message.map);
        players.clear();
        enemies.clear();
        npcs.clear();
        projectiles.clear();
        return;
    }

    if (message.type === "players") {
        updatePlayersFromServer(message.players);
        updateEnemiesFromServer(message.enemies || []);
        updateNpcsFromServer(message.npcs || []);
        updateProjectilesFromServer(message.projectiles || []);
        return;
    }

    if (message.type === "npc_details") {
        showNpcDetails(message.npc);
        return;
    }

    if (message.type === "level_up") {
        localProgression.level = message.level || localProgression.level;
        localProgression.pendingLevelUps = message.pendingLevelUps || localProgression.pendingLevelUps;
        updateProgressionDisplay();
        return;
    }

    if (message.type === "reward_applied") {
        if (message.player) updateLocalProgression(message.player);
        return;
    }

    if (message.type === "progress_reset") {
        if (message.player) {
            localHealth = message.player.health;
            localMaxHealth = message.player.maxHealth;
            updateHealthDisplay();
            updateLocalProgression(message.player);
        }
        return;
    }

    if (message.type === "chat") {
        addChatMessage(message.message);
    }
}

// function setCurrentMap(nextMap) {
//     if (!nextMap) return;

//     map = nextMap;
//     canvas.width = VIEWPORT_WIDTH;
//     canvas.height = VIEWPORT_HEIGHT;
//     configureRenderingContext(ctx);
//     prepareMapRender(map);
// }
function setCurrentMap(nextMap) {
    if (!nextMap) return;

    map = nextMap;
    resizeCanvas(); // <-- Ajusta el ancho y alto del canvas al tamaño real
    prepareMapRender(map);
}

function prepareMapRender(nextMap) {
    const tilesets = new Map();

    for (const tileset of nextMap.tilesets || []) {
        if (!tileset || !tileset.id) continue;
        const src = tileset.src || tileset.path || tileset.name;
        if (!src) continue;

        tilesets.set(tileset.id, {
            ...tileset,
            image: loadTileImage(src)
        });
    }

    currentMapRender = {
        id: nextMap.id || null,
        tilesets,
        hasTileLayers: (nextMap.layers || []).some(layer =>
            layer &&
            layer.visible !== false &&
            layer.data &&
            Object.keys(layer.data).length > 0
        ),
        staticCanvas: null,
        staticReady: false,
        animatedTiles: []
    };
}

function loadTileImage(src) {
    if (tileImageCache.has(src)) return tileImageCache.get(src);

    const image = new Image();
    image.loaded = false;
    image.addEventListener("load", () => {
        image.loaded = true;
    });
    image.addEventListener("error", () => {
        image.failed = true;
    });
    image.src = src;
    tileImageCache.set(src, image);
    return image;
}

function getLocalMovementBounds() {
    if (map.playableBounds) return map.playableBounds;

    return {
        x: 0,
        y: 0,
        w: map.width,
        h: map.height
    };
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
            player.level = serverPlayer.level;
            player.xp = serverPlayer.xp;
            player.xpToNext = serverPlayer.xpToNext;
            player.kills = serverPlayer.kills;
            player.damage = serverPlayer.damage;
            player.projectileCount = serverPlayer.projectileCount;
            player.pendingLevelUps = serverPlayer.pendingLevelUps;
        }

        if (serverPlayer.id === myId) {
            localHealth = serverPlayer.health;
            localMaxHealth = serverPlayer.maxHealth;
            localStamina = serverPlayer.stamina ?? localStamina;
            localMaxStamina = serverPlayer.maxStamina ?? localMaxStamina;
            updateHealthDisplay();
            updateLocalProgression(serverPlayer);

            const distance = Math.hypot(
                localPlayer.x - serverPlayer.x,
                localPlayer.y - serverPlayer.y
            );

            // REEMPLAZA EL IF/ELSE POR ESTE:
            if (distance > 60) {
                // Solo salto si hay desincronización crítica (teleport o lag spike)
                localPlayer.x = serverPlayer.x;
                localPlayer.y = serverPlayer.y;
            } else if (distance > 3) {
                // ZONA MUERTA: Si la diferencia es menor a 3px (contra una pared o al detenerse),
                // IGNORAMOS la corrección para evitar el tirón o rebote elástico.
                // Solo corregimos suavemente si la discrepancia es real (> 3px):
                localPlayer.x += (serverPlayer.x - localPlayer.x) * 0.12;
                localPlayer.y += (serverPlayer.y - localPlayer.y) * 0.12;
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
            enemy.type = serverEnemy.type;
            enemy.ai = serverEnemy.ai;
            enemy.name = serverEnemy.name;
            enemy.radius = serverEnemy.radius;
            enemy.color = serverEnemy.color;
            enemy.shape = serverEnemy.shape;
        }
    }

    for (const id of enemies.keys()) {
        if (!receivedIds.has(id)) enemies.delete(id);
    }
}

function updateNpcsFromServer(serverNpcs) {
    const receivedIds = new Set();
    for (const serverNpc of serverNpcs) {
        receivedIds.add(serverNpc.id);
        const npc = npcs.get(serverNpc.id) || { id: serverNpc.id, renderX: serverNpc.x, renderY: serverNpc.y };
        Object.assign(npc, serverNpc, { serverX: serverNpc.x, serverY: serverNpc.y });
        npcs.set(npc.id, npc);
    }
    for (const id of npcs.keys()) if (!receivedIds.has(id)) npcs.delete(id);
}

function showNpcDetails(npc) {
    if (!npc || !npcPanel) return;
    if (activeNpcId !== npc.id) npcDialogueIndex = 0;
    activeNpcId = npc.id;
    activeNpcDetails = npc;
    npcName.textContent = npc.name;
    const dialogue = npc.message || [];
    npcDialogueIndex = Math.min(npcDialogueIndex, Math.max(0, dialogue.length - 1));
    npcMessage.textContent = dialogue[npcDialogueIndex] || "No tiene nada que decir ahora.";
    npcHistory.textContent = npc.history || "";
    npcTrust.textContent = npc.following ? "Te acompaña y luchará contigo." : `Confianza: ${npc.trust} / ${npc.requiredTrust}. Habla de nuevo para ganarla.`;
    if (npcTalkBtn) {
        npcTalkBtn.disabled = npcDialogueIndex >= dialogue.length - 1;
        npcTalkBtn.textContent = npcDialogueIndex >= dialogue.length - 1 ? "Fin del diálogo" : "Hablar";
    }
    if (npcFollowBtn) {
        npcFollowBtn.disabled = Boolean(npc.following) || npc.trust < npc.requiredTrust;
        npcFollowBtn.textContent = npc.following ? "Te está siguiendo" : "Pedir que me siga";
    }
    npcPanel.classList.remove("hidden");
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
    const staminaPercent = Math.max(0, Math.min(100, localStamina / Math.max(1, localMaxStamina) * 100));
    if (staminaFill) staminaFill.style.width = `${staminaPercent}%`;
    if (staminaValue) staminaValue.textContent = `${Math.round(localStamina)} / ${localMaxStamina}`;
    dangerMessage.classList.toggle("hidden", localHealth > 0);
}

function updateLocalProgression(player) {
    localProgression = {
        level: player.level ?? localProgression.level,
        xp: player.xp ?? localProgression.xp,
        xpToNext: player.xpToNext ?? localProgression.xpToNext,
        kills: player.kills ?? localProgression.kills,
        damage: player.damage ?? localProgression.damage,
        projectileCount: player.projectileCount ?? localProgression.projectileCount,
        pendingLevelUps: player.pendingLevelUps ?? localProgression.pendingLevelUps
    };

    updateProgressionDisplay();
}

function updateProgressionDisplay() {
    const xpToNext = Math.max(1, localProgression.xpToNext);
    const xpPercent = Math.max(0, Math.min(100, localProgression.xp / xpToNext * 100));
    const pending = localProgression.pendingLevelUps;

    levelValue.textContent = `Nivel ${localProgression.level}`;
    combatStats.textContent = `Ataque ${localProgression.damage} | Bolas ${localProgression.projectileCount}`;
    xpFill.style.width = `${xpPercent}%`;
    xpValue.textContent = `XP ${localProgression.xp} / ${xpToNext}`;
    killsValue.textContent = `${localProgression.kills} ${localProgression.kills === 1 ? "baja" : "bajas"}`;
    levelUpPanel.classList.toggle("hidden", pending <= 0);

    if (pending > 0) {
        levelUpMessage.textContent = pending === 1
            ? "Elige una recompensa."
            : `Elige una recompensa. Quedan ${pending}.`;
    }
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

    return { dx, dy, sprint: (keys.has("shift") || sprintTouchActive) && localStamina > 0 };
}

function canMoveTo(targetX, targetY, radius = 6) {
    const bounds = getLocalMovementBounds();

    if (targetX - radius < bounds.x) return false;
    if (targetY - radius < bounds.y) return false;
    if (targetX + radius > bounds.x + bounds.w) return false;
    if (targetY + radius > bounds.y + bounds.h) return false;

    for (const wall of map.walls || []) {
        const closestX = Math.max(wall.x, Math.min(targetX, wall.x + wall.w));
        const closestY = Math.max(wall.y, Math.min(targetY, wall.y + wall.h));

        const distX = targetX - closestX;
        const distY = targetY - closestY;

        if (distX * distX + distY * distY < radius * radius) {
            return false;
        }
    }
    return true;
}

// function update(delta) {
//     if (!myId || !socket || socket.readyState !== WebSocket.OPEN) return;

//     const input = getInput();

//     const moving =
//         Math.abs(input.dx) > 0 ||
//         Math.abs(input.dy) > 0;

//     // Predicción local.
//     if (moving) {
//         const speed = 180;

//         localPlayer.x += input.dx * speed * delta;
//         localPlayer.y += input.dy * speed * delta;

//         const bounds = getLocalMovementBounds();
//         localPlayer.x = Math.max(bounds.x + 6, Math.min(bounds.x + bounds.w - 6, localPlayer.x));
//         localPlayer.y = Math.max(bounds.y + 6, Math.min(bounds.y + bounds.h - 6, localPlayer.y));

//         if (Math.abs(input.dx) > Math.abs(input.dy)) {
//             localPlayer.direction = input.dx > 0 ? "right" : "left";
//         } else {
//             localPlayer.direction = input.dy > 0 ? "down" : "up";
//         }
//     }

//     // Enviamos intención, no posición.
//     const now = performance.now();

//     if (now - lastInputSent >= INPUT_INTERVAL) {
//         socket.send(JSON.stringify({
//             type: "input",
//             dx: input.dx,
//             dy: input.dy
//         }));

//         lastInputSent = now;
//     }

//     // Suavizado de jugadores remotos.
//     for (const player of players.values()) {
//         if (player.id === myId) continue;

//         const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);

//         player.renderX +=
//             (player.serverX - player.renderX) * smoothing;

//         player.renderY +=
//             (player.serverY - player.renderY) * smoothing;
//     }

//     for (const enemy of enemies.values()) {
//         const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);
//         enemy.renderX += (enemy.serverX - enemy.renderX) * smoothing;
//         enemy.renderY += (enemy.serverY - enemy.renderY) * smoothing;
//     }

//     for (const projectile of projectiles.values()) {
//         const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);
//         projectile.renderX += (projectile.serverX - projectile.renderX) * smoothing;
//         projectile.renderY += (projectile.serverY - projectile.renderY) * smoothing;
//     }
// }

function update(delta) {
    if (!myId || !socket || socket.readyState !== WebSocket.OPEN) return;

    const input = getInput();
    const moving = Math.abs(input.dx) > 0 || Math.abs(input.dy) > 0;

    // Movimiento local con colisión
    if (moving) {
        const speed = input.sprint ? 279 : 180;
        const radius = 6;

        const moveStepX = input.dx * speed * delta;
        const moveStepY = input.dy * speed * delta;

        // Si el paso completo cabe, avanza. Si choca, no avanza (se frena en seco)
        if (canMoveTo(localPlayer.x + moveStepX, localPlayer.y, radius)) {
            localPlayer.x += moveStepX;
        }
        if (canMoveTo(localPlayer.x, localPlayer.y + moveStepY, radius)) {
            localPlayer.y += moveStepY;
        }

        if (Math.abs(input.dx) > Math.abs(input.dy)) {
            localPlayer.direction = input.dx > 0 ? "right" : "left";
        } else {
            localPlayer.direction = input.dy > 0 ? "down" : "up";
        }
    }

    // ENVÍO DE INPUT INTELIGENTE (Solución clave al rebote al soltar teclas):
    const now = performance.now();
    const inputChanged = input.dx !== lastSentInput.dx || input.dy !== lastSentInput.dy || input.sprint !== lastSentInput.sprint;

    // Si soltaste la tecla (o cambiaste de dirección), enviamos INMEDIATAMENTE
    // sin esperar al intervalo de 50ms para que el servidor no siga caminando de más:
    if (inputChanged || now - lastInputSent >= INPUT_INTERVAL) {
        socket.send(JSON.stringify({
            type: "input",
            dx: input.dx,
            dy: input.dy,
            sprint: input.sprint
        }));

        lastInputSent = now;
        lastSentInput = { dx: input.dx, dy: input.dy, sprint: input.sprint };
    }

    // Suavizado de entidades remotas...
    for (const player of players.values()) {
        if (player.id === myId) continue;
        const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);
        player.renderX += (player.serverX - player.renderX) * smoothing;
        player.renderY += (player.serverY - player.renderY) * smoothing;
    }

    for (const enemy of enemies.values()) {
        const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);
        enemy.renderX += (enemy.serverX - enemy.renderX) * smoothing;
        enemy.renderY += (enemy.serverY - enemy.renderY) * smoothing;
    }

    for (const npc of npcs.values()) {
        const smoothing = 1 - Math.exp(-REMOTE_SMOOTHING * delta);
        npc.renderX += (npc.serverX - npc.renderX) * smoothing;
        npc.renderY += (npc.serverY - npc.renderY) * smoothing;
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
    currentCamera = camera;
    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    drawWorld();

    for (const enemy of enemies.values()) {
        drawEnemy(enemy);
    }
    for (const npc of npcs.values()) drawNpc(npc);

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

function drawNpc(npc) {
    const x = npc.renderX;
    const y = npc.renderY;
    ctx.fillStyle = "rgba(0,0,0,.25)";
    ctx.beginPath(); ctx.ellipse(x, y + 8, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = npc.following ? "#f4c95d" : npc.color || "#76b8d8";
    ctx.beginPath(); ctx.arc(x, y, npc.radius || 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "9px system-ui"; ctx.textAlign = "center";
    ctx.fillText(npc.following ? `${npc.name} ★` : npc.name, x, y - 16);
}

function getCameraTranslation() {
    const zoom = clampValue(cameraZoom, CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX);
    const visibleWorldWidth = canvas.width / zoom;
    const visibleWorldHeight = canvas.height / zoom;

    let cameraX, cameraY;

    // Solo limitamos si el mapa es más ancho que la ventana visible:
    const bounds = getLocalMovementBounds();
    if (bounds.w > visibleWorldWidth) {
        const minCameraX = visibleWorldWidth / 2;
        const maxCameraX = bounds.w - visibleWorldWidth / 2;
        cameraX = bounds.x + clampValue(localPlayer.x - bounds.x, minCameraX, maxCameraX);
    } else {
        // Si el mapa es pequeño, centramos el mapa directamente
        cameraX = bounds.x + bounds.w / 2;
    }

    // Solo limitamos si el mapa es más alto que la ventana visible:
    if (bounds.h > visibleWorldHeight) {
        const minCameraY = visibleWorldHeight / 2;
        const maxCameraY = bounds.h - visibleWorldHeight / 2;
        cameraY = bounds.y + clampValue(localPlayer.y - bounds.y, minCameraY, maxCameraY);
    } else {
        cameraY = bounds.y + bounds.h / 2;
    }

    return {
        x: Math.round(canvas.width / 2 - cameraX * zoom),
        y: Math.round(canvas.height / 2 - cameraY * zoom),
        zoom,
        worldX: cameraX - visibleWorldWidth / 2,
        worldY: cameraY - visibleWorldHeight / 2,
        visibleWorldWidth,
        visibleWorldHeight
    };
}

function drawEnemy(enemy) {
    const x = enemy.renderX;
    const y = enemy.renderY;
    const radius = enemy.radius || 14;
    const color = enemy.state === "chase" ? "#ff536b" : enemy.color || "#b23a48";

    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.beginPath();
    ctx.ellipse(x, y + radius - 1, radius + 1, Math.max(5, radius * 0.42), 0, 0, Math.PI * 2);
    ctx.fill();

    if (enemy.shape === "boss") {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#2a1022";
        ctx.beginPath();
        ctx.arc(x - radius * 0.38, y - radius * 0.18, radius * 0.16, 0, Math.PI * 2);
        ctx.arc(x + radius * 0.38, y - radius * 0.18, radius * 0.16, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#ffd36d";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, radius + 6, 0.15, Math.PI * 1.85);
        ctx.stroke();

        ctx.fillStyle = "#ffd36d";
        ctx.beginPath();
        ctx.moveTo(x - radius * 0.55, y - radius * 0.9);
        ctx.lineTo(x - radius * 0.18, y - radius * 1.45);
        ctx.lineTo(x + radius * 0.04, y - radius * 0.82);
        ctx.lineTo(x + radius * 0.32, y - radius * 1.5);
        ctx.lineTo(x + radius * 0.62, y - radius * 0.9);
        ctx.closePath();
        ctx.fill();
    } else if (enemy.shape === "sentinel") {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y - radius - 3);
        ctx.lineTo(x + radius + 4, y + radius - 2);
        ctx.lineTo(x - radius - 4, y + radius - 2);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#d9d2ff";
        ctx.beginPath();
        ctx.arc(x, y - 1, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#382f5a";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x - 8, y + 8);
        ctx.lineTo(x + 8, y + 8);
        ctx.stroke();
    } else if (enemy.shape === "wanderer") {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(x, y, radius * 0.85, radius * 1.12, -0.25, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#d9fff0";
        ctx.beginPath();
        ctx.arc(x - 4, y - 4, 2.7, 0, Math.PI * 2);
        ctx.arc(x + 5, y - 2, 2.7, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#1c4d3a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x + 1, y + 5, 5, 0.15, Math.PI - 0.15);
        ctx.stroke();
    } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#ffccd2";
        ctx.beginPath();
        ctx.arc(x - 5, y - 3, 3, 0, Math.PI * 2);
        ctx.arc(x + 5, y - 3, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#401822";
        ctx.fillRect(x - 7, y + 4, 14, 3);
    }

    const healthText = `${enemy.health} / ${enemy.maxHealth}`;
    ctx.font = "bold 11px system-ui";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
    ctx.fillRect(x - 25, y - radius - 18, 50, 14);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(healthText, x, y - radius - 8);
}
function drawProjectile(projectile) {
    ctx.fillStyle = projectile.color || "#f8d66d";
    ctx.beginPath();
    ctx.arc(projectile.renderX, projectile.renderY, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 238, 158, 0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
}

// function drawWorld() {
//     ctx.fillStyle = currentMapRender.hasTileLayers
//         ? "#000000"
//         : map.visuals?.background || "#5d9650";
//     fillVisibleWorldRect();

//     if (currentMapRender.hasTileLayers) {
//         if (ensureStaticMapCache()) {
//             drawStaticMapCache();
//             drawAnimatedTiles();
//         } else {
//             drawTileLayers();
//         }
//     } else {
//         drawFallbackGroundPattern();
//     }

//     for (const wall of map.walls) {
//         if (!rectIntersectsCamera(wall.x, wall.y, wall.w, wall.h, 24)) continue;
//         if (!currentMapRender.hasTileLayers) drawWall(wall);
//     }

//     for (const exit of map.exits || []) {
//         if (!rectIntersectsCamera(exit.x, exit.y, exit.w, exit.h, 24)) continue;
//         ctx.fillStyle = "rgba(116, 223, 154, 0.55)";
//         ctx.fillRect(exit.x, exit.y, exit.w, exit.h);
//     }
// }
function drawWorld() {
    ctx.fillStyle = currentMapRender.hasTileLayers
        ? "#000000"
        : map.visuals?.background || "#5d9650";
    
    // Rellenamos el área completa del mapa (evita franjas negras cortadas)
    ctx.fillRect(0, 0, map.width, map.height);

    if (currentMapRender.hasTileLayers) {
        if (ensureStaticMapCache()) {
            drawStaticMapCache();
            drawAnimatedTiles();
        } else {
            drawTileLayers();
        }
    } else {
        drawFallbackGroundPattern();
    }

    for (const wall of map.walls) {
        if (!currentMapRender.hasTileLayers) drawWall(wall);
    }

    for (const exit of map.exits || []) {
        ctx.fillStyle = "rgba(116, 223, 154, 0.55)";
        ctx.fillRect(exit.x, exit.y, exit.w, exit.h);
    }
}


function fillVisibleWorldRect() {
    const x = Math.floor(Math.max(0, currentCamera.worldX - 2));
    const y = Math.floor(Math.max(0, currentCamera.worldY - 2));
    const w = Math.ceil(Math.min(map.width - x, currentCamera.visibleWorldWidth + 4));
    const h = Math.ceil(Math.min(map.height - y, currentCamera.visibleWorldHeight + 4));
    ctx.fillRect(x, y, w, h);
}

function rectIntersectsCamera(x, y, w, h, padding = 0) {
    const minX = currentCamera.worldX - padding;
    const minY = currentCamera.worldY - padding;
    const maxX = currentCamera.worldX + currentCamera.visibleWorldWidth + padding;
    const maxY = currentCamera.worldY + currentCamera.visibleWorldHeight + padding;

    return (
        x + w >= minX &&
        y + h >= minY &&
        x <= maxX &&
        y <= maxY
    );
}

function ensureStaticMapCache() {
    if (currentMapRender.staticReady && currentMapRender.staticCanvas) return true;
    if (!currentMapRender.hasTileLayers) return false;

    for (const tileset of currentMapRender.tilesets.values()) {
        const image = tileset.image;
        if (image && !image.loaded && !image.failed) return false;
    }

    const staticCanvas = document.createElement("canvas");
    staticCanvas.width = map.width;
    staticCanvas.height = map.height;

    const staticContext = staticCanvas.getContext("2d");
    configureRenderingContext(staticContext);
    staticContext.fillStyle = "#000000";
    staticContext.fillRect(0, 0, staticCanvas.width, staticCanvas.height);

    const animatedTiles = [];
    const tileSize = map.tileSize || 16;

    for (const layer of map.layers || []) {
        if (!layer || layer.visible === false || !layer.data) continue;

        for (const [position, tile] of Object.entries(layer.data)) {
            const coordinates = parseTilePosition(position);
            if (!coordinates || !tile) continue;

            if (tile.animationId) {
                animatedTiles.push({
                    tile,
                    x: coordinates.tileX * tileSize,
                    y: coordinates.tileY * tileSize
                });
                continue;
            }

            const frame = getStaticTileFrame(tile);
            if (!frame) continue;

            const tileset = currentMapRender.tilesets.get(frame.tilesetId);
            const image = tileset?.image;
            if (!image || !image.loaded) continue;

            staticContext.drawImage(
                image,
                frame.x * tileSize,
                frame.y * tileSize,
                tileSize,
                tileSize,
                coordinates.tileX * tileSize,
                coordinates.tileY * tileSize,
                tileSize,
                tileSize
            );
        }
    }

    currentMapRender.staticCanvas = staticCanvas;
    currentMapRender.staticReady = true;
    currentMapRender.animatedTiles = animatedTiles;
    return true;
}

// function drawStaticMapCache() {
//     const sourceX = Math.floor(Math.max(0, currentCamera.worldX - 2));
//     const sourceY = Math.floor(Math.max(0, currentCamera.worldY - 2));
//     const sourceW = Math.ceil(Math.min(map.width - sourceX, currentCamera.visibleWorldWidth + 4));
//     const sourceH = Math.ceil(Math.min(map.height - sourceY, currentCamera.visibleWorldHeight + 4));

//     if (sourceW <= 0 || sourceH <= 0) return;

//     ctx.drawImage(
//         currentMapRender.staticCanvas,
//         sourceX,
//         sourceY,
//         sourceW,
//         sourceH,
//         sourceX,
//         sourceY,
//         sourceW,
//         sourceH
//     );
// }

function drawStaticMapCache() {
    if (!currentMapRender.staticCanvas) return;
    ctx.drawImage(currentMapRender.staticCanvas, 0, 0);
}

function drawAnimatedTiles() {
    const tileSize = map.tileSize || 16;

    for (const entry of currentMapRender.animatedTiles) {
        if (!rectIntersectsCamera(entry.x, entry.y, tileSize, tileSize, tileSize)) continue;

        const frame = getCurrentTileFrame(entry.tile);
        if (!frame) continue;

        const tileset = currentMapRender.tilesets.get(frame.tilesetId);
        const image = tileset?.image;
        if (!image || !image.loaded) continue;

        ctx.drawImage(
            image,
            frame.x * tileSize,
            frame.y * tileSize,
            tileSize,
            tileSize,
            entry.x,
            entry.y,
            tileSize,
            tileSize
        );
    }
}

function drawFallbackGroundPattern() {
    ctx.fillStyle = "rgba(255, 255, 255, 0.045)";

    const startX = Math.max(0, Math.floor(currentCamera.worldX / 32) * 32);
    const startY = Math.max(0, Math.floor(currentCamera.worldY / 32) * 32);
    const endX = Math.min(map.width, currentCamera.worldX + currentCamera.visibleWorldWidth + 32);
    const endY = Math.min(map.height, currentCamera.worldY + currentCamera.visibleWorldHeight + 32);

    for (let y = startY; y < endY; y += 32) {
        for (let x = startX; x < endX; x += 32) {
            if ((x / 32 + y / 32) % 2 === 0) {
                ctx.fillRect(x, y, 32, 32);
            }
        }
    }
}

function drawTileLayers() {
    const tileSize = map.tileSize || 16;
    const padding = tileSize;
    const minVisibleX = currentCamera.worldX - padding;
    const minVisibleY = currentCamera.worldY - padding;
    const maxVisibleX = currentCamera.worldX + currentCamera.visibleWorldWidth + padding;
    const maxVisibleY = currentCamera.worldY + currentCamera.visibleWorldHeight + padding;

    for (const layer of map.layers || []) {
        if (!layer || layer.visible === false || !layer.data) continue;

        for (const [position, tile] of Object.entries(layer.data)) {
            const coordinates = parseTilePosition(position);
            if (!coordinates) continue;

            const destinationX = coordinates.tileX * tileSize;
            const destinationY = coordinates.tileY * tileSize;
            if (
                destinationX + tileSize < minVisibleX ||
                destinationY + tileSize < minVisibleY ||
                destinationX > maxVisibleX ||
                destinationY > maxVisibleY
            ) {
                continue;
            }

            const frame = getCurrentTileFrame(tile);
            if (!frame) continue;

            const tileset = currentMapRender.tilesets.get(frame.tilesetId);
            const image = tileset?.image;
            if (!image || !image.loaded) continue;

            ctx.drawImage(
                image,
                frame.x * tileSize,
                frame.y * tileSize,
                tileSize,
                tileSize,
                destinationX,
                destinationY,
                tileSize,
                tileSize
            );
        }
    }
}

function parseTilePosition(position) {
    const [tileX, tileY] = String(position).split(",").map(Number);
    if (!Number.isFinite(tileX) || !Number.isFinite(tileY)) return null;
    return { tileX, tileY };
}

function getCurrentTileFrame(tile) {
    if (!tile) return null;

    if (tile.animationId) {
        const animation = map.animations?.[tile.animationId];
        if (!animation || !animation.frames?.length || !animation.tilesetId) return null;

        const frameRate = Math.max(1, Number(animation.frameRate) || 200);
        const frameIndex = Math.floor(performance.now() / frameRate) % animation.frames.length;
        const frame = animation.frames[frameIndex];

        return {
            tilesetId: animation.tilesetId,
            x: Number(frame.x) || 0,
            y: Number(frame.y) || 0
        };
    }

    if (!tile.tilesetId) return null;

    return {
        tilesetId: tile.tilesetId,
        x: Number(tile.x) || 0,
        y: Number(tile.y) || 0
    };
}

function getStaticTileFrame(tile) {
    if (!tile || tile.animationId || !tile.tilesetId) return null;

    return {
        tilesetId: tile.tilesetId,
        x: Number(tile.x) || 0,
        y: Number(tile.y) || 0
    };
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

// function drawPlayer(player) {
//     const x = player.x;
//     const y = player.y;
//     const sprite = getPlayerSprite(player);
//     const drawWidth = PLAYER_SPRITE_WIDTH * PLAYER_SPRITE_SCALE;
//     const drawHeight = PLAYER_SPRITE_HEIGHT * PLAYER_SPRITE_SCALE;

//     ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
//     ctx.beginPath();
//     ctx.ellipse(x, y + 15, 16, 7, 0, 0, Math.PI * 2);
//     ctx.fill();

//     if (sprite) {
//         ctx.drawImage(
//             sprite,
//             Math.round(x - drawWidth / 2),
//             Math.round(y - drawHeight + 20),
//             drawWidth,
//             drawHeight
//         );
//     } else {
//         drawFallbackPlayerBody(player, x, y);
//     }

//     ctx.font = "bold 13px system-ui";
//     ctx.textAlign = "center";

//     const textWidth = ctx.measureText(player.name).width;

//     ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
//     ctx.fillRect(
//         x - textWidth / 2 - 5,
//         y - 55,
//         textWidth + 10,
//         18
//     );

//     ctx.fillStyle = "#ffffff";
//     ctx.fillText(player.name, x, y - 41);
// }
function drawPlayer(player) {
    const x = player.x;
    const y = player.y;
    const sprite = getPlayerSprite(player);
    const drawWidth = PLAYER_SPRITE_WIDTH * PLAYER_SPRITE_SCALE;
    const drawHeight = PLAYER_SPRITE_HEIGHT * PLAYER_SPRITE_SCALE;

    // Sombra dinámica: se adapta al ancho real del personaje
    const shadowRadiusX = Math.round(drawWidth * 0.38);
    const shadowRadiusY = Math.max(3, Math.round(shadowRadiusX * 0.45));
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.beginPath();
    ctx.ellipse(x, y + 1, shadowRadiusX, shadowRadiusY, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dibujo del sprite anclado limpiamente a los pies (en y)
    if (sprite) {
        ctx.drawImage(
            sprite,
            Math.round(x - drawWidth / 2),
            Math.round(y - drawHeight + 2), // Anclaje natural a los pies
            drawWidth,
            drawHeight
        );
    } else {
        drawFallbackPlayerBody(player, x, y);
    }

    // Etiqueta del nombre: Dinámica justo encima de la cabeza (no con valor fijo -55)
    ctx.font = "bold 12px system-ui";
    ctx.textAlign = "center";
    const textWidth = ctx.measureText(player.name).width;
    const nameY = Math.round(y - drawHeight - 6);

    ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
    ctx.fillRect(
        Math.round(x - textWidth / 2 - 4),
        nameY - 13,
        textWidth + 8,
        16
    );

    ctx.fillStyle = "#ffffff";
    ctx.fillText(player.name, x, nameY);

    // provisonal para mostrar la zona de colision del jugador
    const COLLISION_RADIUS = 6; // Radio de colisión real del jugador

    // 1. Círculo de colisión
    ctx.strokeStyle = "#00ffcc"; // Color cian brillante
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, COLLISION_RADIUS, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Relleno semitransparente para ver el área exacta ocupada
    ctx.fillStyle = "rgba(0, 255, 204, 0.35)";
    ctx.fill();

    // 3. Punto rojo exacto en el centro (pivote x, y)
    ctx.fillStyle = "#ff0055";
    ctx.beginPath();
    ctx.arc(x, y, 1.5, 0, Math.PI * 2);
    ctx.fill();
}

function drawFallbackPlayerBody(player, x, y) {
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
}

function getPlayerSprite(player) {
    const direction = DIRECTION_SPRITE_ROWS[player.direction] !== undefined
        ? player.direction
        : "down";
    const row = DIRECTION_SPRITE_ROWS[direction];
    const column = player.moving
        ? Math.floor(performance.now() / PLAYER_ANIMATION_MS) % PLAYER_SPRITE_COLUMNS
        : 0;

    return getTintedPlayerSprite(column, row, player.appearance);
}

function getTintedPlayerSprite(column, row, appearance = {}) {
    const sourceKey = getPlayerSpriteKey(column, row);
    const source = playerSpriteImages.get(sourceKey);
    if (!source || !source.loaded) return null;

    const colors = normalizeAppearanceColors(appearance);
    const cacheKey = `${sourceKey}|${colors.clothing}|${colors.skin}|${colors.hair}`;
    if (tintedPlayerSpriteCache.has(cacheKey)) return tintedPlayerSpriteCache.get(cacheKey);

    const spriteCanvas = document.createElement("canvas");
    spriteCanvas.width = PLAYER_SPRITE_WIDTH;
    spriteCanvas.height = PLAYER_SPRITE_HEIGHT;

    const spriteContext = spriteCanvas.getContext("2d");
    configureRenderingContext(spriteContext);
    spriteContext.drawImage(source, 0, 0);

    const imageData = spriteContext.getImageData(0, 0, spriteCanvas.width, spriteCanvas.height);
    tintPlayerImageData(imageData, colors);
    spriteContext.putImageData(imageData, 0, 0);

    tintedPlayerSpriteCache.set(cacheKey, spriteCanvas);
    return spriteCanvas;
}

function normalizeAppearanceColors(appearance = {}) {
    return {
        clothing: normalizeHexColor(appearance.clothing, "#536dfe"),
        skin: normalizeHexColor(appearance.skin, "#e5b58c"),
        hair: normalizeHexColor(appearance.hair, "#3b2d27")
    };
}

function normalizeHexColor(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(value || "")
        ? value.toLowerCase()
        : fallback;
}

function tintPlayerImageData(imageData, colors) {
    const data = imageData.data;
    const targets = {
        clothing: hexToRgb(colors.clothing),
        skin: hexToRgb(colors.skin),
        hair: hexToRgb(colors.hair)
    };

    for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] === 0) continue;

        const sourceHex = rgbToPaletteKey(data[index], data[index + 1], data[index + 2]);
        const replacement = getPaletteReplacement(sourceHex, targets);
        if (!replacement) continue;

        data[index] = replacement.r;
        data[index + 1] = replacement.g;
        data[index + 2] = replacement.b;
    }
}

function getPaletteReplacement(sourceHex, targets) {
    for (const [part, palette] of Object.entries(PLAYER_PALETTE)) {
        const shade = palette.get(sourceHex);
        if (shade === undefined) continue;
        return shadeRgb(targets[part], shade);
    }

    return null;
}

function shadeRgb(color, shade) {
    return {
        r: Math.round(clampValue(color.r * shade, 0, 255)),
        g: Math.round(clampValue(color.g * shade, 0, 255)),
        b: Math.round(clampValue(color.b * shade, 0, 255))
    };
}

function hexToRgb(hex) {
    return {
        r: parseInt(hex.slice(1, 3), 16),
        g: parseInt(hex.slice(3, 5), 16),
        b: parseInt(hex.slice(5, 7), 16)
    };
}

function rgbToPaletteKey(r, g, b) {
    return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function toHexByte(value) {
    return value.toString(16).padStart(2, "0");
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

function resizeCanvas() {
    const wrapper = document.getElementById("canvas-wrapper");
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (canvas.width === width && canvas.height === height) return;

    canvas.width = width;
    canvas.height = height;
    configureRenderingContext(ctx);
}

window.addEventListener("resize", resizeCanvas);
window.addEventListener("orientationchange", resizeCanvas);
if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", resizeCanvas);
}
if ("ResizeObserver" in window) {
    new ResizeObserver(resizeCanvas).observe(canvasWrapper);
}
requestAnimationFrame(resizeCanvas);
