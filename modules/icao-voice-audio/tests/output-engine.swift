import AVFoundation

// Actual AVAudioEngine manual rendering verifies the empty-player startup gate
// without microphone permissions, speakers or a timing-based sleep.
let engine = AVAudioEngine()
let player = AVAudioPlayerNode()
let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!
engine.attach(player)
engine.connect(player, to: engine.mainMixerNode, format: format)
try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 256)
try engine.start()
player.play()
let rendered = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 256)!
let emptyStatus = try engine.renderOffline(256, to: rendered)
assert(emptyStatus == .success)
let nodeTime = player.lastRenderTime!
assert(player.playerTime(forNodeTime: nodeTime) != nil, "An empty playing node must establish its render clock")
let speech = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 256)!
speech.frameLength = 256
for index in 0..<256 { speech.floatChannelData![0][index] = 0.25 }
player.scheduleBuffer(speech)
var audibleFrames = 0
// Render enough quanta for the mixer's pipeline latency; no wall-clock delay.
for _ in 0..<16 {
  let speechStatus = try engine.renderOffline(256, to: rendered)
  assert(speechStatus == .success)
  audibleFrames += (0..<256).filter { rendered.floatChannelData![0][$0] != 0 }.count
}
assert(audibleFrames == 256, "First packet must render completely and exactly once: \(audibleFrames)")
engine.stop()
print("Voice engine: empty-player render clock and first packet verified offline")
