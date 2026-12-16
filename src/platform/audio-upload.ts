import { createAudioForm, type AudioUploadFields } from './audio-upload-form';

export async function createAudioUploadForm(uri: string, fields?: AudioUploadFields) {
  const [{ File }, { fetch: expoFetch }] = await Promise.all([import('expo-file-system'), import('expo/fetch')]);
  const form = createAudioForm(fields);
  form.append('audio', new File(uri));
  return { fetch: expoFetch as typeof fetch, form };
}
