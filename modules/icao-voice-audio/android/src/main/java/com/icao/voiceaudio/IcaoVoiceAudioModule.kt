package com.icao.voiceaudio

import android.Manifest
import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Handler
import android.os.Looper
import android.util.Base64
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.locks.LockSupport

/** Native implementation of the JS orchestrator's voice lease; no independent owner. */
class IcaoVoiceAudioModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  // Lifecycle operations serialize off the UI thread. stop resolves only after
  // workers have exited, so JS cannot hand the microphone to a new owner early.
  private val lifecycle = Executors.newSingleThreadExecutor { task -> Thread(task, "icao-voice-lifecycle") }
  private val lifecycleLock = Any()
  private var destroyed = false // Guarded by lifecycleLock.
  @Volatile private var voiceRuntime: Runtime? = null
  @Volatile private var sessionGeneration = 0

  override fun definition() = ModuleDefinition {
    Name("IcaoVoiceAudio")
    Events("onPcm", "onError")
    AsyncFunction("requestPermission") { promise: Promise ->
      val permissions = appContext.permissions
      if (permissions == null) promise.reject("voice_permission_unavailable", "voice_microphone_permission_unavailable", null)
      else if (permissions.hasGrantedPermissions(Manifest.permission.RECORD_AUDIO)) promise.resolve(true)
      else permissions.askForPermissions({ results ->
        promise.resolve(results[Manifest.permission.RECORD_AUDIO]?.status == PermissionsStatus.GRANTED)
      }, Manifest.permission.RECORD_AUDIO)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("start") { promise: Promise -> dispatch(promise) { startAudio() } }
    AsyncFunction("stop") { promise: Promise -> dispatch(promise) { stopAudio() } }
    AsyncFunction("play") { audio: String, promise: Promise -> dispatch(promise) {
      val current = checkNotNull(voiceRuntime) { "voice_audio_not_started" }
      current.enqueue(Base64.decode(audio, Base64.DEFAULT))
    } }
    AsyncFunction("clearOutput") { promise: Promise -> dispatch(promise) { voiceRuntime?.clearOutput(); Unit } }
    Function("setMuted") { muted: Boolean ->
      val current = voiceRuntime
      submit { if (voiceRuntime === current) current?.muted = muted }
    }
    AsyncFunction("diagnostics") { promise: Promise -> dispatch(promise) {
      mapOf("running" to (voiceRuntime != null), "pendingBytes" to (voiceRuntime?.pendingBytes?.get() ?: 0))
    } }
    OnDestroy {
      synchronized(lifecycleLock) {
        if (!destroyed) {
          destroyed = true
          lifecycle.execute { stopAudio() }
          lifecycle.shutdown()
        }
      }
    }
  }

  private fun submit(onRejected: () -> Unit = {}, operation: () -> Unit) {
    try {
      synchronized(lifecycleLock) {
        if (destroyed) throw RejectedExecutionException("voice_capture_cancelled")
        lifecycle.execute(operation)
      }
    } catch (_: RejectedExecutionException) { onRejected() }
  }

  private fun dispatch(promise: Promise, operation: () -> Any?) {
    submit(onRejected = { promise.reject("voice_capture_cancelled", "voice_capture_cancelled", null) }) {
      try { val result = operation(); promise.resolve(if (result is Unit) null else result) }
      catch (error: Exception) {
        val code = error.message?.takeIf { it.startsWith("voice_") } ?: "voice_native_capture_failed"
        promise.reject(code, code, error)
      }
    }
  }

  private fun startAudio() {
    sessionGeneration += 1
    stopAudio()
    check(appContext.permissions?.hasGrantedPermissions(Manifest.permission.RECORD_AUDIO) == true) { "voice_microphone_denied" }
    val current = Runtime()
    voiceRuntime = current
    try { current.start() } catch (error: Throwable) { stopAudio(); throw error }
  }
  private fun stopAudio() { val previous = voiceRuntime; voiceRuntime = null; previous?.stop() }
  private fun fail(current: Runtime, code: String) {
    submit {
      if (voiceRuntime === current) {
        val failedGeneration = sessionGeneration
        stopAudio()
        main.post { if (voiceRuntime == null && sessionGeneration == failedGeneration) sendEvent("onError", mapOf("code" to code)) }
      }
    }
  }

  private inner class Runtime {
    @Volatile var running = true
    @Volatile var muted = false
    private var capture: AudioRecord? = null
    private var output: AudioTrack? = null
    private var echo: AcousticEchoCanceler? = null
    private var inputThread: Thread? = null
    private var outputThread: Thread? = null
    private val outputLock = Any()
    private val queue = LinkedBlockingQueue<Packet>()
    val pendingBytes = AtomicInteger(0)
    @Volatile private var epoch = 0
    private val manager = appContext.reactContext!!.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private var focusRequest: AudioFocusRequest? = null
    private var focusHeld = false
    private var oldMode: Int? = null
    private var oldSpeaker = false
    private var communicationDeviceSelected = false
    private var bluetoothStarted = false
    private var deviceCallbackRegistered = false
    private val deviceCallback = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = refreshRoute()
      override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = refreshRoute()
    }
    private fun refreshRoute() {
      submit {
        if (voiceRuntime === this && running) {
          try { selectCommunicationRoute() }
          catch (_: Exception) { fail(this, "voice_audio_route_unavailable") }
        }
      }
    }
    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
      if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
        change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) fail(this, "voice_capture_interrupted")
    }

    @Suppress("DEPRECATION")
    private fun acquireAudioSession() {
      val focus = if (Build.VERSION.SDK_INT >= 26) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(attributes).setWillPauseWhenDucked(true)
          .setOnAudioFocusChangeListener(focusListener, main).build()
        focusRequest = request
        manager.requestAudioFocus(request)
      } else manager.requestAudioFocus(focusListener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      check(focus == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { "voice_capture_interrupted" }
      focusHeld = true
      oldMode = manager.mode
      oldSpeaker = manager.isSpeakerphoneOn
      manager.mode = AudioManager.MODE_IN_COMMUNICATION
      selectCommunicationRoute()
      manager.registerAudioDeviceCallback(deviceCallback, main)
      deviceCallbackRegistered = true
    }

    @Suppress("DEPRECATION")
    private fun selectCommunicationRoute() {
      if (Build.VERSION.SDK_INT >= 31) {
        val devices = manager.availableCommunicationDevices
        val headset = devices.firstOrNull { it.type in setOf(AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
          AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET) }
        val route = headset ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
        if (route != null) {
          check(manager.setCommunicationDevice(route)) { "voice_audio_route_unavailable" }
          communicationDeviceSelected = true
        }
      } else {
        val devices = manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        val bluetooth = devices.any { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO }
        val wired = devices.any { it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET || it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || it.type == AudioDeviceInfo.TYPE_USB_HEADSET }
        manager.isSpeakerphoneOn = !bluetooth && !wired
        if (bluetooth && !bluetoothStarted) { manager.startBluetoothSco(); bluetoothStarted = true }
        else if (!bluetooth && bluetoothStarted) { manager.stopBluetoothSco(); bluetoothStarted = false }
      }
    }

    @Suppress("DEPRECATION")
    private fun releaseAudioSession() {
      if (deviceCallbackRegistered) runCatching { manager.unregisterAudioDeviceCallback(deviceCallback) }
      if (Build.VERSION.SDK_INT >= 31 && communicationDeviceSelected) runCatching { manager.clearCommunicationDevice() }
      if (bluetoothStarted) runCatching { manager.stopBluetoothSco() }
      oldMode?.let { previous ->
        runCatching { manager.isSpeakerphoneOn = oldSpeaker }
        runCatching { manager.mode = previous }
      }
      if (focusHeld) {
        if (Build.VERSION.SDK_INT >= 26) focusRequest?.let { manager.abandonAudioFocusRequest(it) }
        else manager.abandonAudioFocus(focusListener)
      }
      focusHeld = false
    }

    fun start() {
      acquireAudioSession()
      val inputSize = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      val outputSize = AudioTrack.getMinBufferSize(24000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
      check(inputSize > 0 && outputSize > 0) { "voice_audio_route_unavailable" }
      val recorder = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, 16000, AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT, maxOf(inputSize * 2, 6400))
      capture = recorder
      check(recorder.state == AudioRecord.STATE_INITIALIZED) { "voice_capture_init_failed" }
      if (AcousticEchoCanceler.isAvailable()) echo = AcousticEchoCanceler.create(recorder.audioSessionId)?.apply { enabled = true }
      val player = AudioTrack.Builder()
        .setAudioAttributes(attributes)
        .setAudioFormat(AudioFormat.Builder().setSampleRate(24000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
        .setTransferMode(AudioTrack.MODE_STREAM).setBufferSizeInBytes(maxOf(outputSize, 4800)).build()
      output = player
      check(player.state == AudioTrack.STATE_INITIALIZED) { "voice_output_init_failed" }
      recorder.startRecording()
      check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "voice_capture_start_failed" }
      player.play()
      inputThread = Thread({
        try {
          val buffer = ByteArray(640)
          while (running) {
            val count = recorder.read(buffer, 0, buffer.size, AudioRecord.READ_BLOCKING)
            if (!running) break
            check(count > 0) { "voice_capture_read_failed" }
            if (!muted) {
              val encoded = Base64.encodeToString(buffer, 0, count, Base64.NO_WRAP)
              main.post { if (voiceRuntime === this && running) sendEvent("onPcm", mapOf("audio" to encoded)) }
            }
          }
        } catch (_: Throwable) { if (running) fail(this, "voice_capture_failed") }
      }, "icao-voice-capture").also { it.start() }
      outputThread = Thread({
        try {
          while (running) {
            val packet = queue.take()
            var offset = 0
            var progressedAt = System.nanoTime()
            while (running && offset < packet.data.size) {
              val written = synchronized(outputLock) {
                if (!running || packet.epoch != epoch) -1
                else player.write(packet.data, offset, minOf(960, packet.data.size - offset), AudioTrack.WRITE_NON_BLOCKING)
              }
              if (written == -1 && (!running || packet.epoch != epoch)) break
              check(written >= 0) { "voice_output_write_failed" }
              if (written == 0) {
                check(System.nanoTime() - progressedAt < 5_000_000_000L) { "voice_output_stalled" }
                // Wait only for a full hardware buffer. Startup never waits for a timer;
                // nonblocking writes let stop/cancel flush on the lifecycle queue.
                LockSupport.parkNanos(5_000_000L)
              } else { offset += written; progressedAt = System.nanoTime() }
            }
            pendingBytes.addAndGet(-packet.data.size)
          }
        } catch (_: InterruptedException) { /* stop wakes an empty queue. */ }
          catch (_: Throwable) { if (running) fail(this, "voice_output_failed") }
      }, "icao-voice-output").also { it.start() }
    }
    fun enqueue(data: ByteArray) {
      check(data.isNotEmpty() && data.size % 2 == 0) { "voice_invalid_pcm" }
      synchronized(outputLock) {
        check(running && pendingBytes.get() + data.size <= 24000 * 2 * 30) { "voice_output_backpressure" }
        pendingBytes.addAndGet(data.size)
        queue.add(Packet(epoch, data))
      }
    }
    fun clearOutput() = synchronized(outputLock) {
      epoch += 1
      var packet = queue.poll()
      while (packet != null) { pendingBytes.addAndGet(-packet.data.size); packet = queue.poll() }
      output?.pause(); output?.flush()
      if (running) output?.play()
    }
    fun stop() {
      running = false
      runCatching { capture?.stop() }
      synchronized(outputLock) { runCatching { output?.pause(); output?.flush() }; epoch += 1 }
      inputThread?.interrupt(); outputThread?.interrupt()
      // AudioRecord.stop unblocks its read. Never release native objects while
      // a read/write worker is still inside JNI, and never join on the UI thread.
      VoiceWorkerShutdown.finish(inputThread, outputThread) {
        runCatching { echo?.release() }
        runCatching { capture?.release() }
        runCatching { output?.release() }
        capture = null; output = null; echo = null; queue.clear(); pendingBytes.set(0)
        releaseAudioSession()
      }
    }
  }
  private data class Packet(val epoch: Int, val data: ByteArray)
}
