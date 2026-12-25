import AVFoundation
import Observation
import SwiftData
import SwiftUI

/// One turn: hear it, understand it, then log it or answer it.
@Observable final class Conversation {
    enum State: Equatable {
        case idle, listening, thinking
        case logged(heard: String, entries: [Entry])
        case answered(heard: String, text: String)
        case message(String)
        /// Kept on the phone until the server can be reached.
        case waiting
    }

    private(set) var state: State = .idle
    let recorder = Recorder()

    private let context: ModelContext
    private var turn: Task<Void, Never>?
    private var player: AVAudioPlayer?

    init(context: ModelContext) { self.context = context }

    private var opening: Double { UserDefaults.standard.double(forKey: Settings.opening) }
    private var goal: Double { UserDefaults.standard.double(forKey: Settings.goal) }

    func listen() {
        start {
            self.state = .listening
            let url = try await self.recorder.record()
            defer { try? FileManager.default.removeItem(at: url) }
            try await self.handle(.audio(url))
        }
    }

    func send(_ text: String) {
        start { try await self.handle(.text(text)) }
    }

    func stop() {
        turn?.cancel()
        turn = nil
        player?.stop()
        player = nil
        state = .idle
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    func undo(_ entries: [Entry]) {
        entries.forEach(context.delete)
        try? context.save()
        stop()
    }

    private func start(_ work: @escaping () async throws -> Void) {
        stop()
        turn = Task {
            do {
                try await work()
            } catch is CancellationError {
            } catch Recorder.Failure.notAllowed {
                state = .message("Allow the microphone in Settings to speak to Mudra.")
            } catch Recorder.Failure.silent {
                state = .message("I didn’t hear anything.")
            } catch Server.Failure.busy {
                state = .message("Too many at once. Try again in a minute.")
            } catch Server.Failure.offline {
                state = .message("You’re offline. Questions need the internet.")
            } catch {
                guard !Task.isCancelled else { return }
                state = .message("That didn’t work. Try again.")
            }
        }
    }

    private func handle(_ words: Words) async throws {
        state = .thinking
        let day = Day.today
        let reply: Reply
        do {
            reply = try await Server.listen(words, day: day, book: book(), opening: opening, goal: goal)
        } catch Server.Failure.offline {
            try Waiting.keep(words, day: day)
            state = .waiting
            return
        }
        try Task.checkCancellation()
        switch reply {
        case .nothing(let heard):
            state = .message(heard.isEmpty ? "I didn’t hear anything." : "No amount in “\(heard)”.")
        case .logged(let heard, let said):
            state = .logged(heard: heard, entries: try save(said))
        case .answer(let heard, let text, let language):
            state = .answered(heard: heard, text: text)
            // The answer is already on screen, so a missing voice is not an error.
            guard let audio = try? await Server.say(text, language: language) else { return }
            try Task.checkCancellation()
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            player = try? AVAudioPlayer(data: audio)
            player?.play()
        }
    }

    private func book() throws -> [Said] {
        try context.fetch(FetchDescriptor<Entry>(sortBy: [SortDescriptor(\.day)])).map(\.said)
    }

    private func save(_ said: [Said]) throws -> [Entry] {
        let entries = said.map(Entry.init)
        entries.forEach(context.insert)
        try context.save()
        return entries
    }

    /// Logs what was said while offline. Called whenever the app opens.
    func catchUp() async {
        for item in Waiting.all() {
            do {
                let reply = try await Server.listen(item.words, day: item.day, book: book(), opening: opening, goal: goal)
                if case .logged(_, let said) = reply { _ = try save(said) }
                Waiting.remove(item)
            } catch {
                return
            }
        }
    }
}

/// Sentences spoken without internet, each a file named day_id.
enum Waiting {
    struct Item { var url: URL; var day: String; var words: Words }

    private static var folder: URL { URL.applicationSupportDirectory.appending(path: "Waiting") }

    static func keep(_ words: Words, day: String) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let name = "\(day)_\(UUID().uuidString)"
        switch words {
        case .audio(let url): try FileManager.default.copyItem(at: url, to: folder.appending(path: "\(name).m4a"))
        case .text(let text): try Data(text.utf8).write(to: folder.appending(path: "\(name).txt"))
        }
    }

    static func all() -> [Item] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files.sorted { $0.lastPathComponent < $1.lastPathComponent }.compactMap { url in
            let day = String(url.lastPathComponent.prefix(10))
            if url.pathExtension == "m4a" { return Item(url: url, day: day, words: .audio(url)) }
            guard let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
            return Item(url: url, day: day, words: .text(text))
        }
    }

    static func remove(_ item: Item) { try? FileManager.default.removeItem(at: item.url) }
}
