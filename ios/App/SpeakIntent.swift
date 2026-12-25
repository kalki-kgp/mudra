import AppIntents
import Observation

/// Lets Back Tap, the Action button or Siri open the app already listening.
@Observable final class Door {
    static let shared = Door()
    var wantsToSpeak = false
}

struct SpeakIntent: AppIntent {
    static let title: LocalizedStringResource = "Speak to Mudra"
    static let description = IntentDescription("Opens Mudra, already listening.")
    static let supportedModes: IntentModes = .foreground

    @MainActor func perform() async throws -> some IntentResult {
        Door.shared.wantsToSpeak = true
        return .result()
    }
}

struct MudraShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: SpeakIntent(), phrases: ["Speak to \(.applicationName)", "Log money in \(.applicationName)"],
                    shortTitle: "Speak", systemImageName: "mic.fill")
    }
}
