import { decodePcm, encodePcm } from './pcm';
import type { VoiceAudio } from './types';

// Resample in the audio rendering thread; UI work cannot block microphone capture.
const processor = `class Capture extends AudioWorkletProcessor {
  constructor(){ super(); this.samples=[]; this.position=0; this.packet=[]; }
  process(inputs, outputs){
    const source=inputs[0]?.[0]; if(!source) return true;
    for(let i=0;i<source.length;i++) this.samples.push(source[i]);
    const step=sampleRate/16000;
    while(this.position+1<this.samples.length){
      const i=Math.floor(this.position), f=this.position-i;
      const sample=this.samples[i]*(1-f)+this.samples[i+1]*f;
      this.packet.push(Math.round(Math.max(-1,Math.min(1,sample))*32767)); this.position+=step;
      if(this.packet.length===320){ const bytes=new Int16Array(this.packet); this.port.postMessage(bytes.buffer,[bytes.buffer]); this.packet=[]; }
    }
    const consumed=Math.floor(this.position); this.samples.splice(0,consumed); this.position-=consumed;
    return true;
  }
} registerProcessor('icao-voice-capture', Capture);`;

export function createVoiceAudio(): VoiceAudio {
  let context: AudioContext | undefined, stream: MediaStream | undefined, capture: AudioWorkletNode | undefined;
  let captureGeneration = 0;
  let muted = false, cursor = 0; const sources = new Set<AudioBufferSourceNode>();
  const stop = async () => { ++captureGeneration; capture?.disconnect(); capture = undefined; stream?.getTracks().forEach(track => track.stop()); stream = undefined; for (const source of sources) { try { source.stop(); } catch {} } sources.clear(); await context?.close(); context = undefined; };
  return {
    async prepare() { context ??= new AudioContext({ sampleRate: 48000 }); await context.resume(); },
    async start(onPcm) {
      const generation = ++captureGeneration;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('voice_microphone_unavailable');
      try {
        context ??= new AudioContext({ sampleRate: 48000 }); await context.resume();
        const acquired = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (generation !== captureGeneration || !context) { acquired.getTracks().forEach(track => track.stop()); return; }
        stream = acquired;
        const moduleUrl = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' }));
        try { await context.audioWorklet.addModule(moduleUrl); } finally { URL.revokeObjectURL(moduleUrl); }
        if (generation !== captureGeneration || !context) return;
        capture = new AudioWorkletNode(context, 'icao-voice-capture');
        capture.port.onmessage = event => { if (!muted) onPcm(encodePcm(new Uint8Array(event.data))); };
        context.createMediaStreamSource(stream).connect(capture); capture.connect(context.destination);
      } catch (error) { await stop(); throw error; }
    }, stop,
    setMuted(value) { muted = value; },
    async clearOutput() { for (const source of sources) { try { source.stop(); } catch {} } sources.clear(); cursor = context?.currentTime ?? 0; },
    async play(audio) {
      if (!context) return;
      const bytes = decodePcm(audio); if (bytes.length % 2) return;
      const buffer = context.createBuffer(1, bytes.length / 2, 24000); const output = buffer.getChannelData(0); const view = new DataView(bytes.buffer);
      for (let index = 0; index < output.length; index++) output[index] = view.getInt16(index * 2, true) / 32768;
      if (cursor - context.currentTime > 15) throw new Error('voice_output_backpressure');
      const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination); sources.add(source); source.onended = () => sources.delete(source);
      cursor = Math.max(cursor, context.currentTime); source.start(cursor); cursor += buffer.duration;
    },
  };
}
