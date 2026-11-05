// --- State ---
const state = {
    tileSize: 32,
    mapWidth: 50,
    mapHeight: 50,
    tilesets: [], // Array of {id, name, image, width, height}
    activeTilesetId: null,
    activeLayerIndex: 0,
    layers: [{ name: 'Capa 1', visible: true, data: {} }],
    collisionData: {},
    collisionMode: false,
    selectedTile: { x: 0, y: 0 },
    currentTool: 'brush',
    isDragging: false,
    zoom: 1.0,
    paletteZoom: 1.0,
    animations: {}, // {id: {name, tilesetId, frames: [{x,y}], frameRate}}
    entityData: {}, // { "x,y": { id, type, attributes: {} } }
    entityMode: false,
    nextTilesetId: 1,
    nextAnimId: 1
};

// --- DOM Elements ---
const canvas = document.getElementById('mapCanvas');
const ctx = canvas.getContext('2d');
const paletteCanvas = document.getElementById('paletteCanvas');
const paletteCtx = paletteCanvas.getContext('2d');
const layersList = document.getElementById('layersList');
const selectionStatus = document.getElementById('selectionStatus');
const tilesetsList = document.getElementById('tilesetsList');
const animationsList = document.getElementById('animationsList');

// Inputs
const tilesetInput = document.getElementById('tilesetInput');
const tileSizeInput = document.getElementById('tileSize');
const mapWidthInput = document.getElementById('mapWidth');
const mapHeightInput = document.getElementById('mapHeight');
const zoomSlider = document.getElementById('zoomSlider');
const paletteZoomSlider = document.getElementById('paletteZoomSlider');
const paletteZoomValue = document.getElementById('paletteZoomValue');
const collisionToggle = document.getElementById('collisionToggle');

// Tools
const toolBtns = document.querySelectorAll('.tool-btn');
const exportBtn = document.getElementById('exportJsonBtn');
const loadJsonBtn = document.getElementById('loadJsonBtn');
const jsonInput = document.getElementById('jsonInput');
const addLayerBtn = document.getElementById('addLayerBtn');
const deleteLayerBtn = document.getElementById('deleteLayerBtn');
const newAnimBtn = document.getElementById('newAnimBtn');
const entityToggle = document.getElementById('entityToggle');

// Entity Modal Elements
const entityModal = document.getElementById('entityModal');
const closeEntityModal = document.getElementById('closeEntityModal');
const saveEntityBtn = document.getElementById('saveEntityBtn');
const deleteEntityBtn = document.getElementById('deleteEntityBtn');
const entityIdInput = document.getElementById('entityId');
const entityTypeSelect = document.getElementById('entityType');
const entityAttributesText = document.getElementById('entityAttributes');
const mapMetadataInputs = {
    id: document.getElementById('mapId'),
    name: document.getElementById('mapName'),
    description: document.getElementById('mapDescription'),
    difficulty: document.getElementById('mapDifficulty'),
    type: document.getElementById('mapType'),
    startingZone: document.getElementById('mapStartingZone'),
    background: document.getElementById('mapBackground')
};
let currentEditingEntityKey = null;

// --- Tileset Management ---
tilesetInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
        const img = new Image();
        img.onload = () => {
            const tileset = {
                id: `tileset_${state.nextTilesetId++}`,
                name: file.name,
                image: img,
                width: img.width,
                height: img.height
            };
            state.tilesets.push(tileset);
            state.activeTilesetId = tileset.id;
            renderTilesetsUI();
            drawPalette();
        };
        img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
});

function renderTilesetsUI() {
    tilesetsList.innerHTML = '';
    state.tilesets.forEach(tileset => {
        const div = document.createElement('div');
        div.className = `tileset-item ${state.activeTilesetId === tileset.id ? 'active' : ''}`;
        div.innerHTML = `
            <span>${tileset.name}</span>
            <button onclick="removeTileset('${tileset.id}')">✕</button>
        `;
        div.onclick = (e) => {
            if (e.target.tagName !== 'BUTTON') {
                state.activeTilesetId = tileset.id;
                renderTilesetsUI();
                drawPalette();
            }
        };
        tilesetsList.appendChild(div);
    });
}

window.removeTileset = (id) => {
    if (state.tilesets.length <= 1) {
        alert('Debe haber al menos un tileset');
        return;
    }
    state.tilesets = state.tilesets.filter(t => t.id !== id);
    if (state.activeTilesetId === id) {
        state.activeTilesetId = state.tilesets[0]?.id || null;
    }
    renderTilesetsUI();
    drawPalette();
};

// --- Palette Zoom ---
paletteZoomSlider.addEventListener('input', (e) => {
    state.paletteZoom = parseFloat(e.target.value);
    paletteZoomValue.textContent = `${state.paletteZoom}x`;
    drawPalette();
});

// --- Map Zoom ---
zoomSlider.addEventListener('input', (e) => {
    state.zoom = parseFloat(e.target.value);
    updateCanvasSize();
});

// --- Collision Toggle ---
collisionToggle.addEventListener('change', (e) => {
    state.collisionMode = e.target.checked;
    if (state.collisionMode) {
        state.entityMode = false;
        entityToggle.checked = false;
    }
    renderMap();
});

// --- Entity Toggle ---
entityToggle.addEventListener('change', (e) => {
    state.entityMode = e.target.checked;
    if (state.entityMode) {
        state.collisionMode = false;
        collisionToggle.checked = false;
    }
    renderMap();
});

// --- Settings ---
tileSizeInput.addEventListener('change', (e) => {
    state.tileSize = parseInt(e.target.value);
    updateCanvasSize();
    drawPalette();
});

document.getElementById('resizeMapBtn').addEventListener('click', () => {
    state.mapWidth = parseInt(mapWidthInput.value);
    state.mapHeight = parseInt(mapHeightInput.value);
    updateCanvasSize();
});

function updateCanvasSize() {
    canvas.width = state.mapWidth * state.tileSize * state.zoom;
    canvas.height = state.mapHeight * state.tileSize * state.zoom;
    ctx.imageSmoothingEnabled = false;
    renderMap();
}

// --- Palette ---
function drawPalette() {
    const activeTileset = state.tilesets.find(t => t.id === state.activeTilesetId);
    if (!activeTileset) {
        paletteCanvas.width = 0;
        paletteCanvas.height = 0;
        return;
    }
    paletteCanvas.width = activeTileset.width * state.paletteZoom;
    paletteCanvas.height = activeTileset.height * state.paletteZoom;
    paletteCtx.imageSmoothingEnabled = false;
    paletteCtx.clearRect(0, 0, paletteCanvas.width, paletteCanvas.height);
    paletteCtx.save();
    paletteCtx.scale(state.paletteZoom, state.paletteZoom);
    paletteCtx.drawImage(activeTileset.image, 0, 0);
    paletteCtx.restore();

    // Draw selection box
    paletteCtx.strokeStyle = 'red';
    paletteCtx.lineWidth = 2;
    paletteCtx.strokeRect(
        state.selectedTile.x * state.tileSize * state.paletteZoom,
        state.selectedTile.y * state.tileSize * state.paletteZoom,
        state.tileSize * state.paletteZoom,
        state.tileSize * state.paletteZoom
    );
}

paletteCanvas.addEventListener('mousedown', (e) => {
    if (!state.activeTilesetId) return;
    const rect = paletteCanvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / state.paletteZoom;
    const y = (e.clientY - rect.top) / state.paletteZoom;
    const tx = Math.floor(x / state.tileSize);
    const ty = Math.floor(y / state.tileSize);
    state.selectedTile = { x: tx, y: ty };

    // Al seleccionar un tile normal, desactivamos la animación seleccionada
    state.selectedAnimation = null;

    drawPalette();
    selectionStatus.innerText = `X:${tx} Y:${ty}`;

    // If animation modal is open, add frame
    if (currentEditingAnimId && !animationModal.classList.contains('hidden')) {
        const anim = state.animations[currentEditingAnimId];
        anim.frames.push({ x: tx, y: ty });
        renderFramesList();
        startAnimationPreview();
    } else if (!state.collisionMode) {
        state.currentTool = 'brush';
        updateToolUI();
    }
});

// --- Map Painting ---
canvas.addEventListener('mousedown', (e) => {
    state.isDragging = true;
    handlePaint(e);
});
canvas.addEventListener('mousemove', (e) => {
    if (state.isDragging) handlePaint(e);
});
canvas.addEventListener('mouseup', () => state.isDragging = false);
canvas.addEventListener('mouseleave', () => state.isDragging = false);

function handlePaint(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;
    const tx = Math.floor(mx / (state.tileSize * state.zoom));
    const ty = Math.floor(my / (state.tileSize * state.zoom));

    if (tx < 0 || ty < 0 || tx >= state.mapWidth || ty >= state.mapHeight) return;
    const key = `${tx},${ty}`;

    if (state.collisionMode) {
        // Collision painting
        if (state.currentTool === 'brush') {
            state.collisionData[key] = true;
        } else if (state.currentTool === 'eraser') {
            delete state.collisionData[key];
        }
    } else if (state.entityMode) {
        // Entity painting
        if (state.currentTool === 'brush') {
            if (state.entityData[key]) {
                // Edit existing entity
                openEntityModal(key);
                state.isDragging = false; // Stop dragging to avoid multiple opens
                return; // Stop processing this paint event
            } else {
                // Create new entity
                state.entityData[key] = {
                    id: `entity_${tx}_${ty}`,
                    type: 'enemy',
                    attributes: {}
                };
            }
        } else if (state.currentTool === 'eraser') {
            delete state.entityData[key];
        }
    } else {
        // Tile painting
        const layer = state.layers[state.activeLayerIndex];
        if (!layer || !layer.visible) return;

        if (state.currentTool === 'brush') {
            // Check if we're painting an animation or a static tile
            if (state.selectedAnimation) {
                layer.data[key] = {
                    animationId: state.selectedAnimation
                };
            } else if (state.activeTilesetId) {
                layer.data[key] = {
                    tilesetId: state.activeTilesetId,
                    x: state.selectedTile.x,
                    y: state.selectedTile.y
                };
            }
        } else if (state.currentTool === 'eraser') {
            delete layer.data[key];
        } else if (state.currentTool === 'fill') {
            floodFill(tx, ty, layer);
        }
    }
    renderMap();
}

function floodFill(startX, startY, layer) {
    const key = `${startX},${startY}`;
    const targetTile = layer.data[key];
    const newTile = {
        tilesetId: state.activeTilesetId,
        x: state.selectedTile.x,
        y: state.selectedTile.y
    };

    const isSame = (t1, t2) => {
        if (!t1 && !t2) return true;
        if (!t1 || !t2) return false;
        return t1.tilesetId === t2.tilesetId && t1.x === t2.x && t1.y === t2.y;
    };

    if (isSame(targetTile, newTile)) return;

    const queue = [[startX, startY]];
    const visited = new Set();

    while (queue.length > 0) {
        const [x, y] = queue.pop();
        const k = `${x},${y}`;
        if (visited.has(k)) continue;
        if (x < 0 || y < 0 || x >= state.mapWidth || y >= state.mapHeight) continue;
        if (!isSame(layer.data[k], targetTile)) continue;

        layer.data[k] = { ...newTile };
        visited.add(k);

        queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
}

// --- Rendering ---
function renderMap() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(state.zoom, state.zoom);

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= state.mapWidth * state.tileSize; x += state.tileSize) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, state.mapHeight * state.tileSize);
    }
    for (let y = 0; y <= state.mapHeight * state.tileSize; y += state.tileSize) {
        ctx.moveTo(0, y);
        ctx.lineTo(state.mapWidth * state.tileSize, y);
    }
    ctx.stroke();

    // Render Layers
    const ts = state.tileSize;
    state.layers.forEach(layer => {
        if (!layer.visible) return;
        for (const [key, tile] of Object.entries(layer.data)) {
            const [x, y] = key.split(',').map(Number);

            // Check if it's an animation or static tile
            if (tile.animationId) {
                const anim = state.animations[tile.animationId];
                if (anim && anim.frames.length > 0) {
                    const tileset = state.tilesets.find(t => t.id === anim.tilesetId);
                    // Dynamically calculate frame based on time
                    const frameIndex = Math.floor(Date.now() / (anim.frameRate || 200)) % anim.frames.length;
                    const frame = anim.frames[frameIndex];
                    if (tileset) {
                        ctx.drawImage(
                            tileset.image,
                            frame.x * ts, frame.y * ts, ts, ts,
                            x * ts, y * ts, ts, ts
                        );
                    }
                }
            } else {
                // Static tile
                const tileset = state.tilesets.find(t => t.id === tile.tilesetId);
                if (tileset) {
                    ctx.drawImage(
                        tileset.image,
                        tile.x * ts, tile.y * ts, ts, ts,
                        x * ts, y * ts, ts, ts
                    );
                } else {
                    ctx.fillStyle = 'rgba(200,0,200,0.5)';
                    ctx.fillRect(x * ts, y * ts, ts, ts);
                }
            }
        }
    });

    // Render Collisions
    if (state.collisionMode) {
        ctx.fillStyle = 'rgba(255, 0, 0, 0.5)';
        for (const key of Object.keys(state.collisionData)) {
            const [x, y] = key.split(',').map(Number);
            ctx.fillRect(x * ts, y * ts, ts, ts);
        }
    }

    // Render Entities
    const entityColors = {
        enemy: 'rgba(255, 0, 0, 0.7)',
        npc: 'rgba(0, 255, 0, 0.7)',
        mob: 'rgba(255, 255, 0, 0.7)',
        object: 'rgba(0, 255, 255, 0.7)',
        boss: 'rgba(255, 0, 255, 0.7)',
        teleport: 'rgba(150, 0, 255, 0.7)',
        spawn: 'rgba(0, 100, 255, 0.7)'
    };

    for (const [key, entity] of Object.entries(state.entityData)) {
        const [x, y] = key.split(',').map(Number);
        ctx.fillStyle = entityColors[entity.type] || 'rgba(255,255,255,0.7)';
        ctx.fillRect(x * ts, y * ts, ts, ts);

        // Draw label
        ctx.fillStyle = 'white';
        ctx.font = 'bold 12px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = entity.type.charAt(0).toUpperCase();
        ctx.fillText(label, x * ts + ts / 2, y * ts + ts / 2);

        if (state.entityMode) {
            ctx.strokeStyle = 'white';
            ctx.lineWidth = 2;
            ctx.strokeRect(x * ts, y * ts, ts, ts);
        }
    }

    ctx.restore();
}

// --- Tools UI ---
toolBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        if (btn.id === 'toolBrush') state.currentTool = 'brush';
        if (btn.id === 'toolEraser') state.currentTool = 'eraser';
        if (btn.id === 'toolFill') state.currentTool = 'fill';
        updateToolUI();
    });
});

function updateToolUI() {
    toolBtns.forEach(btn => btn.classList.remove('active'));
    if (state.currentTool === 'brush') document.getElementById('toolBrush').classList.add('active');
    if (state.currentTool === 'eraser') document.getElementById('toolEraser').classList.add('active');
    if (state.currentTool === 'fill') document.getElementById('toolFill').classList.add('active');
}

// --- Layers UI ---
addLayerBtn.addEventListener('click', () => {
    state.layers.push({ name: `Capa ${state.layers.length + 1}`, visible: true, data: {} });
    state.activeLayerIndex = state.layers.length - 1;
    renderLayersUI();
});

deleteLayerBtn.addEventListener('click', () => {
    if (state.layers.length <= 1) return;
    state.layers.splice(state.activeLayerIndex, 1);
    state.activeLayerIndex = Math.max(0, state.activeLayerIndex - 1);
    renderLayersUI();
    renderMap();
});

function renderLayersUI() {
    layersList.innerHTML = '';
    [...state.layers].reverse().forEach((layer, revIndex) => {
        const realIndex = state.layers.length - 1 - revIndex;
        const div = document.createElement('div');
        div.className = `layer-item ${realIndex === state.activeLayerIndex ? 'active' : ''}`;
        div.innerHTML = `
            <input type="text" value="${layer.name}" onchange="updateLayerName(${realIndex}, this.value)">
            <div class="layer-actions">
                <button onclick="toggleVisibility(${realIndex})">${layer.visible ? '👁️' : '🚫'}</button>
            </div>
        `;
        div.onclick = (e) => {
            if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return;
            state.activeLayerIndex = realIndex;
            renderLayersUI();
        };
        layersList.appendChild(div);
    });
}

window.toggleVisibility = (index) => {
    state.layers[index].visible = !state.layers[index].visible;
    renderLayersUI();
    renderMap();
};

window.updateLayerName = (index, val) => {
    state.layers[index].name = val;
};

// --- Animations UI ---
let currentEditingAnimId = null;
let animPreviewInterval = null;

const animationModal = document.getElementById('animationModal');
const animModalTitle = document.getElementById('animModalTitle');
const animNameInput = document.getElementById('animName');
const animFrameRateInput = document.getElementById('animFrameRate');
const framesList = document.getElementById('framesList');
const animPreviewCanvas = document.getElementById('animPreviewCanvas');
const animPreviewCtx = animPreviewCanvas.getContext('2d');
const closeAnimModal = document.getElementById('closeAnimModal');
const saveAnimBtn = document.getElementById('saveAnimBtn');
const deleteAnimBtn = document.getElementById('deleteAnimBtn');
const useAnimBtn = document.getElementById('useAnimBtn');

animPreviewCtx.imageSmoothingEnabled = false;

newAnimBtn.addEventListener('click', () => {
    const name = prompt('Nombre de la animación:');
    if (!name) return;
    const id = `anim_${state.nextAnimId++}`;
    state.animations[id] = {
        name,
        tilesetId: state.activeTilesetId || null,
        frames: [],
        frameRate: 200
    };
    renderAnimationsUI();
    editAnimation(id);
});

function renderAnimationsUI() {
    animationsList.innerHTML = '';
    Object.entries(state.animations).forEach(([id, anim]) => {
        const div = document.createElement('div');
        div.className = 'animation-item';
        div.innerHTML = `${anim.name} (${anim.frames.length} frames)`;
        div.onclick = () => editAnimation(id);
        animationsList.appendChild(div);
    });
}

function editAnimation(id) {
    currentEditingAnimId = id;
    const anim = state.animations[id];

    animModalTitle.textContent = 'Editar Animación: ' + anim.name;
    animNameInput.value = anim.name;
    animFrameRateInput.value = anim.frameRate;

    renderFramesList();
    startAnimationPreview();
    animationModal.classList.remove('hidden');
}

function renderFramesList() {
    const anim = state.animations[currentEditingAnimId];
    framesList.innerHTML = '';

    anim.frames.forEach((frame, index) => {
        const frameDiv = document.createElement('div');
        frameDiv.className = 'frame-item';

        // Draw frame preview
        const canvas = document.createElement('canvas');
        canvas.width = 32;
        canvas.height = 32;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;

        const tileset = state.tilesets.find(t => t.id === anim.tilesetId);
        if (tileset) {
            ctx.drawImage(
                tileset.image,
                frame.x * state.tileSize, frame.y * state.tileSize,
                state.tileSize, state.tileSize,
                0, 0, 32, 32
            );
        }

        frameDiv.appendChild(canvas);
        frameDiv.innerHTML += `
            <span class="frame-number">${index + 1}</span>
            <button class="remove-frame" onclick="removeFrame(${index})">✕</button>
        `;

        framesList.appendChild(frameDiv);
    });
}

window.removeFrame = (index) => {
    const anim = state.animations[currentEditingAnimId];
    anim.frames.splice(index, 1);
    renderFramesList();
    startAnimationPreview();
};

function startAnimationPreview() {
    if (animPreviewInterval) clearInterval(animPreviewInterval);

    const anim = state.animations[currentEditingAnimId];
    if (!anim || anim.frames.length === 0) {
        animPreviewCtx.clearRect(0, 0, 64, 64);
        return;
    }

    let currentFrame = 0;
    const tileset = state.tilesets.find(t => t.id === anim.tilesetId);

    const drawFrame = () => {
        animPreviewCtx.clearRect(0, 0, 64, 64);
        if (tileset && anim.frames[currentFrame]) {
            const frame = anim.frames[currentFrame];
            animPreviewCtx.drawImage(
                tileset.image,
                frame.x * state.tileSize, frame.y * state.tileSize,
                state.tileSize, state.tileSize,
                0, 0, 64, 64
            );
        }
        currentFrame = (currentFrame + 1) % anim.frames.length;
    };

    drawFrame();
    animPreviewInterval = setInterval(drawFrame, anim.frameRate);
}

closeAnimModal.addEventListener('click', () => {
    closeModal();
});

saveAnimBtn.addEventListener('click', () => {
    const anim = state.animations[currentEditingAnimId];
    anim.name = animNameInput.value;
    anim.frameRate = parseInt(animFrameRateInput.value);
    renderAnimationsUI();
    closeModal();
});

deleteAnimBtn.addEventListener('click', () => {
    if (confirm('¿Eliminar esta animación?')) {
        delete state.animations[currentEditingAnimId];
        renderAnimationsUI();
        closeModal();
    }
});

useAnimBtn.addEventListener('click', () => {
    state.selectedAnimation = currentEditingAnimId;
    state.currentTool = 'brush';
    state.collisionMode = false;
    collisionToggle.checked = false;
    updateToolUI();
    selectionStatus.innerText = `Anim: ${state.animations[currentEditingAnimId].name}`;
    closeModal();
});

function closeModal() {
    animationModal.classList.add('hidden');
    if (animPreviewInterval) {
        clearInterval(animPreviewInterval);
        animPreviewInterval = null;
    }
    currentEditingAnimId = null;
}

// --- Entity Modal ---
function openEntityModal(key) {
    currentEditingEntityKey = key;
    const entity = state.entityData[key];
    entityIdInput.value = entity.id;
    entityTypeSelect.value = entity.type;

    // Auto-fill attributes if empty for teleport
    if (entity.type === 'teleport' && Object.keys(entity.attributes).length === 0) {
        entity.attributes = {
            targetMap: "map2.js",
            targetEntityID: "entity_0_0"
        };
    } else if (entity.type === 'spawn' && Object.keys(entity.attributes).length === 0) {
        entity.attributes = {
            isDefault: true
        };
    }

    entityAttributesText.value = JSON.stringify(entity.attributes, null, 2);
    entityModal.classList.remove('hidden');
}

closeEntityModal.addEventListener('click', () => {
    entityModal.classList.add('hidden');
    currentEditingEntityKey = null;
});

saveEntityBtn.addEventListener('click', () => {
    if (!currentEditingEntityKey) return;
    const entity = state.entityData[currentEditingEntityKey];
    entity.id = entityIdInput.value;
    entity.type = entityTypeSelect.value;
    try {
        entity.attributes = JSON.parse(entityAttributesText.value || '{}');
        entityModal.classList.add('hidden');
        currentEditingEntityKey = null;
        renderMap();
    } catch (e) {
        alert('Error en el formato JSON de los atributos');
    }
});

deleteEntityBtn.addEventListener('click', () => {
    if (!currentEditingEntityKey) return;
    delete state.entityData[currentEditingEntityKey];
    entityModal.classList.add('hidden');
    currentEditingEntityKey = null;
    renderMap();
});

// --- Greedy Meshing Export ---
function getOptimizationCollisions() {
    const grid = [];
    for (let y = 0; y < state.mapHeight; y++) {
        grid[y] = [];
        for (let x = 0; x < state.mapWidth; x++) {
            grid[y][x] = state.collisionData[`${x},${y}`] ? 1 : 0;
        }
    }

    const rects = [];
    const used = new Set();

    for (let y = 0; y < state.mapHeight; y++) {
        for (let x = 0; x < state.mapWidth; x++) {
            if (grid[y][x] === 1 && !used.has(`${x},${y}`)) {
                let w = 0;
                while (x + w < state.mapWidth && grid[y][x + w] === 1 && !used.has(`${x + w},${y}`)) w++;

                let h = 1;
                while (y + h < state.mapHeight) {
                    let matchingRow = true;
                    for (let k = 0; k < w; k++) {
                        if (grid[y + h][x + k] !== 1 || used.has(`${x + k},${y + h}`)) {
                            matchingRow = false;
                            break;
                        }
                    }
                    if (!matchingRow) break;
                    h++;
                }

                for (let yy = 0; yy < h; yy++) {
                    for (let xx = 0; xx < w; xx++) {
                        used.add(`${x + xx},${y + yy}`);
                    }
                }

                rects.push({ x: x * state.tileSize, y: y * state.tileSize, width: w * state.tileSize, height: h * state.tileSize });
            }
        }
    }
    return rects;
}

// --- Export / Import ---
exportBtn.addEventListener('click', () => {
    const collisions = getOptimizationCollisions();
    const mapId = mapMetadataInputs.id.value.trim().replace(/\.js$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!mapId) {
        alert('Indica un ID válido para el mapa.');
        mapMetadataInputs.id.focus();
        return;
    }
    const tilesetsMeta = state.tilesets.map(t => ({ id: t.id, name: t.name, src: t.name }));

    const data = {
        id: mapId,
        name: mapMetadataInputs.name.value.trim() || mapId,
        tileSize: state.tileSize,
        width: state.mapWidth,
        height: state.mapHeight,
        tilesets: tilesetsMeta,
        layers: state.layers,
        animations: state.animations,
        rawCollisions: state.collisionData,
        collisions: collisions,
        entities: state.entityData,
        visuals: { background: mapMetadataInputs.background.value },
        worldInfo: {
            description: mapMetadataInputs.description.value.trim(),
            difficulty: mapMetadataInputs.difficulty.value.trim() || 'Media',
            type: mapMetadataInputs.type.value.trim() || 'Aventura',
            startingZone: mapMetadataInputs.startingZone.value.trim() || 'Punto de llegada'
        }
    };

    const jsContent = `window.gameMapData = ${JSON.stringify(data, null, 2)};`;
    const blob = new Blob([jsContent], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${mapId}.js`;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

loadJsonBtn.addEventListener('click', () => jsonInput.click());

jsonInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
        try {
            let content = evt.target.result;
            if (content.trim().startsWith('window.gameMapData')) {
                const eqIndex = content.indexOf('=');
                const colIndex = content.lastIndexOf(';');
                if (eqIndex !== -1) {
                    content = content.substring(eqIndex + 1, colIndex !== -1 ? colIndex : undefined);
                }
            }

            const data = JSON.parse(content);
            mapMetadataInputs.id.value = data.id || data.name || file.name.replace(/\.(js|json)$/i, '');
            mapMetadataInputs.name.value = data.name || data.mapName || mapMetadataInputs.id.value;
            mapMetadataInputs.description.value = data.worldInfo?.description || '';
            mapMetadataInputs.difficulty.value = data.worldInfo?.difficulty || 'Media';
            mapMetadataInputs.type.value = data.worldInfo?.type || 'Aventura';
            mapMetadataInputs.startingZone.value = data.worldInfo?.startingZone || 'Punto de llegada';
            mapMetadataInputs.background.value = data.visuals?.background || '#5d9650';
            state.tileSize = data.tileSize || 32;
            state.mapWidth = data.width || 50;
            state.mapHeight = data.height || 50;
            state.layers = data.layers || [{ name: 'Capa 1', visible: true, data: {} }];
            state.collisionData = data.rawCollisions || {};
            state.animations = data.animations || {};
            state.entityData = data.entities || {};
            state.activeLayerIndex = 0;
            state.zoom = 1;
            state.collisionMode = false;
            state.entityMode = false;
            collisionToggle.checked = false;
            entityToggle.checked = false;
            zoomSlider.value = 1;

            // --- Automatic Tileset Loading ---
            state.tilesets = [];
            let loadedCount = 0;
            const tilesetsToLoad = data.tilesets || [];

            if (tilesetsToLoad.length === 0) {
                updateCanvasSize();
                renderLayersUI();
                renderAnimationsUI();
                renderMap();
                renderTilesetsUI();
                return;
            }

            const loadPromises = tilesetsToLoad.map(tsMeta => {
                return new Promise((resolve) => {
                    const img = new Image();
                    img.onload = () => {
                        state.tilesets.push({
                            id: tsMeta.id,
                            name: tsMeta.name,
                            image: img,
                            width: img.width,
                            height: img.height
                        });
                        loadedCount++;
                        resolve();
                    };
                    img.onerror = () => {
                        console.warn(`No se pudo cargar el tileset: ${tsMeta.name}`);
                        resolve();
                    };
                    const source = tsMeta.src || tsMeta.path || tsMeta.name;
                    if (/^(data:|blob:|https?:\/\/|\/)/i.test(source)) {
                        img.src = source;
                    } else {
                        img.src = new URL(source, new URL(file.name, window.location.href)).href;
                    }
                });
            });

            Promise.all(loadPromises).then(() => {
                // Determine nextTilesetId to avoid conflicts
                let maxId = 0;
                state.tilesets.forEach(ts => {
                    const num = parseInt(ts.id.replace('tileset_', ''));
                    if (!isNaN(num) && num > maxId) maxId = num;
                });
                state.nextTilesetId = maxId + 1;

                if (state.tilesets.length > 0) {
                    state.activeTilesetId = state.tilesets[0].id;
                }

                updateCanvasSize();
                renderLayersUI();
                renderAnimationsUI();
                renderTilesetsUI();
                drawPalette();
                renderMap();

                if (loadedCount < tilesetsToLoad.length) {
                    alert(`Mapa cargado. ${loadedCount}/${tilesetsToLoad.length} tilesets cargados automáticamente. Los faltantes deben cargarse manualmente.`);
                } else {
                    console.log('Todos los tilesets cargados correctamente.');
                }
            });
        } catch (err) {
            console.error(err);
            alert('Error al leer el archivo.');
        }
    };
    reader.readAsText(file);
});

// --- Loop ---
function animationLoop() {
    renderMap();
    requestAnimationFrame(animationLoop);
}

// --- Initialization ---
function init() {
    updateCanvasSize();
    renderLayersUI();
    renderTilesetsUI();
    renderAnimationsUI();
    renderMap();
    animationLoop(); // Iniciar el loop de animación
}

init();
