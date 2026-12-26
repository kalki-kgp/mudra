import SwiftData
import SwiftUI

@main struct MudraApp: App {
    private let container: ModelContainer
    @State private var conversation: Conversation

    init() {
        do {
            container = try ModelContainer(for: Entry.self)
        } catch {
            fatalError("The book could not be opened: \(error)")
        }
        #if DEBUG
        Demo.fillIfAsked(container.mainContext)
        #endif
        _conversation = State(initialValue: Conversation(context: container.mainContext))
    }

    var body: some Scene {
        WindowGroup {
            RootView().environment(conversation)
        }
        .modelContainer(container)
    }
}

struct RootView: View {
    @Environment(Conversation.self) private var conversation
    @Environment(\.scenePhase) private var phase
    @State private var door = Door.shared
    @State private var showsTurn = false

    var body: some View {
        TabView {
            Tab("Money", systemImage: "indianrupeesign.circle") { MoneyView() }
            Tab("People", systemImage: "person.2") { PeopleView() }
            Tab("Insights", systemImage: "chart.bar") { InsightsView(ask: ask) }
        }
        .tabViewBottomAccessory {
            Button(action: speak) {
                Label("Speak", systemImage: "mic.fill")
                    .font(.headline)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .foregroundStyle(.tint)
            .accessibilityIdentifier("speak")
        }
        .sheet(isPresented: $showsTurn, onDismiss: conversation.stop) {
            TurnView(again: conversation.listen)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .onChange(of: door.wantsToSpeak, initial: true) { _, wants in
            guard wants else { return }
            door.wantsToSpeak = false
            speak()
        }
        .onOpenURL { url in
            if url.host() == "speak" { speak() }
        }
        .alert("You said this offline", isPresented: Binding(get: { !conversation.late.isEmpty && !showsTurn }, set: { if !$0 { conversation.late = [] } })) {
        } message: {
            Text(conversation.late.joined(separator: "\n\n"))
        }
        .onChange(of: phase, initial: true) { _, phase in
            if phase == .active { Task { await conversation.catchUp() } }
        }
        #if DEBUG
        .task {
            if let text = UserDefaults.standard.string(forKey: "ask") { ask(text) }
        }
        #endif
    }

    private func speak() {
        showsTurn = true
        conversation.listen()
    }

    private func ask(_ text: String) {
        showsTurn = true
        conversation.send(text)
    }
}
