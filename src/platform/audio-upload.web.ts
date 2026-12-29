import { createAudioForm, type AudioUploadFields } from './audio-upload-form';

async function readRecording(uri: string): Promise<Blob> {
  // Saved Web recordings are FileReader data URLs. Production CSP disallows fetching them.
  if (uri.startsWith('data:')) {
    const header = /^data:(audio\/[a-z0-9.+-]+(?:;[^,]*)?);base64,/i.exec(uri);
    if (!header) throw new Error('recording_asset_missing');
    let binary: string;
    try {
      binary = atob(uri.slice(header[0].length));
    } catch {
      throw new Error('recording_asset_missing');
    }
    if (!binary.length) throw new Error('recording_asset_missing');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: header[1] });
  }

  const response = await fetch(uri);
  if (!response.ok) throw new Error('recording_asset_missing');
  return response.blob();
}

export async function createAudioUploadForm(uri: string, fields?: AudioUploadFields) {
  const blob = await readRecording(uri);
  const extension = blob.type.includes('mp4')
    ? 'm4a'
    : blob.type.includes('ogg')
      ? 'ogg'
      : blob.type.includes('wav')
        ? 'wav'
        : 'webm';
  const form = createAudioForm(fields);
  form.append('audio', blob, `recording.${extension}`);
  return { fetch: fetch.bind(globalThis), form };
}
