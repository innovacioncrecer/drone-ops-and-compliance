import { EncodedFileOutput, S3Upload } from 'livekit-server-sdk';

export function recordingOutput(roomName: string) {
  const { S3_KEY_ID, S3_KEY_SECRET, S3_BUCKET, S3_ENDPOINT, S3_RECORDINGS_PREFIX, S3_REGION } =
    process.env;
  const recordingsPrefix = normalizarPrefix(S3_RECORDINGS_PREFIX ?? 'Doco');
  const filename = `${new Date().toISOString()}-${roomName}.mp4`;

  return new EncodedFileOutput({
    filepath: `${recordingsPrefix}${filename}`,
    output: {
      case: 's3',
      value: new S3Upload({
        endpoint: S3_ENDPOINT,
        accessKey: S3_KEY_ID,
        secret: S3_KEY_SECRET,
        region: S3_REGION,
        bucket: S3_BUCKET,
      }),
    },
  });
}

function normalizarPrefix(prefix: string): string {
  const normalized = prefix.trim().replace(/^\/+|\/+$/g, '');
  return normalized ? `${normalized}/` : '';
}
