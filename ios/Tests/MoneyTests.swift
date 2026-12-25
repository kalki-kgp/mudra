import Foundation
import Testing
@testable import Mudra

struct Vector: Decodable {
    struct Said: Decodable {
        var kind: Kind
        var amount: Double
        var people: [Person]?
        var heads: Int?
        var my_share: Double?
    }
    var name: String
    var heard: Said
    var effect: Effect
}

private final class Here {}

@MainActor struct MoneyTests {
    @Test func agreesWithTheServer() throws {
        let url = try #require(Bundle(for: Here.self).url(forResource: "money-vectors", withExtension: "json"))
        let vectors = try JSONDecoder().decode([Vector].self, from: Data(contentsOf: url))
        #expect(vectors.count >= 15)
        for v in vectors {
            let heard = Heard(kind: v.heard.kind, amount: v.heard.amount, people: v.heard.people ?? [],
                              heads: v.heard.heads, myShare: v.heard.my_share)
            #expect(heard.effect == v.effect, "\(v.name)")
        }
    }

    @Test func indianGrouping() {
        #expect(12_500_000.rupees == "₹1,25,000")
        #expect(9999.rupees == "₹99.99")
    }
}
