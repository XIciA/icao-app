export function decodePcm(base64: string) { return Uint8Array.from(atob(base64), character => character.charCodeAt(0)); }
export function encodePcm(bytes: Uint8Array) {
  let binary = ''; for (let index = 0; index < bytes.length; index++) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}
export function wavFromPcm(chunks: Uint8Array[], rate = 16000) {
  const length = chunks.reduce((sum, bytes) => sum + bytes.length, 0);
  const wav = new Uint8Array(44 + length); const view = new DataView(wav.buffer);
  const text = (at: number, value: string) => { for (let index = 0; index < value.length; index++) wav[at + index] = value.charCodeAt(index); };
  text(0, 'RIFF'); view.setUint32(4, 36 + length, true); text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, length, true);
  let offset = 44; for (const bytes of chunks) { wav.set(bytes, offset); offset += bytes.length; }
  return wav;
}
