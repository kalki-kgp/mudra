import Foundation

/// The same rules as server/src/money.ts, checked against shared/money-vectors.json.
/// The model only labels what was said; every sum happens here, in paise.
nonisolated enum Kind: String, Codable, CaseIterable, Identifiable {
    case spent, received, split
    case theyPaid = "they_paid"
    case lent, borrowed
    case gotBack = "got_back"
    case paidBack = "paid_back"
    case owesMe = "owes_me"
    case iOwe = "i_owe"

    var id: Self { self }

    var name: String {
        switch self {
        case .spent: "Spent"
        case .received: "Received"
        case .split: "I paid, others owe me"
        case .theyPaid: "They paid, I owe"
        case .lent: "Lent"
        case .borrowed: "Borrowed"
        case .gotBack: "Got back"
        case .paidBack: "Paid back"
        case .owesMe: "They owe me"
        case .iOwe: "I owe them"
        }
    }

    var needsPerson: Bool { self != .spent && self != .received }
}

nonisolated enum Category: String, Codable, CaseIterable, Identifiable {
    case food, groceries, transport, shopping, bills, rent, health
    case entertainment, travel, education, family, salary, other

    var id: Self { self }
    var name: String { rawValue.capitalized }

    var symbol: String {
        switch self {
        case .food: "fork.knife"
        case .groceries: "basket"
        case .transport: "car"
        case .shopping: "bag"
        case .bills: "bolt"
        case .rent: "house"
        case .health: "cross.case"
        case .entertainment: "film"
        case .travel: "airplane"
        case .education: "book"
        case .family: "figure.2.and.child.holdinghands"
        case .salary: "briefcase"
        case .other: "indianrupeesign"
        }
    }
}

nonisolated struct Person: Codable, Hashable {
    var name: String
    /// Rupees, only when this person's part was said out loud.
    var share: Double?
}

nonisolated struct Debt: Codable, Equatable {
    var name: String
    /// Above zero: they owe me. Below zero: I owe them.
    var paise: Int
}

nonisolated struct Effect: Codable, Equatable {
    var out = 0
    var `in` = 0
    var spend = 0
    var income = 0
    var debts: [Debt] = []
}

nonisolated struct Heard: Equatable {
    var kind: Kind
    var amount: Double
    var people: [Person] = []
    var heads: Int?
    var myShare: Double?

    static let unnamed = "Friends"

    var effect: Effect {
        let total = Self.paise(amount)
        let who = people.first?.name ?? Self.unnamed
        func debt(_ paise: Int) -> [Debt] { paise == 0 ? [] : [Debt(name: who, paise: paise)] }
        switch kind {
        case .spent: return Effect(out: total, spend: total)
        case .received: return Effect(in: total, income: total)
        case .split:
            let others = shares(of: total).others
            // Whatever nobody owes me is mine, so every paisa of the bill is somewhere.
            return Effect(out: total, spend: total - others.reduce(0) { $0 + $1.paise }, debts: others)
        case .theyPaid:
            let mine = shares(of: total).mine
            return Effect(spend: mine, debts: debt(-mine))
        case .lent, .paidBack: return Effect(out: total, debts: debt(total))
        case .borrowed, .gotBack: return Effect(in: total, debts: debt(-total))
        case .owesMe: return Effect(debts: debt(total))
        case .iOwe: return Effect(debts: debt(-total))
        }
    }

    static func paise(_ rupees: Double) -> Int { Int((rupees * 100).rounded()) }

    private func shares(of total: Int) -> (mine: Int, others: [Debt]) {
        let said = people.compactMap(\.share).map(Self.paise).reduce(0, +)
        // Parts bigger than the bill were misheard, so the bill is shared equally instead.
        if said + (myShare.map(Self.paise) ?? 0) > total {
            var equal = self
            equal.myShare = nil
            equal.people = people.map { Person(name: $0.name) }
            return equal.shares(of: total)
        }
        let unnamed = max(heads ?? 0, people.count + 1) - people.count - 1
        let mineSaid = myShare.map(Self.paise)

        // Whoever has no stated part shares equally in what is left. I take the
        // first (largest) part, so nobody is asked for a paisa too much.
        let waiting = people.count { $0.share == nil } + unnamed + (mineSaid == nil ? 1 : 0)
        let left = total - said - (mineSaid ?? 0)
        var parts = waiting == 0 ? [] : (0..<waiting).map { left / waiting + ($0 < left % waiting ? 1 : 0) }

        let mine = mineSaid ?? parts.removeFirst()
        var others = people.map { person in
            Debt(name: person.name, paise: person.share.map(Self.paise) ?? parts.removeFirst())
        }
        others.append(Debt(name: Self.unnamed, paise: parts.reduce(0, +)))
        return (mine, others.filter { $0.paise > 0 })
    }
}

nonisolated extension Int {
    /// Paise as rupees: ₹1,25,000, and paise only when there are any.
    var rupees: String {
        (Double(self) / 100).formatted(
            .currency(code: "INR").locale(Locale(identifier: "en_IN"))
                .precision(.fractionLength(self % 100 == 0 ? 0 : 2)))
    }
}
