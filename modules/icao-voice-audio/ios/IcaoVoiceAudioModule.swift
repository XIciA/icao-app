import ExpoModulesCore
import AVFoundation

private final class VoiceReferenceDelegate: NSObject, AVAudioPlayerDelegate {
  var onFinish: ((AVAudioPlayer, Bool) -> Void)?
  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) { onFinish?(player, flag) }
}

public class IcaoVoiceAudioModule: Module {
  private let referenceDelegate = VoiceReferenceDelegate()
  private var referenceGeneration = 0
  private var referenceTask: Task<Void, Never>?
  private var captureGeneration = 0
  private let captureLock = NSLock()
  private var referencePlayer: AVAudioPlayer?
  private var referencePromise: Promise?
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
    AsyncFunction("playReference") { (uri: String, speed: Double, promise: Promise) in
      self.cancelReference()
      let generation = self.referenceGeneration
      self.referencePromise = promise
      self.referenceTask = Task {
        do {
          guard let url = URL(string: uri), ["https", "file"].contains(url.scheme ?? "") else { throw NSError(domain: "IcaoVoiceAudio", code: 2) }
          let data: Data
          if url.isFileURL { data = try Data(contentsOf: url) } else { data = try await URLSession.shared.data(from: url).0 }
          guard !Task.isCancelled else { return }
          await MainActor.run {
            guard self.referenceGeneration == generation, self.engine != nil else { return }
            do {
              let player = try AVAudioPlayer(data: data); self.referenceDelegate.onFinish = { [weak self] player, flag in self?.finishReference(player, successfully: flag) }; player.delegate = self.referenceDelegate; player.enableRate = true; player.rate = Float(max(0.5, min(1.5, speed)))
              self.referencePlayer = player
              if !player.play() { throw NSError(domain: "IcaoVoiceAudio", code: 3) }
            } catch { self.referencePromise?.reject("voice_reference_unavailable", "Audio playback unavailable"); self.referencePromise = nil }
          }
        } catch {
          await MainActor.run {
            if self.referenceGeneration == generation { self.referencePromise?.reject("voice_reference_unavailable", "Audio unavailable"); self.referencePromise = nil }
          }
        }
      }
    }.runOnQueue(.main)
    AsyncFunction("clearOutput") { () in self.cancelReference(); self.outputGeneration += 1; self.player?.stop(); self.pendingOutputFrames = 0; self.player?.play() }.runOnQueue(.main)
    OnDestroy { self.stopAudio() }
  }

  private func startAudio() throws {
    stopAudio()
    captureLock.lock(); muted = false; let generation = captureGeneration; captureLock.unlock()
    let engine = AVAudioEngine()
    let input = engine.inputNode
    try input.setVoiceProcessingEnabled(true)
    let inputFormat = input.outputFormat(forBus: 0)
    guard inputFormat.sampleRate > 0,
          let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true),
          let converter = AVAudioConverter(from: inputFormat, to: target),
          let outputFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)
    else { throw NSError(domain: "IcaoVoiceAudio", code: 1, userInfo: [NSLocalizedDescriptionKey: "Audio route unavailable"]) }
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
      converter.convert(to: converted, error: &error) { _, status in
        if fed { status.pointee = .noDataNow; return nil }
        fed = true; status.pointee = .haveData; return buffer
      }
      guard error == nil, let samples = converted.int16ChannelData, converted.frameLength > 0 else { return }
      let data = Data(bytes: samples[0], count: Int(converted.frameLength) * 2)
      self.sendEvent("onPcm", ["audio": data.base64EncodedString()])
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

  private func finishReference(_ player: AVAudioPlayer, successfully flag: Bool) {
    guard player === referencePlayer else { return }
    if flag { referencePromise?.resolve(nil) } else { referencePromise?.reject("voice_reference_unavailable", "Playback failed") }; referencePromise = nil
  }

  private func cancelReference() {
    referenceGeneration += 1; referenceTask?.cancel(); referenceTask = nil
    referencePlayer?.stop(); referencePromise?.reject("voice_playback_interrupted", "Playback interrupted"); referencePromise = nil; referencePlayer = nil
  }

  private func stopAudio() {
    captureLock.lock(); captureGeneration += 1; captureLock.unlock()
    cancelReference(); outputGeneration += 1
    if let engine { engine.inputNode.removeTap(onBus: 0); engine.stop() }
    player?.stop(); engine = nil; player = nil; pendingOutputFrames = 0
  }
}
