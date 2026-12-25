import SwiftData
import SwiftUI

struct MoneyView: View {
    @Query(sort: [SortDescriptor(\Entry.day, order: .reverse), SortDescriptor(\Entry.created, order: .reverse)])
    private var entries: [Entry]
    @Environment(\.modelContext) private var context
    @AppStorage(Settings.opening) private var opening = 0.0
    @State private var editing: Entry?
    @State private var showsSettings = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    summary.listRowBackground(Color.clear).listRowInsets(.init())
                }
                ForEach(days, id: \.day) { day in
                    Section(Day.title(day.day)) {
                        ForEach(day.entries) { entry in
                            Button { editing = entry } label: { EntryRow(entry: entry) }
                                .buttonStyle(.plain)
                                .swipeActions {
                                    Button("Delete", systemImage: "trash", role: .destructive) { context.delete(entry) }
                                }
                        }
                    }
                }
            }
            .overlay {
                if entries.isEmpty {
                    ContentUnavailableView("Say what you spent", systemImage: "mic",
                                           description: Text("“ऑटोला ऐंशी रुपये” or “Dinner 1,250, half is Rahul’s”"))
                }
            }
            .navigationTitle("Money")
            .toolbar {
                Button("Settings", systemImage: "gearshape") { showsSettings = true }
            }
            .sheet(item: $editing) { EntryEditor(entry: $0) }
            .sheet(isPresented: $showsSettings) { SettingsView() }
        }
    }

    private var days: [(day: String, entries: [Entry])] {
        Dictionary(grouping: entries, by: \.day).map { (day: $0.key, entries: $0.value) }.sorted { $0.day > $1.day }
    }

    private var summary: some View {
        let month = entries.inMonth(String(Day.today.prefix(7)))
        return VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 2) {
                Text("In hand").foregroundStyle(.secondary)
                Text(entries.inHand(opening: opening).rupees)
                    .font(.system(size: 46, weight: .bold, design: .rounded))
                    .minimumScaleFactor(0.5).lineLimit(1)
                    .contentTransition(.numericText())
                    .accessibilityIdentifier("inHand")
            }
            HStack(spacing: 32) {
                figure("Spent this month", month.spend)
                figure("Earned this month", month.income)
            }
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(.smooth, value: entries.count)
    }

    private func figure(_ name: String, _ paise: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(name).font(.footnote).foregroundStyle(.secondary)
            Text(paise.rupees).font(.title3.weight(.semibold)).monospacedDigit()
        }
    }
}

struct EntryRow: View {
    let entry: Entry

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: entry.category.symbol)
                .foregroundStyle(.tint)
                .frame(width: 26)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.title)
                if let detail { Text(detail).font(.footnote).foregroundStyle(.secondary) }
            }
            Spacer()
            Text(amount).monospacedDigit()
                .foregroundStyle(entry.effect.in > 0 ? AnyShapeStyle(.green) : AnyShapeStyle(.primary))
        }
        .contentShape(.rect)
    }

    private var amount: String {
        let e = entry.effect
        if e.in > 0 { return "+\(e.in.rupees)" }
        if e.out > 0 { return e.out.rupees }
        return e.spend > 0 ? e.spend.rupees : Heard.paise(entry.amount).rupees
    }

    private var detail: String? {
        let debts = entry.effect.debts
        let names = debts.map(\.name).formatted(.list(type: .and))
        switch entry.kind {
        case .spent, .received: return nil
        case .split:
            guard let first = debts.first else { return nil }
            let same = debts.allSatisfy { $0.paise == first.paise }
            if debts.count == 1 { return "\(first.name) owes you \(first.paise.rupees)" }
            return same ? "\(names) owe you \(first.paise.rupees) each"
                : "\(names) owe you \(debts.reduce(0) { $0 + $1.paise }.rupees)"
        case .theyPaid: return "\(names) paid, you owe \(entry.effect.spend.rupees)"
        case .lent: return "Lent to \(names)"
        case .borrowed: return "Borrowed from \(names)"
        case .gotBack: return "\(names) paid you back"
        case .paidBack: return "Paid back to \(names)"
        case .owesMe: return "\(names) owes you"
        case .iOwe: return "You owe \(names)"
        }
    }
}

struct SettingsView: View {
    @AppStorage(Settings.opening) private var opening = 0.0
    @AppStorage(Settings.goal) private var goal = 0.0
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                field("Money you started with", $opening)
                field("Save each month", $goal)
                Section {
                    Text("In iPhone Settings, open Accessibility, Touch, Back Tap, Double Tap and choose “Speak”.")
                } header: { Text("Open with a double tap") }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done", systemImage: "checkmark") { dismiss() } }
        }
    }

    private func field(_ name: String, _ value: Binding<Double>) -> some View {
        LabeledContent(name) {
            TextField("₹0", value: value, format: .currency(code: "INR").precision(.fractionLength(0)))
                .keyboardType(.numberPad).multilineTextAlignment(.trailing)
        }
    }
}
