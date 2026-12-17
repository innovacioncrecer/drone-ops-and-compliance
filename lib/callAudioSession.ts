import { ConnectionState, Room, RoomEvent, Track } from 'livekit-client';

type AudioSessionNavigator = Navigator & {
  audioSession?: Partial<EventTarget> & { type: string; state?: string };
};

type CallMediaSessionAction = MediaSessionAction | 'togglemicrophone' | 'hangup';

type CallMediaSessionActionHandler = (
  details: Omit<MediaSessionActionDetails, 'action'> & { action: CallMediaSessionAction },
) => void;

type CallMediaSession = Omit<MediaSession, 'setActionHandler'> & {
  setActionHandler: (
    action: CallMediaSessionAction,
    handler: CallMediaSessionActionHandler | null,
  ) => void;
  setMicrophoneActive?: (active: boolean) => Promise<void> | void;
};

export function attachCallAudioSession(room: Room) {
  const audioSession = (navigator as AudioSessionNavigator).audioSession;
  const mediaSession = navigator.mediaSession as CallMediaSession | undefined;
  const previousAudioType = audioSession?.type;
  const previousMetadata = mediaSession?.metadata ?? null;
  const previousPlaybackState = mediaSession?.playbackState ?? 'none';
  const registeredActions: CallMediaSessionAction[] = [];
  let active = false;
  let disposed = false;
  let startingAudio = false;
  let configuredAudioType = false;

  const attempt = (operation: () => void) => {
    try {
      operation();
    } catch (error) {
      console.debug('Call audio integration unavailable', error);
    }
  };

  // Room connection and microphone acquisition start concurrently in both call views.
  const prepareCapture = () => {
    if (!audioSession || configuredAudioType) return;
    attempt(() => {
      audioSession.type = 'play-and-record';
      configuredAudioType = true;
    });
  };

  const reportMicrophone = (enabled: boolean) => {
    attempt(() => {
      void Promise.resolve(mediaSession?.setMicrophoneActive?.(enabled)).catch((error) =>
        console.debug('Call microphone status unavailable', error),
      );
    });
  };

  const startPlayback = () => {
    if (disposed || !active || startingAudio || room.state !== ConnectionState.Connected) return;
    startingAudio = true;
    void room
      .startAudio()
      .catch((error) => console.debug('Call audio needs a user gesture', error))
      .finally(() => {
        startingAudio = false;
      });
  };

  const syncMicrophone = () => {
    if (active) {
      reportMicrophone(room.localParticipant.isMicrophoneEnabled);
    }
  };

  const registerAction = (
    action: CallMediaSessionAction,
    handler: CallMediaSessionActionHandler,
  ) => {
    if (!mediaSession) return;
    attempt(() => {
      mediaSession.setActionHandler(action, handler);
      registeredActions.push(action);
    });
  };

  const activate = () => {
    if (disposed || active || room.state !== ConnectionState.Connected) return;
    active = true;
    prepareCapture();
    attempt(() => {
      if (mediaSession) {
        mediaSession.metadata = new MediaMetadata({ title: 'Llamada de DroneOps' });
        mediaSession.playbackState = 'playing';
      }
    });
    registerAction('play', startPlayback);
    registerAction('togglemicrophone', () => {
      if (disposed || room.state !== ConnectionState.Connected) return;
      void room.localParticipant
        .setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled)
        .catch((error) => console.warn('Could not change call microphone', error));
    });
    registerAction('hangup', () => {
      if (!disposed) void room.disconnect();
    });
    syncMicrophone();
  };

  const deactivate = () => {
    if (configuredAudioType) {
      attempt(() => {
        if (audioSession && previousAudioType !== undefined) audioSession.type = previousAudioType;
      });
      configuredAudioType = false;
    }
    if (!active) return;
    active = false;
    for (const action of registeredActions.splice(0)) {
      attempt(() => mediaSession?.setActionHandler(action, null));
    }
    reportMicrophone(false);
    attempt(() => {
      if (mediaSession) {
        mediaSession.metadata = previousMetadata;
        mediaSession.playbackState = previousPlaybackState;
      }
    });
  };

  const recoverPlayback = () => {
    if (!room.canPlaybackAudio) startPlayback();
  };

  const recoverMicrophone = () => {
    if (disposed || !active || room.state !== ConnectionState.Connected) return;
    const mic = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    if (mic?.isUpstreamPaused && !mic.isMuted) {
      const capture = mic.mediaStreamTrack;
      if (capture.readyState === 'live' && capture.enabled && !capture.muted) {
        void mic.resumeUpstream().catch((error) => console.debug('Call microphone paused', error));
      }
    }
    syncMicrophone();
  };

  const resumePlayback = () => {
    // A system interruption can pause media elements without updating LiveKit's playback flag.
    startPlayback();
    recoverMicrophone();
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') resumePlayback();
    else {
      recoverMicrophone();
      recoverPlayback();
    }
  };

  const handleAudioSessionChange = () => {
    if (audioSession?.state === 'active') resumePlayback();
  };

  audioSession?.addEventListener?.('statechange', handleAudioSessionChange);
  room.on(RoomEvent.AudioPlaybackStatusChanged, recoverPlayback);
  room.on(RoomEvent.Connected, activate);
  room.on(RoomEvent.Reconnected, resumePlayback);
  room.on(RoomEvent.Disconnected, deactivate);
  room.on(RoomEvent.TrackMuted, syncMicrophone);
  room.on(RoomEvent.TrackUnmuted, syncMicrophone);
  room.on(RoomEvent.LocalTrackPublished, syncMicrophone);
  room.on(RoomEvent.LocalTrackUnpublished, syncMicrophone);
  document.addEventListener('visibilitychange', handleVisibility);
  document.addEventListener('pointerdown', recoverPlayback);
  window.addEventListener('pageshow', resumePlayback);
  prepareCapture();
  activate();

  return () => {
    disposed = true;
    audioSession?.removeEventListener?.('statechange', handleAudioSessionChange);
    room.off(RoomEvent.AudioPlaybackStatusChanged, recoverPlayback);
    room.off(RoomEvent.Connected, activate);
    room.off(RoomEvent.Reconnected, resumePlayback);
    room.off(RoomEvent.Disconnected, deactivate);
    room.off(RoomEvent.TrackMuted, syncMicrophone);
    room.off(RoomEvent.TrackUnmuted, syncMicrophone);
    room.off(RoomEvent.LocalTrackPublished, syncMicrophone);
    room.off(RoomEvent.LocalTrackUnpublished, syncMicrophone);
    document.removeEventListener('visibilitychange', handleVisibility);
    document.removeEventListener('pointerdown', recoverPlayback);
    window.removeEventListener('pageshow', resumePlayback);
    deactivate();
  };
}
