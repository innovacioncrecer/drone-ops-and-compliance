import {
  ConnectionState,
  DisconnectReason,
  Room,
  RoomEvent,
  type RemoteParticipant,
} from 'livekit-client';

const recoverable = new Set([
  DisconnectReason.UNKNOWN_REASON,
  DisconnectReason.SERVER_SHUTDOWN,
  DisconnectReason.STATE_MISMATCH,
  DisconnectReason.MIGRATION,
  DisconnectReason.SIGNAL_CLOSE,
  DisconnectReason.CONNECTION_TIMEOUT,
  DisconnectReason.MEDIA_FAILURE,
]);

export function attachRoomRecovery(
  room: Room,
  callbacks: {
    leave: () => void;
    refresh: () => void;
    rejoin: (audio: boolean, video: boolean, signal: AbortSignal) => Promise<void>;
  },
) {
  let connected = room.state === ConnectionState.Connected;
  let audio = false;
  let video = false;
  let frozen = false;
  let pending = false;
  let joining = false;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();

  // LiveKit clears publications before emitting Disconnected.
  const remember = () => {
    if (room.state !== ConnectionState.Connected) return;
    audio = room.localParticipant.isMicrophoneEnabled;
    video = room.localParticipant.isCameraEnabled;
  };
  const sessions = new Map<string, string>();
  const onParticipant = (participant: RemoteParticipant) => {
    const previous = sessions.get(participant.identity);
    sessions.set(participant.identity, participant.sid);
    if (previous && previous !== participant.sid) callbacks.refresh();
  };
  const onConnected = () => {
    sessions.clear();
    room.remoteParticipants.forEach(onParticipant);
    connected = true;
    remember();
  };
  const retry = async () => {
    if (!pending || joining || controller.signal.aborted || document.hidden || !navigator.onLine)
      return;
    clearTimeout(timer);
    joining = true;
    try {
      await callbacks.rejoin(audio, video, controller.signal);
      pending = false;
    } catch {
      if (controller.signal.aborted) return;
      joining = false;
      if (++attempts >= 4) {
        pending = false;
        callbacks.leave();
        return;
      }
      timer = setTimeout(retry, 1000 * 2 ** (attempts - 1));
    }
  };
  const onDisconnect = (reason = DisconnectReason.UNKNOWN_REASON) => {
    // The SDK calls disconnect() itself on browser freeze.
    const suspended = frozen && reason === DisconnectReason.CLIENT_INITIATED;
    if (!connected || (!suspended && !recoverable.has(reason))) {
      pending = false;
      controller.abort();
      callbacks.leave();
      return;
    }
    pending = true;
    void retry();
  };
  const freeze = () => {
    frozen = true;
  };
  const resume = () => {
    if (document.hidden) return;
    frozen = false;
    void retry();
  };
  const onReconnected = () => {
    onConnected();
    callbacks.refresh();
  };
  if (connected) onConnected();
  room.on(RoomEvent.ParticipantConnected, onParticipant);
  room.on(RoomEvent.Connected, onConnected);
  room.on(RoomEvent.Reconnected, onReconnected);
  room.on(RoomEvent.Disconnected, onDisconnect);
  room.on(RoomEvent.LocalTrackPublished, remember);
  room.on(RoomEvent.TrackMuted, remember);
  room.on(RoomEvent.TrackUnmuted, remember);
  window.addEventListener('freeze', freeze, true);
  window.addEventListener('online', resume);
  window.addEventListener('pageshow', resume);
  document.addEventListener('visibilitychange', resume);
  document.addEventListener('resume', resume);
  return () => {
    controller.abort();
    clearTimeout(timer);
    room.off(RoomEvent.ParticipantConnected, onParticipant);
    room.off(RoomEvent.Connected, onConnected);
    room.off(RoomEvent.Reconnected, onReconnected);
    room.off(RoomEvent.Disconnected, onDisconnect);
    room.off(RoomEvent.LocalTrackPublished, remember);
    room.off(RoomEvent.TrackMuted, remember);
    room.off(RoomEvent.TrackUnmuted, remember);
    window.removeEventListener('freeze', freeze, true);
    window.removeEventListener('online', resume);
    window.removeEventListener('pageshow', resume);
    document.removeEventListener('visibilitychange', resume);
    document.removeEventListener('resume', resume);
  };
}
