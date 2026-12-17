import { randomString } from '@/lib/client-utils';
import { MAIN_ROOM_NAME } from '@/lib/mainRoom';
import { ConnectionDetails } from '@/lib/types';
import {
  AccessToken,
  AccessTokenOptions,
  RoomAgentDispatch,
  RoomServiceClient,
  ParticipantInfo_State,
  RoomConfiguration,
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
    const roomName = MAIN_ROOM_NAME;
    const participantName = request.nextUrl.searchParams.get('participantName');
    const metadata = request.nextUrl.searchParams.get('metadata') ?? '';
    if (!LIVEKIT_URL) {
      throw new Error('LIVEKIT_URL is not defined');
    }
    const livekitServerUrl = LIVEKIT_URL;
    let randomParticipantPostfix = request.cookies.get(COOKIE_KEY)?.value;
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
      autoRecord:
        Boolean(process.env.S3_BUCKET) && request.nextUrl.searchParams.get('e2ee') !== 'true',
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

// Compare only session IDs. The client never receives the server's participant list.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (
    !Array.isArray(body?.sids) ||
    !body.sids.length ||
    !body.sids.every((sid: unknown) => typeof sid === 'string' && sid.length > 0)
  ) {
    return new NextResponse(null, { status: 400 });
  }
  if (!LIVEKIT_URL) return new NextResponse(null, { status: 503 });
  const rooms = new RoomServiceClient(LIVEKIT_URL, API_KEY, API_SECRET);
  try {
    const participants = await rooms.listParticipants(MAIN_ROOM_NAME);
    const visible = participants.filter(
      (p) => !p.permission?.hidden && p.state !== ParticipantInfo_State.DISCONNECTED,
    );
    const local = new Set(body.sids);
    const matches = visible.length === local.size && visible.every((p) => local.has(p.sid));
    return NextResponse.json({ matches }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if ((error as { code?: string })?.code === 'not_found') {
      return NextResponse.json({ matches: false });
    }
    return new NextResponse(null, { status: 503 });
  }
}
