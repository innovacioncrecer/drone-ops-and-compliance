import { useIsRecording, useRoomContext } from '@livekit/components-react';
import { ConnectionState, RoomEvent } from 'livekit-client';
import * as React from 'react';
import toast from 'react-hot-toast';

export function RecordingIndicator({ autoRecord }: { autoRecord: boolean }) {
  const room = useRoomContext();
  React.useEffect(() => {
    if (!autoRecord) return;
    const controller = new AbortController();
    const ensureRecording = async () => {
      try {
        const sid = await room.getSid();
        if (controller.signal.aborted || room.state !== ConnectionState.Connected) return;
        const response = await fetch('/api/record/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sid }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('No se pudo iniciar la grabación automática.');
      } catch {
        if (!controller.signal.aborted) toast.error('No se pudo iniciar la grabación automática.');
      }
    };
    room.on(RoomEvent.Connected, ensureRecording);
    room.on(RoomEvent.Reconnected, ensureRecording);
    if (room.state === ConnectionState.Connected) void ensureRecording();
    return () => {
      controller.abort();
      room.off(RoomEvent.Connected, ensureRecording);
      room.off(RoomEvent.Reconnected, ensureRecording);
    };
  }, [autoRecord, room]);
  const isRecording = useIsRecording();
  const [wasRecording, setWasRecording] = React.useState(false);

  React.useEffect(() => {
    if (isRecording !== wasRecording) {
      setWasRecording(isRecording);
      if (isRecording) {
        toast('This meeting is being recorded', {
          duration: 3000,
          icon: '🎥',
          position: 'top-center',
          className: 'lk-button',
          style: {
            backgroundColor: 'var(--lk-danger3)',
            color: 'var(--lk-fg)',
          },
        });
      }
    }
  }, [isRecording]);

  return (
    <div
      style={{
        position: 'absolute',
        top: '0',
        left: '0',
        width: '100%',
        height: '100%',
        boxShadow: isRecording ? 'var(--lk-danger3) 0px 0px 0px 3px inset' : 'none',
        pointerEvents: 'none',
      }}
    ></div>
  );
}
