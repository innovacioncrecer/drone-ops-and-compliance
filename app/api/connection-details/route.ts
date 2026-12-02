import { recordingOutput } from '@/lib/recordingOutput';
import { randomString } from '@/lib/client-utils';
import { getLiveKitURL } from '@/lib/getLiveKitURL';
import { ConnectionDetails } from '@/lib/types';
import {
  AccessToken,
  AccessTokenOptions,
  RoomAgentDispatch,
  RoomConfiguration,
  RoomCompositeEgressRequest,
  RoomEgress,
  RoomServiceClient,
  VideoGrant,
} from 'livekit-server-sdk';
import { NextRequest, NextResponse } from 'next/server';

const API_KEY = process.env.LIVEKIT_API_KEY;
const API_SECRET = process.env.LIVEKIT_API_SECRET;
const LIVEKIT_URL = process.env.LIVEKIT_URL;
const DOCO_AGENT_NAME = 'DOCO';

const COOKIE_KEY = 'random-participant-postfix';

export async function GET(request: NextRequest) {
  try {
    // Parse query parameters
    const roomName = request.nextUrl.searchParams.get('roomName');
    const participantName = request.nextUrl.searchParams.get('participantName');
    const metadata = request.nextUrl.searchParams.get('metadata') ?? '';
    const region = request.nextUrl.searchParams.get('region');
    if (!LIVEKIT_URL) {
      throw new Error('LIVEKIT_URL is not defined');
    }
    const livekitServerUrl = region ? getLiveKitURL(LIVEKIT_URL, region) : LIVEKIT_URL;
    let randomParticipantPostfix = request.cookies.get(COOKIE_KEY)?.value;
    if (livekitServerUrl === undefined) {
      throw new Error('Invalid region');
    }

    if (typeof roomName !== 'string') {
      return new NextResponse('Missing required query parameter: roomName', { status: 400 });
    }
    if (participantName === null) {
      return new NextResponse('Missing required query parameter: participantName', { status: 400 });
    }

    // Generate participant token
    if (!randomParticipantPostfix) {
      randomParticipantPostfix = randomString(4);
    }
    const identity = `${participantName}__${randomParticipantPostfix}`;
    const agents = [
      new RoomAgentDispatch({
        agentName: DOCO_AGENT_NAME,
        metadata: JSON.stringify({ requestedBy: identity, source: 'room-token' }),
      }),
    ];
    let recordingWarning: string | undefined;
    if (process.env.S3_BUCKET && request.nextUrl.searchParams.get('e2ee') !== 'true') {
      const rooms = new RoomServiceClient(livekitServerUrl, API_KEY, API_SECRET);
      try {
        // Auto egress belongs to the room lifecycle. A later join must respect a manual stop.
        if ((await rooms.listRooms([roomName])).length === 0) {
          await rooms.createRoom({
            name: roomName,
            agents,
            egress: new RoomEgress({
              room: new RoomCompositeEgressRequest({
                roomName,
                layout: 'speaker',
                fileOutputs: [recordingOutput(roomName)],
              }),
            }),
          });
        }
      } catch (error) {
        console.error('Automatic recording setup failed', {
          roomName,
          code: (error as { code?: string } | null)?.code,
        });
        recordingWarning =
          'No se pudo preparar la grabación automática. Comprueba el indicador de grabación en la sala.';
      }
    }
    const participantToken = await createParticipantToken(
      { identity, name: participantName, metadata },
      roomName,
      agents,
    );

    // Return connection details
    const data: ConnectionDetails = {
      serverUrl: livekitServerUrl,
      roomName: roomName,
      participantToken: participantToken,
      recordingWarning,
      participantName: participantName,
    };
    return new NextResponse(JSON.stringify(data), {
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': `${COOKIE_KEY}=${randomParticipantPostfix}; Path=/; HttpOnly; SameSite=Strict; Secure; Expires=${getCookieExpirationTime()}`,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      return new NextResponse(error.message, { status: 500 });
    }
  }
}

function createParticipantToken(
  userInfo: AccessTokenOptions,
  roomName: string,
  agents: RoomAgentDispatch[],
) {
  const at = new AccessToken(API_KEY, API_SECRET, userInfo);
  at.ttl = '5m';
  const grant: VideoGrant = {
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  };
  at.addGrant(grant);
  at.roomConfig = new RoomConfiguration({ agents });
  return at.toJwt();
}

function getCookieExpirationTime(): string {
  var now = new Date();
  var time = now.getTime();
  var expireTime = time + 60 * 120 * 1000;
  now.setTime(expireTime);
  return now.toUTCString();
}
