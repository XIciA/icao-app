import AVFoundation

// Compile with ios/VoiceOutputTimeline.swift. Exercises the production timeline
// preparation against a real offline AVAudioEngine, without permissions or sleeps.
@main
struct VoiceOutputEngineTests {
  static func main() throws {
    let engine = AVAudioEngine()
    let player = AVAudioPlayerNode()
    let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: format)
    try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 256)
    try engine.start()
    let rendered = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 256)!

    func renderReply(_ value: Float) throws {
      // This exact production helper must restart a stopped player before waiting
      // for its clock. Reversing that order fails here, just as after clearOutput.
      _ = prepareVoiceOutputTimeline(player: player, engine: engine)
      assert(player.isPlaying, "Timeline must start without a pre-existing render clock")
      let readyStatus = try engine.renderOffline(256, to: rendered)
      assert(readyStatus == .success)
      assert(prepareVoiceOutputTimeline(player: player, engine: engine) != nil)
      let speech = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 256)!
      speech.frameLength = 256
      for index in 0..<256 { speech.floatChannelData![0][index] = value }
      player.scheduleBuffer(speech)
      var audibleFrames = 0
      // Render through the mixer's pipeline latency; no wall-clock delay.
      for _ in 0..<16 {
        let status = try engine.renderOffline(256, to: rendered)
        assert(status == .success)
        for index in 0..<256 where rendered.floatChannelData![0][index] != 0 {
          assert(abs(rendered.floatChannelData![0][index] - value) < 0.0001, "Cancelled audio must not leak into the next reply")
          audibleFrames += 1
        }
      }
      assert(audibleFrames == 256, "Reply must render completely and exactly once: \(audibleFrames)")
    }

    try renderReply(0.25)
    // Simulate clearOutput with an old reply still scheduled: the next reply
    // must not inherit it, and must start without a microphone/user utterance.
    let cancelled = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 512)!
    cancelled.frameLength = 512
    for index in 0..<512 { cancelled.floatChannelData![0][index] = 0.5 }
    player.scheduleBuffer(cancelled)
    player.stop()
    assert(!player.isPlaying)
    try renderReply(0.75)
    player.stop()
    try renderReply(0.125)
    engine.stop()
    assert(prepareVoiceOutputTimeline(player: player, engine: engine) == nil)
    assert(!engine.isRunning, "Preparing output must not restart a stopped engine")
    print("Voice engine: three complete replies, clear/restart, cancelled-output isolation and stopped-engine guard passed")
  }
}
