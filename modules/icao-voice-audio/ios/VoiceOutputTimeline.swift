import AVFoundation

/// Starts the existing player before asking for its clock. A stopped player has
/// no playerTime, so checking the clock first would prevent every later reply
/// after clearOutput from ever restarting. This function owns no audio state.
func prepareVoiceOutputTimeline(player: AVAudioPlayerNode, engine: AVAudioEngine) -> Int64? {
  guard engine.isRunning else { return nil }
  if !player.isPlaying { player.play() }
  guard let time = player.lastRenderTime,
        time.isSampleTimeValid || time.isHostTimeValid,
        let rendered = player.playerTime(forNodeTime: time), rendered.isSampleTimeValid else { return nil }
  return rendered.sampleTime
}
