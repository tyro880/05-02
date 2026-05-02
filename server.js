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

const BUILDING_TYPES = {
    barracks: {
        name: '兵营',
        icon: '⚔️',
        description: '解锁招兵功能',
        baseCost: { food: 100, gold: 50 },
        baseOutput: null,
        outputType: null,
        special: 'unlockRecruit'
    },
    farm: {
        name: '田地',
        icon: '🌾',
        description: '每10秒产粮',
        baseCost: { food: 50, gold: 30 },
        baseOutput: 5,
        outputType: 'food',
        special: null
    },
    pasture: {
        name: '牧场',
        icon: '🐄',
        description: '每10秒产粮',
        baseCost: { food: 80, gold: 40 },
        baseOutput: 8,
        outputType: 'food',
        special: null
    },
    ironworks: {
        name: '炼铁厂',
        icon: '⚒️',
        description: '每10秒产铁',
        baseCost: { food: 60, gold: 70 },
        baseOutput: 3,
        outputType: 'iron',
        special: null
    },
    forge: {
        name: '锻造厂',
        icon: '🏭',
        description: '每10秒产金币',
        baseCost: { food: 100, gold: 100 },
        baseOutput: 5,
        outputType: 'gold',
        special: null
    }
};

const BUILDING_GRID_SIZE = 3;
const BUILD_TIME = 5000;

function initBuildings() {
    const grid = [];
    for (let x = 0; x < BUILDING_GRID_SIZE; x++) {
        grid[x] = [];
        for (let y = 0; y < BUILDING_GRID_SIZE; y++) {
            if (x === 1 && y === 1) {
                grid[x][y] = {
                    type: 'castle',
                    level: 1,
                    isBuilding: false,
                    buildProgress: 1,
                    buildStartTime: null
                };
            } else {
                grid[x][y] = null;
            }
        }
    }
    return grid;
}

function getBuildingOutput(buildingType, level) {
    const building = BUILDING_TYPES[buildingType];
    if (!building || !building.baseOutput) return 0;
    let output = building.baseOutput;
    for (let i = 1; i < level; i++) {
        output = Math.floor(output * 1.5);
    }
    return output;
}

function getBuildingCost(buildingType, level) {
    const building = BUILDING_TYPES[buildingType];
    if (!building) return null;
    const multiplier = Math.pow(2, level - 1);
    return {
        food: Math.floor(building.baseCost.food * multiplier),
        gold: Math.floor(building.baseCost.gold * multiplier)
    };
}

function hasBarracks(player) {
    for (let x = 0; x < BUILDING_GRID_SIZE; x++) {
        for (let y = 0; y < BUILDING_GRID_SIZE; y++) {
            const building = player.buildings[x][y];
            if (building && building.type === 'barracks' && !building.isBuilding) {
                return true;
            }
        }
    }
    return false;
}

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
      troops: player.troops,
      buildings: id === playerId ? player.buildings : undefined,
      hasBarracks: id === playerId ? hasBarracks(player) : undefined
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
      estimatedTime: army.estimatedTime,
      status: army.status,
      isReturning: army.isReturning,
      collectingEndTime: army.collectingEndTime,
      battleStartTime: army.battleStartTime,
      originalTargetX: army.originalTargetX,
      originalTargetY: army.originalTargetY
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
      wood: 100,
      iron: 0
    },
    troops: {
      infantry: 50,
      cavalry: 20
    },
    buildings: initBuildings()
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
    if (!player) {
      socket.emit('recruitAck', { success: false, reason: '玩家不存在' });
      return;
    }

    if (!hasBarracks(player)) {
      socket.emit('recruitAck', { success: false, reason: '需要建造兵营' });
      return;
    }

    const { type, count } = data;
    let success = false;
    let reason = '';

    if (type === 'infantry') {
      const cost = count * 10;
      const foodCost = cost / 2;
      if (player.resources.gold >= cost && player.resources.food >= foodCost) {
        player.resources.gold -= cost;
        player.resources.food -= foodCost;
        player.troops.infantry += count;
        success = true;
      } else {
        reason = '资源不足';
      }
    } else if (type === 'cavalry') {
      const cost = count * 25;
      if (player.resources.gold >= cost && player.resources.food >= cost) {
        player.resources.gold -= cost;
        player.resources.food -= cost;
        player.troops.cavalry += count;
        success = true;
      } else {
        reason = '资源不足';
      }
    } else {
      reason = '无效的兵种类型';
    }

    if (success) {
      io.emit('playerUpdated', {
        id: playerId,
        resources: player.resources,
        troops: player.troops,
        buildings: player.buildings,
        hasBarracks: hasBarracks(player)
      });
      socket.emit('recruitAck', { 
        success: true, 
        type, 
        count,
        resources: player.resources,
        troops: player.troops
      });
    } else {
      socket.emit('recruitAck', { success: false, reason });
    }
  });

  socket.on('march', (data) => {
    const player = gameState.players.get(playerId);
    if (!player) {
      socket.emit('marchAck', { success: false, reason: '玩家不存在' });
      return;
    }

    const { targetX, targetY, infantry, cavalry } = data;
    
    if (infantry + cavalry === 0) {
      socket.emit('marchAck', { success: false, reason: '至少需要选择一个士兵' });
      return;
    }

    if (infantry > player.troops.infantry || cavalry > player.troops.cavalry) {
      socket.emit('marchAck', { success: false, reason: '兵力不足' });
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
      originalTargetX: targetX,
      originalTargetY: targetY,
      currentX: player.x,
      currentY: player.y,
      troops: { infantry, cavalry },
      type: cavalry > 0 ? 'cavalry' : 'infantry',
      startTime: Date.now(),
      estimatedTime: estimatedTime,
      status: 'marching',
      isReturning: false,
      collectingEndTime: null,
      battleStartTime: null,
      targetResourceType: null,
      targetPlayerId: null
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
      originalTargetX: targetX,
      originalTargetY: targetY,
      currentX: player.x,
      currentY: player.y,
      troops: { infantry, cavalry },
      type: army.type,
      startTime: army.startTime,
      estimatedTime: estimatedTime,
      status: 'marching',
      isReturning: false
    });

    socket.emit('marchAck', {
      success: true,
      armyId,
      troops: player.troops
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

  socket.on('openCastle', () => {
    const player = gameState.players.get(playerId);
    if (!player) return;

    socket.emit('castleOpened', {
      buildings: player.buildings,
      hasBarracks: hasBarracks(player),
      resources: player.resources
    });
  });

  socket.on('startBuilding', (data) => {
    const player = gameState.players.get(playerId);
    if (!player) return;

    const { gridX, gridY, buildingType } = data;

    if (gridX < 0 || gridX >= BUILDING_GRID_SIZE || gridY < 0 || gridY >= BUILDING_GRID_SIZE) {
      return;
    }

    if (player.buildings[gridX][gridY] !== null) {
      return;
    }

    const buildingDef = BUILDING_TYPES[buildingType];
    if (!buildingDef) return;

    const cost = getBuildingCost(buildingType, 1);

    if (player.resources.food < cost.food || player.resources.gold < cost.gold) {
      return;
    }

    player.resources.food -= cost.food;
    player.resources.gold -= cost.gold;

    player.buildings[gridX][gridY] = {
      type: buildingType,
      level: 1,
      isBuilding: true,
      buildProgress: 0,
      buildStartTime: Date.now()
    };

    io.emit('playerUpdated', {
      id: playerId,
      resources: player.resources,
      troops: player.troops,
      buildings: player.buildings,
      hasBarracks: hasBarracks(player)
    });

    socket.emit('buildingStarted', {
      gridX,
      gridY,
      building: player.buildings[gridX][gridY]
    });
  });

  socket.on('upgradeBuilding', (data) => {
    const player = gameState.players.get(playerId);
    if (!player) return;

    const { gridX, gridY } = data;

    if (gridX < 0 || gridX >= BUILDING_GRID_SIZE || gridY < 0 || gridY >= BUILDING_GRID_SIZE) {
      return;
    }

    const building = player.buildings[gridX][gridY];
    if (!building || building.isBuilding || building.type === 'castle') {
      return;
    }

    const newLevel = building.level + 1;
    const cost = getBuildingCost(building.type, newLevel);

    if (player.resources.food < cost.food || player.resources.gold < cost.gold) {
      return;
    }

    player.resources.food -= cost.food;
    player.resources.gold -= cost.gold;

    building.level = newLevel;
    building.isBuilding = true;
    building.buildProgress = 0;
    building.buildStartTime = Date.now();

    io.emit('playerUpdated', {
      id: playerId,
      resources: player.resources,
      troops: player.troops,
      buildings: player.buildings,
      hasBarracks: hasBarracks(player)
    });

    socket.emit('buildingUpgradeStarted', {
      gridX,
      gridY,
      building: building
    });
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
      if (army.isReturning) {
        const player = gameState.players.get(army.playerId);
        if (player) {
          player.troops.infantry += army.troops.infantry;
          player.troops.cavalry += army.troops.cavalry;
          
          if (army.collectedResourceType && army.collectedAmount > 0) {
            if (army.collectedResourceType === 'gold') {
              player.resources.gold += army.collectedAmount;
            } else if (army.collectedResourceType === 'farm') {
              player.resources.food += army.collectedAmount;
            } else if (army.collectedResourceType === 'wood') {
              player.resources.wood += army.collectedAmount;
            }
          }
          
          io.emit('playerUpdated', {
            id: army.playerId,
            resources: player.resources,
            troops: player.troops
          });
        }
        armiesToRemove.push(armyId);
      } else if (army.status === 'collecting') {
        if (army.collectingEndTime && now >= army.collectingEndTime) {
          const player = gameState.players.get(army.playerId);
          if (player) {
            const collectedAmount = 100;
            army.collectedResourceType = army.targetResourceType;
            army.collectedAmount = collectedAmount;
            
            army.isReturning = true;
            army.status = 'returning';
            army.startX = army.originalTargetX;
            army.startY = army.originalTargetY;
            army.targetX = player.x;
            army.targetY = player.y;
            army.startTime = now;
            
            const returnDistance = getDistance(player.x, player.y, army.originalTargetX, army.originalTargetY);
            army.estimatedTime = returnDistance * 1000;
            
            io.emit('armyStatusChanged', {
              id: armyId,
              status: 'returning',
              isReturning: true,
              startX: army.startX,
              startY: army.startY,
              targetX: army.targetX,
              targetY: army.targetY,
              startTime: army.startTime,
              estimatedTime: army.estimatedTime
            });
          }
        }
      } else if (army.status === 'inBattle') {
        // 战斗持续显示1秒后处理结果
        if (army.battleStartTime && now - army.battleStartTime >= 1000) {
          if (army.battleWinner === army.playerId) {
            const player = gameState.players.get(army.playerId);
            if (player) {
              army.isReturning = true;
              army.status = 'returning';
              army.startX = army.originalTargetX;
              army.startY = army.originalTargetY;
              army.targetX = player.x;
              army.targetY = player.y;
              army.startTime = now;
              
              const returnDistance = getDistance(player.x, player.y, army.originalTargetX, army.originalTargetY);
              army.estimatedTime = returnDistance * 1000;
              
              io.emit('armyStatusChanged', {
                id: armyId,
                status: 'returning',
                isReturning: true,
                startX: army.startX,
                startY: army.startY,
                targetX: army.targetX,
                targetY: army.targetY,
                startTime: army.startTime,
                estimatedTime: army.estimatedTime
              });
            }
          } else {
            armiesToRemove.push(armyId);
          }
        }
      } else if (army.status === 'marching') {
        const targetResource = gameState.resources.find(r => 
          Math.abs(r.x - army.targetX) < 0.5 && Math.abs(r.y - army.targetY) < 0.5
        );

        if (targetResource) {
          army.status = 'collecting';
          army.targetResourceType = targetResource.type;
          army.collectingEndTime = now + 30000;
          
          io.emit('armyStatusChanged', {
            id: armyId,
            status: 'collecting',
            targetResourceType: targetResource.type,
            collectingEndTime: army.collectingEndTime
          });
        }

        let targetPlayer = null;
        gameState.players.forEach((player, pid) => {
          if (Math.abs(player.x - army.targetX) < 0.5 && Math.abs(player.y - army.targetY) < 0.5) {
            targetPlayer = player;
          }
        });

        if (targetPlayer && targetPlayer.id !== army.playerId) {
          const attackerPower = army.troops.infantry * 1 + army.troops.cavalry * 1;
          const defenderPower = targetPlayer.troops.infantry * 1 + targetPlayer.troops.cavalry * 1;
          
          const attackerPlayer = gameState.players.get(army.playerId);
          
          army.status = 'inBattle';
          army.battleStartTime = now;
          army.targetPlayerId = targetPlayer.id;
          
          if (attackerPower > defenderPower) {
            army.battleWinner = army.playerId;
            army.battleLoser = targetPlayer.id;
            
            const remainingPower = attackerPower - defenderPower;
            const survivalRatio = defenderPower > 0 ? remainingPower / attackerPower : 1;
            
            army.troops.infantry = Math.floor(army.troops.infantry * survivalRatio);
            army.troops.cavalry = Math.floor(army.troops.cavalry * survivalRatio);
            
            targetPlayer.troops.infantry = 0;
            targetPlayer.troops.cavalry = 0;
            
            io.emit('battleResult', {
              winner: army.playerId,
              loser: targetPlayer.id,
              winnerName: attackerPlayer ? attackerPlayer.name : '攻击者',
              loserName: targetPlayer.name,
              message: `${attackerPlayer ? attackerPlayer.name : '攻击者'} 胜利！击败 ${targetPlayer.name}，歼敌 ${defenderPower}`,
              attackerLoss: attackerPower - remainingPower,
              defenderLoss: defenderPower
            });
          } else if (attackerPower < defenderPower) {
            army.battleWinner = targetPlayer.id;
            army.battleLoser = army.playerId;
            
            const remainingPower = defenderPower - attackerPower;
            const survivalRatio = attackerPower > 0 ? remainingPower / defenderPower : 1;
            
            targetPlayer.troops.infantry = Math.floor(targetPlayer.troops.infantry * survivalRatio);
            targetPlayer.troops.cavalry = Math.floor(targetPlayer.troops.cavalry * survivalRatio);
            
            io.emit('battleResult', {
              winner: targetPlayer.id,
              loser: army.playerId,
              winnerName: targetPlayer.name,
              loserName: attackerPlayer ? attackerPlayer.name : '攻击者',
              message: `${targetPlayer.name} 胜利！击退 ${attackerPlayer ? attackerPlayer.name : '攻击者'}，损失 ${attackerPower}`,
              attackerLoss: attackerPower,
              defenderLoss: attackerPower
            });
          } else {
            army.battleWinner = null;
            army.battleLoser = null;
            
            army.troops.infantry = 0;
            army.troops.cavalry = 0;
            targetPlayer.troops.infantry = 0;
            targetPlayer.troops.cavalry = 0;
            
            io.emit('battleResult', {
              winner: null,
              loser: null,
              winnerName: '平局',
              loserName: '平局',
              message: `双方同归于尽！`,
              attackerLoss: attackerPower,
              defenderLoss: defenderPower
            });
          }

          io.emit('playerUpdated', {
            id: targetPlayer.id,
            resources: targetPlayer.resources,
            troops: targetPlayer.troops
          });

          io.emit('armyStatusChanged', {
            id: armyId,
            status: 'inBattle',
            battleStartTime: army.battleStartTime,
            troops: { ...army.troops }
          });
        }
      }
    }

    io.emit('armyUpdated', {
      id: armyId,
      currentX: army.currentX,
      currentY: army.currentY,
      status: army.status,
      isReturning: army.isReturning,
      collectingEndTime: army.collectingEndTime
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

        const player = gameState.players.get(scout.playerId);
        if (player) {
          scout.isReturning = true;
          
          const originalStartX = scout.startX;
          const originalStartY = scout.startY;
          scout.startX = scout.targetX;
          scout.startY = scout.targetY;
          scout.targetX = originalStartX;
          scout.targetY = originalStartY;
          scout.startTime = now;
          
          const returnDistance = getDistance(originalStartX, originalStartY, scout.startX, scout.startY);
          scout.estimatedTime = returnDistance * 1000 * 0.5;
          
          io.emit('scoutUpdated', {
            id: scoutId,
            currentX: scout.currentX,
            currentY: scout.currentY,
            isReturning: scout.isReturning,
            startX: scout.startX,
            startY: scout.startY,
            targetX: scout.targetX,
            targetY: scout.targetY,
            startTime: scout.startTime,
            estimatedTime: scout.estimatedTime
          });
        }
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

    if (progress < 1) {
      io.emit('scoutUpdated', {
        id: scoutId,
        currentX: scout.currentX,
        currentY: scout.currentY,
        isReturning: scout.isReturning
      });
    }
  });

  scoutsToRemove.forEach(scoutId => {
    gameState.scouts.delete(scoutId);
    io.emit('scoutRemoved', scoutId);
  });

  gameState.players.forEach((player, playerId) => {
    let buildingUpdated = false;
    let barracksCompleted = false;

    for (let x = 0; x < BUILDING_GRID_SIZE; x++) {
      for (let y = 0; y < BUILDING_GRID_SIZE; y++) {
        const building = player.buildings[x][y];
        if (building && building.isBuilding && building.buildStartTime) {
          const elapsed = now - building.buildStartTime;
          const progress = Math.min(elapsed / BUILD_TIME, 1);
          building.buildProgress = progress;

          if (progress >= 1) {
            building.isBuilding = false;
            building.buildProgress = 1;
            building.buildStartTime = null;
            buildingUpdated = true;

            if (building.type === 'barracks') {
              barracksCompleted = true;
            }
          }
        }
      }
    }

    if (buildingUpdated) {
      const playerSocket = io.sockets.sockets.get(player.socketId);
      if (playerSocket) {
        playerSocket.emit('buildingsUpdated', {
          buildings: player.buildings
        });
      }

      io.emit('playerUpdated', {
        id: playerId,
        resources: player.resources,
        troops: player.troops,
        buildings: player.buildings,
        hasBarracks: hasBarracks(player)
      });
    }
  });
}, 100);

setInterval(() => {
  const now = Date.now();

  gameState.players.forEach((player, playerId) => {
    let totalFoodOutput = 0;
    let totalGoldOutput = 0;
    let totalIronOutput = 0;

    for (let x = 0; x < BUILDING_GRID_SIZE; x++) {
      for (let y = 0; y < BUILDING_GRID_SIZE; y++) {
        const building = player.buildings[x][y];
        if (building && !building.isBuilding && building.type !== 'castle') {
          const output = getBuildingOutput(building.type, building.level);
          const buildingDef = BUILDING_TYPES[building.type];
          
          if (buildingDef && buildingDef.outputType === 'food') {
            totalFoodOutput += output;
          } else if (buildingDef && buildingDef.outputType === 'gold') {
            totalGoldOutput += output;
          } else if (buildingDef && buildingDef.outputType === 'iron') {
            totalIronOutput += output;
          }
        }
      }
    }

    if (totalFoodOutput > 0) {
      player.resources.food += totalFoodOutput;
    }
    if (totalGoldOutput > 0) {
      player.resources.gold += totalGoldOutput;
    }
    if (totalIronOutput > 0) {
      player.resources.iron += totalIronOutput;
    }

    if (totalFoodOutput > 0 || totalGoldOutput > 0 || totalIronOutput > 0) {
      io.emit('playerUpdated', {
        id: playerId,
        resources: player.resources,
        troops: player.troops,
        buildings: player.buildings,
        hasBarracks: hasBarracks(player)
      });

      const playerSocket = io.sockets.sockets.get(player.socketId);
      if (playerSocket) {
        playerSocket.emit('resourceProduced', {
          food: totalFoodOutput,
          gold: totalGoldOutput,
          iron: totalIronOutput
        });
      }
    }
  });
}, 10000);


generateMap();

const PORT = 3006;
server.listen(PORT, () => {
  console.log(`Strategy Game Server running on http://localhost:${PORT}`);
});
