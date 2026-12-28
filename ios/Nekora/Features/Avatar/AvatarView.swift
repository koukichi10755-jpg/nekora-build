import SwiftUI
import UIKit

/// Avatar settings — pick from local preset or best-effort Roblox public lookup.
struct AvatarView: View {
    @EnvironmentObject var session: SessionStore
    @State private var avatar: Avatar = Avatar()
    @State private var robloxId = ""
    @State private var lookupStatus = ""
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Roblox ユーザーIDから取得 / Look up by Roblox UserID") {
                    HStack {
                        TextField("UserID", text: $robloxId)
                            .textFieldStyle(.roundedBorder)
                            .keyboardType(.numberPad)
                        Button("取得 / Look up") { performLookup() }
                            .disabled(robloxId.isEmpty)
                    }
                    if !lookupStatus.isEmpty {
                        Text(lookupStatus).font(.caption).foregroundColor(.secondary)
                    }
                }
                Section("外観 / Appearance") {
                    ColorPicker("ボディ / Body", selection: colorBinding(\.bodyColor))
                    ColorPicker("シャツ / Shirt", selection: colorBinding(\.shirtColor))
                    ColorPicker("帽子 / Hat", selection: colorBinding(\.hatColor))
                    Picker("フェイス / Face", selection: Binding(get: { avatar.face }, set: { avatar.face = $0 })) {
                        ForEach(["smile", "cool", "cat", "wink"], id: \.self) { Text($0.capitalized) }
                    }
                }
                Section("保存 / Save") {
                    Button(action: saveAvatar) {
                        HStack { Spacer(); Text(saving ? "保存中 / Saving…" : "保存 / Save"); Spacer() }
                    }
                    .disabled(saving)
                }
            }
            .navigationTitle("アバター / Avatar")
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { avatar = session.user?.avatar ?? Avatar() }
        }
    }

    private func colorBinding(_ keyPath: WritableKeyPath<Avatar, String>) -> Binding<Color> {
        Binding<Color>(
            get: { Color(hex: avatar[keyPath: keyPath]) ?? .blue },
            set: { newValue in
                var ui = UIColor(newValue)
                var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
                ui.getRed(&r, green: &g, blue: &b, alpha: &a)
                var newAvatar = avatar
                newAvatar[keyPath: keyPath] = String(format: "#%02X%02X%02X", Int(r*255), Int(g*255), Int(b*255))
                avatar = newAvatar
            }
        )
    }

    private func performLookup() {
        Task {
            guard let token = session.token else { return }
            do {
                let data = try await APIClient.shared.get("/avatar/lookup?userId=\(robloxId)", token: token)
                if let resp = try? JSONDecoder().decode(RobloxLookupResponse.self, from: data),
                   var av = resp.avatar {
                    av.username = robloxId.isEmpty ? "" : robloxId
                    await MainActor.run {
                        self.avatar = av
                        self.lookupStatus = resp.source == "roblox" ? "公開アバターを取得 / Public avatar loaded" : "取得できませんでした / Lookup unavailable"
                    }
                } else {
                    await MainActor.run { self.lookupStatus = "取得できませんでした / Lookup unavailable" }
                }
            } catch {
                await MainActor.run { self.lookupStatus = "エラー: \(error.localizedDescription)" }
            }
        }
    }

    private func saveAvatar() {
        saving = true
        Task {
            do {
                let data = try await APIClient.shared.post("/avatar", token: session.token, body: [
                    "bodyColor": avatar.bodyColor,
                    "shirtColor": avatar.shirtColor,
                    "hatColor": avatar.hatColor,
                    "face": avatar.face,
                    "username": avatar.username
                ])
                if let resp = try? JSONDecoder().decode([String: Avatar].self, from: data),
                   var u = session.user {
                    u.avatar = resp["avatar"]
                    await MainActor.run { session.user = u; saving = false }
                }
            } catch {
                await MainActor.run { saving = false }
            }
        }
    }
}
