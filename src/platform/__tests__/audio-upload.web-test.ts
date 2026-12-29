import { createAudioUploadForm } from '../audio-upload.web';

const originalFormData = Object.getOwnPropertyDescriptor(globalThis, 'FormData');
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

function restoreProperty(key: PropertyKey, descriptor?: PropertyDescriptor) {
  if (descriptor) Object.defineProperty(globalThis, key, descriptor);
  else delete (globalThis as Record<PropertyKey, unknown>)[key];
}

describe('Web audio upload', () => {
  afterEach(() => {
    restoreProperty('FormData', originalFormData);
    restoreProperty('fetch', originalFetch);
  });

  it.each([
    ['audio/ogg;codecs=opus', 'ogg', '16k_en'],
    ['audio/webm;codecs=opus', 'webm', '16k_en_large'],
    ['audio/mp4', 'm4a', '16k_zh_en_2.0'],
    ['audio/wav', 'wav', '16k_en'],
  ] as const)('uploads %s with its selected ASR model before the audio', async (mime, extension, model) => {
    const blob = new Blob([new Uint8Array(600)], { type: mime });
    const append = jest.fn();
    Object.defineProperty(globalThis, 'FormData', {
      configurable: true,
      value: jest.fn(() => ({ append })),
    });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: jest.fn(async () => ({ blob: async () => blob, ok: true })),
    });

    const upload = await createAudioUploadForm('blob:browser-recording', model);

    expect(append).toHaveBeenNthCalledWith(1, 'model', model);
    expect(append).toHaveBeenNthCalledWith(2, 'audio', blob, `recording.${extension}`);
    expect(append).toHaveBeenCalledTimes(2);
    expect(upload.fetch).toEqual(expect.any(Function));
  });

  it.each([
    ['audio/webm;codecs=opus', 'webm'],
    ['audio/mp4', 'm4a'],
  ])('decodes saved %s exam audio locally without fetching a data URL', async (mime, extension) => {
    const append = jest.fn();
    const fetchMock = jest.fn();
    Object.defineProperty(globalThis, 'FormData', { configurable: true, value: jest.fn(() => ({ append })) });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const fields = { source: '{}', questionId: 'q', mock: '{"sessionId":"exam"}' };
    await createAudioUploadForm(`data:${mime};base64,AP+A`, fields);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(append.mock.calls).toEqual([
      ...Object.entries(fields),
      ['audio', expect.objectContaining({ type: mime, size: 3 }), `recording.${extension}`],
    ]);
  });

  it.each(['data:text/plain;base64,YQ==', 'data:audio/wav;base64,', 'data:audio/wav;base64,!!'])(
    'rejects unusable saved data without sending it (%s)', async uri => {
      const fetchMock = jest.fn();
      Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
      await expect(createAudioUploadForm(uri)).rejects.toThrow('recording_asset_missing');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('puts the versioned topic and optional exam binding before the recording', async () => {
    const blob = new Blob([new Uint8Array(600)], { type: 'audio/mp4' });
    const append = jest.fn();
    Object.defineProperty(globalThis, 'FormData', { configurable: true, value: jest.fn(() => ({ append })) });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true, value: jest.fn(async () => ({ blob: async () => blob, ok: true })),
    });
    const fields = { source: '{"version":1}', questionId: 'q', mock: '{"sessionId":"exam"}' };
    await createAudioUploadForm('blob:answer', fields);
    expect(append.mock.calls).toEqual([...Object.entries(fields), ['audio', blob, 'recording.m4a']]);
  });

  it.each(['practice-transcribe', 'learning-review'])('preserves the browser receiver and request for %s', async (operation) => {
    const blob = new Blob([new Uint8Array(600)], { type: 'audio/mp4' });
    const response = { ok: true, status: 201 };
    const fetchMock = jest.fn(function (this: unknown, input: RequestInfo | URL, _init?: RequestInit) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(input === 'blob:recording' ? { ok: true, blob: async () => blob } : response);
    });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: fetchMock });
    const upload = await createAudioUploadForm('blob:recording', '16k_en');
    const url = `https://api.example.test/v1/ai/${operation}`;
    const init = { method: 'POST', headers: { authorization: 'Bearer test' }, body: upload.form,
      signal: new AbortController().signal };

    expect(await upload.fetch(url, init)).toBe(response);
    expect(fetchMock).toHaveBeenLastCalledWith(url, init);
    expect(fetchMock.mock.contexts[1]).toBe(globalThis);
  });

  it('does not upload an unavailable recording', async () => {
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: jest.fn(async () => ({ ok: false })),
    });
    await expect(createAudioUploadForm('blob:missing', '16k_en')).rejects.toThrow('recording_asset_missing');
  });
});
