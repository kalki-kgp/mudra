import Foundation
import SwiftData

/// Keys for what the speaker sets, in rupees.
enum Settings {
    static let opening = "opening"
    static let goal = "goal"
    static let aim = "aim"

    /// All of it at once, as the server sends and receives it.
    static var all: Chosen {
        get {
            let saved = UserDefaults.standard
            return Chosen(opening: saved.object(forKey: opening) as? Double, goal: saved.double(forKey: goal),
                          aim: saved.string(forKey: aim).flatMap(Aim.init(rawValue:)))
        }
        set {
            UserDefaults.standard.set(newValue.opening, forKey: opening)
            UserDefaults.standard.set(newValue.goal, forKey: goal)
            UserDefaults.standard.set(newValue.aim?.rawValue, forKey: aim)
        }
    }
}

nonisolated struct Chosen: Codable, Equatable {
    /// Money before the first entry. Nil until they have said how much they have, so there is no advice on a guess.
    var opening: Double?
    /// To keep each month. 0 when not set.
    var goal: Double
    var aim: Aim?
}

/// What the monthly goal is for. Saved as JSON text, so a view can watch it with AppStorage.
nonisolated struct Aim: Codable, Equatable, RawRepresentable {
    var title: String
    var amount: Double
    var by: String

    private struct Plain: Codable { var title: String; var amount: Double; var by: String }

    init?(rawValue: String) {
        guard let plain = try? JSONDecoder().decode(Plain.self, from: Data(rawValue.utf8)) else { return nil }
        (title, amount, by) = (plain.title, plain.amount, plain.by)
    }
    var rawValue: String {
        (try? JSONEncoder().encode(Plain(title: title, amount: amount, by: by))).map { String(decoding: $0, as: UTF8.self) } ?? ""
    }
    init(from decoder: Decoder) throws {
        let plain = try Plain(from: decoder)
        (title, amount, by) = (plain.title, plain.amount, plain.by)
    }
    func encode(to encoder: Encoder) throws { try Plain(title: title, amount: amount, by: by).encode(to: encoder) }

    /// "June 2027"
    @MainActor var month: String { Day.date(by).formatted(.dateTime.month(.wide).year()) }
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

    init(_ said: Said, created: Date = .now) {
        day = said.day
        self.created = created
        kind = said.kind
        amount = said.amount
        title = said.title
        category = said.category
        people = said.people
        heads = said.heads
        myShare = said.my_share
    }

    /// Writes the entry again, after a correction or to undo one.
    func become(_ said: Said) {
        (day, kind, amount, title, category) = (said.day, said.kind, said.amount, said.title, said.category)
        (people, heads, myShare) = (said.people, said.heads, said.my_share)
    }

    var heard: Heard { Heard(kind: kind, amount: amount, people: people, heads: heads, myShare: myShare) }
    var effect: Effect { heard.effect }

    var said: Said {
        Said(day: day, kind: kind, amount: amount, title: title, category: category,
             people: people, heads: heads, my_share: myShare)
    }
}

extension Entry {
    /// "Dinner ₹1,200, Rahul owes you ₹600"
    var inWords: String {
        let e = effect
        let paise = e.in > 0 ? e.in : e.out > 0 ? e.out : e.spend > 0 ? e.spend : Heard.paise(amount)
        return ["\(title) \(paise.rupees)", detail].compactMap(\.self).joined(separator: ", ")
    }

    /// What it means for the people in it.
    var detail: String? {
        let debts = effect.debts
        let names = debts.map(\.name).formatted(.list(type: .and))
        switch kind {
        case .spent, .received: return nil
        case .split:
            guard let first = debts.first else { return nil }
            let same = debts.allSatisfy { $0.paise == first.paise }
            if debts.count == 1 { return "\(first.name) owes you \(first.paise.rupees)" }
            return same ? "\(names) owe you \(first.paise.rupees) each"
                : "\(names) owe you \(debts.reduce(0) { $0 + $1.paise }.rupees) in all"
        case .theyPaid: return "\(names) paid, you owe \(effect.spend.rupees)"
        case .lent: return "Lent to \(names)"
        case .borrowed: return "Borrowed from \(names)"
        case .gotBack: return "\(names) paid you back"
        case .paidBack: return "Paid back to \(names)"
        case .owesMe: return "\(names) owes you"
        case .iOwe: return "You owe \(names)"
        }
    }
}

/// An entry as the server sends and receives it.
nonisolated struct Said: Codable, Equatable {
    /// Its place in the book that was sent, so a reply can point at it.
    var id: String?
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
    /// The day in the middle of a sentence.
    static func inSentence(_ text: String) -> String {
        let date = date(text)
        let near = Calendar.current.isDateInToday(date) || Calendar.current.isDateInYesterday(date)
        return near ? title(text).lowercased() : title(text)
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

    /// False for a new book, and below zero: nobody has less than nothing, so the book is missing some money.
    func knowsMoney(_ chosen: Chosen) -> Bool {
        inHand(opening: chosen.opening ?? 0) >= 0 && (chosen.opening != nil || !isEmpty)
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
