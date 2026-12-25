import Charts
import SwiftData
import SwiftUI

struct InsightsView: View {
    let ask: (String) -> Void
    @Query(sort: \Entry.day) private var entries: [Entry]
    @State private var month = String(Day.today.prefix(7))

    var body: some View {
        let now = entries.inMonth(month)
        let categories = now.spendByCategory
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Spent").foregroundStyle(.secondary)
                        Text(now.spend.rupees).font(.system(size: 40, weight: .bold, design: .rounded))
                        if let change { Text(change).font(.subheadline).foregroundStyle(.secondary) }
                    }
                    .listRowBackground(Color.clear).listRowInsets(.init())
                }
                if !categories.isEmpty {
                    Section {
                        Chart(categories, id: \.category) { row in
                            BarMark(x: .value("Spent", Double(row.paise) / 100), y: .value("Category", row.category.name))
                                .cornerRadius(6)
                                .annotation(position: .trailing) {
                                    Text(row.paise.rupees).font(.footnote).monospacedDigit().foregroundStyle(.secondary)
                                }
                        }
                        .chartXAxis(.hidden)
                        .chartXScale(domain: 0...(Double(categories[0].paise) / 100 * 1.35))
                        .chartYScale(domain: categories.map(\.category.name))
                        .chartYAxis { AxisMarks(preset: .aligned, position: .leading) { AxisValueLabel().font(.subheadline) } }
                        .frame(height: CGFloat(categories.count) * 40)
                        .padding(.vertical, 6)
                    }
                }
                Section("Ask") {
                    ForEach(["Where am I spending more?", "How can I save more?", "Who owes me money?"], id: \.self) { question in
                        Button(question) { ask(question) }
                    }
                }
            }
            .navigationTitle("Insights")
            .toolbar {
                if months.count > 1 {
                    Picker("Month", selection: $month) { ForEach(months, id: \.self) { Text(name($0)).tag($0) } }
                }
            }
        }
    }

    private var months: [String] {
        Array(Set(entries.map { String($0.day.prefix(7)) }).union([String(Day.today.prefix(7))])).sorted(by: >)
    }

    private func name(_ month: String) -> String {
        Day.date("\(month)-01").formatted(.dateTime.month(.wide).year())
    }

    /// This month is compared with the same days of last month, as the assistant does.
    private var change: String? {
        let calendar = Calendar.current
        guard let last = calendar.date(byAdding: .month, value: -1, to: Day.date("\(month)-01")) else { return nil }
        let isNow = month == Day.today.prefix(7)
        let cutoff = isNow ? String(Day.today.suffix(2)) : "31"
        let before = entries.inMonth(String(Day.text(last).prefix(7))).filter { $0.day.suffix(2) <= cutoff }
        guard !before.isEmpty else { return nil }
        let difference = entries.inMonth(month).spend - before.spend
        let period = isNow ? "the same days in" : ""
        let lastName = last.formatted(.dateTime.month(.wide))
        if difference == 0 { return "Same as \(lastName)" }
        return "\(abs(difference).rupees) \(difference > 0 ? "more" : "less") than \(period) \(lastName)"
            .replacingOccurrences(of: "  ", with: " ")
    }
}
