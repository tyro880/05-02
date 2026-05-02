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

const MAP_SIZE = 50;
const RESOURCE_COUNT = 10;
const PLAYER_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#9b59b6', '#f39c12', '#1abc9c'];

const RESOURCE_TYPES = [
  { type: 'gold', name: '金矿', emoji: '⛏️' },
  { type: 'farm', name: '农田', emoji: '🌾' },
  { type: 'lumber', name: '木厂', emoji: '🪵' }
];

let gameState = {
  map: [],
  players: {},
  resources: [],
  armies: [],
  nextPlayerId: 0
};

function initGame() {
  gameState.map = Array(MAP_SIZE).fill(null).map(() => Array(MAP_SIZE).fill(null));
  gameState.resources = [];
  gameState.players = {};
  gameState.armies = [];
  gameState.nextPlayerId = 0;

  const usedPositions = new Set();

  for (let i = 0; i < RESOURCE_COUNT; i++) {
    let x, y, key;
    do {
      x = Math.floor(Math.random() * MAP_SIZE);
      y = Math.floor(Math.random() * MAP_SIZE);
      key = `${x},${y}`;
    } while (usedPositions.has(key));

    usedPositions.add(key);

    const resourceType = RESOURCE_TYPES[Math.floor(Math.random() * RESOURCE_TYPES.length)];
    const resource = {
      id: i,
      x,
      y,
      ...resourceType
    };

    gameState.resources.push(resource);
    gameState.map[y][x] = { type: 'resource', data: resource };
  }
}

function findEmptyPosition() {
  let x, y;
  let attempts = 0;
  do {
    x = Math.floor(Math.random() * MAP_SIZE);
    y = Math.floor(Math.random() * MAP_SIZE);
    attempts++;
  } while (gameState.map[y][x] !== null && attempts < 1000);

  return attempts < 1000 ? { x, y } : null;
}

function getPublicGameState() {
  return {
    mapSize: MAP_SIZE,
    resources: gameState.resources,
    players: Object.keys(gameState.players).map(id => ({
      id: gameState.players[id].id,
      name: gameState.players[id].name,
      x: gameState.players[id].x,
      y: gameState.players[id].y,
      color: gameState.players[id].color,
      food: gameState.players[id].food,
      gold: gameState.players[id].gold,
      army: gameState.players[id].army
    })),
    armies: gameState.armies.map(a => ({
      id: a.id,
      playerId: a.playerId,
      startX: a.startX,
      startY: a.startY,
      targetX: a.targetX,
      targetY: a.targetY,
      currentX: a.currentX,
      currentY: a.currentY,
      strength: a.strength,
      type: a.type,
      startTime: a.startTime,
      endTime: a.endTime
    }))
  };
}

let armyIdCounter = 0;

function createArmy(playerId, targetX, targetY, strength, type = 'infantry') {
  const player = gameState.players[playerId];
  if (!player || player.army < strength) return null;

  player.army -= strength;

  const distance = Math.sqrt(
    Math.pow(targetX - player.x, 2) + Math.pow(targetY - player.y, 2)
  );
  const travelTime = distance * 1000; // 每格1秒

  const army = {
    id: ++armyIdCounter,
    playerId,
    startX: player.x,
    startY: player.y,
    targetX,
    targetY,
    currentX: player.x,
    currentY: player.y,
    strength,
    type,
    startTime: Date.now(),
    endTime: Date.now() + travelTime
  };

  gameState.armies.push(army);
  return army;
}

function updateArmies() {
  const now = Date.now();
  const arrivedArmies = [];

  for (let i = gameState.armies.length - 1; i >= 0; i--) {
    const army = gameState.armies[i];
    const progress = Math.min(1, (now - army.startTime) / (army.endTime - army.startTime));

    army.currentX = army.startX + (army.targetX - army.startX) * progress;
    army.currentY = army.startY + (army.targetY - army.startY) * progress;

    if (progress >= 1) {
      arrivedArmies.push({ army, index: i });
    }
  }

  for (const { army, index } of arrivedArmies) {
    handleArmyArrival(army, index);
  }
}

function handleArmyArrival(army, index) {
  const targetY = Math.round(army.targetY);
  const targetX = Math.round(army.targetX);

  let tile = null;
  if (targetY >= 0 && targetY < gameState.map.length) {
    if (targetX >= 0 && targetX < gameState.map[targetY].length) {
      tile = gameState.map[targetY][targetX];
    }
  }

  if (tile && tile.type === 'resource') {
    const resource = tile.data;
    const player = gameState.players[army.playerId];
    if (player) {
      if (resource.type === 'gold') {
        player.gold += 10 * army.strength;
      } else if (resource.type === 'farm') {
        player.food += 10 * army.strength;
      } else if (resource.type === 'lumber') {
        player.gold += 5 * army.strength;
        player.food += 5 * army.strength;
      }
    }
  }

  let attackedPlayer = null;
  for (const pid in gameState.players) {
    const p = gameState.players[pid];
    if (Math.abs(p.x - army.targetX) < 0.5 && Math.abs(p.y - army.targetY) < 0.5) {
      if (parseInt(pid) !== army.playerId) {
        attackedPlayer = p;
      }
      break;
    }
  }

  if (attackedPlayer) {
    const attacker = gameState.players[army.playerId];
    const defender = attackedPlayer;

    const attackerLoss = Math.floor(defender.army * 0.5);
    const defenderLoss = Math.floor(army.strength * 0.5);

    const remainingAttacker = army.strength - attackerLoss;
    const remainingDefender = defender.army - defenderLoss;

    let battleResult;
    if (remainingAttacker > remainingDefender) {
      battleResult = {
        winner: army.playerId,
        loser: defender.id,
        winnerRemain: remainingAttacker,
        loserRemain: Math.max(0, remainingDefender),
        type: 'victory'
      };
      
      if (attacker) {
        attacker.army += Math.max(0, remainingAttacker);
      }
      if (defender) {
        defender.army = Math.max(0, remainingDefender);
      }
    } else {
      battleResult = {
        winner: defender.id,
        loser: army.playerId,
        winnerRemain: Math.max(0, remainingDefender),
        loserRemain: Math.max(0, remainingAttacker),
        type: 'defeat'
      };

      if (defender) {
        defender.army = Math.max(0, remainingDefender);
      }
      
      if (attacker && remainingAttacker > 0) {
        attacker.army += Math.max(0, remainingAttacker);
      }
    }

    io.emit('battle', {
      attacker: army.playerId,
      defender: defender.id,
      result: battleResult
    });
  }

  const armyIndex = gameState.armies.findIndex(a => a.id === army.id);
  if (armyIndex !== -1) {
    gameState.armies.splice(armyIndex, 1);
  }
}

// 资源采集定时器
setInterval(() => {
  for (const pid in gameState.players) {
    const player = gameState.players[pid];
    
    gameState.resources.forEach(resource => {
      const distance = Math.sqrt(
        Math.pow(resource.x - player.x, 2) + Math.pow(resource.y - player.y, 2)
      );
      
      if (distance < 3) {
        if (resource.type === 'gold') {
          player.gold += 5;
        } else if (resource.type === 'farm') {
          player.food += 5;
        } else if (resource.type === 'lumber') {
          player.gold += 2;
          player.food += 2;
        }
      }
    });
  }
  
  io.emit('update', getPublicGameState());
}, 5000);

// 游戏主循环
setInterval(() => {
  updateArmies();
  io.emit('update', getPublicGameState());
}, 100);

io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);

  const playerPos = findEmptyPosition();
  if (!playerPos) {
    socket.emit('error', { message: '地图已满' });
    socket.disconnect();
    return;
  }

  const playerId = gameState.nextPlayerId++;
  const playerColor = PLAYER_COLORS[playerId % PLAYER_COLORS.length];
  const playerName = `玩家${playerId + 1}`;

  const player = {
    id: playerId,
    socketId: socket.id,
    name: playerName,
    x: playerPos.x,
    y: playerPos.y,
    color: playerColor,
    food: 500,
    gold: 500,
    army: 100
  };

  gameState.players[playerId] = player;
  gameState.map[playerPos.y][playerPos.x] = { type: 'player', data: player };

  socket.emit('init', {
    playerId: playerId,
    ...getPublicGameState()
  });

  io.emit('update', getPublicGameState());

  socket.on('recruit', () => {
    const player = gameState.players[playerId];
    if (!player) return;

    const cost = { food: 50, gold: 30 };
    if (player.food >= cost.food && player.gold >= cost.gold) {
      player.food -= cost.food;
      player.gold -= cost.gold;
      player.army += 20;

      io.emit('update', getPublicGameState());
    }
  });

  socket.on('march', ({ targetX, targetY, strength, type = 'infantry' }) => {
    const army = createArmy(playerId, targetX, targetY, strength, type);
    if (army) {
      io.emit('update', getPublicGameState());
    }
  });

  socket.on('disconnect', () => {
    console.log('Player disconnected:', socket.id);
    
    const player = gameState.players[playerId];
    if (player) {
      gameState.map[player.y][player.x] = null;
      delete gameState.players[playerId];
      
      gameState.armies = gameState.armies.filter(a => a.playerId !== playerId);
      
      io.emit('update', getPublicGameState());
    }
  });
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initGame();

const PORT = 8080;
server.listen(PORT, () => {
  console.log(`战略游戏服务器运行在 http://localhost:${PORT}`);
});
