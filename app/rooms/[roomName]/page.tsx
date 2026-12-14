import { MAIN_ROOM_NAME } from '@/lib/mainRoom';
import * as React from 'react';
import { PageClientImpl } from './PageClientImpl';
import { isVideoCodec } from '@/lib/types';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    hq?: string;
    codec?: string;
    singlePC?: string;
  }>;
}) {
  const _searchParams = await searchParams;
  const codec =
    typeof _searchParams.codec === 'string' && isVideoCodec(_searchParams.codec)
      ? _searchParams.codec
      : 'vp9';
  const hq = _searchParams.hq === 'true' ? true : false;
  const singlePC = _searchParams.singlePC !== 'false';

  return (
    <PageClientImpl
      roomName={MAIN_ROOM_NAME}
      hq={hq}
      codec={codec}
      singlePeerConnection={singlePC}
    />
  );
}
