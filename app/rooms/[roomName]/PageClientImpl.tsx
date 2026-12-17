'use client';

import React from 'react';
import { decodePassphrase } from '@/lib/client-utils';
import { DebugMode } from '@/lib/Debug';
import { KeyboardShortcuts } from '@/lib/KeyboardShortcuts';
import { RecordingIndicator } from '@/lib/RecordingIndicator';
import { SettingsMenu } from '@/lib/SettingsMenu';
import { ConnectionDetails } from '@/lib/types';
import {
  formatChatMessageLinks,
  LocalUserChoices,
  PreJoin,
  RoomContext,
  VideoConference,
} from '@livekit/components-react';
import {
  ExternalE2EEKeyProvider,
  RoomOptions,
  VideoCodec,
  VideoPresets,
  Room,
  DeviceUnsupportedError,
  RoomConnectOptions,
  RoomEvent,
  TrackPublishDefaults,
  VideoCaptureOptions,
} from 'livekit-client';
import { useRouter } from 'next/navigation';
import { useSetupE2EE } from '@/lib/useSetupE2EE';
import { useLowCPUOptimizer } from '@/lib/usePerfomanceOptimiser';
import toast from 'react-hot-toast';
import { isMicrophonePermissionError, MicrophonePermissionDialog } from '@/lib/MicrophonePermissionDialog';
import { attachRoomRecovery } from '@/lib/roomRecovery';
import { attachCallAudioSession } from '@/lib/callAudioSession';

const SHOW_SETTINGS_MENU = process.env.NEXT_PUBLIC_SHOW_SETTINGS_MENU == 'true';

export function PageClientImpl(props: {
  roomName: string;
  hq: boolean;
  codec: VideoCodec;
  singlePeerConnection: boolean;
}) {
  const [preJoinChoices, setPreJoinChoices] = React.useState<LocalUserChoices | undefined>(
    undefined,
  );
  const preJoinDefaults = React.useMemo(() => {
    return {
      username: '',
      videoEnabled: true,
      audioEnabled: true,
    };
  }, []);

  const [connectionDetails, setConnectionDetails] = React.useState<ConnectionDetails | undefined>(
    undefined,
  );

  const [generation, setGeneration] = React.useState(0);
  const join = React.useCallback(async (values: LocalUserChoices, signal?: AbortSignal) => {
    const url = new URL('/api/connection-details', window.location.origin);
    url.searchParams.append('roomName', props.roomName);
    url.searchParams.append('participantName', values.username);
    if (window.location.hash.length > 1) url.searchParams.set('e2ee', 'true');
    const connectionDetailsResp = await fetch(url.toString(), { signal, cache: 'no-store' });
    if (!connectionDetailsResp.ok) throw new Error('No se pudo conectar a la sala.');
    const connectionDetailsData = await connectionDetailsResp.json();
    if (signal?.aborted) return;
    setPreJoinChoices(values);
    setGeneration(current => current + 1);
    if (connectionDetailsData.recordingWarning) toast.error(connectionDetailsData.recordingWarning);
    setConnectionDetails(connectionDetailsData);
  }, [props.roomName]);
  const handlePreJoinError = React.useCallback((e: any) => console.error(e), []);

  return (
    <main data-lk-theme="default" style={{ height: '100%' }}>
      {connectionDetails === undefined || preJoinChoices === undefined ? (
        <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
          <PreJoin
            defaults={preJoinDefaults}
            onSubmit={values => join(values).catch(error => toast.error(error.message))}
            onError={handlePreJoinError}
          />
        </div>
      ) : (
        <VideoConferenceComponent
          key={generation}
          join={join}
          connectionDetails={connectionDetails}
          userChoices={preJoinChoices}
          options={{
            codec: props.codec,
            hq: props.hq,
            singlePeerConnection: props.singlePeerConnection,
          }}
        />
      )}
    </main>
  );
}

function VideoConferenceComponent(props: {
  join: (values: LocalUserChoices, signal?: AbortSignal) => Promise<void>;
  userChoices: LocalUserChoices;
  connectionDetails: ConnectionDetails;
  options: {
    hq: boolean;
    codec: VideoCodec;
    singlePeerConnection: boolean;
  };
}) {
  const keyProvider = new ExternalE2EEKeyProvider();
  const { worker, e2eePassphrase } = useSetupE2EE();
  const e2eeEnabled = !!(e2eePassphrase && worker);

  const [e2eeSetupComplete, setE2eeSetupComplete] = React.useState(false);

  const roomOptions = React.useMemo((): RoomOptions => {
    let videoCodec: VideoCodec | undefined = props.options.codec ? props.options.codec : 'vp9';
    if (e2eeEnabled && (videoCodec === 'av1' || videoCodec === 'vp9')) {
      videoCodec = undefined;
    }
    const videoCaptureDefaults: VideoCaptureOptions = {
      deviceId: props.userChoices.videoDeviceId ?? undefined,
      resolution: props.options.hq ? VideoPresets.h2160 : VideoPresets.h720,
    };
    const publishDefaults: TrackPublishDefaults = {
      dtx: false,
      videoSimulcastLayers: props.options.hq
        ? [VideoPresets.h1080, VideoPresets.h720]
        : [VideoPresets.h540, VideoPresets.h216],
      red: !e2eeEnabled,
      videoCodec,
    };
    return {
      videoCaptureDefaults: videoCaptureDefaults,
      publishDefaults: publishDefaults,
      audioCaptureDefaults: {
        deviceId: props.userChoices.audioDeviceId ?? undefined,
      },
      adaptiveStream: true,
      dynacast: true,
      e2ee: keyProvider && worker && e2eeEnabled ? { keyProvider, worker } : undefined,
      singlePeerConnection: props.options.singlePeerConnection,
    };
  }, [props.userChoices, props.options.hq, props.options.codec]);

  const room = React.useMemo(() => new Room(roomOptions), []);

  React.useEffect(() => attachCallAudioSession(room), [room]);

  React.useEffect(() => {
    if (e2eeEnabled) {
      keyProvider
        .setKey(decodePassphrase(e2eePassphrase))
        .then(() => {
          room.setE2EEEnabled(true).catch((e) => {
            if (e instanceof DeviceUnsupportedError) {
              alert(
                `Estás intentando unirte a una reunión cifrada, pero tu navegador no lo admite. Por favor actualízalo a la última versión e intenta de nuevo.`,
              );
              console.error(e);
            } else {
              throw e;
            }
          });
        })
        .then(() => setE2eeSetupComplete(true));
    } else {
      setE2eeSetupComplete(true);
    }
  }, [e2eeEnabled, room, e2eePassphrase]);

  const connectOptions = React.useMemo((): RoomConnectOptions => {
    return {
      autoSubscribe: true,
    };
  }, []);

  React.useEffect(() => {
    const detach = attachRoomRecovery(room, {
      leave: handleOnLeave,
      refresh: () => setViewGeneration(current => current + 1),
      rejoin: (audioEnabled, videoEnabled, signal) =>
        props.join({ ...props.userChoices, audioEnabled, videoEnabled }, signal),
    });
    room.on(RoomEvent.EncryptionError, handleEncryptionError);
    const handleDeviceError = (error: Error, kind?: MediaDeviceKind) => {
      if (!isMicrophonePermissionError(error, kind)) handleError(error);
    };
    room.on(RoomEvent.MediaDevicesError, handleDeviceError);

    if (e2eeSetupComplete) {
      room
        .connect(
          props.connectionDetails.serverUrl,
          props.connectionDetails.participantToken,
          connectOptions,
        )
        .catch((error) => {
          handleError(error);
        });
      if (props.userChoices.videoEnabled) {
        room.localParticipant.setCameraEnabled(true).catch((error) => {
          handleError(error);
        });
      }
      if (props.userChoices.audioEnabled) {
        room.localParticipant.setMicrophoneEnabled(true).catch((error) => {
          handleDeviceError(error, 'audioinput');
        });
      }
    }
    return () => {
      detach();
      room.off(RoomEvent.EncryptionError, handleEncryptionError);
      room.off(RoomEvent.MediaDevicesError, handleDeviceError);
    };
  }, [e2eeSetupComplete, room, props.connectionDetails, props.userChoices]);

  const [viewGeneration, setViewGeneration] = React.useState(0);
  const lowPowerMode = useLowCPUOptimizer(room);

  const router = useRouter();
  const handleOnLeave = React.useCallback(() => router.push('/'), [router]);
  const handleError = React.useCallback((error: Error) => {
    console.error(error);
    alert(`Se produjo un error inesperado. Revisa la consola para más detalles: ${error.message}`);
  }, []);
  const handleEncryptionError = React.useCallback((error: Error) => {
    console.error(error);
    alert(
      `Se produjo un error de cifrado inesperado. Revisa la consola para más detalles: ${error.message}`,
    );
  }, []);

  React.useEffect(() => {
    if (lowPowerMode) {
      console.warn('Low power mode enabled');
    }
  }, [lowPowerMode]);

  return (
    <div className="lk-room-container">
      <RoomContext.Provider value={room}>
        <MicrophonePermissionDialog room={room} />
        <KeyboardShortcuts />
        <VideoConference
          key={viewGeneration}
          chatMessageFormatter={formatChatMessageLinks}
          SettingsComponent={SHOW_SETTINGS_MENU ? SettingsMenu : undefined}
        />
        <DocoDispatchButton room={room} participantName={props.connectionDetails.participantName} />
        <DebugMode />
        <RecordingIndicator autoRecord={props.connectionDetails.autoRecord === true && !e2eeEnabled} />
      </RoomContext.Provider>
    </div>
  );
}

function DocoDispatchButton(props: { room: Room; participantName: string }) {
  const [isDispatching, setIsDispatching] = React.useState(false);
  const [isDocoPresent, setIsDocoPresent] = React.useState(() => hasDocoParticipant(props.room));

  React.useEffect(() => {
    const updateDocoPresence = () => setIsDocoPresent(hasDocoParticipant(props.room));

    updateDocoPresence();
    props.room.on(RoomEvent.ParticipantConnected, updateDocoPresence);
    props.room.on(RoomEvent.ParticipantDisconnected, updateDocoPresence);
    props.room.on(RoomEvent.Connected, updateDocoPresence);
    props.room.on(RoomEvent.Reconnected, updateDocoPresence);
    props.room.on(RoomEvent.Disconnected, updateDocoPresence);

    return () => {
      props.room.off(RoomEvent.ParticipantConnected, updateDocoPresence);
      props.room.off(RoomEvent.ParticipantDisconnected, updateDocoPresence);
      props.room.off(RoomEvent.Connected, updateDocoPresence);
      props.room.off(RoomEvent.Reconnected, updateDocoPresence);
      props.room.off(RoomEvent.Disconnected, updateDocoPresence);
    };
  }, [props.room]);

  const requestDoco = React.useCallback(async () => {
    if (!props.room.name) {
      toast.error('La sala aun no esta conectada.');
      return;
    }

    setIsDispatching(true);

    try {
      const response = await fetch('/api/agent/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roomName: props.room.name,
          participantName: props.participantName,
        }),
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || 'No se pudo pedir a DOCO.');
      }

      const result = (await response.json()) as { status?: string };
      toast.success(
        result.status === 'already-dispatched'
          ? 'DOCO ya fue solicitado para esta sala.'
          : 'DOCO solicitado para unirse a la sala.',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      toast.error(`No se pudo solicitar a DOCO: ${message}`);
    } finally {
      setIsDispatching(false);
    }
  }, [props.participantName, props.room]);

  return (
    <div className="doco-dispatch">
      <button
        className="lk-button doco-dispatch-button"
        disabled={isDispatching || isDocoPresent}
        onClick={requestDoco}
        type="button"
      >
        {isDocoPresent ? 'DOCO en sala' : isDispatching ? 'Solicitando DOCO...' : 'Invitar DOCO'}
      </button>
    </div>
  );
}

function hasDocoParticipant(room: Room): boolean {
  for (const participant of room.remoteParticipants.values()) {
    const name = participant.name?.toLowerCase();
    const identity = participant.identity.toLowerCase();

    if (name === 'doco' || identity === 'doco' || identity.startsWith('doco_')) {
      return true;
    }
  }

  return false;
}
