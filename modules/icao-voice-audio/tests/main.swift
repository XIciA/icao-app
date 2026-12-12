import Foundation
func pcm(_ frames: Int) -> Data { Data((0..<(frames * 2)).map { UInt8($0 % 256) }) }
let queue = VoiceOutputQueue()
try queue.append(pcm(8))
try queue.recover(playedFrame: nil) // Startup: queued before a running engine.
assert(queue.pendingFrames == 8 && queue.packets[0].startFrame == nil)
queue.scheduled(queue.packets[0].id)
let firstEpoch = queue.epoch
try queue.append(pcm(4)); queue.scheduled(queue.packets[1].id)
try queue.recover(playedFrame: 3)
assert(queue.epoch != firstEpoch && queue.pendingFrames == 9)
assert(queue.packets[0].data == Data(pcm(8).dropFirst(6)))
queue.packets.forEach { queue.scheduled($0.id) }
queue.consume(through: 5)
assert(queue.pendingFrames == 4)
try queue.recover(playedFrame: 7)
assert(queue.pendingFrames == 2)
queue.clear()
assert(queue.pendingFrames == 0)
try queue.append(pcm(1)); queue.scheduled(queue.packets[0].id)
do { try queue.recover(playedFrame: nil); assertionFailure("Uncertain output must not replay") } catch {}
queue.clear()
// Completion is authoritative even when the render-clock quantum lags the tail.
try queue.append(pcm(7)); queue.scheduled(queue.packets[0].id)
let completedId = queue.packets[0].id
let completionEpoch = queue.epoch
assert(queue.completed(completedId, epoch: completionEpoch) == 7)
assert(queue.pendingFrames == 0)
assert(queue.completed(completedId, epoch: completionEpoch) == 0)
try queue.recover(playedFrame: nil) // Drained output does not need a clock.
try queue.append(pcm(3)); queue.scheduled(queue.packets[0].id)
let cancelledId = queue.packets[0].id
let cancelledEpoch = queue.epoch
queue.clear()
try queue.append(pcm(4))
assert(queue.completed(cancelledId, epoch: cancelledEpoch) == 0)
assert(queue.pendingFrames == 4)
queue.clear()
do { try queue.append(pcm(24000 * 30 + 1)); assertionFailure("Must bound output") } catch {}
assert(queue.pendingFrames == 0)
print("Voice output queue: startup, partial recovery, ordered drain, cancellation and backpressure passed")
