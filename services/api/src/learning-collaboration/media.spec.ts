import { expect,it } from 'vitest';
import { validateCollaborationAudio } from './media.service';
function wav(){const b=Buffer.alloc(364);b.write('RIFF');b.writeUInt32LE(356,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(320,40);return b;}
it('accepts real PCM layout and rejects spoofed headers or truncated payloads',()=>{
 expect(validateCollaborationAudio(wav(),'audio/wav')).toMatchObject({contentType:'audio/wav'});
 const spoof=Buffer.alloc(100);spoof.write('RIFF');spoof.write('WAVE',8);expect(()=>validateCollaborationAudio(spoof,'audio/wav')).toThrow();expect(()=>validateCollaborationAudio(wav().subarray(0,100),'audio/wav')).toThrow();
 expect(()=>validateCollaborationAudio(Buffer.from('not audio'),'audio/wav')).toThrow();
});
