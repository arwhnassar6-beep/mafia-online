export type RoomSize = 6 | 8 | 12;

export type RoleId =
  | 'godfather'
  | 'silencer'
  | 'mafia'
  | 'detective'
  | 'doctor'
  | 'sniper'
  | 'mayor'
  | 'brave'
  | 'citizen'
  | 'jester';

export type GamePhase =
  | 'WAITING_ROOM'
  | 'ROLE_REVEAL'
  | 'INTRO_ROUND'
  | 'NIGHT'
  | 'DAY'
  | 'DEFENSE'
  | 'FINAL_VOTE'
  | 'VICTORY';

export interface PlayerState {
  id: string;
  socketId: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  ready: boolean;
  alive: boolean;
  silenced: boolean;
  speaking: boolean;
  role?: RoleId;          // يُحفظ في الخادم فقط ولا يُرسل للآخرين
  mayorRevealed: boolean;
  sniperAmmo: number;
  lastWill: string;
  votesReceived: number;
}

export interface RoomState {
  code: string;
  name: string;
  size: RoomSize;
  phase: GamePhase;
  dayNumber: number;
  secondsLeft: number;
  introSpeakerIndex: number;
  accusedPlayerId: string | null;
  players: PlayerState[];
  voteMap: Record<string, string>; // voterId -> targetId
  nightActions: {
    mafiaTargetId?: string;
    silencerTargetId?: string;
    doctorTargetId?: string;
    sniperTargetId?: string;
  };
  winner?: 'mafia' | 'town' | 'jester';
  timer?: NodeJS.Timeout;
}
