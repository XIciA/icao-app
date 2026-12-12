package com.icao.voiceaudio;

/** Releases native handles only after both JNI-using workers have returned. */
final class VoiceWorkerShutdown {
  private VoiceWorkerShutdown() {}

  static void finish(Thread input, Thread output, Runnable release) throws InterruptedException {
    if (input != null) input.join();
    if (output != null) output.join();
    release.run();
  }
}
