package com.icao.voiceaudio;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/** Runs with javac/java; no Android device, timing sleeps or test-only native mocks. */
public final class VoiceWorkerShutdownTest {
  public static void main(String[] args) throws Exception {
    CountDownLatch entered = new CountDownLatch(2);
    CountDownLatch inputExit = new CountDownLatch(1);
    CountDownLatch outputExit = new CountDownLatch(1);
    AtomicBoolean released = new AtomicBoolean(false);
    AtomicReference<Throwable> failure = new AtomicReference<>();
    Thread input = worker(entered, inputExit);
    Thread output = worker(entered, outputExit);
    input.start(); output.start();
    if (!entered.await(5, TimeUnit.SECONDS)) throw new AssertionError("Workers did not start");
    Thread shutdown = new Thread(() -> {
      try {
        VoiceWorkerShutdown.finish(input, output, () -> {
          if (input.isAlive() || output.isAlive()) throw new AssertionError("JNI worker released while active");
          released.set(true);
        });
      } catch (Throwable error) { failure.set(error); }
    });
    shutdown.start();
    inputExit.countDown(); input.join();
    if (released.get()) throw new AssertionError("Output is still using the handle");
    outputExit.countDown(); shutdown.join(5000);
    if (shutdown.isAlive() || !released.get() || failure.get() != null) throw new AssertionError("Shutdown failed", failure.get());
    System.out.println("Voice workers: release waits for both workers without blocking UI thread");
  }
  private static Thread worker(CountDownLatch entered, CountDownLatch exit) {
    return new Thread(() -> {
      entered.countDown();
      try { exit.await(); } catch (InterruptedException error) { throw new AssertionError(error); }
    });
  }
}
