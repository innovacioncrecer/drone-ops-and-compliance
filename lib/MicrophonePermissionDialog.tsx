'use client';

import { useEffect, useRef, useState } from 'react';
import { ParticipantEvent, Room, RoomEvent } from 'livekit-client';

export function isMicrophonePermissionError(error: Error, kind?: MediaDeviceKind) {
  return kind === 'audioinput' && ['NotAllowedError', 'PermissionDeniedError'].includes(error.name);
}

export function MicrophonePermissionDialog({ room }: { room: Room }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const instructions =
    'Permite el acceso al micrófono para que te escuchen. Si ya lo bloqueaste, habilítalo en los permisos del sitio o del navegador y vuelve a intentarlo.';

  useEffect(() => {
    const element = dialog.current!;
    const show = (error: Error, kind?: MediaDeviceKind) => {
      if (!isMicrophonePermissionError(error, kind)) return;
      setMessage(instructions);
      if (!element.open) element.showModal();
    };
    const close = () => element.close();
    room.localParticipant.on(ParticipantEvent.MediaDevicesError, show);
    room.on(RoomEvent.Disconnected, close);
    return () => {
      room.localParticipant.off(ParticipantEvent.MediaDevicesError, show);
      room.off(RoomEvent.Disconnected, close);
      close();
    };
  }, [room]);

  const requestMicrophone = async () => {
    setPending(true);
    try {
      const publication = await room.localParticipant.setMicrophoneEnabled(true);
      if (publication && !publication.isMuted) dialog.current?.close();
      else setMessage('El micrófono sigue inactivo. Inténtalo de nuevo.');
    } catch (error) {
      setMessage(
        error instanceof Error && isMicrophonePermissionError(error, 'audioinput')
          ? instructions
          : 'No se pudo activar el micrófono. Comprueba que esté disponible e inténtalo de nuevo.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="microphone-permission"
      aria-labelledby="mic-permission-title"
      aria-describedby="mic-permission-message"
    >
      <h2 id="mic-permission-title">Permitir el micrófono</h2>
      <p id="mic-permission-message" aria-live="polite">
        {message}
      </p>
      <button type="button" className="lk-button" disabled={pending} onClick={requestMicrophone}>
        {pending ? 'Activando…' : 'Activar micrófono'}
      </button>
      <button
        type="button"
        className="lk-button"
        onClick={() => dialog.current?.close()}
        disabled={pending}
      >
        Seguir escuchando
      </button>
    </dialog>
  );
}
