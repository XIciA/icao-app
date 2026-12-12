import ExpoModulesCore
import AVFoundation

/// One native realtime-voice runtime: an AVAudioEngine with Voice Processing I/O
/// for microphone capture (echo-cancelled) and teacher playback.
///
/// The process audio session (category, activation) is owned by the JS
/// AudioSessionOrchestrator; this module never configures or deactivates it.
///
/// Enabling Voice Processing I/O reconfigures the engine's I/O unit. On start the
/// engine can stop itself and post `AVAudioEngineConfigurationChange` (observed:
/// `start()` returns, `isRunning == false`, notification ~90 ms later). Apple's
/// contract is that the app must re-establish the graph and restart; without that
/// the input tap never fires. Capture is therefore (re)installed for the current
/// input format on every configuration change, bounded by a recovery budget.
public class IcaoVoiceAudioModule: Module {
  private static let maxRecoveriesWithoutInput = 3
  private static let captureFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
  private static let outputFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24000, channels: 1, interleaved: false)!

  // Guarded by captureLock: read from the realtime tap thread.
  private let captureLock = NSLock()
  private var captureGeneration = 0
  private var muted = false
  private var inputSinceRecovery = false
  private var tapCallbacks = 0, convertedFrames = 0, zeroOutputConversions = 0

  // Main queue only.
  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var observers: [NSObjectProtocol] = []
  private var recoveriesWithoutInput = 0
  private let outputQueue = VoiceOutputQueue()
  private var acceptedOutputFrames = 0, completedOutputFrames = 0, queuedDuringRecovery = 0
  // Stage diagnostics: counters and audio-route facts only, never audio content.
  private var emittedPackets = 0, configurationChanges = 0, recoveries = 0, interruptions = 0, droppedOutput = 0
  private var lastFailure = ""
  private var startSnapshot: [String: Any] = [:]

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
    AsyncFunction("diagnostics") { () -> [String: Any] in self.diagnostics() }.runOnQueue(.main)
    AsyncFunction("clearOutput") { () in self.clearOutput() }.runOnQueue(.main)
    OnDestroy { DispatchQueue.main.async { self.stopAudio() } }
  }

  private func startAudio() throws {
    stopAudio()
    captureLock.lock()
    muted = false; inputSinceRecovery = false; tapCallbacks = 0; convertedFrames = 0; zeroOutputConversions = 0
    let generation = captureGeneration
    captureLock.unlock()
    emittedPackets = 0; configurationChanges = 0; recoveries = 0; interruptions = 0; droppedOutput = 0
    recoveriesWithoutInput = 0; lastFailure = ""
    acceptedOutputFrames = 0; completedOutputFrames = 0; queuedDuringRecovery = 0
    let engine = AVAudioEngine()
    // Observe before enabling voice processing: that operation can itself change
    // the I/O configuration. Recovery is deferred, so graph construction finishes first.
    self.engine = engine
    observe(engine, generation: generation)
    do {
      try engine.inputNode.setVoiceProcessingEnabled(true)
    } catch {
      stopAudio()
      throw error
    }
    engine.inputNode.isVoiceProcessingInputMuted = false
    let player = AVAudioPlayerNode()
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: Self.outputFormat)
    self.engine = engine
    self.player = player
    do {
      try run(engine, generation: generation)
    } catch {
      lastFailure = "start"
      NSLog("[IcaoVoiceAudio] start failed")
      stopAudio()
      throw error
    }
    startSnapshot = sessionFacts()
    startSnapshot["inputFormat"] = describe(engine.inputNode.outputFormat(forBus: 0))
    startSnapshot["voiceProcessing"] = engine.inputNode.isVoiceProcessingEnabled
    startSnapshot["engineRunning"] = engine.isRunning
    NSLog("[IcaoVoiceAudio] started %@", String(describing: startSnapshot))
  }

  /// Installs capture for the engine's current input format and starts the engine.
  private func run(_ engine: AVAudioEngine, generation: Int) throws {
    let input = engine.inputNode
    input.removeTap(onBus: 0)
    let inputFormat = input.outputFormat(forBus: 0)
    guard inputFormat.sampleRate > 0, inputFormat.channelCount > 0,
          let converter = AVAudioConverter(from: inputFormat, to: Self.captureFormat)
    else { throw NSError(domain: "IcaoVoiceAudio", code: 1, userInfo: [NSLocalizedDescriptionKey: "voice_audio_route_unavailable"]) }
    converter.primeMethod = .none
    input.installTap(onBus: 0, bufferSize: 960, format: inputFormat) { [weak self] buffer, _ in
      self?.capture(buffer, inputFormat: inputFormat, converter: converter, generation: generation)
    }
    engine.prepare()
    try engine.start()
    // A stopped engine raises an Objective-C exception on player.play().
    if engine.isRunning { try flushOutput() }
  }

  private func capture(_ buffer: AVAudioPCMBuffer, inputFormat: AVAudioFormat, converter: AVAudioConverter, generation: Int) {
    captureLock.lock()
    let current = captureGeneration == generation
    if current { tapCallbacks += 1; inputSinceRecovery = true }
    let silenced = muted
    captureLock.unlock()
    guard current else { return }
    DispatchQueue.main.async { [weak self] in
      guard let self, self.isCurrent(generation) else { return }
      do { try self.flushOutput() }
      catch { self.fail("voice_output_failed", generation: generation) }
    }
    guard !silenced else { return }
    let capacity = AVAudioFrameCount(ceil(Double(buffer.frameLength) * 16000 / inputFormat.sampleRate)) + 16
    guard let converted = AVAudioPCMBuffer(pcmFormat: Self.captureFormat, frameCapacity: capacity) else { return }
    var fed = false
    var error: NSError?
    let status = converter.convert(to: converted, error: &error) { _, status in
      if fed { status.pointee = .noDataNow; return nil }
      fed = true; status.pointee = .haveData; return buffer
    }
    guard error == nil, status != .error else {
      DispatchQueue.main.async { [weak self] in self?.fail("voice_pcm_conversion_failed", generation: generation) }
      return
    }
    guard let samples = converted.int16ChannelData, converted.frameLength > 0 else {
      captureLock.lock(); zeroOutputConversions += 1; captureLock.unlock()
      return
    }
    captureLock.lock(); convertedFrames += Int(converted.frameLength); captureLock.unlock()
    let data = Data(bytes: samples[0], count: Int(converted.frameLength) * 2)
    // Expo events are emitted on the main queue, not the realtime audio callback.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.isCurrent(generation) else { return }
      self.emittedPackets += 1
      self.sendEvent("onPcm", ["audio": data.base64EncodedString()])
    }
  }

  /// Notifications are received on the posting thread (queue: nil) and the work is
  /// deferred to the main queue. Restarting or releasing the engine inside a
  /// synchronous delivery to the notification's own thread can deadlock; the
  /// handler only captures weak references and never retains the engine.
  private func observe(_ engine: AVAudioEngine, generation: Int) {
    removeObservers()
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self, weak engine] _ in
        DispatchQueue.main.async { [weak self, weak engine] in
          guard let self, let engine else { return }
          self.handleConfigurationChange(engine, generation: generation)
        }
      },
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: AVAudioSession.sharedInstance(), queue: nil) { [weak self] note in
        let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        DispatchQueue.main.async { [weak self] in
          guard let self, self.isCurrent(generation) else { return }
          self.interruptions += 1
          NSLog("[IcaoVoiceAudio] interruption type=%ld", Int(raw ?? 99))
          // The system has stopped the I/O unit; the call must end visibly, not go silent.
          if raw.flatMap(AVAudioSession.InterruptionType.init(rawValue:)) == .began { self.fail("voice_capture_interrupted", generation: generation) }
        }
      },
      center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: AVAudioSession.sharedInstance(), queue: nil) { [weak self] _ in
        DispatchQueue.main.async { [weak self] in self?.fail("voice_media_services_reset", generation: generation) }
      },
    ]
  }

  private func handleConfigurationChange(_ engine: AVAudioEngine, generation: Int) {
    guard self.engine === engine, isCurrent(generation) else { return }
    configurationChanges += 1
    NSLog("[IcaoVoiceAudio] engine configuration change running=%d input=%@", engine.isRunning ? 1 : 0, describe(engine.inputNode.outputFormat(forBus: 0)))
    if engine.isRunning { return }
    captureLock.lock(); let hadInput = inputSinceRecovery; inputSinceRecovery = false; captureLock.unlock()
    recoveriesWithoutInput = hadInput ? 1 : recoveriesWithoutInput + 1
    guard recoveriesWithoutInput <= Self.maxRecoveriesWithoutInput else {
      fail("voice_engine_configuration_unstable", generation: generation)
      return
    }
    do {
      // Nodes keep their old connection formats; let the mixer follow the new hardware output.
      let rendered = renderedOutputFrame()
      try outputQueue.recover(playedFrame: rendered)
      player?.stop()
      if let player { engine.connect(player, to: engine.mainMixerNode, format: Self.outputFormat) }
      engine.connect(engine.mainMixerNode, to: engine.outputNode, format: nil)
      try run(engine, generation: generation)
      recoveries += 1
      NSLog("[IcaoVoiceAudio] engine restarted after configuration change running=%d", engine.isRunning ? 1 : 0)
    } catch {
      fail("voice_engine_restart_failed", generation: generation)
    }
  }

  /// Reports a capture failure once and releases the engine; JS ends the call.
  private func fail(_ code: String, generation: Int) {
    guard isCurrent(generation), engine != nil else { return }
    lastFailure = code
    NSLog("[IcaoVoiceAudio] capture failed %@", code)
    _ = diagnostics()
    stopAudio()
    sendEvent("onError", ["code": code])
  }

  private func isCurrent(_ generation: Int) -> Bool {
    captureLock.lock(); defer { captureLock.unlock() }
    return captureGeneration == generation
  }

  private func removeObservers() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers = []
  }

  private func describe(_ format: AVAudioFormat) -> String {
    "\(format.sampleRate)/\(format.channelCount)/\(format.commonFormat.rawValue)/\(format.isInterleaved)"
  }

  private func sessionFacts() -> [String: Any] {
    let session = AVAudioSession.sharedInstance()
    return [
      "category": session.category.rawValue, "mode": session.mode.rawValue, "options": session.categoryOptions.rawValue,
      "inputAvailable": session.isInputAvailable, "sampleRate": session.sampleRate,
      "inputChannels": session.inputNumberOfChannels, "outputChannels": session.outputNumberOfChannels,
      "inputs": session.currentRoute.inputs.map { $0.portType.rawValue },
      "outputs": session.currentRoute.outputs.map { $0.portType.rawValue },
      "recordPermission": session.recordPermission.rawValue,
    ]
  }

  private func diagnostics() -> [String: Any] {
    captureLock.lock(); let taps = tapCallbacks, frames = convertedFrames, empty = zeroOutputConversions; captureLock.unlock()
    var result = sessionFacts()
    result["start"] = startSnapshot
    result["engineRunning"] = engine?.isRunning ?? false
    result["tapCallbacks"] = taps; result["convertedFrames"] = frames; result["zeroOutputConversions"] = empty
    result["emittedPackets"] = emittedPackets; result["configurationChanges"] = configurationChanges
    result["recoveries"] = recoveries; result["interruptions"] = interruptions; result["droppedOutput"] = droppedOutput
    result["outputAcceptedFrames"] = acceptedOutputFrames; result["outputCompletedFrames"] = completedOutputFrames
    result["outputPendingFrames"] = outputQueue.pendingFrames; result["queuedDuringRecovery"] = queuedDuringRecovery
    result["lastFailure"] = lastFailure
    NSLog("[IcaoVoiceAudio] diagnostics %@", String(describing: result))
    return result
  }

  private func renderedOutputFrame() -> Int64? {
    guard let player, let time = player.lastRenderTime,
          time.isSampleTimeValid || time.isHostTimeValid,
          let rendered = player.playerTime(forNodeTime: time), rendered.isSampleTimeValid else { return nil }
    return rendered.sampleTime
  }

  private func play(_ base64: String) throws {
    guard let data = Data(base64Encoded: base64), data.count < 2_000_000, engine != nil else {
      throw VoiceOutputQueue.Failure.invalidPCM
    }
    try outputQueue.append(data)
    acceptedOutputFrames += data.count / 2
    if engine?.isRunning != true { queuedDuringRecovery += 1 }
    if acceptedOutputFrames == data.count / 2 { NSLog("[IcaoVoiceAudio] first output accepted frames=%ld running=%d", data.count / 2, engine?.isRunning == true ? 1 : 0) }
    try flushOutput()
  }

  private func flushOutput() throws {
    guard let player, let engine,
          let renderedFrame = prepareVoiceOutputTimeline(player: player, engine: engine) else { return }
    for packet in outputQueue.packets where packet.startFrame == nil {
      guard let buffer = AVAudioPCMBuffer(pcmFormat: Self.outputFormat, frameCapacity: AVAudioFrameCount(packet.frames)),
            let floats = buffer.floatChannelData?[0] else { throw VoiceOutputQueue.Failure.invalidPCM }
      buffer.frameLength = buffer.frameCapacity
      packet.data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
        for index in 0..<Int(buffer.frameLength) {
          let lo = UInt16(bytes[index * 2]), hi = UInt16(bytes[index * 2 + 1]) << 8
          floats[index] = Float(Int16(bitPattern: lo | hi)) / 32768.0
        }
      }
      let epoch = outputQueue.epoch
      outputQueue.scheduled(packet.id, notBefore: renderedFrame)
      player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
        DispatchQueue.main.async { [weak self] in
          guard let self, self.outputQueue.epoch == epoch, self.engine?.isRunning == true else { return }
          // dataPlayedBack confirms this exact packet. lastRenderTime identifies
          // the start of a render quantum and can lag its audible end.
          self.completedOutputFrames += Int(self.outputQueue.completed(packet.id, epoch: epoch))
          if self.outputQueue.pendingFrames == 0 { NSLog("[IcaoVoiceAudio] output drained accepted=%ld completed=%ld", self.acceptedOutputFrames, self.completedOutputFrames) }
        }
      }
    }
  }

  private func clearOutput() {
    outputQueue.clear()
    player?.stop()
    // stop resets the player clock. Restart the empty timeline now; flushOutput
    // also prepares it before testing readiness, including muted capture callbacks.
    if let player, let engine { _ = prepareVoiceOutputTimeline(player: player, engine: engine) }
  }

  private func stopAudio() {
    captureLock.lock(); captureGeneration += 1; captureLock.unlock()
    removeObservers()
    outputQueue.clear()
    if let engine { engine.inputNode.removeTap(onBus: 0); engine.stop() }
    player?.stop(); engine = nil; player = nil
  }
}
