// Resample in the audio rendering thread; UI work cannot block microphone capture.
class Capture extends AudioWorkletProcessor {
  constructor(){ super(); this.samples=[]; this.position=0; this.packet=[]; }
  process(inputs){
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
} registerProcessor('icao-voice-capture', Capture);
