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
        buildTime: 5000
    }
};

const BUILD_SLOTS = ['castle', 'north', 'south', 'east', 'west'];

function initBuildings() {
    return {
        castle: {
            type: 'castle',
            name: '主城府',
            icon: '🏰',
            level: 1,
            isBuilding: false
        },
        north: null,
        south: null,
        east: null,
        west: null
    };
}

function getBuildingCost(buildingType) {
    const building = BUILDING_TYPES[buildingType];
    if (!building) return null;
    return {
        food: building.baseCost.food,
        gold: building.baseCost.gold
    };
}

function hasBarracks(player) {
    if (!player.buildings) return false;
    
    const slots = ['north', 'south', 'east', 'west'];
    for (const slot of slots) {
        const building = player.buildings[slot];
        if (building && building.type === 'barracks' && !building.isBuilding) {
            return true;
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
    console.log(`[RECRUIT] 收到招兵请求: playerId=${playerId}, type=${data.type}, count=${data.count}`);
    
    const player = gameState.players.get(playerId);
    if (!player) {
      console.log(`[RECRUIT] 失败: 玩家不存在`);
      socket.emit('recruitAck', { success: false, reason: '玩家不存在' });
      return;
    }

    console.log(`[RECRUIT] 玩家当前资源: 金币=${player.resources.gold}, 粮食=${player.resources.food}, 步兵=${player.troops.infantry}, 骑兵=${player.troops.cavalry}`);
    console.log(`[RECRUIT] 玩家是否有兵营: ${hasBarracks(player)}`);

    if (!hasBarracks(player)) {
      console.log(`[RECRUIT] 失败: 需要建造兵营`);
      socket.emit('recruitAck', { success: false, reason: '需要建造兵营' });
      return;
    }

    const { type, count } = data;
    let success = false;
    let reason = '';

    if (type === 'infantry') {
      const cost = count * 10;
      const foodCost = cost / 2;
      console.log(`[RECRUIT] 步兵招募成本: 金币=${cost}, 粮食=${foodCost}`);
      
      if (player.resources.gold >= cost && player.resources.food >= foodCost) {
        console.log(`[RECRUIT] 资源足够，准备招募步兵...`);
        player.resources.gold -= cost;
        player.resources.food -= foodCost;
        player.troops.infantry += count;
        success = true;
        console.log(`[RECRUIT] 步兵招募成功! 剩余: 金币=${player.resources.gold}, 粮食=${player.resources.food}, 步兵=${player.troops.infantry}`);
      } else {
        reason = '资源不足';
        console.log(`[RECRUIT] 失败: 资源不足。需要金币=${cost}, 粮食=${foodCost}，实际金币=${player.resources.gold}, 粮食=${player.resources.food}`);
      }
    } else if (type === 'cavalry') {
      const cost = count * 25;
      console.log(`[RECRUIT] 骑兵招募成本: 金币=${cost}, 粮食=${cost}`);
      
      if (player.resources.gold >= cost && player.resources.food >= cost) {
        console.log(`[RECRUIT] 资源足够，准备招募骑兵...`);
        player.resources.gold -= cost;
        player.resources.food -= cost;
        player.troops.cavalry += count;
        success = true;
        console.log(`[RECRUIT] 骑兵招募成功! 剩余: 金币=${player.resources.gold}, 粮食=${player.resources.food}, 骑兵=${player.troops.cavalry}`);
      } else {
        reason = '资源不足';
        console.log(`[RECRUIT] 失败: 资源不足。需要金币=${cost}, 粮食=${cost}，实际金币=${player.resources.gold}, 粮食=${player.resources.food}`);
      }
    } else {
      reason = '无效的兵种类型';
      console.log(`[RECRUIT] 失败: 无效的兵种类型 type=${type}`);
    }

    if (success) {
      console.log(`[RECRUIT] 广播玩家更新...`);
      io.emit('playerUpdated', {
        id: playerId,
        resources: player.resources,
        troops: player.troops,
        buildings: player.buildings,
        hasBarracks: hasBarracks(player)
      });
      
      console.log(`[RECRUIT] 发送回执给客户端: success=true`);
      socket.emit('recruitAck', { 
        success: true, 
        type, 
        count,
        resources: player.resources,
        troops: player.troops
      });
    } else {
      console.log(`[RECRUIT] 发送回执给客户端: success=false, reason=${reason}`);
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
    if (!player) {
      socket.emit('buildingAck', { success: false, reason: '玩家不存在' });
      return;
    }

    const { slot, buildingType } = data;
    console.log(`[BUILD] 收到建造请求: slot=${slot}, type=${buildingType}`);

    const validSlots = ['north', 'south', 'east', 'west'];
    if (!validSlots.includes(slot)) {
      console.log(`[BUILD] 失败: 无效的位置 slot=${slot}`);
      socket.emit('buildingAck', { success: false, reason: '无效的位置' });
      return;
    }

    if (player.buildings[slot] !== null) {
      console.log(`[BUILD] 失败: 位置已被占用 slot=${slot}`);
      socket.emit('buildingAck', { success: false, reason: '位置已被占用' });
      return;
    }

    if (buildingType !== 'barracks') {
      console.log(`[BUILD] 失败: 只能建造兵营 type=${buildingType}`);
      socket.emit('buildingAck', { success: false, reason: '只能建造兵营' });
      return;
    }

    const buildingDef = BUILDING_TYPES[buildingType];
    if (!buildingDef) {
      console.log(`[BUILD] 失败: 无效的建筑类型 type=${buildingType}`);
      socket.emit('buildingAck', { success: false, reason: '无效的建筑类型' });
      return;
    }

    const cost = getBuildingCost(buildingType);
    console.log(`[BUILD] 建造成本: 粮食=${cost.food}, 金币=${cost.gold}`);
    console.log(`[BUILD] 玩家当前资源: 粮食=${player.resources.food}, 金币=${player.resources.gold}`);

    if (player.resources.food < cost.food || player.resources.gold < cost.gold) {
      console.log(`[BUILD] 失败: 资源不足`);
      socket.emit('buildingAck', { success: false, reason: '资源不足' });
      return;
    }

    player.resources.food -= cost.food;
    player.resources.gold -= cost.gold;

    player.buildings[slot] = {
      type: buildingType,
      name: buildingDef.name,
      icon: buildingDef.icon,
      level: 1,
      isBuilding: true,
      buildProgress: 0,
      buildStartTime: Date.now(),
      buildTime: buildingDef.buildTime
    };

    console.log(`[BUILD] 建造开始: slot=${slot}, type=${buildingType}`);

    io.emit('playerUpdated', {
      id: playerId,
      resources: player.resources,
      troops: player.troops,
      buildings: player.buildings,
      hasBarracks: hasBarracks(player)
    });

    socket.emit('buildingStarted', {
      slot,
      building: player.buildings[slot]
    });

    socket.emit('buildingAck', { 
      success: true, 
      slot, 
      building: player.buildings[slot] 
    });
  });

  socket.on('upgradeBuilding', (data) => {
    socket.emit('buildingAck', { success: false, reason: '暂不支持升级' });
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

    const slots = ['north', 'south', 'east', 'west'];
    for (const slot of slots) {
      const building = player.buildings[slot];
      if (building && building.isBuilding && building.buildStartTime) {
        const elapsed = now - building.buildStartTime;
        const buildTime = building.buildTime || 5000;
        const progress = Math.min(elapsed / buildTime, 1);
        building.buildProgress = progress;

        if (progress >= 1) {
          building.isBuilding = false;
          building.buildProgress = 1;
          building.buildStartTime = null;
          buildingUpdated = true;

          if (building.type === 'barracks') {
            barracksCompleted = true;
            console.log(`[BUILD] 兵营建造完成: playerId=${playerId}`);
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


generateMap();

const PORT = 3006;
server.listen(PORT, () => {
  console.log(`Strategy Game Server running on http://localhost:${PORT}`);
});
