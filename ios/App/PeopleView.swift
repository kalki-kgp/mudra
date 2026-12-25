import SwiftData
import SwiftUI

struct PeopleView: View {
    @Query(sort: [SortDescriptor(\Entry.day, order: .reverse), SortDescriptor(\Entry.created, order: .reverse)])
    private var entries: [Entry]

    var body: some View {
        let balances = entries.balances
        NavigationStack {
            List {
                group("They owe you", balances.filter { $0.paise > 0 })
                group("You owe", balances.filter { $0.paise < 0 })
            }
            .overlay {
                if balances.isEmpty { ContentUnavailableView("All settled", systemImage: "person.2") }
            }
            .navigationTitle("People")
            .navigationDestination(for: String.self) { PersonView(name: $0) }
        }
    }

    @ViewBuilder private func group(_ title: String, _ list: [Balance]) -> some View {
        if !list.isEmpty {
            Section {
                ForEach(list) { balance in
                    NavigationLink(value: balance.name) {
                        LabeledContent(balance.name) {
                            Text(abs(balance.paise).rupees).monospacedDigit().foregroundStyle(.primary)
                        }
                    }
                }
            } header: {
                HStack {
                    Text(title)
                    Spacer()
                    Text(abs(list.reduce(0) { $0 + $1.paise }).rupees).monospacedDigit()
                }
            }
        }
    }
}

struct PersonView: View {
    let name: String
    @Query(sort: [SortDescriptor(\Entry.day, order: .reverse), SortDescriptor(\Entry.created, order: .reverse)])
    private var entries: [Entry]
    @Environment(\.modelContext) private var context
    @State private var confirming = false

    var body: some View {
        let balance = entries.balances.first { $0.id == name.lowercased() }?.paise ?? 0
        List {
            Section {
                VStack(alignment: .leading, spacing: 2) {
                    Text(balance == 0 ? "All settled" : balance > 0 ? "Owes you" : "You owe").foregroundStyle(.secondary)
                    Text(abs(balance).rupees).font(.system(size: 40, weight: .bold, design: .rounded))
                }
                .listRowBackground(Color.clear).listRowInsets(.init())
            }
            Section {
                ForEach(entries.filter { $0.effect.debts.contains { $0.name.lowercased() == name.lowercased() } }) {
                    EntryRow(entry: $0)
                }
            }
        }
        .navigationTitle(name)
        .toolbar {
            if balance != 0 { Button("Settle") { confirming = true } }
        }
        .confirmationDialog(balance > 0 ? "\(name) paid you \(balance.rupees)?" : "You paid \(name) \(abs(balance).rupees)?",
                            isPresented: $confirming, titleVisibility: .visible) {
            Button("Yes, settled") {
                context.insert(Entry(Said(day: Day.today, kind: balance > 0 ? .gotBack : .paidBack,
                                          amount: Double(abs(balance)) / 100, title: "Settled", category: .other,
                                          people: [Person(name: name)])))
            }
        }
    }
}
