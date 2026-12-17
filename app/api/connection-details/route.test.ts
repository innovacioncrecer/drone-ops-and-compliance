import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { ParticipantInfo, ParticipantInfo_State, RoomServiceClient } from 'livekit-server-sdk';

vi.mock('@/lib/mainRoom', () => ({ MAIN_ROOM_NAME: 'DOCO' }));
vi.mock('@/lib/client-utils', () => ({ randomString: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function check(sids: string[]) {
  vi.stubEnv('LIVEKIT_URL', 'wss://test.invalid');
  vi.stubEnv('LIVEKIT_API_KEY', 'test');
  vi.stubEnv('LIVEKIT_API_SECRET', 'test');
  const { POST } = await import('./route');
  return POST(
    new NextRequest('https://test.invalid/api/connection-details', {
      method: 'POST',
      body: JSON.stringify({ sids }),
    }),
  );
}

it('compares visible sessions in DOCO without disclosing other participants', async () => {
  const state = ParticipantInfo_State.ACTIVE;
  const list = vi
    .spyOn(RoomServiceClient.prototype, 'listParticipants')
    .mockResolvedValue([
      new ParticipantInfo({ sid: 'self', state }),
      new ParticipantInfo({ sid: 'peer', state }),
      new ParticipantInfo({ sid: 'recorder', state, permission: { hidden: true } }),
      new ParticipantInfo({ sid: 'gone', state: ParticipantInfo_State.DISCONNECTED }),
    ]);
  expect((await check([])).status).toBe(400);
  expect(list).not.toHaveBeenCalled();
  expect(await (await check(['peer', 'self'])).json()).toEqual({ matches: true });
  expect(list).toHaveBeenCalledWith('DOCO');
  expect(await (await check(['self', 'old'])).json()).toEqual({ matches: false });
  expect(await (await check(['peer'])).json()).toEqual({ matches: false });
});

it('distinguishes a missing room from an unavailable server', async () => {
  vi.spyOn(RoomServiceClient.prototype, 'listParticipants')
    .mockRejectedValueOnce({ code: 'not_found' })
    .mockRejectedValueOnce(new Error('timeout'));
  expect(await (await check(['self'])).json()).toEqual({ matches: false });
  expect((await check(['self'])).status).toBe(503);
});
