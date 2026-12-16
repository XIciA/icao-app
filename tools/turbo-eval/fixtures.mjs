import { Buffer } from "node:buffer";
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { comparisonPrompt } from './contrast.mjs';
import { balancedRules, annotationRule } from './boundaries.mjs';
import { bankClip } from './bank.mjs';
import { rules, dimensions } from '../ai-review/rules.mjs';

export const model = 'doubao-seed-2-2-turbo-261215';
const kinds = {
  sentences900: 'missing,extra,replace,order',
  atc: 'grammarErrors,missingInformation,incorrectInformation,extraInformation',
  opi: 'offTopic,grammarErrors,imageMismatch',
};
kinds.story = kinds.atc;

function output(module) {
  if (module === 'overall' || module === 'practice') {
    return 'dimensions 是对象，必须有 ' + dimensions.join(',') +
      '。每项含 description、suggestion 两个中文字符串。' +
      (module === 'overall' ? '另附 overview 中文概述。' : '另附 answer 实际英文回答、polishedText 润色英文、improvementNote 中文。');
  }
  return 'answer 是实际回答，文字原样照录，音频按所听写，明确航空数字可合并成阿拉伯数字。' +
    'issues 为数组，每项 kind 限 ' + kinds[module] +
    '。每项用 reasonZh 简短说明如何改，能直接给学员看。' +
    '遗漏、说错、顺序或偏题时，sourceQuote 逐字摘录 question 对应片段。除遗漏外 answerQuote 逐字摘录 answer 对应片段。' +
    '引用数字时保留该组完整数字。语法问题另给 correction 最小修改。无问题 issues 为空数组。' +
    (module === 'opi' ? '另附 polishedText 英文润色。' : '');
}

export function requestFor({ module, input, audioText, bankAudio, blind, contrast }, { wav, image } = {}) {
  const { imageId, ...material } = input;
  if (Boolean(audioText || bankAudio) !== Boolean(wav) || (wav && input.answer !== undefined)
    || Boolean(imageId) !== Boolean(image) || (imageId && imageId !== 'blue-plane')) throw new Error('fixture_media_mismatch');
  const system = contrast === 'annotated' ? [comparisonPrompt(false, true), ...balancedRules, annotationRule].join('\n')
    : contrast === 'balanced' ? [comparisonPrompt(false, true), ...balancedRules].join('\n')
    : blind || contrast ? comparisonPrompt(blind, contrast === 'guided') : [...rules.common, ...rules.modules[module], '只返回一个 JSON 对象。status 为 complete，录音无法辨认时为 unclear 并留空 issues。', output(module)].join('\n');
  const text = JSON.stringify(material);
  if (Buffer.byteLength(system + text) > 8000 || wav?.length > 1_440_100 || image?.length > 100_000) throw new Error('fixture_too_large');
  const content = [{ type: 'text', text }];
  if (image) content.push({ type: 'image_url', image_url: { url: 'data:image/png;base64,' + image.toString('base64') } });
  if (wav) content.push({ type: 'input_audio', input_audio: { format: 'wav', data: wav.toString('base64') } });
  if (blind || contrast) content.reverse();
  return { model, max_tokens: 2048, thinking: { type: 'disabled' }, stream: false,
    response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content }] };
}

// Fixed synthetic media or verified reference clips only. No path arguments, contacts, recordings or questionnaires from an account.
export function fixtureRequest(test) {
  const media = {};
  if (test.input.imageId) {
    media.image = execFileSync('magick', ['-size', '256x256', 'xc:white', '-fill', '#1657c9',
      '-draw', 'polygon 128,12 138,31 140,92 234,151 234,168 141,136 138,201 173,223 173,234 128,225 83,234 83,223 118,201 115,136 22,168 22,151 116,92 118,31',
      '-strip', 'png:-']);
  }
  if (test.audioText || test.bankAudio) {
    const dir = mkdtempSync(join(tmpdir(), 'icao-fixture-'));
    try {
      const source = join(dir, test.bankAudio ? 'test.mp3' : 'test.aiff');
      if (test.bankAudio) writeFileSync(source, bankClip(test.bankAudio));
      else execFileSync('say', ['-v', test.voice ?? 'Samantha', '-r', '155', '-o', source, test.audioText]);
      const file = join(dir, 'test.wav');
      const args = ['-v', 'error', '-i', source];
      if (test.masked) {
        const end = join(dir, 'end.aiff');
        execFileSync('say', ['-v', test.voice, '-r', '155', '-o', end, 'one.']);
        args.push('-f', 'lavfi', '-i', 'anoisesrc=d=0.40:a=0.32:c=white:s=42:r=16000', '-i', end, '-filter_complex',
          '[0:a]aresample=16000[a];[2:a]aresample=16000[b];[a][1:a][b]concat=n=3:v=0:a=1');
      }
      execFileSync('ffmpeg', [...args, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', file]);
      media.wav = readFileSync(file);
      if (media.wav.length < 4000 || !media.wav.subarray(100).some((_, i, data) =>
        i % 2 === 0 && i + 1 < data.length && Math.abs(data.readInt16LE(i)) > 600)) throw new Error('invalid_audio');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return requestFor(test, media);
}
