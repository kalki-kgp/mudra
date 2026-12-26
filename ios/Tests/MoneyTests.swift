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

    @Test func readsEveryReply() throws {
        func read(_ json: String) throws -> Reply { try JSONDecoder().decode(Reply.self, from: Data(json.utf8)) }
        let tea = #""kind":"spent","amount":20,"title":"Tea","category":"food","people":[],"heads":null,"my_share":null,"day":"2026-12-26""#
        guard case .done(let done) = try read(
            #"{"type":"done","heard":"x","added":[{\#(tea)}],"changed":[{"id":"3",\#(tea)}],"removed":["0","2"],"hand":25000,"goal":{"amount":8334,"aim":{"title":"Trip","amount":50000,"by":"2027-06-30"}},"question":"How much was Haircut?"}"#)
        else { Issue.record("not done"); return }
        #expect(done.added.map(\.title) == ["Tea"] && done.changed.map(\.id) == ["3"] && done.removed == ["0", "2"])
        #expect(done.hand == 25000 && done.goal?.amount == 8334 && done.goal?.aim?.title == "Trip" && done.question != nil)
        guard case .done(let small) = try read(#"{"type":"done","heard":"x","added":[],"changed":[],"removed":[],"hand":null,"goal":null,"question":null}"#)
        else { Issue.record("not done"); return }
        #expect(small.hand == nil && small.goal == nil && small.question == nil)
        guard case .answer(_, _, _, let verdict) = try read(
            #"{"type":"answer","heard":"x","text":"Yes","language":"en-IN","verdict":{"verdict":"yes","price":300000,"inHand":1000000,"restOfMonth":0,"goal":0,"left":700000,"daysOfSpending":null,"from":null}}"#)
        else { Issue.record("not answered"); return }
        #expect(verdict?.left == 700_000)
    }

    @Test func anAimIsSavedAsText() throws {
        let aim = try #require(Aim(rawValue: #"{"title":"Trip","amount":50000,"by":"2027-06-30"}"#))
        #expect(Aim(rawValue: aim.rawValue) == aim)
        #expect(Aim(rawValue: "") == nil)
        #expect(String(decoding: try JSONEncoder().encode(Chosen(opening: nil, goal: 0, aim: nil)), as: UTF8.self) == #"{"goal":0}"#)
    }
}
