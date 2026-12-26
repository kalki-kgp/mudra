import AVFoundation
import Observation
import SwiftData
import SwiftUI

/// One turn: hear it, understand it, then do it or answer it.
@Observable final class Conversation {
    enum State: Equatable {
        case idle, listening, thinking
        case done(heard: String, Did)
        case answered(heard: String, text: String, verdict: Verdict?)
        case message(String)
        /// Kept on the phone until the server can be reached.
        case waiting
    }

    /// What a sentence did to the book.
    struct Did: Equatable {
        struct Line: Equatable, Identifiable {
            var title: String
            var more: String
            var id: String { title + more }
        }
        /// New entries, shown the way the book shows them.
        var added: [Entry] = []
        /// Everything else, one line for each thing.
        var lines: [Line] = []
        /// What Mudra still has to know.
        var question: String?

        var inWords: String {
            let new = added.isEmpty ? [] : ["Written in the book: \(added.map(\.inWords).joined(separator: "; "))"]
            return (new + lines.map { "\($0.title). \($0.more)" } + [question].compactMap(\.self)).joined(separator: ". ")
        }
    }

    private(set) var state: State = .idle
    /// Takes back what the sentence on screen did. Nil when it did nothing to the book.
    private(set) var takeBack: (() -> Void)?
    private var undone = ""
    /// What came of sentences said offline that need the speaker again.
    var late: [String] = []
    let recorder = Recorder()

    private let context: ModelContext
    private var turn: Task<Void, Never>?
    private var player: AVAudioPlayer?
    private var talk: [(turn: Turn, at: Date)] = []
    private var catchingUp = false

    init(context: ModelContext) { self.context = context }

    /// After ten minutes a sentence starts a new talk.
    private var recentTalk: [Turn] { talk.filter { $0.at.timeIntervalSinceNow > -600 }.map(\.turn) }
    private func remember(_ said: String, _ reply: String) {
        talk = (talk + [(Turn(said: said, reply: reply), .now)]).suffix(4)
    }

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
        takeBack = nil
        state = .idle
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    func undo() {
        takeBack?()
        try? context.save()
        // The next sentence must not lean on what is gone.
        if case .done(_, let did) = state, let last = talk.popLast() {
            // The server knows a new payment that was undone by the words "Taken back."
            let reply = did.added.isEmpty ? "Put back as it was" : "Taken back. \(undone) is not in the book"
            talk.append((Turn(said: last.turn.said, reply: reply), last.at))
        }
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
            } catch Server.Failure.usedUp {
                state = .message("Today’s Sarvam credits are used up. You can talk to Mudra again after midnight, India time.")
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
        let entries = try book()
        do {
            reply = try await Server.listen(words, day: day, book: numbered(entries), chosen: Settings.all, talk: recentTalk)
        } catch Server.Failure.offline {
            try Waiting.keep(words, day: day)
            state = .waiting
            return
        }
        try Task.checkCancellation()
        switch reply {
        case .nothing:
            state = .message("I didn’t hear anything.")
        case .done(let done):
            let did = try act(done, in: entries)
            remember(done.heard, did.inWords)
            state = .done(heard: done.heard, did)
        case .answer(let heard, let text, let language, let verdict):
            remember(heard, text)
            state = .answered(heard: heard, text: text, verdict: verdict)
            // The answer is already on screen, so a missing voice is not an error.
            guard let audio = try? await Server.say(text, language: language) else { return }
            try Task.checkCancellation()
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            player = try? AVAudioPlayer(data: audio)
            player?.play()
        }
    }

    /// In the order it was written, so "the last one" is the last one written.
    private func book() throws -> [Entry] {
        try context.fetch(FetchDescriptor<Entry>(sortBy: [SortDescriptor(\.created)]))
    }

    private func numbered(_ book: [Entry]) -> [Said] {
        book.enumerated().map { place, entry in
            var said = entry.said
            said.id = String(place)
            return said
        }
    }

    /// Does to the book what was said. The reply points at entries by their place in the book that was sent.
    private func act(_ done: Done, in book: [Entry]) throws -> Did {
        func entry(_ id: String?) -> Entry? {
            guard let place = id.flatMap(Int.init), book.indices.contains(place), !book[place].isDeleted else { return nil }
            return book[place]
        }
        var did = Did(added: done.added.map { Entry($0) }, question: done.question)
        var back: [() -> Void] = []

        if !did.added.isEmpty {
            did.added.forEach(context.insert)
            undone = did.added.map(\.inWords).joined(separator: ", ")
            back.append { [context, new = did.added] in new.forEach(context.delete) }
        }
        for next in done.changed {
            guard let entry = entry(next.id) else { continue }
            let (old, was) = (entry.said, entry.inWords)
            entry.become(next)
            back.append { entry.become(old) }
            let more = [was == entry.inWords ? nil : "It was \(was)",
                        old.day == next.day ? nil : "Moved from \(Day.inSentence(old.day)) to \(Day.inSentence(next.day))"].compactMap(\.self)
            did.lines.append(.init(title: entry.inWords, more: more.isEmpty ? "Now under \(entry.category.name)" : more.joined(separator: ". ")))
        }
        for entry in done.removed.compactMap(entry) {
            let (said, created) = (entry.said, entry.created)
            did.lines.append(.init(title: "Taken out: \(entry.title)", more: "\(entry.inWords), \(Day.inSentence(entry.day))"))
            context.delete(entry)
            back.append { [context] in context.insert(Entry(said, created: created)) }
        }
        try context.save()

        let had = Settings.all
        if let hand = done.hand {
            Settings.all.opening = Double(Heard.paise(hand) - (try self.book()).inHand(opening: 0)) / 100
            back.append { Settings.all.opening = had.opening }
            did.lines.append(.init(title: "\(Heard.paise(hand).rupees) in hand", more: "Mudra counts on from here"))
        }
        if let goal = done.goal {
            (Settings.all.goal, Settings.all.aim) = (goal.amount, goal.aim)
            back.append { (Settings.all.goal, Settings.all.aim) = (had.goal, had.aim) }
            let monthly = Heard.paise(goal.amount).rupees
            if let aim = goal.aim {
                did.lines.append(.init(title: "\(aim.title): \(Heard.paise(aim.amount).rupees)", more: "Keep \(monthly) a month until \(aim.month)"))
            } else if goal.amount > 0 {
                did.lines.append(.init(title: "Goal: \(monthly) a month", more: "Mudra checks it before you buy"))
            } else {
                did.lines.append(.init(title: "No savings goal", more: "Say one whenever you like"))
            }
        }
        if back.isEmpty { did.lines = [.init(title: "That entry is gone", more: "It isn’t in the book any more")] }
        takeBack = back.isEmpty ? nil : { back.reversed().forEach { $0() } }
        return did
    }

    /// Does what was said while offline. Called whenever the app opens.
    func catchUp() async {
        guard !catchingUp else { return }
        catchingUp = true
        defer { catchingUp = false }
        var before: [Turn] = []
        for item in Waiting.all() {
            do {
                let entries = try book()
                let reply = try await Server.listen(item.words, day: item.day, book: numbered(entries), chosen: Settings.all, talk: before.suffix(4))
                switch reply {
                case .nothing: break
                case .done(let done):
                    let shown = takeBack
                    let did = try act(done, in: entries)
                    // Undo belongs to the sentence on screen.
                    takeBack = shown
                    before.append(Turn(said: done.heard, reply: did.inWords))
                    if let question = did.question { late.append("“\(done.heard)” \(question)") }
                case .answer(let heard, let text, _, _):
                    before.append(Turn(said: heard, reply: text))
                    late.append("“\(heard)” \(text)")
                }
                Waiting.remove(item)
            } catch Server.Failure.refused {
                late.append("Something you said didn’t come through. Please say it again.")
                Waiting.remove(item)
            } catch {
                // The next one may correct this one, so they wait for each other.
                return
            }
        }
    }
}

/// Sentences spoken without internet, each a file named day_time_id, so they are sent in the order they were said.
enum Waiting {
    struct Item { var url: URL; var day: String; var words: Words }

    private static var folder: URL { URL.applicationSupportDirectory.appending(path: "Waiting") }

    static func keep(_ words: Words, day: String) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let time = Int(Date.now.timeIntervalSince1970 * 1000)
        let name = "\(day)_\(time)_\(UUID().uuidString)"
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
