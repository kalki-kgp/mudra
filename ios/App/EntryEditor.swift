import SwiftData
import SwiftUI

/// Fixes anything that was heard wrong.
struct EntryEditor: View {
    @Bindable var entry: Entry
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Amount", value: $entry.amount, format: .currency(code: "INR").precision(.fractionLength(0...2)))
                        .keyboardType(.decimalPad)
                        .font(.system(.largeTitle, design: .rounded, weight: .bold))
                    TextField("What for", text: $entry.title)
                }
                Section {
                    Picker("Type", selection: $entry.kind) { ForEach(Kind.allCases) { Text($0.name).tag($0) } }
                    Picker("Category", selection: $entry.category) { ForEach(Category.allCases) { Text($0.name).tag($0) } }
                    DatePicker("Day", selection: day, in: ...Date.now, displayedComponents: .date)
                }
                if entry.kind.needsPerson {
                    Section("People") {
                        ForEach(entry.people.indices, id: \.self) { i in
                            HStack {
                                TextField("Name", text: $entry.people[i].name)
                                if entry.kind == .split {
                                    TextField("Equal", value: $entry.people[i].share, format: .currency(code: "INR").precision(.fractionLength(0...2)))
                                        .keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                                }
                            }
                        }
                        .onDelete { entry.people.remove(atOffsets: $0) }
                        Button("Add person", systemImage: "plus") { entry.people.append(Person(name: "")) }
                    }
                }
                Button("Delete", role: .destructive) {
                    context.delete(entry)
                    dismiss()
                }
            }
            .navigationTitle("Edit")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done", systemImage: "checkmark") { dismiss() } }
            .onDisappear(perform: tidy)
        }
    }

    /// A bill that isn't shared any more keeps nobody's part, or the server would still share it.
    private func tidy() {
        entry.people.removeAll { $0.name.trimmingCharacters(in: .whitespaces).isEmpty }
        if !entry.kind.needsPerson { entry.people = [] }
        if entry.kind != .split, entry.kind != .theyPaid { (entry.heads, entry.myShare) = (nil, nil) }
    }

    private var day: Binding<Date> {
        Binding { Day.date(entry.day) } set: { entry.day = Day.text($0) }
    }
}
