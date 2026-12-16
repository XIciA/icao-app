import type { TencentAsrModel } from '@icao/contracts';

export type AudioUploadFields = Record<string, string> | TencentAsrModel;

/** Send metadata before the file so a streaming parser can validate the complete request. */
export function createAudioForm(fields: AudioUploadFields = {}) {
  const form = new FormData();
  const metadata = typeof fields === 'string' ? { model: fields } : fields;
  for (const [name, value] of Object.entries(metadata)) form.append(name, value);
  return form;
}
