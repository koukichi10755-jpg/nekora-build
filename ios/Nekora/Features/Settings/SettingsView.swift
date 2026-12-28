import SwiftUI

/// Settings screen — Hide Chat, Mute Voice, notifications, privacy, account.
struct SettingsView: View {
    @EnvironmentObject var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section("プライバシー / Privacy") {
                    Toggle("チャットを非表示 / Hide Chat", isOn: binding(key: \.hideChat))
                    Toggle("プロフィールを非公開 / Private profile", isOn: binding(key: \.privateProfile))
                    Toggle("通知 / Notifications", isOn: binding(key: \.notifications))
                }
                Section("ボイス / Voice") {
                    Toggle("ボイスチャットをミュート / Mute Voice", isOn: binding(key: \.muteVoice))
                }
                Section("アカウント / Account") {
                    NavigationLink(destination: AvatarView()) {
                        Label("アバター設定 / Avatar settings", systemImage: "person.crop.circle")
                    }
                    NavigationLink(destination: BlockedListView()) {
                        Label("ブロックリスト / Blocked users", systemImage: "person.fill.badge.minus")
                    }
                    NavigationLink(destination: ReportListView()) {
                        Label("通報履歴 / Reports", systemImage: "exclamationmark.bubble")
                    }
                    Button(role: .destructive) {
                        session.clear()
                    } label: {
                        Label("ログアウト / Logout", systemImage: "rectangle.portrait.and.arrow.right")
                    }
                }
                Section("バージョン / Version") {
                    HStack {
                        Text("Nekora iOS Client")
                        Spacer()
                        Text("v0.1.0").foregroundColor(.secondary)
                    }
                }
            }
            .navigationTitle("設定 / Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("完了 / Done") { dismiss() }
                }
            }
        }
    }

    private func binding(key: WritableKeyPath<UserSettings, Bool>) -> Binding<Bool> {
        Binding<Bool>(
            get: { session.user?.settings[keyPath: key] ?? false },
            set: { newValue in
                guard var u = session.user else { return }
                u.settings[keyPath: key] = newValue
                Task {
                    try? await APIClient.shared.post("/settings", token: session.token, body: [
                        "hideChat": u.settings.hideChat,
                        "muteVoice": u.settings.muteVoice,
                        "notifications": u.settings.notifications,
                        "privateProfile": u.settings.privateProfile
                    ])
                    await MainActor.run { session.user = u }
                }
            }
        )
    }
}

struct BlockedListView: View {
    @EnvironmentObject var session: SessionStore
    @State private var blocked: [String] = []
    var body: some View {
        List {
            ForEach(blocked, id: \.self) { id in
                HStack { Text(id).foregroundColor(.secondary); Spacer(); Image(systemName: "person.fill.badge.minus").foregroundColor(.red) }
            }
        }
        .navigationTitle("ブロック / Blocked")
        .task {
            if let t = session.token {
                if let d = try? await APIClient.shared.get("/block", token: t),
                   let resp = try? JSONDecoder().decode(BlockListResponse.self, from: d) {
                    blocked = resp.blocked
                }
            }
        }
    }
}

struct ReportListView: View {
    @EnvironmentObject var session: SessionStore
    var body: some View {
        Text("通報はサーバーに記録されます / Reports are recorded server-side")
            .foregroundColor(.secondary)
            .navigationTitle("通報 / Reports")
    }
}
