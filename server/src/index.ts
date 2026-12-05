import express from 'express';
import http from 'http';
import path from 'path';
import cors from 'cors';
import { Server } from 'socket.io';
import { AccessToken } from 'livekit-server-sdk';
import { RoomSize, RoomState } from './types';
import {
  checkVictory,
  getDeckForSize,
  isMafiaRole,
  sanitizeRoomForPlayer,
  shuffleRoles
} from './gameEngine';

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const rooms = new Map<string, RoomState>();

function broadcastRoom(room: RoomState) {
  for (const p of room.players) {
    io.to(p.socketId).emit('room:state', sanitizeRoomForPlayer(room, p.id));
  }
}

function sendSystemChat(roomCode: string, text: string) {
  io.to(roomCode).emit('chat:message', { sender: 'الحكم الآلي', text, system: true });
}

function publishWill(room: RoomState, playerId: string) {
  const player = room.players.find(p => p.id === playerId);
  if (!player) return;
  const msg = player.lastWill.trim()
    ? `وصية ${player.displayName}: "${player.lastWill.trim()}"`
    : `لم يترك ${player.displayName} أي وصية.`;
  sendSystemChat(room.code, msg);
}

function startPhaseTimer(room: RoomState) {
  if (room.timer) clearInterval(room.timer);
  room.timer = setInterval(() => {
    if (room.secondsLeft > 0) {
      room.secondsLeft -= 1;
      io.to(room.code).emit('room:tick', { secondsLeft: room.secondsLeft });
    } else {
      advancePhase(room);
    }
  }, 1000);
}

function startGame(room: RoomState) {
  const deck = shuffleRoles(getDeckForSize(room.size));
  room.players.forEach((p, idx) => {
    p.role = deck[idx];
    p.alive = true;
    p.silenced = false;
    p.mayorRevealed = false;
    p.sniperAmmo = p.role === 'sniper' ? 1 : 0;
    p.votesReceived = 0;
  });
  room.phase = 'ROLE_REVEAL';
  room.dayNumber = 1;
  room.secondsLeft = 10;
  broadcastRoom(room);
  startPhaseTimer(room);
}

function resolveNight(room: RoomState) {
  const { mafiaTargetId, doctorTargetId, silencerTargetId, sniperTargetId } = room.nightActions;

  if (silencerTargetId) {
    const sTarget = room.players.find(p => p.id === silencerTargetId && p.alive);
    if (sTarget) {
      sTarget.silenced = true;
      sendSystemChat(room.code, `تم تسكيت ${sTarget.displayName} خلال هذا النهار.`);
    }
  }

  if (mafiaTargetId) {
    const mTarget = room.players.find(p => p.id === mafiaTargetId && p.alive);
    if (mTarget) {
      if (doctorTargetId === mafiaTargetId) {
        sendSystemChat(room.code, `حاولت المافيا اغتيال ${mTarget.displayName} لكن الطبيبة أنقذته!`);
      } else {
        mTarget.alive = false;
        sendSystemChat(room.code, `تم اغتيال ${mTarget.displayName} ليلاً (${mTarget.role}).`);
        publishWill(room, mTarget.id);
        if (mTarget.role === 'brave') {
          io.to(mTarget.socketId).emit('ability:brave_revenge');
        }
      }
    }
  }

  if (sniperTargetId) {
    const snTarget = room.players.find(p => p.id === sniperTargetId && p.alive);
    if (snTarget) {
      snTarget.alive = false;
      sendSystemChat(room.code, `أطلق قناص المواطنين رصاصته على ${snTarget.displayName} (${snTarget.role}).`);
      publishWill(room, snTarget.id);
    }
  }

  room.nightActions = {};
}

function advancePhase(room: RoomState) {
  if (room.phase === 'ROLE_REVEAL') {
    room.phase = 'INTRO_ROUND';
    room.introSpeakerIndex = 0;
    room.secondsLeft = 60;
    sendSystemChat(room.code, 'بدأت جولة التعارف (٦٠ ثانية لكل لاعب).');
  } else if (room.phase === 'INTRO_ROUND') {
    room.introSpeakerIndex += 1;
    if (room.introSpeakerIndex < room.players.length) {
      room.secondsLeft = 60;
    } else {
      room.phase = 'NIGHT';
      room.secondsLeft = 40;
      sendSystemChat(room.code, `بدأ الليل ${room.dayNumber}.`);
    }
  } else if (room.phase === 'NIGHT') {
    resolveNight(room);
    const win = checkVictory(room);
    if (win) {
      room.phase = 'VICTORY';
      room.winner = win;
      if (room.timer) clearInterval(room.timer);
      broadcastRoom(room);
      return;
    }
    room.phase = 'DAY';
    room.secondsLeft = 75;
    room.voteMap = {};
    room.players.forEach(p => { p.votesReceived = 0; });
    sendSystemChat(room.code, `أشرق النهار ${room.dayNumber} — النقاش والتصويت.`);
  } else if (room.phase === 'DAY') {
    const top = [...room.players].filter(p => p.alive).sort((a, b) => b.votesReceived - a.votesReceived)[0];
    if (top && top.votesReceived > 0) {
      room.accusedPlayerId = top.id;
      room.phase = 'DEFENSE';
      room.secondsLeft = 60;
      sendSystemChat(room.code, `بدأت جولة التبرير للمتهم (${top.displayName}) لمدة ٦٠ ثانية.`);
    } else {
      room.phase = 'NIGHT';
      room.dayNumber += 1;
      room.secondsLeft = 40;
      room.players.forEach(p => { p.silenced = false; });
    }
  } else if (room.phase === 'DEFENSE') {
    room.phase = 'FINAL_VOTE';
    room.secondsLeft = 20;
    sendSystemChat(room.code, 'انتهت جولة التبرير — يمكنكم تغيير أصواتكم الآن!');
  } else if (room.phase === 'FINAL_VOTE') {
    const alive = room.players.filter(p => p.alive);
    const maxV = Math.max(...alive.map(p => p.votesReceived), 0);
    const topList = alive.filter(p => p.votesReceived === maxV && maxV > 0);
    if (topList.length === 1) {
      const elim = topList[0];
      elim.alive = false;
      sendSystemChat(room.code, `تم إقصاء ${elim.displayName} (${elim.role}).`);
      publishWill(room, elim.id);
      if (elim.role === 'jester') {
        room.phase = 'VICTORY';
        room.winner = 'jester';
        if (room.timer) clearInterval(room.timer);
        broadcastRoom(room);
        return;
      }
    } else {
      sendSystemChat(room.code, 'تعادل في الأصوات — لا إقصاء اليوم.');
    }
    const win = checkVictory(room);
    if (win) {
      room.phase = 'VICTORY';
      room.winner = win;
      if (room.timer) clearInterval(room.timer);
      broadcastRoom(room);
      return;
    }
    room.phase = 'NIGHT';
    room.dayNumber += 1;
    room.secondsLeft = 40;
    room.voteMap = {};
    room.accusedPlayerId = null;
    room.players.forEach(p => { p.votesReceived = 0; p.silenced = false; });
  }
  broadcastRoom(room);
}

// LiveKit Voice Token Endpoint
app.post('/api/voice-token', async (req, res) => {
  const { roomCode, playerId, displayName } = req.body;
  const apiKey = process.env.LIVEKIT_API_KEY || 'devkey';
  const apiSecret = process.env.LIVEKIT_API_SECRET || 'secret';
  const at = new AccessToken(apiKey, apiSecret, { identity: playerId, name: displayName });
  at.addGrant({ roomJoin: true, room: roomCode, canPublish: true, canSubscribe: true });
  res.json({ token: await at.toJwt() });
});

io.on('connection', (socket) => {
  socket.on('room:join', ({ code, name, size, player }: { code: string; name: string; size: RoomSize; player: any }) => {
    let room = rooms.get(code);
    if (!room) {
      room = {
        code, name, size, phase: 'WAITING_ROOM', dayNumber: 1, secondsLeft: 0,
        introSpeakerIndex: 0, accusedPlayerId: null, players: [], voteMap: {}, nightActions: {}
      };
      rooms.set(code, room);
    }
    if (!room.players.some(p => p.id === player.id) && room.players.length < room.size) {
      room.players.push({
        id: player.id, socketId: socket.id, displayName: player.displayName,
        username: player.username, avatarUrl: player.avatarUrl, ready: false,
        alive: true, silenced: false, speaking: false, mayorRevealed: false,
        sniperAmmo: 0, lastWill: '', votesReceived: 0
      });
    }
    socket.join(code);
    broadcastRoom(room);
  });

  socket.on('room:ready', ({ code, playerId }) => {
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.find(pl => pl.id === playerId);
    if (p) p.ready = true;
    if (room.players.length === room.size && room.players.every(pl => pl.ready)) {
      startGame(room);
    } else {
      broadcastRoom(room);
    }
  });

  socket.on('phase:skip', ({ code, playerId }) => {
    const room = rooms.get(code);
    if (!room) return;
    if (room.phase === 'INTRO_ROUND' && room.players[room.introSpeakerIndex]?.id === playerId) {
      advancePhase(room);
    } else if (room.phase === 'DEFENSE' && room.accusedPlayerId === playerId) {
      advancePhase(room);
    }
  });

  socket.on('will:update', ({ code, playerId, text }) => {
    const room = rooms.get(code);
    const p = room?.players.find(pl => pl.id === playerId && pl.alive);
    if (p) p.lastWill = String(text || '').slice(0, 300);
  });

  socket.on('vote:cast', ({ code, voterId, targetId }) => {
    const room = rooms.get(code);
    if (!room || (room.phase !== 'DAY' && room.phase !== 'FINAL_VOTE')) return;
    const voter = room.players.find(p => p.id === voterId && p.alive);
    const target = room.players.find(p => p.id === targetId && p.alive);
    if (!voter || !target) return;

    const weight = (voter.role === 'mayor' && voter.mayorRevealed) ? 3 : 1;
    const prevId = room.voteMap[voterId];
    if (prevId) {
      const prev = room.players.find(p => p.id === prevId);
      if (prev) prev.votesReceived = Math.max(0, prev.votesReceived - weight);
    }
    room.voteMap[voterId] = targetId;
    target.votesReceived += weight;
    broadcastRoom(room);
  });

  socket.on('ability:use', ({ code, playerId, targetId }) => {
    const room = rooms.get(code);
    if (!room) return;
    const actor = room.players.find(p => p.id === playerId && p.alive);
    if (!actor) return;

    if (actor.role === 'mayor' && !actor.mayorRevealed) {
      actor.mayorRevealed = true;
      sendSystemChat(room.code, `كشف ${actor.displayName} كرته كـ (عمدة المدينة)! صوته يُحسب بـ ٣ أصوات.`);
    } else if (room.phase === 'NIGHT' && targetId) {
      if (isMafiaRole(actor.role)) room.nightActions.mafiaTargetId = targetId;
      if (actor.role === 'silencer') room.nightActions.silencerTargetId = targetId;
      if (actor.role === 'doctor') room.nightActions.doctorTargetId = targetId;
      if (actor.role === 'sniper' && actor.sniperAmmo > 0) {
        actor.sniperAmmo = 0;
        room.nightActions.sniperTargetId = targetId;
      }
      if (actor.role === 'detective') {
        const tgt = room.players.find(p => p.id === targetId);
        // عراب المافيا يظهر للمحقق أنه من المافيا حسب القواعد المعتمدة
        io.to(actor.socketId).emit('detective:result', {
          targetName: tgt?.displayName,
          isMafia: isMafiaRole(tgt?.role)
        });
      }
    }
    broadcastRoom(room);
  });
  socket.on('chat:send', ({ code, playerId, text }) => {
    const room = rooms.get(code);
    if (!room || !text) return;
    const p = room.players.find(pl => pl.id === playerId);
    if (!p) return;
    if (!p.alive && room.phase !== 'VICTORY' && room.phase !== 'WAITING_ROOM') return;
    if (p.silenced && (room.phase === 'DAY' || room.phase === 'FINAL_VOTE')) return;
    io.to(code).emit('chat:message', {
      sender: p.displayName,
      text: String(text).slice(0, 280),
      system: false
    });
  });

  socket.on('webrtc:signal', ({ toSocketId, fromSocketId, data }) => {
    if (toSocketId) {
      io.to(toSocketId).emit('webrtc:signal', { fromSocketId: socket.id, data });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Mafia Gothic Server running on :${PORT}`));
