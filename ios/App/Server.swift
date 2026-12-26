import Foundation

nonisolated enum Reply: Decodable {
    case nothing(heard: String)
    case done(Done)
    case answer(heard: String, text: String, language: String, verdict: Verdict?)

    private enum Key: CodingKey { case type, heard, text, language, verdict }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        let heard = try c.decode(String.self, forKey: .heard)
        switch try c.decode(String.self, forKey: .type) {
        case "done": self = .done(try Done(from: decoder))
        case "answer": self = .answer(heard: heard, text: try c.decode(String.self, forKey: .text),
                                      language: try c.decode(String.self, forKey: .language),
                                      verdict: try c.decodeIfPresent(Verdict.self, forKey: .verdict))
        default: self = .nothing(heard: heard)
        }
    }
}

/// What one sentence does to the book. "No, it was 800, and tea 20" does two things.
nonisolated struct Done: Decodable, Equatable {
    struct Goal: Decodable, Equatable {
        /// Rupees to keep each month, 0 for no goal any more.
        var amount: Double
        var aim: Aim?
    }

    var heard: String
    var added: [Said]
    /// Entries as they are now, under the ids they had.
    var changed: [Said]
    var removed: [String]
    /// Rupees in hand, counted after all of the above.
    var hand: Double?
    var goal: Goal?
    /// What Mudra still has to know, when the rest was clear.
    var question: String?
}

/// The sums behind "can I buy it", in paise, as the server worked them out.
nonisolated struct Verdict: Decodable, Equatable {
    var price: Int
    var inHand: Int
    var restOfMonth: Int
    var goal: Int
    var left: Int
    /// YYYY-MM from which it fits, the goal too.
    var from: String?
    /// YYYY-MM from which it fits with the goal paused until then, when that is sooner.
    var sooner: String?
}

/// One earlier turn, so "no, it was 800" and "when, then?" make sense.
nonisolated struct Turn: Encodable, Equatable {
    var said: String
    var reply: String
}

enum Words {
    case audio(URL)
    case text(String)
}

enum Server {
    /// usedUp: no more Sarvam credits today. refused: the server will never take this one, so there is no use in sending it again.
    enum Failure: Error { case offline, busy, usedUp, refused, failed }

    private static let base: URL = {
        guard let text = Bundle.main.object(forInfoDictionaryKey: "MudraServer") as? String,
              let url = URL(string: text) else { fatalError("MUDRA_SERVER is not set in Config/Mudra.xcconfig") }
        return url
    }()

    private struct Meta: Encodable {
        var today: String
        var entries: [Said]
        var settings: Chosen
        var talk: [Turn]
    }

    static func listen(_ words: Words, day: String, book: [Said], chosen: Chosen, talk: [Turn]) async throws -> Reply {
        let meta = try JSONEncoder().encode(Meta(today: day, entries: book, settings: chosen, talk: talk))
        let boundary = UUID().uuidString
        var body = Data()
        func part(_ header: String, _ data: Data) {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; \(header)\r\n\r\n".utf8))
            body.append(data)
            body.append(Data("\r\n".utf8))
        }
        part("name=\"meta\"", meta)
        switch words {
        case .audio(let url):
            part("name=\"audio\"; filename=\"speech.m4a\"\r\nContent-Type: audio/mp4", try Data(contentsOf: url))
        case .text(let text):
            part("name=\"text\"", Data(text.utf8))
        }
        body.append(Data("--\(boundary)--\r\n".utf8))
        let data = try await post("api/listen", body, type: "multipart/form-data; boundary=\(boundary)")
        return try JSONDecoder().decode(Reply.self, from: data)
    }

    /// MP3 of the text, spoken.
    static func say(_ text: String, language: String) async throws -> Data {
        let body = try JSONEncoder().encode(["text": text, "language": language])
        return try await post("api/say", body, type: "application/json")
    }

    private static func post(_ path: String, _ body: Data, type: String) async throws -> Data {
        var request = URLRequest(url: base.appending(path: path), timeoutInterval: 30)
        request.httpMethod = "POST"
        request.setValue(type, forHTTPHeaderField: "Content-Type")
        let data: Data, response: URLResponse
        do {
            (data, response) = try await URLSession.shared.upload(for: request, from: body)
        } catch is URLError {
            throw Failure.offline
        }
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200: return data
        case 400: throw Failure.refused
        default:
            switch (try? JSONDecoder().decode([String: String].self, from: data))?["error"] {
            case "used_up_today", "your_share_is_used": throw Failure.usedUp
            case "slow_down", "busy": throw Failure.busy
            default: throw Failure.failed
            }
        }
    }
}
