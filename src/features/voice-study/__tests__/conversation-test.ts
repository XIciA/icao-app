import { pcmLevel, updateConversation } from '../conversation';
it('retains both speakers and replaces partial turns without losing history', () => {
  let messages = updateConversation([], 'u1', 'you', 'Hello');
  messages = updateConversation(messages, 't1', 'teacher', 'Hi ', true);
  messages = updateConversation(messages, 't1', 'teacher', 'there', true);
  messages = updateConversation(messages, 'u2', 'you', 'weather');
  messages = updateConversation(messages, 'u2', 'you', 'weather conditions');
  expect(messages.map(item => item.text)).toEqual(['Hello', 'Hi there', 'weather conditions']);
});
it('uses real little-endian PCM energy, including nonzero byte offsets', () => {
  expect(pcmLevel(new Uint8Array(16))).toBe(0);
  const bytes = new Uint8Array([0, 0, 0, 64, 0, 64]);
  expect(pcmLevel(bytes.subarray(2))).toBe(1);
});
