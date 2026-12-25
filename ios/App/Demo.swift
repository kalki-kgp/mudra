#if DEBUG
import Foundation
import SwiftData

/// `-demo YES` fills an in-between month for screenshots. Debug builds only, and never over a real book.
enum Demo {
    static func fillIfAsked(_ context: ModelContext) {
        guard UserDefaults.standard.bool(forKey: "demo"),
              (try? context.fetchCount(FetchDescriptor<Entry>())) == 0 else { return }
        let start = Calendar.current.startOfDay(for: .now)
        let date = Calendar.current.component(.day, from: start)
        func add(_ ago: Int, _ title: String, _ amount: Double, _ category: Category,
                 _ kind: Kind = .spent, _ people: [String] = []) {
            let day = Calendar.current.date(byAdding: .day, value: -ago, to: start)!
            context.insert(Entry(Said(day: Day.text(day), kind: kind, amount: amount, title: title, category: category,
                                      people: people.map { Person(name: $0) })))
        }
        for month in 0...1 {
            add(date - 1 + month * 30, "Salary", 62_000, .salary, .received)
            add(date - 1 + month * 30, "Rent", 14_000, .rent)
        }
        for d in 0..<49 {
            if d % 2 == 0 { add(d, "Auto", Double(60 + (d * 7 % 5) * 15), .transport) }
            if d % 3 == 0 { add(d, "Swiggy", Double((d < 21 ? 320 : 210) + (d * 11 % 7) * 20), .food) }
            if d % 4 == 1 { add(d, "Tea", 40, .food) }
            if d % 7 == 2 { add(d, "Groceries", Double(780 + (d * 13 % 5) * 60), .groceries) }
            if d % 10 == 5 { add(d, "Petrol", 500, .transport) }
        }
        add(3, "Dinner", 1800, .food, .split, ["Rahul", "Priya"])
        add(8, "Loan", 2500, .other, .lent, ["Amit"])
        add(12, "Movie", 600, .entertainment, .theyPaid, ["Sagar"])
        add(35, "Shoes", 2800, .shopping)
        UserDefaults.standard.set(8000.0, forKey: Settings.opening)
        UserDefaults.standard.set(15_000.0, forKey: Settings.goal)
        try? context.save()
    }
}
#endif
