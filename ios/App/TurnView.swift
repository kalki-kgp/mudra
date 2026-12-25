import SwiftUI

/// The sheet where one sentence is heard and answered.
struct TurnView: View {
    let again: () -> Void

    @Environment(Conversation.self) private var conversation
    @Environment(\.dismiss) private var dismiss
    @State private var typing = false
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 24) {
            Spacer(minLength: 0)
            content
            Spacer(minLength: 0)
            controls
        }
        .multilineTextAlignment(.center)
        .padding(24)
        .frame(maxWidth: .infinity)
        .animation(.smooth, value: conversation.state)
        .sensoryFeedback(trigger: conversation.state) { _, new in
            switch new {
            case .listening: .impact
            case .logged: .success
            default: nil
            }
        }
        .task(id: conversation.state) {
            // A logged payment needs nothing more from the speaker, so the sheet leaves by itself.
            guard case .logged = conversation.state else { return }
            try? await Task.sleep(for: .seconds(5))
            if !Task.isCancelled { dismiss() }
        }
    }

    @ViewBuilder private var content: some View {
        if typing {
            TextField("Auto 80, or a question", text: $text, axis: .vertical)
                .font(.title2)
                .focused($focused)
                .submitLabel(.send)
                .onSubmit(send)
                .accessibilityIdentifier("typed")
        } else {
            switch conversation.state {
            case .idle: EmptyView()
            case .listening:
                Bars(level: conversation.recorder.level).frame(height: 88)
            case .thinking:
                ProgressView().controlSize(.large)
            case .logged(let heard, let entries):
                Text(heard).foregroundStyle(.secondary)
                VStack(spacing: 0) {
                    ForEach(entries) { EntryRow(entry: $0).padding(.vertical, 10) }
                }
                .multilineTextAlignment(.leading)
            case .answered(let heard, let answer):
                ScrollView {
                    VStack(spacing: 16) {
                        Text(heard).foregroundStyle(.secondary)
                        Text(answer).font(.title2.weight(.semibold)).textSelection(.enabled)
                    }
                }
                .scrollBounceBehavior(.basedOnSize)
            case .message(let message):
                Text(message).font(.title3)
            case .waiting:
                Text("Saved. It will be added when you’re online.").font(.title3)
            }
        }
    }

    @ViewBuilder private var controls: some View {
        GlassEffectContainer {
            HStack(spacing: 16) {
                if typing {
                    Button("Send", action: send).buttonStyle(.glassProminent)
                        .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
                } else {
                    switch conversation.state {
                    case .listening:
                        Button("Type", systemImage: "keyboard") {
                            conversation.stop()
                            typing = true
                            focused = true
                        }
                        .labelStyle(.iconOnly).buttonStyle(.glass)
                        Button("Done", action: conversation.recorder.finish).buttonStyle(.glassProminent)
                    case .logged(_, let entries):
                        Button("Undo", systemImage: "arrow.uturn.backward") {
                            conversation.undo(entries)
                            dismiss()
                        }
                        .buttonStyle(.glass)
                        speakAgain
                    case .answered, .message, .waiting: speakAgain
                    case .idle, .thinking: EmptyView()
                    }
                }
            }
            .controlSize(.large)
        }
        .frame(minHeight: 50)
    }

    private var speakAgain: some View {
        Button("Speak", systemImage: "mic.fill", action: again).buttonStyle(.glassProminent)
    }

    private func send() {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !said.isEmpty else { return }
        typing = false
        text = ""
        conversation.send(said)
    }
}

/// Moves with the voice, so it is clear the phone is hearing it.
private struct Bars: View {
    var level: Double
    private let shape: [Double] = [0.35, 0.6, 0.85, 1, 0.85, 0.6, 0.35]

    var body: some View {
        HStack(spacing: 8) {
            ForEach(shape.indices, id: \.self) { i in
                Capsule().fill(.tint).frame(width: 9, height: 12 + 76 * level * shape[i])
            }
        }
        .animation(.easeOut(duration: 0.12), value: level)
        .accessibilityLabel("Listening")
    }
}
