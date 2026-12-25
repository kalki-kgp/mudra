import Foundation
import SwiftData

/// Keys for what the speaker sets, in rupees.
enum Settings {
    static let opening = "opening"
    static let goal = "goal"
}

/// One line in the book.
@Model final class Entry {
    /// yyyy-MM-dd, the day it happened for the speaker. A day, not a moment, so travel never moves it.
    var day: String
    var created: Date
    var kind: Kind
    var amount: Double
    var title: String
    var category: Category
    var people: [Person]
    var heads: Int?
    var myShare: Double?

    init(_ said: Said) {
        day = said.day
        created = .now
        kind = said.kind
        amount = said.amount
        title = said.title
        category = said.category
        people = said.people
        heads = said.heads
        myShare = said.my_share
    }

    var heard: Heard { Heard(kind: kind, amount: amount, people: people, heads: heads, myShare: myShare) }
    var effect: Effect { heard.effect }

    var said: Said {
        Said(day: day, kind: kind, amount: amount, title: title, category: category,
             people: people, heads: heads, my_share: myShare)
    }
}

/// An entry as the server sends and receives it.
nonisolated struct Said: Codable, Equatable {
    var day: String
    var kind: Kind
    var amount: Double
    var title: String
    var category: Category
    var people: [Person]
    var heads: Int?
    var my_share: Double?
}

enum Day {
    private static let format = Date.ISO8601FormatStyle(timeZone: .current).year().month().day()
    static func text(_ date: Date) -> String { date.formatted(format) }
    static func date(_ text: String) -> Date { (try? Date(text, strategy: format)) ?? .now }
    static var today: String { text(.now) }

    static func title(_ text: String) -> String {
        let date = date(text)
        if Calendar.current.isDateInToday(date) { return "Today" }
        if Calendar.current.isDateInYesterday(date) { return "Yesterday" }
        return date.formatted(.dateTime.weekday(.wide).day().month())
    }
}

struct Balance: Identifiable, Equatable {
    var name: String
    var paise: Int
    var id: String { name.lowercased() }
}

extension [Entry] {
    /// Everyone with money still open, largest first.
    var balances: [Balance] {
        var sums: [String: Balance] = [:]
        for entry in sorted(by: { ($0.day, $0.created) < ($1.day, $1.created) }) {
            for debt in entry.effect.debts {
                var sum = sums[debt.name.lowercased()] ?? Balance(name: debt.name, paise: 0)
                // Paying back a loan the book never saw settles it. It doesn't start a debt the other way.
                let unseen = (entry.kind == .gotBack && sum.paise <= 0) || (entry.kind == .paidBack && sum.paise >= 0)
                if !unseen { sum.paise += debt.paise }
                sums[debt.name.lowercased()] = sum
            }
        }
        return sums.values.filter { $0.paise != 0 }
            .sorted { (abs($0.paise), $1.name) > (abs($1.paise), $0.name) }
    }

    func inHand(opening: Double) -> Int {
        reduce(Heard.paise(opening)) { $0 + $1.effect.in - $1.effect.out }
    }

    /// yyyy-MM
    func inMonth(_ month: String) -> [Entry] { filter { $0.day.hasPrefix(month) } }
    var spend: Int { reduce(0) { $0 + $1.effect.spend } }
    var income: Int { reduce(0) { $0 + $1.effect.income } }

    var spendByCategory: [(category: Category, paise: Int)] {
        Dictionary(grouping: self, by: \.category)
            .map { (category: $0.key, paise: $0.value.spend) }
            .filter { $0.paise > 0 }
            .sorted { ($0.paise, $1.category.rawValue) > ($1.paise, $0.category.rawValue) }
    }
}
