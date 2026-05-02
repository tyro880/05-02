const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const miniMapCanvas = document.getElementById('miniMapCanvas');
const miniCtx = miniMapCanvas.getContext('2d');

let socket;
let gameState = {
    mapSize: 50,
    playerId: null,
    players: [],
    resources: [],
    armies: []
};

let camera = { x: 0, y: 0, zoom: 1 };
let TILE_SIZE = 30;

let hoveredTile = null;
let selectedTarget = null;
let animationTime = 0;
let lastFrameTime = performance.now();

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    miniMapCanvas.width = 200;
    miniMapCanvas.height = 200;
}

function init() {
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    
    connectToServer();
    setupEventListeners();
    requestAnimationFrame(gameLoop);
}

function connectToServer() {
    socket = io();
    
    socket.on('connect', () => {
        updateConnectionStatus(true);
    });
    
    socket.on('disconnect', () => {
        updateConnectionStatus(false);
    });
    
    socket.on('init', (data) => {
        gameState.playerId = data.playerId;
        gameState.mapSize = data.mapSize;
        gameState.players = data.players;
        gameState.resources = data.resources;
        gameState.armies = data.armies;
        
        const myPlayer = gameState.players.find(p => p.id === gameState.playerId);
        if (myPlayer) {
            camera.x = myPlayer.x * TILE_SIZE - canvas.width / 2;
            camera.y = myPlayer.y * TILE_SIZE - canvas.height / 2;
        }
        
        updateUI();
    });
    
    socket.on('update', (data) => {
        gameState.players = data.players;
        gameState.resources = data.resources;
        gameState.armies = data.armies;
        updateUI();
    });
    
    socket.on('battle', (data) => {
        showBattleBanner(data);
    });
}

function updateConnectionStatus(connected) {
    const statusEl = document.getElementById('connectionStatus');
    const textEl = document.getElementById('statusText');
    if (connected) {
        statusEl.className = 'connected';
        textEl.textContent = '已连接';
    } else {
        statusEl.className = 'disconnected';
        textEl.textContent = '连接断开';
    }
}

function updateUI() {
    const myPlayer = gameState.players.find(p => p.id === gameState.playerId);
    if (myPlayer) {
        document.getElementById('playerName').textContent = myPlayer.name;
        document.getElementById('foodValue').textContent = myPlayer.food.toLocaleString();
        document.getElementById('goldValue').textContent = myPlayer.gold.toLocaleString();
        document.getElementById('armyValue').textContent = myPlayer.army.toLocaleString();
    }
    
    updateArmyBar();
}

function updateArmyBar() {
    const armyBar = document.getElementById('armyBar');
    const myArmies = gameState.armies.filter(a => a.playerId === gameState.playerId);
    
    if (myArmies.length === 0) {
        armyBar.style.display = 'none';
        return;
    }
    
    armyBar.style.display = 'flex';
    armyBar.innerHTML = '';
    
    myArmies.forEach(army => {
        const now = Date.now();
        const remaining = Math.max(0, army.endTime - now);
        const seconds = Math.ceil(remaining / 1000);
        
        const targetPlayer = gameState.players.find(
            p => Math.abs(p.x - army.targetX) < 0.5 && Math.abs(p.y - army.targetY) < 0.5
        );
        
        const targetResource = gameState.resources.find(
            r => Math.abs(r.x - army.targetX) < 0.5 && Math.abs(r.y - army.targetY) < 0.5
        );
        
        let targetName = '未知目标';
        if (targetPlayer) targetName = targetPlayer.name + ' 的城池';
        else if (targetResource) targetName = targetResource.name;
        
        const card = document.createElement('div');
        card.className = 'army-card';
        card.innerHTML = `
            <div class="army-target">目标: ${targetName}</div>
            <div class="army-time">⏱️ ${seconds}秒</div>
            <div class="army-strength">⚔️ ${army.strength} 兵力</div>
        `;
        armyBar.appendChild(card);
    });
}

function showBattleBanner(data) {
    const banner = document.getElementById('battleBanner');
    const isVictory = data.result.winner === gameState.playerId;
    
    banner.className = isVictory ? 'victory' : 'defeat';
    
    let message;
    if (isVictory) {
        message = `胜利！歼敌 ${data.result.loserRemain}`;
    } else {
        message = `战败，剩余 ${data.result.loserRemain} 兵力撤回`;
    }
    
    banner.textContent = message;
    banner.style.display = 'block';
    
    setTimeout(() => {
        banner.style.animation = 'bannerOut 0.5s ease-out forwards';
        setTimeout(() => {
            banner.style.display = 'none';
            banner.style.animation = '';
        }, 500);
    }, 2000);
}

function setupEventListeners() {
    canvas.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('click', handleClick);
    canvas.addEventListener('wheel', handleWheel);
    
    let isDragging = false;
    let dragStartX, dragStartY;
    
    canvas.addEventListener('mousedown', (e) => {
        if (e.button === 2 || e.button === 1) {
            isDragging = true;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
        }
    });
    
    canvas.addEventListener('mousemove', (e) => {
        if (isDragging) {
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            camera.x -= dx;
            camera.y -= dy;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
        }
    });
    
    canvas.addEventListener('mouseup', () => {
        isDragging = false;
    });
    
    canvas.addEventListener('contextmenu', (e) => {
        e.preventDefault();
    });
    
    document.getElementById('recruitBtn').addEventListener('click', () => {
        socket.emit('recruit');
    });
    
    document.querySelectorAll('.radial-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            const action = item.dataset.action;
            
            if (action === 'march') {
                showMarchModal();
            }
            
            hideRadialMenu();
        });
    });
    
    document.getElementById('cancelMarch').addEventListener('click', hideMarchModal);
    document.getElementById('marchModal').addEventListener('click', (e) => {
        if (e.target.id === 'marchModal') hideMarchModal();
    });
    
    const armySlider = document.getElementById('armySlider');
    armySlider.addEventListener('input', () => {
        document.getElementById('selectedArmy').textContent = armySlider.value;
    });
    
    document.getElementById('confirmMarch').addEventListener('click', () => {
        if (!selectedTarget) return;
        
        const myPlayer = gameState.players.find(p => p.id === gameState.playerId);
        const strength = parseInt(document.getElementById('armySlider').value);
        
        if (myPlayer && strength > 0 && strength <= myPlayer.army) {
            socket.emit('march', {
                targetX: selectedTarget.x,
                targetY: selectedTarget.y,
                strength: strength,
                type: 'infantry'
            });
        }
        
        hideMarchModal();
        selectedTarget = null;
    });
    
    document.addEventListener('click', (e) => {
        if (!e.target.closest('#radialMenu') && !e.target.closest('#gameCanvas')) {
            hideRadialMenu();
        }
    });
}

function handleMouseMove(e) {
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    
    const worldX = (mouseX + camera.x) / TILE_SIZE;
    const worldY = (mouseY + camera.y) / TILE_SIZE;
    
    const tileX = Math.floor(worldX);
    const tileY = Math.floor(worldY);
    
    if (tileX >= 0 && tileX < gameState.mapSize && tileY >= 0 && tileY < gameState.mapSize) {
        hoveredTile = { x: tileX, y: tileY };
    } else {
        hoveredTile = null;
    }
}

function handleClick(e) {
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    
    const worldX = (mouseX + camera.x) / TILE_SIZE;
    const worldY = (mouseY + camera.y) / TILE_SIZE;
    
    const tileX = Math.floor(worldX);
    const tileY = Math.floor(worldY);
    
    const myPlayer = gameState.players.find(p => p.id === gameState.playerId);
    if (!myPlayer) return;
    
    const isOwnTile = tileX === Math.floor(myPlayer.x) && tileY === Math.floor(myPlayer.y);
    
    if (!isOwnTile && hoveredTile) {
        selectedTarget = { x: tileX, y: tileY };
        showRadialMenu(e.clientX, e.clientY);
    }
}

function handleWheel(e) {
    e.preventDefault();
    
    const zoomSpeed = 0.1;
    const oldZoom = camera.zoom;
    
    if (e.deltaY < 0) {
        camera.zoom = Math.min(2, camera.zoom + zoomSpeed);
    } else {
        camera.zoom = Math.max(0.5, camera.zoom - zoomSpeed);
    }
    
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    
    const worldX = mouseX + camera.x;
    const worldY = mouseY + camera.y;
    
    const zoomRatio = camera.zoom / oldZoom;
    camera.x = worldX * zoomRatio - mouseX;
    camera.y = worldY * zoomRatio - mouseY;
    
    TILE_SIZE = 30 * camera.zoom;
}

function showRadialMenu(x, y) {
    const menu = document.getElementById('radialMenu');
    menu.style.display = 'block';
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    
    const items = menu.querySelectorAll('.radial-item');
    const radius = 80;
    const angleStep = (2 * Math.PI) / items.length;
    
    items.forEach((item, index) => {
        const angle = index * angleStep - Math.PI / 2;
        const itemX = Math.cos(angle) * radius - 30;
        const itemY = Math.sin(angle) * radius - 30;
        
        item.style.left = itemX + 'px';
        item.style.top = itemY + 'px';
    });
}

function hideRadialMenu() {
    document.getElementById('radialMenu').style.display = 'none';
}

function showMarchModal() {
    const myPlayer = gameState.players.find(p => p.id === gameState.playerId);
    if (!myPlayer) return;
    
    const slider = document.getElementById('armySlider');
    slider.max = myPlayer.army;
    slider.value = Math.min(10, myPlayer.army);
    
    document.getElementById('maxArmy').textContent = myPlayer.army;
    document.getElementById('selectedArmy').textContent = slider.value;
    
    document.getElementById('marchModal').style.display = 'flex';
}

function hideMarchModal() {
    document.getElementById('marchModal').style.display = 'none';
}

function gameLoop(timestamp) {
    const deltaTime = timestamp - lastFrameTime;
    lastFrameTime = timestamp;
    animationTime += deltaTime;
    
    updateArmyPositions();
    render();
    renderMiniMap();
    
    requestAnimationFrame(gameLoop);
}

function updateArmyPositions() {
    const now = Date.now();
    gameState.armies.forEach(army => {
        const progress = Math.min(1, (now - army.startTime) / (army.endTime - army.startTime));
        army.currentX = army.startX + (army.targetX - army.startX) * progress;
        army.currentY = army.startY + (army.targetY - army.startY) * progress;
    });
}

function render() {
    ctx.fillStyle = '#16213e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    drawGrid();
    drawResources();
    drawMarchLines();
    drawArmies();
    drawPlayers();
    
    if (hoveredTile) {
        drawHoveredTile();
    }
}

function drawGrid() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    
    const startX = Math.floor(camera.x / TILE_SIZE) * TILE_SIZE - camera.x;
    const startY = Math.floor(camera.y / TILE_SIZE) * TILE_SIZE - camera.y;
    
    const tilesX = Math.ceil(canvas.width / TILE_SIZE) + 2;
    const tilesY = Math.ceil(canvas.height / TILE_SIZE) + 2;
    
    for (let i = 0; i <= tilesX; i++) {
        const x = startX + i * TILE_SIZE;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
    }
    
    for (let i = 0; i <= tilesY; i++) {
        const y = startY + i * TILE_SIZE;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
    }
}

function drawResources() {
    gameState.resources.forEach(resource => {
        const screenX = resource.x * TILE_SIZE - camera.x;
        const screenY = resource.y * TILE_SIZE - camera.y;
        
        if (screenX < -TILE_SIZE || screenX > canvas.width + TILE_SIZE ||
            screenY < -TILE_SIZE || screenY > canvas.height + TILE_SIZE) {
            return;
        }
        
        ctx.save();
        ctx.translate(screenX + TILE_SIZE / 2, screenY + TILE_SIZE / 2);
        
        ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.beginPath();
        ctx.arc(0, 0, TILE_SIZE * 0.4, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.font = `${TILE_SIZE * 0.5}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        let icon = '⛏️';
        if (resource.type === 'farm') icon = '🌾';
        else if (resource.type === 'lumber') icon = '🪵';
        
        ctx.fillText(icon, 0, 0);
        
        if (hoveredTile && hoveredTile.x === resource.x && hoveredTile.y === resource.y) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
            const padding = 8;
            const textWidth = ctx.measureText(resource.name).width;
            
            ctx.beginPath();
            ctx.roundRect(-textWidth / 2 - padding, TILE_SIZE * 0.5, 
                         textWidth + padding * 2, 28, 6);
            ctx.fill();
            
            ctx.fillStyle = 'white';
            ctx.font = '12px Arial';
            ctx.fillText(resource.name, 0, TILE_SIZE * 0.5 + 14);
        }
        
        ctx.restore();
    });
}

function drawPlayers() {
    gameState.players.forEach(player => {
        const screenX = player.x * TILE_SIZE - camera.x;
        const screenY = player.y * TILE_SIZE - camera.y;
        
        if (screenX < -TILE_SIZE * 2 || screenX > canvas.width + TILE_SIZE * 2 ||
            screenY < -TILE_SIZE * 2 || screenY > canvas.height + TILE_SIZE * 2) {
            return;
        }
        
        ctx.save();
        ctx.translate(screenX + TILE_SIZE / 2, screenY + TILE_SIZE / 2);
        
        const isMe = player.id === gameState.playerId;
        
        ctx.strokeStyle = isMe ? '#e94560' : player.color;
        ctx.lineWidth = 3;
        ctx.fillStyle = isMe ? 'rgba(233, 69, 96, 0.3)' : player.color + '44';
        
        ctx.beginPath();
        const size = TILE_SIZE * 0.45;
        ctx.moveTo(-size, -size);
        ctx.lineTo(size, -size);
        ctx.lineTo(size, size * 0.6);
        ctx.lineTo(size * 0.6, size);
        ctx.lineTo(-size * 0.6, size);
        ctx.lineTo(-size, size * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        
        ctx.beginPath();
        ctx.rect(-size * 0.8, -size * 0.8, size * 0.4, size * 0.6);
        ctx.rect(size * 0.4, -size * 0.8, size * 0.4, size * 0.6);
        ctx.rect(-size * 0.2, -size * 0.9, size * 0.4, size * 0.5);
        ctx.fillStyle = isMe ? '#e94560' : player.color;
        ctx.fill();
        ctx.stroke();
        
        ctx.font = `${TILE_SIZE * 0.6}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🏰', 0, -TILE_SIZE * 0.05);
        
        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
        const padding = 8;
        ctx.font = '12px Arial';
        const textWidth = ctx.measureText(player.name).width;
        
        ctx.beginPath();
        ctx.roundRect(-textWidth / 2 - padding, TILE_SIZE * 0.5, 
                     textWidth + padding * 2, 26, 6);
        ctx.fill();
        
        ctx.fillStyle = isMe ? '#e94560' : 'white';
        ctx.fillText(player.name, 0, TILE_SIZE * 0.5 + 13);
        
        ctx.restore();
    });
}

function drawMarchLines() {
    gameState.armies.forEach(army => {
        const player = gameState.players.find(p => p.id === army.playerId);
        const color = player ? player.color : '#e94560';
        
        const startX = army.startX * TILE_SIZE - camera.x + TILE_SIZE / 2;
        const startY = army.startY * TILE_SIZE - camera.y + TILE_SIZE / 2;
        const endX = army.targetX * TILE_SIZE - camera.x + TILE_SIZE / 2;
        const endY = army.targetY * TILE_SIZE - camera.y + TILE_SIZE / 2;
        
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 10]);
        ctx.lineDashOffset = -animationTime * 0.05;
        
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        
        const angle = Math.atan2(endY - startY, endX - startX);
        const arrowSize = 12;
        
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(endX, endY);
        ctx.lineTo(
            endX - arrowSize * Math.cos(angle - Math.PI / 6),
            endY - arrowSize * Math.sin(angle - Math.PI / 6)
        );
        ctx.lineTo(
            endX - arrowSize * Math.cos(angle + Math.PI / 6),
            endY - arrowSize * Math.sin(angle + Math.PI / 6)
        );
        ctx.closePath();
        ctx.fill();
        
        ctx.restore();
    });
}

function drawArmies() {
    const now = Date.now();
    
    gameState.armies.forEach(army => {
        const player = gameState.players.find(p => p.id === army.playerId);
        const color = player ? player.color : '#e94560';
        
        const screenX = army.currentX * TILE_SIZE - camera.x + TILE_SIZE / 2;
        const screenY = army.currentY * TILE_SIZE - camera.y + TILE_SIZE / 2;
        
        if (screenX < -TILE_SIZE * 2 || screenX > canvas.width + TILE_SIZE * 2 ||
            screenY < -TILE_SIZE * 2 || screenY > canvas.height + TILE_SIZE * 2) {
            return;
        }
        
        const progress = (now - army.startTime) / (army.endTime - army.startTime);
        const timeToArrive = army.endTime - now;
        const isArriving = timeToArrive < 500 && timeToArrive > 0;
        
        ctx.save();
        ctx.translate(screenX, screenY);
        
        let scale = 1;
        let opacity = 1;
        
        if (isArriving) {
            const blinkPhase = Math.sin(now * 0.02);
            scale = 1 + Math.abs(blinkPhase) * 0.3;
            opacity = 0.5 + Math.abs(blinkPhase) * 0.5;
        }
        
        ctx.scale(scale, scale);
        ctx.globalAlpha = opacity;
        
        const isCavalry = army.type === 'cavalry';
        const soldierColor = isCavalry ? '#8B4513' : '#7f8c8d';
        
        ctx.fillStyle = color + '33';
        ctx.beginPath();
        ctx.arc(0, 0, TILE_SIZE * 0.35, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.fillStyle = soldierColor;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        
        const soldierSize = TILE_SIZE * 0.15;
        const offset = TILE_SIZE * 0.12;
        
        for (let i = 0; i < 3; i++) {
            const sx = (i - 1) * offset;
            const sy = (i === 1) ? -offset * 0.5 : offset * 0.3;
            
            ctx.beginPath();
            ctx.arc(sx, sy, soldierSize, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(sx, sy - soldierSize * 0.5, soldierSize * 0.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = soldierColor;
        }
        
        ctx.restore();
    });
}

function drawHoveredTile() {
    const screenX = hoveredTile.x * TILE_SIZE - camera.x;
    const screenY = hoveredTile.y * TILE_SIZE - camera.y;
    
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    
    ctx.strokeRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
    
    ctx.restore();
}

function renderMiniMap() {
    const miniSize = 200;
    const scale = miniSize / gameState.mapSize;
    
    miniCtx.fillStyle = '#16213e';
    miniCtx.fillRect(0, 0, miniSize, miniSize);
    
    gameState.resources.forEach(r => {
        let color = '#f1c40f';
        if (r.type === 'farm') color = '#2ecc71';
        else if (r.type === 'lumber') color = '#e67e22';
        
        miniCtx.fillStyle = color;
        miniCtx.beginPath();
        miniCtx.arc(r.x * scale, r.y * scale, 3, 0, Math.PI * 2);
        miniCtx.fill();
    });
    
    gameState.players.forEach(p => {
        miniCtx.fillStyle = p.id === gameState.playerId ? '#e94560' : p.color;
        miniCtx.beginPath();
        miniCtx.arc(p.x * scale, p.y * scale, 5, 0, Math.PI * 2);
        miniCtx.fill();
    });
    
    gameState.armies.forEach(a => {
        const player = gameState.players.find(p => p.id === a.playerId);
        miniCtx.fillStyle = player ? player.color : '#e94560';
        miniCtx.beginPath();
        miniCtx.arc(a.currentX * scale, a.currentY * scale, 2, 0, Math.PI * 2);
        miniCtx.fill();
    });
    
    miniCtx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    miniCtx.lineWidth = 1;
    const viewX = (camera.x / TILE_SIZE) * scale;
    const viewY = (camera.y / TILE_SIZE) * scale;
    const viewW = (canvas.width / TILE_SIZE) * scale;
    const viewH = (canvas.height / TILE_SIZE) * scale;
    miniCtx.strokeRect(viewX, viewY, viewW, viewH);
}

init();
