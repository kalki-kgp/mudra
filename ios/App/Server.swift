import Foundation

nonisolated enum Reply: Decodable {
    case nothing(heard: String)
    case logged(heard: String, entries: [Said])
    case answer(heard: String, text: String, language: String)

    private enum Key: CodingKey { case type, heard, entries, text, language }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        let heard = try c.decode(String.self, forKey: .heard)
        switch try c.decode(String.self, forKey: .type) {
        case "logged": self = .logged(heard: heard, entries: try c.decode([Said].self, forKey: .entries))
        case "answer": self = .answer(heard: heard, text: try c.decode(String.self, forKey: .text),
                                      language: try c.decode(String.self, forKey: .language))
        default: self = .nothing(heard: heard)
        }
    }
}

enum Words {
    case audio(URL)
    case text(String)
}

enum Server {
    enum Failure: Error { case offline, busy, failed }

    private static let base: URL = {
        guard let text = Bundle.main.object(forInfoDictionaryKey: "MudraServer") as? String,
              let url = URL(string: text) else { fatalError("MUDRA_SERVER is not set in Config/Mudra.xcconfig") }
        return url
    }()

    private struct Meta: Encodable {
        struct Settings: Encodable {
            /// Left out until the person has said it, so there is no advice on a guess.
            var opening: Double?
            var goal: Double
        }
        var today: String
        var entries: [Said]
        var settings: Settings
    }

    static func listen(_ words: Words, day: String, book: [Said], opening: Double, goal: Double) async throws -> Reply {
        let meta = try JSONEncoder().encode(
            Meta(today: day, entries: book, settings: .init(opening: opening == 0 ? nil : opening, goal: goal)))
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
        case 429: throw Failure.busy
        default: throw Failure.failed
        }
    }
}
