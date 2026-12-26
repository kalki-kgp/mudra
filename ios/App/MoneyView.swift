import SwiftData
import SwiftUI

struct MoneyView: View {
    @Query(sort: [SortDescriptor(\Entry.day, order: .reverse), SortDescriptor(\Entry.created, order: .reverse)])
    private var entries: [Entry]
    @Environment(\.modelContext) private var context
    @AppStorage(Settings.opening) private var opening: Double?
    @AppStorage(Settings.goal) private var goal = 0.0
    @AppStorage(Settings.aim) private var aim: Aim?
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
                Text(entries.inHand(opening: opening ?? 0).rupees)
                    .font(.system(size: 46, weight: .bold, design: .rounded))
                    .minimumScaleFactor(0.5).lineLimit(1)
                    .contentTransition(.numericText())
                    .accessibilityIdentifier("inHand")
            }
            HStack(spacing: 32) {
                figure("Spent this month", month.spend)
                figure("Earned this month", month.income)
            }
            if let aim {
                Text("\(aim.title): \(Heard.paise(aim.amount).rupees) by \(aim.month). That takes \(Heard.paise(goal).rupees) a month.")
                    .font(.subheadline)
            }
            if !entries.isEmpty, !entries.knowsMoney(Chosen(opening: opening, goal: goal, aim: aim)) {
                Button("Say how much money you have now, or set it here. Then Mudra can tell what you can afford.") { showsSettings = true }
                    .font(.subheadline).multilineTextAlignment(.leading)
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

    private var detail: String? { entry.detail }
}

struct SettingsView: View {
    @Query private var entries: [Entry]
    @AppStorage(Settings.opening) private var opening: Double?
    @AppStorage(Settings.goal) private var goal = 0.0
    @AppStorage(Settings.aim) private var aim: Aim?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                field("Money you have now", hand)
                field("Save each month", monthly)
                Section {
                    Text("In iPhone Settings, open Accessibility, Touch, Back Tap, Double Tap and choose “Speak”.")
                } header: { Text("Open with a double tap") }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done", systemImage: "checkmark") { dismiss() } }
        }
    }

    /// Entries keep counting from here, so the money before them is what makes today's figure right.
    private var hand: Binding<Double?> {
        Binding {
            entries.knowsMoney(Chosen(opening: opening, goal: goal, aim: aim)) ? Double(entries.inHand(opening: opening ?? 0)) / 100 : nil
        } set: { new in
            if let new { opening = Double(Heard.paise(new) - entries.inHand(opening: 0)) / 100 }
        }
    }

    /// A goal typed here replaces the one worked out from what they are saving for.
    private var monthly: Binding<Double?> {
        Binding { goal == 0 ? nil : goal } set: { new in
            if new ?? 0 != goal { aim = nil }
            goal = new ?? 0
        }
    }

    private func field(_ name: String, _ value: Binding<Double?>) -> some View {
        LabeledContent(name) {
            TextField("₹0", value: value, format: .currency(code: "INR").precision(.fractionLength(0...2)))
                .keyboardType(.decimalPad).multilineTextAlignment(.trailing)
        }
    }
}
