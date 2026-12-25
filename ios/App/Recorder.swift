import AVFoundation
import Observation

/// Records one sentence and stops by itself when the speaker goes quiet.
@Observable final class Recorder {
    /// 0 to 1, for the moving bars.
    private(set) var level: Double = 0

    private var recorder: AVAudioRecorder?
    private var finished = false

    /// Saaras takes at most 30 seconds.
    private let longest: TimeInterval = 28
    private let quietToStop: TimeInterval = 1.5
    private let patience: TimeInterval = 7

    enum Failure: Error { case notAllowed, silent }

    /// Returns the recording. Throws `silent` if nobody spoke.
    func record() async throws -> URL {
        guard await AVAudioApplication.requestRecordPermission() else { throw Failure.notAllowed }
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true)

        let url = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).m4a")
        let recorder = try AVAudioRecorder(url: url, settings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 48_000,
        ])
        recorder.isMeteringEnabled = true
        guard recorder.record(forDuration: longest) else { throw Failure.silent }
        self.recorder = recorder
        finished = false
        defer {
            recorder.stop()
            self.recorder = nil
            level = 0
        }

        // The room's own noise sets the bar, so a fan or traffic doesn't count as speech.
        var room: Float = -50
        var spoke = false
        var lastLoud = 0.0
        while recorder.isRecording, !finished {
            try await Task.sleep(for: .milliseconds(50))
            recorder.updateMeters()
            let now = recorder.currentTime
            let power = recorder.averagePower(forChannel: 0)
            level = Double(max(0, min(1, (power + 50) / 40)))
            if power > max(room + 10, -42) {
                spoke = true
                lastLoud = now
            } else {
                room += (max(power, -70) - room) * 0.05
            }
            if spoke, now - lastLoud > quietToStop { break }
            if !spoke, now > patience { throw Failure.silent }
        }
        return url
    }

    /// The speaker tapped to say they are done.
    func finish() { finished = true }
}
