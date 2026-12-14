import { MAIN_ROOM_NAME } from '@/lib/mainRoom';
import { EgressClient, EgressStatus, RoomServiceClient } from 'livekit-server-sdk';
import { recordingOutput } from '@/lib/recordingOutput';
import prisma from '@/lib/prisma';
import { NextRequest, NextResponse } from 'next/server';

async function startRecording(sid?: string) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, S3_BUCKET } = process.env;
  if (!LIVEKIT_URL || !S3_BUCKET)
    return new NextResponse('Grabación sin configurar.', { status: 503 });
  const egress = new EgressClient(LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  const rooms = new RoomServiceClient(LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
  try {
    // Concurrent joins and manual starts share the lock across portal instances.
    return await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${'record:' + MAIN_ROOM_NAME}))`;
        const [room] = await rooms.listRooms([MAIN_ROOM_NAME]);
        if (!room || (sid && sid !== room.sid))
          return new NextResponse('La sesión de sala ha cambiado.', { status: 409 });
        const jobs = await egress.listEgress({ roomName: MAIN_ROOM_NAME });
        const current = jobs.filter(
          (job) => job.roomId === room.sid && job.request.case === 'roomComposite',
        );
        if (
          room.activeRecording ||
          current.some((job) => job.status <= EgressStatus.EGRESS_ACTIVE)
        ) {
          return new NextResponse(null, { status: sid ? 204 : 409 });
        }
        // A completed or stopping recording in this session can be a deliberate manual stop.
        if (
          sid &&
          current.some(
            (job) =>
              job.status === EgressStatus.EGRESS_ENDING ||
              job.status === EgressStatus.EGRESS_COMPLETE,
          )
        ) {
          return new NextResponse(null, { status: 204 });
        }
        await egress.startRoomCompositeEgress(
          MAIN_ROOM_NAME,
          { file: recordingOutput(MAIN_ROOM_NAME) },
          { layout: 'speaker' },
        );
        return new NextResponse(null, { status: 200 });
      },
      { timeout: 45000 },
    );
  } catch (error) {
    console.error('No se pudo iniciar la grabación', {
      room: MAIN_ROOM_NAME,
      code: (error as { code?: string } | null)?.code,
    });
    return new NextResponse('LiveKit no pudo iniciar la grabación.', { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (typeof body?.sid !== 'string' || !body.sid)
    return new NextResponse('Falta la sesión de sala.', { status: 400 });
  return startRecording(body.sid);
}

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get('roomName') !== MAIN_ROOM_NAME) {
    return new NextResponse('Solo se permite la sala principal', { status: 400 });
  }
  return startRecording();
}
