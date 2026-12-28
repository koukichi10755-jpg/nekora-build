import SwiftUI

/// Voice settings — Mute Voice toggle and per-user voice signaling state.
struct VoiceView: View {
    @EnvironmentObject var session: SessionStore
    @State private var muted: Bool = false
    @State private var participants: [String: VoiceState] = [:]

    var body: some View {
        NavigationStack {
            List {
                Section("ボイスチャット / Voice chat") {
                    HStack {
                        Image(systemName: muted ? "mic.slash.fill" : "mic.fill")
                            .foregroundColor(muted ? .red : .green)
                        Text(muted ? "ミュート中 / Muted" : "ボイス有効 / Voice on")
                            .font(.headline)
                        Spacer()
                        Toggle("", isOn: $muted)
                            .onChange(of: muted) { newValue in
                                Task {
                                    guard let token = session.token else { return }
                                    try? await APIClient.shared.post("/settings", token: token, body: [
                                        "hideChat": session.user?.settings.hideChat ?? false,
                                        "muteVoice": newValue,
                                        "notifications": session.user?.settings.notifications ?? true,
                                        "privateProfile": session.user?.settings.privateProfile ?? false
                                    ])
                                    if var u = session.user { u.settings.muteVoice = newValue; session.user = u }
                                }
                            }
                        .toggleStyle(.switch)
                    }
                    Text("サーバー上でもミュート状態を保持 / Mute state is kept server-side")
                        .font(.caption).foregroundColor(.secondary)
                }
                Section("参加者 / Participants") {
                    ForEach(Array(participants.keys), id: \.self) { id in
                        HStack {
                            Image(systemName: (participants[id]?.muted ?? false) ? "speaker.fill" : "speaker.wave.3.fill")
                                .foregroundColor(.green)
                            Text(id).font(.subheadline)
                            Spacer()
                            if participants[id]?.muted == true {
                                Image(systemName: "speaker.slash.fill").foregroundColor(.red)
                            }
                        }
                    }
                    .onDelete(perform: deleteParticipant)
                }
                Section("安全 / Safety") {
                    Button(action: {}) {
                        Label("ボイスチャット通報 / Report voice abuse", systemImage: "exclamationmark.bubble")
                    }
                    .foregroundColor(.red)
                }
            }
            .navigationTitle("ボイス / Voice")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("完了 / Done") { }
                }
            }
        }
    }

    private func deleteParticipant(at offsets: IndexSet) {
        // placeholder — real removal via block/report
    }
}

struct VoiceState: Codable {
    var muted: Bool = false
    var speaking: Bool = false
}
