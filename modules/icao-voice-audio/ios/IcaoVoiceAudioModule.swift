import ExpoModulesCore
import AVFoundation

public class IcaoVoiceAudioModule: Module {
  private var captureGeneration = 0
  private let captureLock = NSLock()
  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var muted = false
  private var outputGeneration = 0
  private var pendingOutputFrames: AVAudioFrameCount = 0

  public func definition() -> ModuleDefinition {
    Name("IcaoVoiceAudio")
    Events("onPcm", "onError")
    AsyncFunction("requestPermission") { (promise: Promise) in
      AVAudioSession.sharedInstance().requestRecordPermission { granted in promise.resolve(granted) }
    }
    AsyncFunction("start") { () in try self.startAudio() }.runOnQueue(.main)
    AsyncFunction("stop") { () in self.stopAudio() }.runOnQueue(.main)
    Function("setMuted") { (muted: Bool) in self.captureLock.lock(); self.muted = muted; self.captureLock.unlock() }
    AsyncFunction("play") { (base64: String) in try self.play(base64) }.runOnQueue(.main)
    AsyncFunction("clearOutput") { () in self.outputGeneration += 1; self.player?.stop(); self.pendingOutputFrames = 0; self.player?.play() }.runOnQueue(.main)
    OnDestroy { self.stopAudio() }
  }

  private func startAudio() throws {
    stopAudio()
    captureLock.lock(); muted = false; let generation = captureGeneration; captureLock.unlock()
    let engine = AVAudioEngine()
    let input = engine.inputNode
    try input.setVoiceProcessingEnabled(true)
    input.isVoiceProcessingInputMuted = false
    let inputFormat = input.outputFormat(forBus: 0)
    guard inputFormat.sampleRate > 0, inputFormat.channelCount > 0,
          let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
          let converter = AVAudioConverter(from: inputFormat, to: target),
          let outputFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)
    else { throw NSError(domain: "IcaoVoiceAudio", code: 1, userInfo: [NSLocalizedDescriptionKey: "Audio route unavailable"]) }
    converter.primeMethod = .none
    let player = AVAudioPlayerNode()
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: outputFormat)
    input.installTap(onBus: 0, bufferSize: 960, format: inputFormat) { [weak self] buffer, _ in
      guard let self else { return }
      self.captureLock.lock(); let current = self.captureGeneration == generation && !self.muted; self.captureLock.unlock()
      guard current else { return }
      let capacity = AVAudioFrameCount(ceil(Double(buffer.frameLength) * 16000 / inputFormat.sampleRate)) + 16
      guard let converted = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
      var fed = false
      var error: NSError?
      let status = converter.convert(to: converted, error: &error) { _, status in
        if fed { status.pointee = .noDataNow; return nil }
        fed = true; status.pointee = .haveData; return buffer
      }
      guard error == nil, status != .error else {
        DispatchQueue.main.async { [weak self] in
          guard let self, self.captureGeneration == generation else { return }
          self.sendEvent("onError", ["code": "voice_pcm_conversion_failed"])
        }
        return
      }
      guard let samples = converted.int16ChannelData, converted.frameLength > 0 else { return }
      let data = Data(bytes: samples[0], count: Int(converted.frameLength) * 2)
      // Expo events are emitted on the main queue, not the real-time audio callback.
      DispatchQueue.main.async { [weak self] in
        guard let self, self.captureGeneration == generation else { return }
        self.sendEvent("onPcm", ["audio": data.base64EncodedString()])
      }
    }
    engine.prepare()
    do { try engine.start(); player.play(); self.engine = engine; self.player = player }
    catch { input.removeTap(onBus: 0); engine.stop(); throw error }
  }

  private func play(_ base64: String) throws {
    guard let data = Data(base64Encoded: base64), !data.isEmpty, data.count % 2 == 0, data.count < 2_000_000,
          let player, let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false),
          let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(data.count / 2)) else { return }
    // Bound buffered output; a stalled route must never accumulate a whole session.
    if pendingOutputFrames > 24000 * 15 { outputGeneration += 1; player.stop(); pendingOutputFrames = 0; player.play() }
    buffer.frameLength = buffer.frameCapacity
    guard let floats = buffer.floatChannelData?[0] else { return }
    data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
      for index in 0..<Int(buffer.frameLength) {
        let lo = UInt16(bytes[index * 2]), hi = UInt16(bytes[index * 2 + 1]) << 8
        floats[index] = Float(Int16(bitPattern: lo | hi)) / 32768.0
      }
    }
    let outputEpoch = outputGeneration
    pendingOutputFrames += buffer.frameLength
    player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      DispatchQueue.main.async { [weak self] in
        guard let self, self.outputGeneration == outputEpoch else { return }
        self.pendingOutputFrames = self.pendingOutputFrames > buffer.frameLength ? self.pendingOutputFrames - buffer.frameLength : 0
      }
    }
    if !player.isPlaying { player.play() }
  }

  private func stopAudio() {
    captureLock.lock(); captureGeneration += 1; captureLock.unlock()
    outputGeneration += 1
    if let engine { engine.inputNode.removeTap(onBus: 0); engine.stop() }
    player?.stop(); engine = nil; player = nil; pendingOutputFrames = 0
  }
}
