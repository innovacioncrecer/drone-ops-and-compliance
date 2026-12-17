import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { ConnectionState, DisconnectReason, Room, RoomEvent } from 'livekit-client';
import { attachRoomRecovery } from './roomRecovery';

function setup() {
  const page = Object.assign(new EventTarget(), { hidden: true });
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('navigator', { onLine: true });
  const room = Object.assign(new EventEmitter(), {
    state: ConnectionState.Connected,
    localParticipant: { isMicrophoneEnabled: true, isCameraEnabled: false },
    remoteParticipants: new Map([['peer', { identity: 'peer', sid: 'old' }]]),
  });
  const callbacks = {
    leave: vi.fn(),
    refresh: vi.fn(),
    rejoin: vi.fn().mockResolvedValue(undefined),
  };
  const detach = attachRoomRecovery(room as unknown as Room, callbacks);
  return { room, callbacks, page, detach };
}

afterEach(() => vi.unstubAllGlobals());

it('waits for unlock and restores the latest media choices once', () => {
  const { room, callbacks, page, detach } = setup();
  room.localParticipant.isMicrophoneEnabled = false;
  room.emit(RoomEvent.TrackMuted);
  room.emit(RoomEvent.Disconnected, DisconnectReason.CONNECTION_TIMEOUT);
  expect(callbacks.rejoin).not.toHaveBeenCalled();
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pageshow'));
  expect(callbacks.rejoin).toHaveBeenCalledExactlyOnceWith(false, false, expect.any(AbortSignal));
  detach();
  expect(room.eventNames()).toEqual([]);
});

it('handles SDK freeze disconnects and waits for connectivity', () => {
  const { room, callbacks, page, detach } = setup();
  window.dispatchEvent(new Event('freeze'));
  room.emit(RoomEvent.Disconnected, DisconnectReason.CLIENT_INITIATED);
  page.hidden = false;
  vi.stubGlobal('navigator', { onLine: false });
  page.dispatchEvent(new Event('resume'));
  expect(callbacks.rejoin).not.toHaveBeenCalled();
  vi.stubGlobal('navigator', { onLine: true });
  window.dispatchEvent(new Event('online'));
  expect(callbacks.rejoin).toHaveBeenCalledExactlyOnceWith(true, false, expect.any(AbortSignal));
  detach();
});

it.each([
  DisconnectReason.CLIENT_INITIATED,
  DisconnectReason.PARTICIPANT_REMOVED,
  DisconnectReason.DUPLICATE_IDENTITY,
])('respects a terminal disconnect %s', (reason) => {
  const { room, callbacks, page, detach } = setup();
  room.emit(RoomEvent.Disconnected, reason);
  page.hidden = false;
  window.dispatchEvent(new Event('pageshow'));
  expect(callbacks.leave).toHaveBeenCalledOnce();
  expect(callbacks.rejoin).not.toHaveBeenCalled();
  detach();
});

it('refreshes the view on remote participant replacement and local reconnect', () => {
  const { room, callbacks, detach } = setup();
  room.emit(RoomEvent.ParticipantConnected, { identity: 'peer', sid: 'new' });
  room.emit(RoomEvent.ParticipantConnected, { identity: 'peer', sid: 'new' });
  expect(callbacks.refresh).toHaveBeenCalledOnce();
  room.emit(RoomEvent.Reconnected);
  expect(callbacks.refresh).toHaveBeenCalledTimes(2);
  expect(callbacks.rejoin).not.toHaveBeenCalled();
  detach();
});
