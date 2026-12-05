import { RoleId, RoomSize, RoomState } from './types';

export function getDeckForSize(size: RoomSize): RoleId[] {
  if (size === 6) {
    return ['godfather', 'mafia', 'detective', 'doctor', 'citizen', 'citizen'];
  }
  if (size === 8) {
    return ['godfather', 'silencer', 'detective', 'doctor', 'sniper', 'mayor', 'citizen', 'citizen'];
  }
  return [
    'godfather', 'silencer', 'mafia', 'detective', 'doctor',
    'sniper', 'mayor', 'jester', 'brave', 'citizen', 'citizen', 'citizen'
  ];
}

export function shuffleRoles(roles: RoleId[]): RoleId[] {
  const copy = [...roles];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function isMafiaRole(role?: RoleId): boolean {
  return role === 'godfather' || role === 'silencer' || role === 'mafia';
}

export function sanitizeRoomForPlayer(room: RoomState, viewerId: string) {
  return {
    code: room.code,
    name: room.name,
    size: room.size,
    phase: room.phase,
    dayNumber: room.dayNumber,
    secondsLeft: room.secondsLeft,
    introSpeakerIndex: room.introSpeakerIndex,
    accusedPlayerId: room.accusedPlayerId,
    voteMap: room.voteMap,
    winner: room.winner,
    players: room.players.map(p => ({
      id: p.id,
      displayName: p.displayName,
      username: p.username,
      avatarUrl: p.avatarUrl,
      ready: p.ready,
      alive: p.alive,
      silenced: p.silenced,
      speaking: p.speaking,
      mayorRevealed: p.mayorRevealed,
      votesReceived: p.votesReceived,
      // حماية الأدوار: لا يرى اللاعب إلا دوره أو دور الموتى أو عند انتهاء الجولة
      role: (p.id === viewerId || !p.alive || room.phase === 'VICTORY' || p.mayorRevealed)
        ? p.role
        : undefined
    }))
  };
}

export function checkVictory(room: RoomState): 'mafia' | 'town' | null {
  const aliveMafia = room.players.filter(p => p.alive && isMafiaRole(p.role)).length;
  const aliveNonMafia = room.players.filter(p => p.alive && !isMafiaRole(p.role)).length;
  if (aliveMafia === 0) return 'town';
  if (aliveMafia >= aliveNonMafia) return 'mafia';
  return null;
}
