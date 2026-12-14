import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  EgressClient,
  EgressStatus,
  RoomServiceClient,
  type EgressInfo,
  type Room,
} from 'livekit-server-sdk';
import { POST } from './route';

vi.mock('@/lib/mainRoom', () => ({ MAIN_ROOM_NAME: 'DOCO' }));
vi.mock('@/lib/recordingOutput', () => ({ recordingOutput: () => ({}) }));
vi.mock('@/lib/prisma', () => ({
  default: { $transaction: (run: Function) => run({ $queryRaw: vi.fn() }) },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('recording on participant connection', () => {
  it.each([
    ['RM_current', undefined, 1],
    ['RM_previous', EgressStatus.EGRESS_COMPLETE, 1],
    ['RM_current', EgressStatus.EGRESS_ACTIVE, 0],
    ['RM_current', EgressStatus.EGRESS_COMPLETE, 0],
    ['RM_current', EgressStatus.EGRESS_FAILED, 1],
  ] as const)('handles a job in %s with status %s', async (roomId, status, expected) => {
    vi.stubEnv('LIVEKIT_URL', 'wss://test.invalid');
    vi.stubEnv('LIVEKIT_API_KEY', 'test');
    vi.stubEnv('LIVEKIT_API_SECRET', 'test');
    vi.stubEnv('S3_BUCKET', 'test');
    vi.spyOn(RoomServiceClient.prototype, 'listRooms').mockResolvedValue([
      { sid: 'RM_current' } as Room,
    ]);
    vi.spyOn(EgressClient.prototype, 'listEgress').mockResolvedValue(
      status === undefined
        ? []
        : [{ roomId, status, request: { case: 'roomComposite' } } as EgressInfo],
    );
    const start = vi
      .spyOn(EgressClient.prototype, 'startRoomCompositeEgress')
      .mockResolvedValue({} as EgressInfo);
    const response = await POST(
      new NextRequest('https://test.invalid/api/record/start', {
        method: 'POST',
        body: JSON.stringify({ sid: 'RM_current' }),
      }),
    );
    expect(response.ok).toBe(true);
    expect(start).toHaveBeenCalledTimes(expected);
  });
});
