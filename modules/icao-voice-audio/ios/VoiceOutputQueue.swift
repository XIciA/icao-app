import Foundation

/// The engine's PCM queue. Retains only unplayed samples across graph rebuilds.
/// All access is on the module's main queue; epochs invalidate stopped callbacks.
final class VoiceOutputQueue {
  struct Packet {
    let id: Int
    var data: Data
    var startFrame: Int64?
    var frames: Int64 { Int64(data.count / 2) }
  }
  private(set) var packets: [Packet] = []
  private(set) var epoch = 0
  private var nextId = 0
  private var scheduledFrames: Int64 = 0
  var pendingFrames: Int64 { packets.reduce(0) { $0 + $1.frames } }
  func append(_ data: Data) throws {
    guard data.count > 0, data.count % 2 == 0 else { throw Failure.invalidPCM }
    guard pendingFrames + Int64(data.count / 2) <= 24000 * 30 else { throw Failure.backpressure }
    nextId += 1
    packets.append(Packet(id: nextId, data: data))
  }
  func scheduled(_ id: Int, notBefore frame: Int64 = 0) {
    guard let index = packets.firstIndex(where: { $0.id == id }), packets[index].startFrame == nil else { return }
    scheduledFrames = max(scheduledFrames, frame)
    packets[index].startFrame = scheduledFrames
    scheduledFrames += packets[index].frames
  }
  @discardableResult
  func completed(_ id: Int, epoch completionEpoch: Int) -> Int64 {
    guard completionEpoch == epoch, let index = packets.firstIndex(where: { $0.id == id }) else { return 0 }
    return packets.remove(at: index).frames
  }
  func consume(through frame: Int64) {
    packets.removeAll { packet in packet.startFrame.map { $0 + packet.frames <= frame } ?? false }
  }
  func recover(playedFrame: Int64?) throws {
    // If already-scheduled output has no render clock, its audible prefix cannot
    // be identified. Surface failure instead of silently dropping/repeating it.
    if packets.contains(where: { $0.startFrame != nil }) && playedFrame == nil { throw Failure.clockUnavailable }
    epoch += 1
    if let frame = playedFrame {
      consume(through: frame)
      packets = packets.map { packet in
        var next = packet
        if let start = packet.startFrame {
          let count = max(0, min(packet.frames, frame - start))
          next.data = Data(packet.data.dropFirst(Int(count * 2)))
        }
        next.startFrame = nil
        return next
      }
    }
    scheduledFrames = 0
  }
  func clear() { epoch += 1; packets = []; scheduledFrames = 0 }
  enum Failure: Error { case invalidPCM, backpressure, clockUnavailable }
}
