import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionState, Room, RoomEvent } from 'livekit-client';
import { attachCallAudioSession } from './callAudioSession';

function setup(supported = true) {
  const actions = new Map<string, (() => void) | null>();
  const mediaSession = {
    metadata: null,
    playbackState: 'none',
    setMicrophoneActive: vi.fn(),
    setActionHandler: vi.fn((action: string, handler: (() => void) | null) => {
      actions.set(action, handler);
    }),
  };
  const audioSession = Object.assign(new EventTarget(), { type: 'auto', state: 'active' });
  vi.stubGlobal('navigator', supported ? { audioSession, mediaSession } : {});
  vi.stubGlobal(
    'MediaMetadata',
    class {
      constructor(public data: unknown) {}
    },
  );
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', new EventTarget());
  const room = Object.assign(new EventEmitter(), {
    state: ConnectionState.Connected,
    canPlaybackAudio: false,
    localParticipant: {
      isMicrophoneEnabled: false,
      getTrackPublication: vi.fn(),
      setMicrophoneEnabled: vi.fn().mockResolvedValue(undefined),
    },
    startAudio: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
  });
  return {
    room,
    page,
    audioSession,
    mediaSession,
    actions,
    attach: () => attachCallAudioSession(room as unknown as Room),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('call audio session', () => {
  it('prepares communication audio before capture and restores it on cleanup', () => {
    const { room, audioSession, mediaSession, actions, attach } = setup();
    room.state = ConnectionState.Connecting;
    const cleanup = attach();
    expect(audioSession.type).toBe('play-and-record');
    expect(mediaSession.playbackState).toBe('none');
    room.state = ConnectionState.Connected;
    room.emit(RoomEvent.Connected);
    expect(audioSession.type).toBe('play-and-record');
    expect(mediaSession.playbackState).toBe('playing');
    expect(mediaSession.setMicrophoneActive).toHaveBeenLastCalledWith(false);
    cleanup();
    expect(audioSession.type).toBe('auto');
    expect(mediaSession.playbackState).toBe('none');
    expect(mediaSession.metadata).toBeNull();
    expect(actions.get('togglemicrophone')).toBeNull();
    expect(room.eventNames()).toEqual([]);
  });

  it('does not unmute the microphone when hiding or resuming the page', () => {
    const { room, page, attach } = setup();
    const cleanup = attach();
    room.canPlaybackAudio = true;
    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(room.startAudio).not.toHaveBeenCalled();
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(room.startAudio).toHaveBeenCalledTimes(1);
    expect(room.localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
    cleanup();
    page.dispatchEvent(new Event('visibilitychange'));
    expect(room.startAudio).toHaveBeenCalledTimes(1);
  });

  it('recovers playback during a background interruption without changing microphone capture', async () => {
    const { room, page, audioSession, attach } = setup();
    const cleanup = attach();
    page.visibilityState = 'hidden';
    room.emit(RoomEvent.AudioPlaybackStatusChanged);
    page.dispatchEvent(new Event('visibilitychange'));
    expect(room.startAudio).toHaveBeenCalledTimes(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    room.canPlaybackAudio = true;
    audioSession.state = 'interrupted';
    audioSession.dispatchEvent(new Event('statechange'));
    expect(room.startAudio).toHaveBeenCalledTimes(1);
    audioSession.state = 'active';
    audioSession.dispatchEvent(new Event('statechange'));
    expect(room.startAudio).toHaveBeenCalledTimes(2);
    expect(room.localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
    cleanup();
  });

  it('resumes a stalled microphone uplink only when capture and the participant allow it', () => {
    const { room, page, attach } = setup();
    page.visibilityState = 'hidden';
    const mic = {
      isMuted: false,
      isUpstreamPaused: true,
      mediaStreamTrack: { readyState: 'live', enabled: true, muted: true },
      resumeUpstream: vi.fn().mockResolvedValue(undefined),
    };
    room.localParticipant.getTrackPublication.mockReturnValue({ audioTrack: mic });
    const cleanup = attach();
    room.emit(RoomEvent.Reconnected);
    expect(mic.resumeUpstream).not.toHaveBeenCalled();
    mic.mediaStreamTrack.muted = false;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(mic.resumeUpstream).toHaveBeenCalledTimes(1);
    mic.isMuted = true;
    room.emit(RoomEvent.Reconnected);
    expect(mic.resumeUpstream).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it('supports explicit microphone and hangup actions and tracks mute changes', () => {
    const { room, actions, mediaSession, attach } = setup();
    const cleanup = attach();
    actions.get('togglemicrophone')?.();
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    room.localParticipant.isMicrophoneEnabled = true;
    room.emit(RoomEvent.TrackUnmuted);
    expect(mediaSession.setMicrophoneActive).toHaveBeenLastCalledWith(true);
    actions.get('togglemicrophone')?.();
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenLastCalledWith(false);
    actions.get('hangup')?.();
    expect(room.disconnect).toHaveBeenCalledTimes(1);
    room.state = ConnectionState.Disconnected;
    room.emit(RoomEvent.Disconnected);
    expect(mediaSession.playbackState).toBe('none');
    cleanup();
  });

  it('works without experimental browser APIs', () => {
    const { attach } = setup(false);
    expect(() => attach()()).not.toThrow();
  });

  it('tolerates unsupported actions and rejected audio playback', async () => {
    const { room, page, mediaSession, attach } = setup();
    mediaSession.setActionHandler.mockImplementation(() => {
      throw new Error('Unsupported');
    });
    room.startAudio.mockRejectedValue(new Error('Gesture required'));
    const cleanup = attach();
    page.dispatchEvent(new Event('pointerdown'));
    await Promise.resolve();
    expect(room.startAudio).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
