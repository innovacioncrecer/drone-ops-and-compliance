export const MAIN_ROOM_NAME =
  process.env.NEXT_PUBLIC_ROOM_NAME?.trim() || 'droneops-sala-principal';

export const MAIN_ROOM_PATH = `/rooms/${encodeURIComponent(MAIN_ROOM_NAME)}`;
