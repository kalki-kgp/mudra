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
            case .done: .success
            default: nil
            }
        }
        .task(id: conversation.state) {
            // A logged payment needs nothing more from the speaker, so the sheet leaves by itself.
            guard case .done(_, let did) = conversation.state, did.lines.isEmpty, did.question == nil else { return }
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
            case .done(let heard, let did):
                Text(heard).foregroundStyle(.secondary)
                if !did.added.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(did.added) { EntryRow(entry: $0).padding(.vertical, 10) }
                    }
                    .multilineTextAlignment(.leading)
                }
                ForEach(did.lines) { line in
                    VStack(spacing: 6) {
                        Text(line.title).font(.title2.weight(.semibold))
                        Text(line.more).foregroundStyle(.secondary)
                    }
                }
                if let question = did.question { Text(question).font(.title3.weight(.semibold)) }
            case .answered(let heard, let answer, let verdict):
                ScrollView {
                    VStack(spacing: 16) {
                        Text(heard).foregroundStyle(.secondary)
                        Text(answer).font(.title2.weight(.semibold)).textSelection(.enabled)
                        if let verdict { Working(verdict: verdict) }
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
                    case .done:
                        if conversation.takeBack != nil {
                            Button("Undo", systemImage: "arrow.uturn.backward") {
                                conversation.undo()
                                dismiss()
                            }
                            .buttonStyle(.glass)
                        }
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

/// The sums behind "can I buy it", as code worked them out.
private struct Working: View {
    let verdict: Verdict

    var body: some View {
        // The usual spending is an estimate, so paise beside it would only be noise. Without it the sum is exact.
        let whole = { (paise: Int) in verdict.restOfMonth == 0 ? paise : Int((Double(paise) / 100).rounded()) * 100 }
        let (inHand, price, left) = (whole(verdict.inHand), whole(verdict.price), whole(verdict.left))
        // Worked back from the rounded rows, so the column adds up to the rupee.
        let rest = inHand - price - left
        VStack(spacing: 10) {
            row("In hand now", inHand)
            row("If you buy it", -price)
            if rest != 0 { row("Your usual spending until month end", -rest) }
            Divider()
            row("Left on \(lastDay)", left).fontWeight(.semibold)
            if verdict.goal > 0 { row("Your savings goal", verdict.goal) }
            if let month = verdict.sooner { row("Pause the goal, and you can buy it in", month: month) }
            if let month = verdict.from {
                row(verdict.goal > 0 ? "Keep the goal, and you can buy it in" : "You can buy it in", month: month)
            }
        }
        .font(.subheadline)
        .multilineTextAlignment(.leading)
        .padding(.top, 8)
    }

    private func row(_ name: String, _ paise: Int) -> some View {
        LabeledContent(name) { Text(paise.rupees).monospacedDigit().foregroundStyle(.primary) }
    }

    private func row(_ name: String, month: String) -> some View {
        let day = try? Date("\(month)-01", strategy: .iso8601.year().month().day())
        return LabeledContent(name) { Text(day?.formatted(Self.month) ?? month).foregroundStyle(.primary) }
    }

    /// The day was read as midnight in Greenwich, so it is written that way too.
    private static let month = Date.FormatStyle(timeZone: .gmt).month(.wide).year()

    private var lastDay: String {
        let calendar = Calendar.current
        let end = calendar.dateInterval(of: .month, for: .now)?.end ?? .now
        return calendar.date(byAdding: .day, value: -1, to: end)!.formatted(.dateTime.day().month(.wide))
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
