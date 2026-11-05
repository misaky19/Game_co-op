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
const levelUpOptions = document.getElementById("level-up-options");
const levelUpUnlock = document.getElementById("level-up-unlock");
const weaponBar = document.getElementById("weapon-bar");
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
const zones = new Map();    // runas colocadas (se dibujan según su tiempo de servidor)
const effects = new Map();  // explosiones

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
    weapon: "orb",
    weaponRanks: { orb: 1 },
    pendingLevelUps: 0,
    rewardOptions: []
};

// Tipos de disparo (llegan en "welcome"); valores por defecto hasta entonces.
let weaponList = [
    { id: "orb", name: "Bolitas", icon: "●", unlockLevel: 1, maxRank: 8, cooldownMs: 260, range: null }
];
const weaponCooldownUntil = {};
let lastUnlockedText = "";
let renderedRewardKey = "";

// Estado predicho del jugador propio. x/y es la simulación; renderX/renderY
// es lo que se dibuja (interpolado entre pasos + corrección suavizada).
let localPlayer = {
    x: 600,
    y: 400,
    prevX: 600,
    prevY: 400,
    renderX: 600,
    renderY: 400,
    errorX: 0,
    errorY: 0,
    direction: "down",
    moving: false,
    stamina: 100,
    sprinting: false
};

// Constantes de movimiento: el servidor las envía en "welcome" para que la
// predicción del cliente sea idéntica a la simulación del servidor.
let physics = {
    stepMs: 1000 / 60,
    radius: 6,
    speed: 180,
    sprintMultiplier: 1.55,
    maxStamina: 100,
    drainPerSecond: 28,
    recoverPerSecond: 18,
    minimumToStart: 8
};
let enemyTypeInfo = {};
let movementEpoch = 0;
let inputSeq = 0;
let pendingInputs = [];   // inputs enviados aún no confirmados por el servidor
let currentCommands = []; // pasos acumulados desde el último envío [[dx, dy, sprint, n], ...]
let currentSteps = 0;
let stepAccumulator = 0;
let lastSentMoving = false;
let lastSentSprint = 0;

// Interpolación de entidades remotas: se dibujan ligeramente en el pasado
// (interpDelay) para tener siempre dos estados entre los que interpolar,
// aunque la red del móvil entregue los paquetes a trompicones.
const net = {
    clockOffset: null,
    jitter: 0,
    interpDelay: 110,
    snapshotIntervalMs: 50
};

const DEBUG = new URLSearchParams(window.location.search).has("debug");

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
const mapRenderRequests = new Map(); // url -> Promise con los datos de dibujo
let currentMapRender = createEmptyMapRender();

let lastFrameTime = performance.now();
let lastInputSent = 0;

const INPUT_SEND_INTERVAL = 50;       // ms entre envíos mientras te mueves
const IDLE_INPUT_SEND_INTERVAL = 150; // ms entre envíos estando quieto
const MAX_FRAME_DELTA_MS = 250;
const SNAP_DISTANCE = 64;             // corrección mayor que esto: salto directo
const CHUNK_SIZE = 256;               // px de mundo por trozo de mapa cacheado
const MAX_CACHED_CHUNKS = 48;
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

    const enableTouch = () => {
        document.body.classList.add("is-touch");
        const hint = document.getElementById("controls-hint");
        if (hint) hint.textContent = "Joystick para moverte · Botón rojo para disparar · Toca un disparo para cambiarlo";
    };

    if (isTouchDevice) enableTouch();

    window.addEventListener("touchstart", enableTouch, { once: true, passive: true });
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

// Los botones de recompensa se crean dinámicamente (renderLevelUpOptions).
levelUpOptions.addEventListener("click", event => {
    const button = event.target.closest("[data-reward]");
    if (button) sendLevelChoice(button.dataset.reward);
});

weaponBar.addEventListener("pointerdown", event => {
    const button = event.target.closest("[data-weapon]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    selectWeapon(button.dataset.weapon);
});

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

function getWeaponInfo(id) {
    return weaponList.find(weapon => weapon.id === id) || weaponList[0];
}

// Dispara el arma seleccionada. target es el punto del mundo apuntado
// (lo usa la runa para colocarse ahí).
function sendShoot(direction, target = null) {
    if (!socket || socket.readyState !== WebSocket.OPEN || localHealth <= 0) return;

    const weapon = getWeaponInfo(localProgression.weapon);
    const now = performance.now();
    if (now < (weaponCooldownUntil[weapon.id] || 0)) return;
    weaponCooldownUntil[weapon.id] = now + weapon.cooldownMs;
    showWeaponCooldown(weapon);

    const message = { type: "shoot", dx: direction.dx, dy: direction.dy };
    if (target) {
        message.tx = Math.round(target.x);
        message.ty = Math.round(target.y);
    }
    socket.send(JSON.stringify(message));
}

function sendLevelChoice(reward) {
    if (!socket || socket.readyState !== WebSocket.OPEN || !reward) return;

    socket.send(JSON.stringify({
        type: "level_choice",
        reward
    }));
}

function selectWeapon(weaponId) {
    if (!localProgression.weaponRanks[weaponId] || localProgression.weapon === weaponId) return;
    localProgression.weapon = weaponId;
    weaponSelectedAt = performance.now();
    updateProgressionDisplay();
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "select_weapon", weapon: weaponId }));
    }
}

function cycleWeapon() {
    const unlocked = weaponList.filter(weapon => localProgression.weaponRanks[weapon.id]);
    if (unlocked.length < 2) return;
    const index = unlocked.findIndex(weapon => weapon.id === localProgression.weapon);
    selectWeapon(unlocked[(index + 1) % unlocked.length].id);
}

function getNearestEnemy() {
    let nearestEnemy = null;
    let nearestDistance = Infinity;

    for (const enemy of enemies.values()) {
        const distance = Math.hypot(
            enemy.renderX - localPlayer.renderX,
            enemy.renderY - localPlayer.renderY
        );

        if (distance < nearestDistance) {
            nearestEnemy = enemy;
            nearestDistance = distance;
        }
    }

    return nearestEnemy ? { enemy: nearestEnemy, distance: nearestDistance } : null;
}

const FACING_VECTORS = {
    up: { dx: 0, dy: -1 },
    down: { dx: 0, dy: 1 },
    left: { dx: -1, dy: 0 },
    right: { dx: 1, dy: 0 }
};

// Botón de disparo táctil: apunta al enemigo más cercano o, si no hay,
// hacia donde mira el personaje. La runa se coloca sobre el enemigo si está
// a su alcance, o delante del jugador.
function shootFromTouch() {
    const weapon = getWeaponInfo(localProgression.weapon);
    const nearest = getNearestEnemy();
    let direction = FACING_VECTORS[localPlayer.direction] || FACING_VECTORS.down;
    let target = null;

    if (nearest && nearest.distance > 1) {
        direction = {
            dx: (nearest.enemy.renderX - localPlayer.renderX) / nearest.distance,
            dy: (nearest.enemy.renderY - localPlayer.renderY) / nearest.distance
        };
    }

    if (weapon.range) {
        target = nearest && nearest.distance <= weapon.range * 1.25
            ? { x: nearest.enemy.renderX, y: nearest.enemy.renderY }
            : { x: localPlayer.renderX + direction.dx * 60, y: localPlayer.renderY + direction.dy * 60 };
    }

    sendShoot(direction, target);
}

fireButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    event.stopPropagation();

    if (document.body.classList.contains("is-touch")) shootFromTouch();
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
    const dx = targetX - localPlayer.renderX;
    const dy = targetY - localPlayer.renderY;
    const length = Math.hypot(dx, dy);

    if (length < 1) return;

    mouseAim = { dx: dx / length, dy: dy / length };
    sendShoot(mouseAim, { x: targetX, y: targetY });
});

canvas.addEventListener("pointerup", event => {
    if (!document.body.classList.contains("is-touch")) return;
    const rect = canvas.getBoundingClientRect();
    const targetX = ((event.clientX - rect.left) * canvas.width / rect.width - currentCamera.x) / currentCamera.zoom;
    const targetY = ((event.clientY - rect.top) * canvas.height / rect.height - currentCamera.y) / currentCamera.zoom;
    const clickedNpc = getNpcAt(targetX, targetY);
    if (clickedNpc) requestNpcInteraction(clickedNpc.id);
});

// Teclas 1-3 eligen disparo; Q pasa al siguiente.
window.addEventListener("keydown", event => {
    const target = event.target;
    if (target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable)) return;
    if (gameScreen.classList.contains("hidden") || event.repeat) return;

    const key = event.key.toLowerCase();
    if (key === "q") {
        cycleWeapon();
        return;
    }

    const index = Number(key) - 1;
    if (Number.isInteger(index) && index >= 0 && index < weaponList.length) {
        selectWeapon(weaponList[index].id);
    }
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
        const current = Math.hypot(npc.renderX - localPlayer.renderX, npc.renderY - localPlayer.renderY);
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
// El mismo botón sirve para pedir que te siga y para que se detenga.
if (npcFollowBtn) npcFollowBtn.addEventListener("click", () => {
    sendNpcAction(activeNpcDetails?.following ? "npc_stop" : "npc_follow");
});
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
        if (message.physics) physics = { ...physics, ...message.physics };
        if (message.enemyTypes) enemyTypeInfo = message.enemyTypes;
        if (message.tickRate) net.snapshotIntervalMs = 1000 / message.tickRate;
        if (Array.isArray(message.weapons) && message.weapons.length) weaponList = message.weapons;

        setCurrentMap(message.map);
        if (message.you) resetLocalPlayer(message.you);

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
        zones.clear();
        effects.clear();
        if (message.you) resetLocalPlayer(message.you);
        return;
    }

    if (message.type === "state") {
        updateClock(message.t);
        updatePlayersFromServer(message.players || [], message.t);
        updateEnemiesFromServer(message.enemies || [], message.t);
        updateNpcsFromServer(message.npcs || [], message.t);
        updateProjectilesFromServer(message.projectiles || [], message.t);
        updateTimedEntities(zones, message.zones || [], message.t);
        updateTimedEntities(effects, message.effects || [], message.t);
        if (message.you) updateOwnState(message.you);
        return;
    }

    if (message.type === "npc_details") {
        showNpcDetails(message.npc);
        return;
    }

    if (message.type === "level_up") {
        if (Array.isArray(message.unlocked) && message.unlocked.length) {
            lastUnlockedText = message.unlocked
                .map(weapon => `¡Nuevo disparo: ${weapon.icon} ${weapon.name}! Elígelo en la barra de disparos.`)
                .join(" ");
            for (const weapon of message.unlocked) {
                addChatMessage({ system: true, text: `Has desbloqueado el disparo ${weapon.name}.` });
            }
        }
        if (message.player) updateLocalProgression(message.player);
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

// --- Red: reloj e interpolación -------------------------------------------

// Estima la diferencia entre el reloj del servidor y performance.now() y
// cuánto "llegan tarde" los paquetes (jitter) para ajustar el retardo de
// interpolación: con mala red se dibuja un poco más en el pasado, pero fluido.
function updateClock(serverTime) {
    if (!Number.isFinite(serverTime)) return;
    const sample = serverTime - performance.now();

    if (net.clockOffset === null) {
        net.clockOffset = sample;
        return;
    }

    if (sample > net.clockOffset) {
        net.clockOffset = sample;
    } else {
        net.clockOffset += (sample - net.clockOffset) * 0.01;
    }

    const lateness = net.clockOffset - sample;
    const rate = lateness > net.jitter ? 0.3 : 0.02;
    net.jitter += (lateness - net.jitter) * rate;
}

function getRenderTime() {
    if (net.clockOffset === null) return 0;
    return performance.now() + net.clockOffset - net.interpDelay;
}

function updateInterpolationDelay(deltaSeconds) {
    const target = clampValue(net.snapshotIntervalMs * 1.5 + net.jitter * 1.5, 75, 450);
    net.interpDelay += (target - net.interpDelay) * Math.min(1, deltaSeconds * 2);
}

function pushSample(entity, time, x, y) {
    const samples = entity.samples;
    const last = samples[samples.length - 1];
    if (last && time <= last.t) {
        last.x = x;
        last.y = y;
        return;
    }
    samples.push({ t: time, x, y });
    if (samples.length > 12) samples.shift();
}

function interpolateEntity(entity, renderTime) {
    const samples = entity.samples;
    if (!samples || samples.length === 0) return;

    if (renderTime <= samples[0].t) {
        entity.renderX = samples[0].x;
        entity.renderY = samples[0].y;
        return;
    }

    for (let index = 1; index < samples.length; index++) {
        const next = samples[index];
        if (next.t < renderTime) continue;

        const previous = samples[index - 1];
        const jumpX = next.x - previous.x;
        const jumpY = next.y - previous.y;
        // Saltos grandes (reaparición, teletransporte): sin deslizarse por el mapa.
        if (jumpX * jumpX + jumpY * jumpY > 96 * 96) {
            entity.renderX = next.x;
            entity.renderY = next.y;
            return;
        }

        const amount = (renderTime - previous.t) / Math.max(1, next.t - previous.t);
        entity.renderX = previous.x + jumpX * amount;
        entity.renderY = previous.y + jumpY * amount;
        return;
    }

    // Faltan datos (paquete retrasado): extrapolamos un poco con la última velocidad.
    const last = samples[samples.length - 1];
    const previous = samples[samples.length - 2];
    if (!previous) {
        entity.renderX = last.x;
        entity.renderY = last.y;
        return;
    }

    const ahead = Math.min(renderTime - last.t, 100);
    const span = Math.max(1, last.t - previous.t);
    entity.renderX = last.x + (last.x - previous.x) / span * ahead;
    entity.renderY = last.y + (last.y - previous.y) / span * ahead;
}

function syncEntities(collection, serverEntities, time, apply) {
    const receivedIds = new Set();

    for (const serverEntity of serverEntities) {
        receivedIds.add(serverEntity.i);
        let entity = collection.get(serverEntity.i);

        if (!entity) {
            entity = {
                id: serverEntity.i,
                samples: [],
                renderX: serverEntity.x,
                renderY: serverEntity.y
            };
            collection.set(serverEntity.i, entity);
        }

        apply(entity, serverEntity);
        pushSample(entity, time, serverEntity.x, serverEntity.y);
    }

    for (const id of collection.keys()) {
        if (!receivedIds.has(id)) collection.delete(id);
    }
}

function updatePlayersFromServer(serverPlayers, time) {
    syncEntities(players, serverPlayers, time, (player, data) => {
        player.name = data.n;
        player.direction = data.d;
        player.moving = Boolean(data.m);
        player.health = data.h;
        player.maxHealth = data.mh;
        player.appearance = data.a;
    });

    playerCount.textContent =
        `${players.size} ${players.size === 1 ? "jugador" : "jugadores"}`;
}

function updateEnemiesFromServer(serverEnemies, time) {
    syncEntities(enemies, serverEnemies, time, (enemy, data) => {
        const type = enemyTypeInfo[data.t] || {};
        enemy.type = data.t;
        enemy.state = data.s;
        enemy.health = data.h;
        enemy.maxHealth = type.maxHealth ?? data.h;
        enemy.name = type.name;
        enemy.radius = type.radius;
        enemy.color = type.color;
        enemy.shape = type.shape;
    });
}

function updateNpcsFromServer(serverNpcs, time) {
    syncEntities(npcs, serverNpcs, time, (npc, data) => {
        npc.name = data.n;
        npc.color = data.c;
        npc.radius = 10;
        npc.following = Boolean(myId) && data.f === myId;
    });
}

function updateProjectilesFromServer(serverProjectiles, time) {
    syncEntities(projectiles, serverProjectiles, time, (projectile, data) => {
        projectile.kind = data.k === "b" ? "burst" : data.n ? "npc" : "orb";
    });
}

// Runas y explosiones no se mueven: llevan su hora de creación en tiempo de
// servidor y se dibujan cuando el tiempo de dibujo (interpolado) llega a ella,
// para que coincidan con los proyectiles. Se guardan hasta terminar su animación.
function updateTimedEntities(collection, serverEntities, time) {
    const receivedIds = new Set();
    for (const data of serverEntities) {
        receivedIds.add(data.i);
        if (!collection.has(data.i)) collection.set(data.i, { ...data });
    }
    // Si el servidor la quita antes de tiempo (p. ej. runa sustituida por
    // otra), deja de dibujarse cuando el tiempo de dibujo llegue a ese momento.
    for (const [id, entity] of collection) {
        if (!receivedIds.has(id) && !entity.removedAt) entity.removedAt = time;
    }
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
    if (npc.following) {
        npcTrust.textContent = "Te acompaña y luchará contigo. Puedes pedirle que espere aquí.";
    } else if (npc.followingOther) {
        npcTrust.textContent = "Ahora mismo acompaña a otro jugador.";
    } else if (npc.trust >= npc.requiredTrust) {
        npcTrust.textContent = "Confía en ti: puedes pedirle que te siga.";
    } else {
        npcTrust.textContent = `Confianza: ${npc.trust} / ${npc.requiredTrust}. Habla de nuevo para ganarla.`;
    }
    if (npcTalkBtn) {
        npcTalkBtn.disabled = npcDialogueIndex >= dialogue.length - 1;
        npcTalkBtn.textContent = npcDialogueIndex >= dialogue.length - 1 ? "Fin del diálogo" : "Hablar";
    }
    if (npcFollowBtn) {
        npcFollowBtn.disabled = !npc.following && (npc.followingOther || npc.trust < npc.requiredTrust);
        npcFollowBtn.textContent = npc.following ? "Espera aquí" : "Pedir que me siga";
        npcFollowBtn.classList.toggle("npc-stop", Boolean(npc.following));
    }
    npcPanel.classList.remove("hidden");
}

// --- Jugador propio: predicción y reconciliación ---------------------------

function resetLocalPlayer(you) {
    movementEpoch = you.epoch ?? movementEpoch;
    pendingInputs = [];
    currentCommands = [];
    currentSteps = 0;
    stepAccumulator = 0;

    localPlayer.x = localPlayer.prevX = localPlayer.renderX = you.x;
    localPlayer.y = localPlayer.prevY = localPlayer.renderY = you.y;
    localPlayer.errorX = 0;
    localPlayer.errorY = 0;
    localPlayer.stamina = you.stamina ?? localPlayer.stamina;
    localPlayer.sprinting = Boolean(you.sprinting);
    localPlayer.moving = false;
    if (you.direction) localPlayer.direction = you.direction;

    applyOwnStats(you);
}

function applyOwnStats(you) {
    localHealth = you.health ?? localHealth;
    localMaxHealth = you.maxHealth ?? localMaxHealth;
    localMaxStamina = you.maxStamina ?? localMaxStamina;
    localStamina = localPlayer.stamina;
    updateHealthDisplay();
    updateLocalProgression(you);
}

// Con cada estado del servidor: partimos de su posición confirmada y
// volvemos a aplicar los inputs que aún no ha procesado. Como cliente y
// servidor simulan igual, normalmente el resultado coincide al píxel y no
// hay ninguna corrección visible.
function updateOwnState(you) {
    if (you.epoch !== movementEpoch) {
        resetLocalPlayer(you);
        return;
    }

    pendingInputs = pendingInputs.filter(input => input.seq > you.ack);

    const oldX = localPlayer.x;
    const oldY = localPlayer.y;
    const oldDirection = localPlayer.direction;

    localPlayer.x = you.x;
    localPlayer.y = you.y;
    localPlayer.stamina = you.stamina;
    localPlayer.sprinting = Boolean(you.sprinting);

    for (const input of pendingInputs) replayCommands(input.commands);
    replayCommands(currentCommands);
    localPlayer.direction = oldDirection;

    const correctionX = oldX - localPlayer.x;
    const correctionY = oldY - localPlayer.y;
    localPlayer.prevX -= correctionX;
    localPlayer.prevY -= correctionY;

    if (correctionX * correctionX + correctionY * correctionY > SNAP_DISTANCE * SNAP_DISTANCE) {
        localPlayer.errorX = 0;
        localPlayer.errorY = 0;
    } else {
        // La diferencia (si la hay) se absorbe poco a poco en el dibujo.
        localPlayer.errorX += correctionX;
        localPlayer.errorY += correctionY;
    }

    applyOwnStats(you);
}

function replayCommands(commands) {
    for (const [dx, dy, sprint, count] of commands) {
        for (let step = 0; step < count; step++) {
            stepLocalPlayer(localPlayer, dx, dy, sprint === 1);
        }
    }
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

// Gemelos exactos de isBlocked / tryMove / stepPlayer de server.js.
function isBlockedLocal(x, y, radius) {
    const bounds = getLocalMovementBounds();
    if (x - radius < bounds.x) return true;
    if (y - radius < bounds.y) return true;
    if (x + radius > bounds.x + bounds.w) return true;
    if (y + radius > bounds.y + bounds.h) return true;

    for (const wall of map.walls || []) {
        const closestX = clampValue(x, wall.x, wall.x + wall.w);
        const closestY = clampValue(y, wall.y, wall.y + wall.h);
        const distX = x - closestX;
        const distY = y - closestY;
        if (distX * distX + distY * distY < radius * radius) return true;
    }

    return false;
}

function tryMoveLocal(entity, dx, dy, deltaSeconds, radius, speed) {
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length > 1) {
        dx /= length;
        dy /= length;
    }

    const distance = speed * deltaSeconds;
    const nextX = entity.x + dx * distance;
    const nextY = entity.y + dy * distance;

    if (!isBlockedLocal(nextX, entity.y, radius)) entity.x = nextX;
    if (!isBlockedLocal(entity.x, nextY, radius)) entity.y = nextY;

    const bounds = getLocalMovementBounds();
    entity.x = clampValue(entity.x, bounds.x + radius, bounds.x + bounds.w - radius);
    entity.y = clampValue(entity.y, bounds.y + radius, bounds.y + bounds.h - radius);
}

function stepLocalPlayer(state, dx, dy, sprint) {
    const deltaSeconds = physics.stepMs / 1000;
    const moving = dx !== 0 || dy !== 0;

    if (!moving || !sprint || state.stamina <= 0) {
        state.sprinting = false;
    } else if (!state.sprinting && state.stamina >= physics.minimumToStart) {
        state.sprinting = true;
    }

    const speed = physics.speed * (state.sprinting ? physics.sprintMultiplier : 1);

    if (state.sprinting) {
        state.stamina = Math.max(0, state.stamina - physics.drainPerSecond * deltaSeconds);
    } else {
        state.stamina = Math.min(physics.maxStamina, state.stamina + physics.recoverPerSecond * deltaSeconds);
    }

    state.moving = moving;
    if (moving) {
        if (Math.abs(dx) > Math.abs(dy)) {
            state.direction = dx > 0 ? "right" : "left";
        } else {
            state.direction = dy > 0 ? "down" : "up";
        }
        tryMoveLocal(state, dx, dy, deltaSeconds, physics.radius, speed);
    }
}

function appendCommand(dx, dy, sprint) {
    const last = currentCommands[currentCommands.length - 1];
    if (last && last[0] === dx && last[1] === dy && last[2] === sprint) {
        last[3] += 1;
    } else {
        currentCommands.push([dx, dy, sprint, 1]);
    }
    currentSteps += 1;
}

function flushInputs(now) {
    if (currentSteps === 0) return;

    inputSeq += 1;
    socket.send(JSON.stringify({
        type: "input",
        s: inputSeq,
        e: movementEpoch,
        c: currentCommands
    }));

    pendingInputs.push({ seq: inputSeq, commands: currentCommands });
    currentCommands = [];
    currentSteps = 0;
    lastInputSent = now;
}

function roundInput(value) {
    return Math.round(value * 100) / 100;
}

function updateLocalPlayer(delta) {
    const canMove = localHealth > 0;
    const input = getInput();
    const dx = canMove ? roundInput(input.dx) : 0;
    const dy = canMove ? roundInput(input.dy) : 0;
    const sprint = canMove && input.sprint ? 1 : 0;

    if (canMove) {
        stepAccumulator = Math.min(stepAccumulator + delta * 1000, MAX_FRAME_DELTA_MS);

        while (stepAccumulator >= physics.stepMs) {
            localPlayer.prevX = localPlayer.x;
            localPlayer.prevY = localPlayer.y;
            stepLocalPlayer(localPlayer, dx, dy, sprint === 1);
            appendCommand(dx, dy, sprint);
            stepAccumulator -= physics.stepMs;
        }
    } else {
        stepAccumulator = 0;
        localPlayer.prevX = localPlayer.x;
        localPlayer.prevY = localPlayer.y;
        localPlayer.moving = false;
    }

    const now = performance.now();
    const moving = dx !== 0 || dy !== 0;
    const startedOrStopped = moving !== lastSentMoving || sprint !== lastSentSprint;
    const interval = moving ? INPUT_SEND_INTERVAL : IDLE_INPUT_SEND_INTERVAL;

    if (currentSteps > 0 && (startedOrStopped || now - lastInputSent >= interval || currentSteps >= 50)) {
        flushInputs(now);
        lastSentMoving = moving;
        lastSentSprint = sprint;
    }

    localStamina = localPlayer.stamina;
    if (staminaFill) {
        const staminaPercent = Math.max(0, Math.min(100, localStamina / Math.max(1, localMaxStamina) * 100));
        staminaFill.style.width = `${staminaPercent}%`;
    }

    // Posición dibujada: interpolada entre los dos últimos pasos (fluido en
    // pantallas de 90/120 Hz) más la corrección pendiente, que se desvanece.
    const alpha = canMove ? stepAccumulator / physics.stepMs : 1;
    const decay = Math.exp(-delta * 12);
    localPlayer.errorX *= decay;
    localPlayer.errorY *= decay;
    if (Math.abs(localPlayer.errorX) < 0.01) localPlayer.errorX = 0;
    if (Math.abs(localPlayer.errorY) < 0.01) localPlayer.errorY = 0;
    localPlayer.renderX = localPlayer.prevX + (localPlayer.x - localPlayer.prevX) * alpha + localPlayer.errorX;
    localPlayer.renderY = localPlayer.prevY + (localPlayer.y - localPlayer.prevY) * alpha + localPlayer.errorY;
}

// --- Mapas: datos de dibujo descargados por HTTP y cacheados por trozos -----

function createEmptyMapRender() {
    return {
        id: null,
        url: null,
        loading: false,
        failed: false,
        data: null,
        tilesets: [],
        chunks: new Map(),
        chunkTiles: new Map(),
        animatedTiles: []
    };
}

function setCurrentMap(nextMap) {
    if (!nextMap) return;

    map = nextMap;
    resizeCanvas();
    prepareMapRender(map);
}

function requestMapRenderData(url) {
    if (!mapRenderRequests.has(url)) {
        const request = fetch(url)
            .then(response => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json();
            })
            .catch(error => {
                mapRenderRequests.delete(url);
                throw error;
            });
        mapRenderRequests.set(url, request);
    }
    return mapRenderRequests.get(url);
}

function prepareMapRender(nextMap) {
    const render = createEmptyMapRender();
    render.id = nextMap.id || null;
    render.url = nextMap.render || null;
    currentMapRender = render;

    if (!render.url) return;
    render.loading = true;

    requestMapRenderData(render.url)
        .then(data => {
            if (currentMapRender !== render) return;
            buildMapRender(render, data);
            render.loading = false;
            // Cuando el mapa actual ya está listo, precargamos los vecinos.
            setTimeout(() => {
                for (const url of nextMap.prefetch || []) requestMapRenderData(url).catch(() => {});
            }, 1000);
        })
        .catch(() => {
            if (currentMapRender !== render) return;
            render.loading = false;
            render.failed = true;
        });
}

function buildMapRender(render, data) {
    const tileSize = data.tileSize || 16;
    render.data = data;
    render.tileSize = tileSize;
    render.tilesets = (data.tilesets || []).map(tileset => ({
        ...tileset,
        image: loadTileImage(tileset.src)
    }));
    render.tilesetsById = new Map(render.tilesets.map(tileset => [tileset.id, tileset]));

    // Agrupa los tiles por trozo (manteniendo el orden de capas) para poder
    // dibujar solo los trozos visibles y cachearlos como imágenes.
    // Cada capa llega como rejilla codificada por tramos (ver server.js,
    // buildMapRenderPayload): runs = [codigo, repeticiones, ...].
    for (const layer of data.layers || []) {
        const runs = layer.runs || [];
        let cell = 0;
        for (let index = 0; index < runs.length; index += 2) {
            const code = runs[index];
            const count = runs[index + 1];
            if (code === 0) {
                cell += count;
                continue;
            }

            const value = code - 1;
            const tilesetIndex = Math.floor(value / 1048576);
            const sy = Math.floor((value % 1048576) / 1024);
            const sx = value % 1024;

            for (let repeat = 0; repeat < count; repeat++, cell++) {
                const tileX = layer.x + (cell % layer.w);
                const tileY = layer.y + Math.floor(cell / layer.w);
                const key = `${Math.floor(tileX * tileSize / CHUNK_SIZE)},${Math.floor(tileY * tileSize / CHUNK_SIZE)}`;
                let list = render.chunkTiles.get(key);
                if (!list) {
                    list = [];
                    render.chunkTiles.set(key, list);
                }
                list.push(tileX, tileY, tilesetIndex, sx, sy);
            }
        }

        const anim = layer.anim || [];
        for (let index = 0; index < anim.length; index += 3) {
            render.animatedTiles.push({
                x: anim[index] * tileSize,
                y: anim[index + 1] * tileSize,
                animationId: anim[index + 2]
            });
        }
    }
}

function loadTileImage(src) {
    if (tileImageCache.has(src)) return tileImageCache.get(src);

    const image = new Image();
    image.loaded = false;
    image.decoding = "async";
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

function updateHealthDisplay() {
    const healthPercent = Math.max(0, Math.min(100, localHealth / localMaxHealth * 100));
    healthFill.style.width = `${healthPercent}%`;
    healthValue.textContent = `${localHealth} / ${localMaxHealth}`;
    const staminaPercent = Math.max(0, Math.min(100, localStamina / Math.max(1, localMaxStamina) * 100));
    if (staminaFill) staminaFill.style.width = `${staminaPercent}%`;
    if (staminaValue) staminaValue.textContent = `${Math.round(localStamina)} / ${localMaxStamina}`;
    dangerMessage.classList.toggle("hidden", localHealth > 0);
}

let weaponSelectedAt = 0;
let renderedWeaponBarKey = "";

function updateLocalProgression(player) {
    // Tras elegir un disparo, el servidor tarda un instante en confirmarlo:
    // no deshacemos la elección local mientras tanto.
    const keepLocalWeapon = performance.now() - weaponSelectedAt < 600;

    localProgression = {
        level: player.level ?? localProgression.level,
        xp: player.xp ?? localProgression.xp,
        xpToNext: player.xpToNext ?? localProgression.xpToNext,
        kills: player.kills ?? localProgression.kills,
        weapon: keepLocalWeapon ? localProgression.weapon : player.weapon ?? localProgression.weapon,
        weaponRanks: player.weaponRanks ?? localProgression.weaponRanks,
        pendingLevelUps: player.pendingLevelUps ?? localProgression.pendingLevelUps,
        rewardOptions: player.rewardOptions ?? []
    };

    if (!localProgression.weaponRanks[localProgression.weapon]) localProgression.weapon = "orb";
    updateProgressionDisplay();
}

function updateProgressionDisplay() {
    const xpToNext = Math.max(1, localProgression.xpToNext);
    const xpPercent = Math.max(0, Math.min(100, localProgression.xp / xpToNext * 100));
    const pending = localProgression.pendingLevelUps;
    const weapon = getWeaponInfo(localProgression.weapon);
    const rank = localProgression.weaponRanks[weapon.id] || 1;

    levelValue.textContent = `Nivel ${localProgression.level}`;
    combatStats.textContent = `${weapon.icon} ${weapon.name} Nv ${rank}`;
    xpFill.style.width = `${xpPercent}%`;
    xpValue.textContent = `XP ${localProgression.xp} / ${xpToNext}`;
    killsValue.textContent = `${localProgression.kills} ${localProgression.kills === 1 ? "baja" : "bajas"}`;
    fireButton.textContent = weapon.icon;
    levelUpPanel.classList.toggle("hidden", pending <= 0);

    if (pending > 0) {
        levelUpMessage.textContent = pending === 1
            ? "Elige una recompensa."
            : `Elige una recompensa. Quedan ${pending}.`;
        levelUpUnlock.textContent = lastUnlockedText;
        levelUpUnlock.classList.toggle("hidden", !lastUnlockedText);
        renderLevelUpOptions();
    } else {
        lastUnlockedText = "";
        renderedRewardKey = "";
    }

    renderWeaponBar();
}

// Solo se reconstruyen los botones cuando cambian las opciones (este código
// se ejecuta con cada estado del servidor, 20 veces por segundo).
function renderLevelUpOptions() {
    const options = localProgression.rewardOptions || [];
    const key = options.map(option => `${option.id}|${option.label}|${option.detail}`).join(";");
    if (key === renderedRewardKey) return;
    renderedRewardKey = key;

    levelUpOptions.replaceChildren(...options.map(option => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.reward = option.id;
        const label = document.createElement("strong");
        label.textContent = option.label;
        const detail = document.createElement("span");
        detail.textContent = option.detail;
        button.append(label, detail);
        return button;
    }));
}

function renderWeaponBar() {
    const key = weaponList
        .map(weapon => `${weapon.id}:${localProgression.weaponRanks[weapon.id] || 0}`)
        .join(",") + `|${localProgression.weapon}|${localProgression.level}`;
    if (key === renderedWeaponBarKey) return;
    renderedWeaponBarKey = key;

    weaponBar.replaceChildren(...weaponList.map((weapon, index) => {
        const rank = localProgression.weaponRanks[weapon.id];
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.weapon = weapon.id;
        button.className = "weapon-slot";
        button.classList.toggle("active", weapon.id === localProgression.weapon);
        button.classList.toggle("locked", !rank);
        button.disabled = !rank;
        button.title = rank
            ? `${weapon.name} (tecla ${index + 1})`
            : `${weapon.name}: se desbloquea en el nivel ${weapon.unlockLevel}`;

        const icon = document.createElement("span");
        icon.className = "weapon-icon";
        icon.textContent = rank ? weapon.icon : "🔒";
        const name = document.createElement("span");
        name.className = "weapon-name";
        name.textContent = weapon.name;
        const level = document.createElement("span");
        level.className = "weapon-rank";
        level.textContent = rank ? `Nv ${rank}` : `Nivel ${weapon.unlockLevel}`;
        const cooldown = document.createElement("span");
        cooldown.className = "weapon-cooldown";

        button.append(icon, name, level, cooldown);
        return button;
    }));
}

// Barra de recarga animada en el botón del disparo usado.
function showWeaponCooldown(weapon) {
    const slot = weaponBar.querySelector(`[data-weapon="${weapon.id}"] .weapon-cooldown`);
    if (!slot || weapon.cooldownMs < 400) return;
    slot.style.setProperty("--cooldown", `${weapon.cooldownMs}ms`);
    slot.classList.remove("running");
    void slot.offsetWidth;
    slot.classList.add("running");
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

    // La regla de estamina (mínimo para empezar a esprintar) la aplica stepLocalPlayer.
    return { dx, dy, sprint: keys.has("shift") || sprintTouchActive };
}

function update(delta) {
    if (!myId || !socket || socket.readyState !== WebSocket.OPEN) return;

    updateLocalPlayer(delta);
    updateInterpolationDelay(delta);

    const renderTime = getRenderTime();
    for (const player of players.values()) {
        if (player.id !== myId) interpolateEntity(player, renderTime);
    }
    for (const enemy of enemies.values()) interpolateEntity(enemy, renderTime);
    for (const npc of npcs.values()) interpolateEntity(npc, renderTime);
    for (const projectile of projectiles.values()) interpolateEntity(projectile, renderTime);
}

// Redondea a píxeles de pantalla: evita que los sprites "tiemblen" un píxel
// respecto al fondo cuando la cámara se mueve.
function snapToScreen(value) {
    return Math.round(value * currentCamera.zoom) / currentCamera.zoom;
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const camera = getCameraTranslation();
    currentCamera = camera;
    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    drawWorld();

    const renderTime = getRenderTime();
    drawZones(renderTime);

    for (const enemy of enemies.values()) {
        drawEnemy(enemy);
    }
    for (const npc of npcs.values()) drawNpc(npc);

    for (const projectile of projectiles.values()) {
        drawProjectile(projectile);
    }

    drawEffects(renderTime);

    const orderedPlayers = Array.from(players.values())
        .sort((a, b) => {
            const ay = a.id === myId ? localPlayer.renderY : a.renderY;
            const by = b.id === myId ? localPlayer.renderY : b.renderY;
            return ay - by;
        });

    for (const player of orderedPlayers) {
        if (player.id === myId) {
            drawPlayer({
                ...player,
                x: localPlayer.renderX,
                y: localPlayer.renderY,
                direction: localPlayer.direction,
                moving: localPlayer.moving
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

    if (currentMapRender.loading || currentMapRender.failed) {
        ctx.font = "bold 14px system-ui";
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
        ctx.fillRect(canvas.width / 2 - 90, 16, 180, 28);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(currentMapRender.failed ? "No se pudo cargar el mapa" : "Cargando mapa...", canvas.width / 2, 35);
        if (currentMapRender.failed && !currentMapRender.retryScheduled) {
            currentMapRender.retryScheduled = true;
            const failedRender = currentMapRender;
            setTimeout(() => {
                if (currentMapRender === failedRender) prepareMapRender(map);
            }, 3000);
        }
    }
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
        cameraX = bounds.x + clampValue(localPlayer.renderX - bounds.x, minCameraX, maxCameraX);
    } else {
        // Si el mapa es pequeño, centramos el mapa directamente
        cameraX = bounds.x + bounds.w / 2;
    }

    // Solo limitamos si el mapa es más alto que la ventana visible:
    if (bounds.h > visibleWorldHeight) {
        const minCameraY = visibleWorldHeight / 2;
        const maxCameraY = bounds.h - visibleWorldHeight / 2;
        cameraY = bounds.y + clampValue(localPlayer.renderY - bounds.y, minCameraY, maxCameraY);
    } else {
        cameraY = bounds.y + bounds.h / 2;
    }

    // Se redondean por separado el centro y la posición escalada para que el
    // jugador propio quede siempre en el mismo píxel de pantalla (sin temblor).
    return {
        x: Math.round(canvas.width / 2) - Math.round(cameraX * zoom),
        y: Math.round(canvas.height / 2) - Math.round(cameraY * zoom),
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
const PROJECTILE_STYLES = {
    orb: { radius: 2.2, core: "#fff6c9", glow: "rgba(249, 214, 92, 0.45)", glowRadius: 4 },
    npc: { radius: 2.2, core: "#d6f4ff", glow: "rgba(113, 215, 255, 0.45)", glowRadius: 4 },
    burst: { radius: 3.2, core: "#ffd1a1", glow: "rgba(255, 122, 69, 0.55)", glowRadius: 6 }
};

function drawProjectile(projectile) {
    const style = PROJECTILE_STYLES[projectile.kind] || PROJECTILE_STYLES.orb;
    const x = projectile.renderX;
    const y = projectile.renderY;

    ctx.fillStyle = style.glow;
    ctx.beginPath();
    ctx.arc(x, y, style.glowRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = style.core;
    ctx.beginPath();
    ctx.arc(x, y, style.radius, 0, Math.PI * 2);
    ctx.fill();
}

// Runas: círculo en el suelo que aparece al colocarse, se activa (armAt) y
// lanza un pulso visible cada pulseMs.
function drawZones(renderTime) {
    for (const [id, zone] of zones) {
        if (renderTime > zone.e + 200 || (zone.removedAt && renderTime > zone.removedAt)) {
            zones.delete(id);
            continue;
        }
        if (renderTime < zone.t) continue;

        const armed = renderTime >= zone.a;
        const appear = Math.min(1, (renderTime - zone.t) / Math.max(1, zone.a - zone.t));
        const fadeOut = Math.max(0, Math.min(1, (zone.e + 200 - renderTime) / 300));
        const radius = zone.r * (armed ? 1 : 0.4 + appear * 0.6);

        ctx.save();
        ctx.globalAlpha = fadeOut;
        ctx.fillStyle = armed ? "rgba(168, 85, 247, 0.18)" : "rgba(168, 85, 247, 0.08)";
        ctx.beginPath();
        ctx.arc(zone.x, zone.y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(216, 180, 254, 0.85)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash(armed ? [] : [3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Símbolo central que gira lentamente.
        ctx.translate(zone.x, zone.y);
        ctx.rotate((renderTime - zone.t) / 900);
        ctx.strokeStyle = "rgba(233, 213, 255, 0.9)";
        ctx.beginPath();
        for (let point = 0; point < 4; point++) {
            const angle = point * Math.PI / 2;
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(angle) * 5, Math.sin(angle) * 5);
        }
        ctx.stroke();
        ctx.restore();

        if (armed && zone.p > 0) {
            const sincePulse = (renderTime - zone.a) % zone.p;
            const progress = sincePulse / Math.min(350, zone.p);
            if (progress < 1) {
                ctx.save();
                ctx.globalAlpha = (1 - progress) * fadeOut;
                ctx.strokeStyle = "#e9d5ff";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(zone.x, zone.y, zone.r * (0.3 + progress * 0.7), 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
        }
    }
}

const EFFECT_DURATION_MS = 420;

function drawEffects(renderTime) {
    for (const [id, effect] of effects) {
        const age = renderTime - effect.t;
        if (age > EFFECT_DURATION_MS) {
            effects.delete(id);
            continue;
        }
        if (age < 0) continue;

        const progress = age / EFFECT_DURATION_MS;
        const radius = effect.r * (0.35 + 0.65 * Math.sqrt(progress));
        ctx.save();
        ctx.globalAlpha = 1 - progress;
        ctx.fillStyle = "rgba(255, 140, 60, 0.35)";
        ctx.beginPath();
        ctx.arc(effect.x, effect.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffd29a";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 246, 220, 0.8)";
        ctx.beginPath();
        ctx.arc(effect.x, effect.y, Math.max(1, effect.r * 0.25 * (1 - progress)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

function drawWorld() {
    const hasTiles = Boolean(currentMapRender.url);
    ctx.fillStyle = hasTiles ? "#000000" : map.visuals?.background || "#5d9650";
    fillVisibleWorldRect();

    if (hasTiles) {
        if (currentMapRender.data) {
            drawVisibleChunks();
            drawAnimatedTiles();
        }
    } else {
        drawFallbackGroundPattern();
        for (const wall of map.walls || []) {
            if (rectIntersectsCamera(wall.x, wall.y, wall.w, wall.h)) drawWall(wall);
        }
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
    if (w > 0 && h > 0) ctx.fillRect(x, y, w, h);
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

// Dibuja solo los trozos (CHUNK_SIZE x CHUNK_SIZE) visibles. Cada trozo se
// pinta una vez en un canvas propio y se reutiliza; así un mapa enorme como
// map3 (50.000 tiles) no necesita un canvas gigante que los móviles no aguantan.
function drawVisibleChunks() {
    const startX = Math.max(0, Math.floor(currentCamera.worldX / CHUNK_SIZE));
    const startY = Math.max(0, Math.floor(currentCamera.worldY / CHUNK_SIZE));
    const endX = Math.floor((currentCamera.worldX + currentCamera.visibleWorldWidth) / CHUNK_SIZE);
    const endY = Math.floor((currentCamera.worldY + currentCamera.visibleWorldHeight) / CHUNK_SIZE);

    for (let chunkY = startY; chunkY <= endY; chunkY++) {
        for (let chunkX = startX; chunkX <= endX; chunkX++) {
            const chunk = getChunkCanvas(chunkX, chunkY);
            if (chunk) ctx.drawImage(chunk, chunkX * CHUNK_SIZE, chunkY * CHUNK_SIZE);
        }
    }
}

function getChunkCanvas(chunkX, chunkY) {
    const key = `${chunkX},${chunkY}`;
    const render = currentMapRender;
    const cached = render.chunks.get(key);
    if (cached) {
        // Lo movemos al final para que el LRU conserve los trozos recientes.
        render.chunks.delete(key);
        render.chunks.set(key, cached);
        return cached;
    }

    const tiles = render.chunkTiles.get(key);
    if (!tiles) return null;

    // Esperamos a que estén cargadas las imágenes que usa este trozo.
    for (let index = 2; index < tiles.length; index += 5) {
        const image = render.tilesets[tiles[index]]?.image;
        if (image && !image.loaded && !image.failed) return null;
    }

    const tileSize = render.tileSize;
    const chunkCanvas = document.createElement("canvas");
    chunkCanvas.width = CHUNK_SIZE;
    chunkCanvas.height = CHUNK_SIZE;
    const chunkContext = chunkCanvas.getContext("2d");
    configureRenderingContext(chunkContext);

    const originX = chunkX * CHUNK_SIZE;
    const originY = chunkY * CHUNK_SIZE;
    for (let index = 0; index < tiles.length; index += 5) {
        const image = render.tilesets[tiles[index + 2]]?.image;
        if (!image || !image.loaded) continue;
        chunkContext.drawImage(
            image,
            tiles[index + 3] * tileSize,
            tiles[index + 4] * tileSize,
            tileSize,
            tileSize,
            tiles[index] * tileSize - originX,
            tiles[index + 1] * tileSize - originY,
            tileSize,
            tileSize
        );
    }

    render.chunks.set(key, chunkCanvas);
    if (render.chunks.size > MAX_CACHED_CHUNKS) {
        render.chunks.delete(render.chunks.keys().next().value);
    }
    return chunkCanvas;
}

function drawAnimatedTiles() {
    const render = currentMapRender;
    const tileSize = render.tileSize || 16;
    const animations = render.data?.animations || {};
    const now = performance.now();

    for (const entry of render.animatedTiles) {
        if (!rectIntersectsCamera(entry.x, entry.y, tileSize, tileSize, tileSize)) continue;

        const animation = animations[entry.animationId];
        if (!animation || !animation.frames?.length || !animation.tilesetId) continue;

        const frameRate = Math.max(1, Number(animation.frameRate) || 200);
        const frame = animation.frames[Math.floor(now / frameRate) % animation.frames.length];
        const image = render.tilesetsById?.get(animation.tilesetId)?.image;
        if (!image || !image.loaded) continue;

        ctx.drawImage(
            image,
            (Number(frame.x) || 0) * tileSize,
            (Number(frame.y) || 0) * tileSize,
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
    const x = snapToScreen(player.x);
    const y = snapToScreen(player.y);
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

    // Sprite anclado a los pies, alineado a píxeles de pantalla
    if (sprite) {
        ctx.drawImage(
            sprite,
            x - drawWidth / 2,
            y - drawHeight + 2,
            drawWidth,
            drawHeight
        );
    } else {
        drawFallbackPlayerBody(player, x, y);
    }

    // Etiqueta del nombre justo encima de la cabeza
    ctx.font = "bold 12px system-ui";
    ctx.textAlign = "center";
    const textWidth = ctx.measureText(player.name || "").width;
    const nameY = y - drawHeight - 6;

    ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
    ctx.fillRect(x - textWidth / 2 - 4, nameY - 13, textWidth + 8, 16);

    ctx.fillStyle = "#ffffff";
    ctx.fillText(player.name || "", x, nameY);

    // Zona de colisión: solo con ?debug en la URL
    if (DEBUG) {
        ctx.strokeStyle = "#00ffcc";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, physics.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "rgba(0, 255, 204, 0.35)";
        ctx.fill();
    }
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
