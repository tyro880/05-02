const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(express.static(path.join(__dirname, 'public')));

const MAP_SIZE = 50;
const RESOURCE_COUNT = 10;
const PLAYER_COLORS = ['#ff6b6b', '#4ecdc4', '#45b7d1', '#96ceb4', '#feca57', '#ff9ff3'];
const RESOURCE_TYPES = ['gold', 'farm', 'wood'];
const RESOURCE_NAMES = { gold: '金矿', farm: '农田', wood: '木厂' };

const gameState = {
  map: [],
  resources: [],
  players: new Map(),
  armies: new Map(),
  scouts: new Map(),
  markers: new Map(),
  occupiedPositions: new Set(),
  nextPlayerId: 1
};

function generateMap() {
  for (let x = 0; x < MAP_SIZE; x++) {
    gameState.map[x] = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      gameState.map[x][y] = { type: 'empty', x, y };
    }
  }

  for (let i = 0; i < RESOURCE_COUNT; i++) {
    let x, y;
    do {
      x = Math.floor(Math.random() * MAP_SIZE);
      y = Math.floor(Math.random() * MAP_SIZE);
    } while (gameState.occupiedPositions.has(`${x},${y}`));

    const resourceType = RESOURCE_TYPES[Math.floor(Math.random() * RESOURCE_TYPES.length)];
    const resource = {
      id: `resource_${i}`,
      type: resourceType,
      name: RESOURCE_NAMES[resourceType],
      x, y
    };
    gameState.resources.push(resource);
    gameState.map[x][y] = { ...gameState.map[x][y], type: 'resource', resource };
    gameState.occupiedPositions.add(`${x},${y}`);
  }
}

function getRandomPosition() {
  let x, y;
  let attempts = 0;
  do {
    x = Math.floor(Math.random() * MAP_SIZE);
    y = Math.floor(Math.random() * MAP_SIZE);
    attempts++;
  } while (gameState.occupiedPositions.has(`${x},${y}`) && attempts < 1000);
  
  return { x, y };
}

function getGameStateForClient(playerId) {
  const players = {};
  gameState.players.forEach((player, id) => {
    players[id] = {
      id: player.id,
      name: player.name,
      x: player.x,
      y: player.y,
      color: player.color,
      resources: player.resources,
      troops: player.troops
    };
  });

  const armies = {};
  gameState.armies.forEach((army, id) => {
    armies[id] = {
      id: army.id,
      playerId: army.playerId,
      startX: army.startX,
      startY: army.startY,
      targetX: army.targetX,
      targetY: army.targetY,
      currentX: army.currentX,
      currentY: army.currentY,
      troops: army.troops,
      type: army.type,
      startTime: army.startTime,
      estimatedTime: army.estimatedTime
    };
  });

  const scouts = {};
  gameState.scouts.forEach((scout, id) => {
    scouts[id] = {
      id: scout.id,
      playerId: scout.playerId,
      startX: scout.startX,
      startY: scout.startY,
      targetX: scout.targetX,
      targetY: scout.targetY,
      currentX: scout.currentX,
      currentY: scout.currentY,
      startTime: scout.startTime,
      estimatedTime: scout.estimatedTime,
      isReturning: scout.isReturning
    };
  });

  const markers = [];
  gameState.markers.forEach((marker, id) => {
    markers.push({
      id: marker.id,
      playerId: marker.playerId,
      x: marker.x,
      y: marker.y,
      createdAt: marker.createdAt
    });
  });

  return {
    mapSize: MAP_SIZE,
    resources: gameState.resources,
    players,
    armies,
    scouts,
    markers,
    myId: playerId
  };
}

function getDistance(x1, y1, x2, y2) {
  return Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
}

io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);

  const playerId = `player_${gameState.nextPlayerId++}`;
  const playerName = `玩家${gameState.nextPlayerId - 1}`;
  const color = PLAYER_COLORS[gameState.players.size % PLAYER_COLORS.length];
  const position = getRandomPosition();

  const player = {
    id: playerId,
    socketId: socket.id,
    name: playerName,
    x: position.x,
    y: position.y,
    color: color,
    resources: {
      gold: 100,
      food: 100,
      wood: 100
    },
    troops: {
      infantry: 50,
      cavalry: 20
    }
  };

  gameState.players.set(playerId, player);
  gameState.occupiedPositions.add(`${position.x},${position.y}`);

  socket.emit('gameState', getGameStateForClient(playerId));
  io.emit('playerJoined', {
    id: playerId,
    name: playerName,
    x: position.x,
    y: position.y,
    color: color,
    resources: player.resources,
    troops: player.troops
  });

  socket.on('recruit', (data) => {
    const player = gameState.players.get(playerId);
    if (!player) return;

    const { type, count } = data;
    if (type === 'infantry') {
      const cost = count * 10;
      if (player.resources.gold >= cost && player.resources.food >= cost / 2) {
        player.resources.gold -= cost;
        player.resources.food -= cost / 2;
        player.troops.infantry += count;
        io.emit('playerUpdated', {
          id: playerId,
          resources: player.resources,
          troops: player.troops
        });
      }
    } else if (type === 'cavalry') {
      const cost = count * 25;
      if (player.resources.gold >= cost && player.resources.food >= cost) {
        player.resources.gold -= cost;
        player.resources.food -= cost;
        player.troops.cavalry += count;
        io.emit('playerUpdated', {
          id: playerId,
          resources: player.resources,
          troops: player.troops
        });
      }
    }
  });

  socket.on('march', (data) => {
    const player = gameState.players.get(playerId);
    if (!player) return;

    const { targetX, targetY, infantry, cavalry } = data;
    
    if (infantry > player.troops.infantry || cavalry > player.troops.cavalry) {
      return;
    }

    const distance = getDistance(player.x, player.y, targetX, targetY);
    const estimatedTime = distance * 1000;

    const armyId = `army_${Date.now()}`;
    const army = {
      id: armyId,
      playerId: playerId,
      startX: player.x,
      startY: player.y,
      targetX: targetX,
      targetY: targetY,
      currentX: player.x,
      currentY: player.y,
      troops: { infantry, cavalry },
      type: cavalry > 0 ? 'cavalry' : 'infantry',
      startTime: Date.now(),
      estimatedTime: estimatedTime
    };

    player.troops.infantry -= infantry;
    player.troops.cavalry -= cavalry;
    gameState.armies.set(armyId, army);

    io.emit('playerUpdated', {
      id: playerId,
      resources: player.resources,
      troops: player.troops
    });

    io.emit('armyMoved', {
      id: armyId,
      playerId: playerId,
      startX: player.x,
      startY: player.y,
      targetX: targetX,
      targetY: targetY,
      currentX: player.x,
      currentY: player.y,
      troops: { infantry, cavalry },
      type: army.type,
      startTime: army.startTime,
      estimatedTime: estimatedTime
    });
  });

  socket.on('scout', (data) => {
    const player = gameState.players.get(playerId);
    if (!player) return;

    const { targetX, targetY } = data;
    
    if (player.troops.infantry < 1) {
      return;
    }

    const distance = getDistance(player.x, player.y, targetX, targetY);
    const estimatedTime = distance * 1000 * 0.5;

    const scoutId = `scout_${Date.now()}`;
    const scout = {
      id: scoutId,
      playerId: playerId,
      startX: player.x,
      startY: player.y,
      targetX: targetX,
      targetY: targetY,
      currentX: player.x,
      currentY: player.y,
      startTime: Date.now(),
      estimatedTime: estimatedTime,
      isReturning: false
    };

    gameState.scouts.set(scoutId, scout);

    io.emit('scoutSent', {
      id: scoutId,
      playerId: playerId,
      startX: player.x,
      startY: player.y,
      targetX: targetX,
      targetY: targetY,
      currentX: player.x,
      currentY: player.y,
      startTime: scout.startTime,
      estimatedTime: estimatedTime
    });
  });

  socket.on('mark', (data) => {
    const player = gameState.players.get(playerId);
    if (!player) return;

    const { x, y } = data;
    
    const markerId = `marker_${Date.now()}`;
    const marker = {
      id: markerId,
      playerId: playerId,
      playerName: player.name,
      x: x,
      y: y,
      createdAt: Date.now()
    };

    gameState.markers.set(markerId, marker);

    io.emit('markerPlaced', {
      id: markerId,
      playerId: playerId,
      playerName: player.name,
      x: x,
      y: y,
      createdAt: marker.createdAt
    });

    setTimeout(() => {
      gameState.markers.delete(markerId);
      io.emit('markerRemoved', markerId);
    }, 30000);
  });

  socket.on('disconnect', () => {
    console.log('Player disconnected:', socket.id);
    const player = Array.from(gameState.players.values()).find(p => p.socketId === socket.id);
    if (player) {
      gameState.occupiedPositions.delete(`${player.x},${player.y}`);
      gameState.players.delete(player.id);
      io.emit('playerLeft', player.id);
    }
  });
});

setInterval(() => {
  const now = Date.now();
  const armiesToRemove = [];

  gameState.armies.forEach((army, armyId) => {
    const elapsed = now - army.startTime;
    const progress = Math.min(elapsed / army.estimatedTime, 1);
    
    army.currentX = army.startX + (army.targetX - army.startX) * progress;
    army.currentY = army.startY + (army.targetY - army.startY) * progress;

    if (progress >= 1) {
      const targetResource = gameState.resources.find(r => 
        Math.abs(r.x - army.targetX) < 0.5 && Math.abs(r.y - army.targetY) < 0.5
      );

      if (targetResource) {
        army.isCollecting = true;
        army.arrivedAt = now;
        army.targetResourceId = targetResource.id;
        console.log('Army started collecting:', targetResource.name);
      }

      let targetPlayer = null;
      gameState.players.forEach((player, pid) => {
        if (Math.abs(player.x - army.targetX) < 0.5 && Math.abs(player.y - army.targetY) < 0.5) {
          targetPlayer = player;
        }
      });

      if (targetPlayer && targetPlayer.id !== army.playerId) {
        const attackerPower = army.troops.infantry * 1 + army.troops.cavalry * 2;
        const defenderPower = targetPlayer.troops.infantry * 1 + targetPlayer.troops.cavalry * 2;
        
        const attackerPlayer = gameState.players.get(army.playerId);
        
        if (attackerPower > defenderPower) {
          const remainingPower = attackerPower - defenderPower;
          targetPlayer.troops.infantry = 0;
          targetPlayer.troops.cavalry = 0;
          
          if (remainingPower > 0 && attackerPlayer) {
            const ratio = remainingPower / attackerPower;
            attackerPlayer.troops.infantry += Math.floor(army.troops.infantry * ratio);
            attackerPlayer.troops.cavalry += Math.floor(army.troops.cavalry * ratio);
          }
          
          io.emit('battleResult', {
            winner: army.playerId,
            loser: targetPlayer.id,
            message: '胜利！歼敌 ' + Math.floor(defenderPower)
          });
          armiesToRemove.push(armyId);
        } else {
          const remainingPower = defenderPower - attackerPower;
          const ratio = remainingPower / defenderPower;
          
          targetPlayer.troops.infantry = Math.floor(targetPlayer.troops.infantry * ratio);
          targetPlayer.troops.cavalry = Math.floor(targetPlayer.troops.cavalry * ratio);
          
          io.emit('battleResult', {
            winner: targetPlayer.id,
            loser: army.playerId,
            message: '战败，剩余兵力撤回'
          });
          armiesToRemove.push(armyId);
        }

        io.emit('playerUpdated', {
          id: targetPlayer.id,
          resources: targetPlayer.resources,
          troops: targetPlayer.troops
        });

        if (attackerPlayer) {
          io.emit('playerUpdated', {
            id: attackerPlayer.id,
            resources: attackerPlayer.resources,
            troops: attackerPlayer.troops
          });
        }
      }
    }

    io.emit('armyUpdated', {
      id: armyId,
      currentX: army.currentX,
      currentY: army.currentY
    });
  });

  armiesToRemove.forEach(armyId => {
    gameState.armies.delete(armyId);
    io.emit('armyRemoved', armyId);
  });

  const scoutsToRemove = [];
  gameState.scouts.forEach((scout, scoutId) => {
    const elapsed = now - scout.startTime;
    const progress = Math.min(elapsed / scout.estimatedTime, 1);
    
    if (!scout.isReturning) {
      scout.currentX = scout.startX + (scout.targetX - scout.startX) * progress;
      scout.currentY = scout.startY + (scout.targetY - scout.startY) * progress;

      if (progress >= 1) {
        let targetInfo = null;
        
        const targetPlayer = Array.from(gameState.players.values()).find(p => 
          Math.abs(p.x - scout.targetX) < 0.5 && Math.abs(p.y - scout.targetY) < 0.5
        );
        
        const targetResource = gameState.resources.find(r => 
          Math.abs(r.x - scout.targetX) < 0.5 && Math.abs(r.y - scout.targetY) < 0.5
        );

        if (targetPlayer) {
          targetInfo = {
            type: 'player',
            name: targetPlayer.name,
            troops: { ...targetPlayer.troops },
            resources: { ...targetPlayer.resources }
          };
        } else if (targetResource) {
          targetInfo = {
            type: 'resource',
            name: targetResource.name,
            resourceType: targetResource.type
          };
        }

        if (targetInfo) {
          const player = gameState.players.get(scout.playerId);
          if (player) {
            const playerSocket = io.sockets.sockets.get(player.socketId);
            if (playerSocket) {
              playerSocket.emit('scoutReport', {
                targetX: scout.targetX,
                targetY: scout.targetY,
                info: targetInfo
              });
            }
          }
        }

        scout.isReturning = true;
        scout.startX = scout.targetX;
        scout.startY = scout.targetY;
        const tempX = scout.targetX;
        const tempY = scout.targetY;
        scout.targetX = scout.startX;
        scout.targetY = scout.startY;
        scout.startX = tempX;
        scout.startY = tempY;
        scout.startTime = now;
      }
    } else {
      scout.currentX = scout.startX + (scout.targetX - scout.startX) * progress;
      scout.currentY = scout.startY + (scout.targetY - scout.startY) * progress;

      if (progress >= 1) {
        const player = gameState.players.get(scout.playerId);
        if (player) {
          player.troops.infantry += 1;
          io.emit('playerUpdated', {
            id: scout.playerId,
            resources: player.resources,
            troops: player.troops
          });
        }
        scoutsToRemove.push(scoutId);
      }
    }

    io.emit('scoutUpdated', {
      id: scoutId,
      currentX: scout.currentX,
      currentY: scout.currentY,
      isReturning: scout.isReturning
    });
  });

  scoutsToRemove.forEach(scoutId => {
    gameState.scouts.delete(scoutId);
    io.emit('scoutRemoved', scoutId);
  });
}, 100);

setInterval(() => {
  const now = Date.now();
  
  gameState.armies.forEach((army, armyId) => {
    if (army.isCollecting && army.targetResourceId) {
      const resource = gameState.resources.find(r => r.id === army.targetResourceId);
      if (resource) {
        const player = gameState.players.get(army.playerId);
        if (player) {
          if (resource.type === 'gold') {
            player.resources.gold += 10;
          } else if (resource.type === 'farm') {
            player.resources.food += 10;
          } else if (resource.type === 'wood') {
            player.resources.wood += 10;
          }
          
          io.emit('playerUpdated', {
            id: army.playerId,
            resources: player.resources,
            troops: player.troops
          });
        }
      }
    }
  });
}, 5000);

generateMap();

const PORT = 3006;
server.listen(PORT, () => {
  console.log(`Strategy Game Server running on http://localhost:${PORT}`);
});
