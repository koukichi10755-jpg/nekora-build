import SwiftUI

/// Emote shop — browse owned/purchasable emotes, buy with Coins, equip.
struct EmoteListView: View {
    @EnvironmentObject var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    @State private var items: [EmoteShopItem] = []
    @State private var isLoading = false
    @State private var error: String?
    @State private var purchasedId: String?

    var body: some View {
        NavigationStack {
            List {
                if let error = error {
                    Section {
                        Text(error).foregroundColor(.red).font(.caption)
                    }
                }
                ForEach(items) { item in
                    EmoteRow(item: item, onBuy: {
                        purchasedId = item.id
                        Task { await buy(emoteId: item.id) }
                    }, onEquip: {
                        Task { await equip(emoteId: item.id) }
                    })
                }
            }
            .navigationTitle("エモートショップ / Emote Shop")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("完了 / Done") { dismiss() }
                }
            }
        }
        .task { await load() }
    }

    private func load() async {
        isLoading = true
        defer { isLoading = false }
        guard let token = session.token else { return }
        do {
            let data = try await APIClient.shared.get("/emotes", token: token)
            let resp = try JSONDecoder().decode(EmotesResponse.self, from: data)
            await MainActor.run { self.items = resp.emotes }
        } catch let e as APIError {
            await MainActor.run { self.error = e.errorDescription ?? e.localizedDescription }
        } catch {
            await MainActor.run { self.error = error.localizedDescription }
        }
    }

    private func buy(emoteId: String) async {
        guard let token = session.token else { return }
        do {
            let data = try await APIClient.shared.post("/emotes/\(emoteId)/purchase", token: token)
            let resp = try JSONDecoder().decode(PurchaseResponse.self, from: data)
            await MainActor.run {
                session.coins = resp.balance
                if let idx = items.firstIndex(where: { $0.id == emoteId }) {
                    items[idx].owned = true
                }
                self.purchasedId = nil
            }
        } catch let e as APIError {
            await MainActor.run {
                self.error = e.errorDescription ?? e.localizedDescription
                self.purchasedId = nil
            }
        } catch {
            await MainActor.run { self.error = error.localizedDescription; self.purchasedId = nil }
        }
    }

    private func equip(emoteId: String) async {
        guard let token = session.token else { return }
        do {
            let data = try await APIClient.shared.post("/emotes/equip", token: token, body: ["emoteId": emoteId])
            let resp = try JSONDecoder().decode(EquipResponse.self, from: data)
            await MainActor.run {
                session.user?.equippedEmote = resp.equippedEmote
                for i in items.indices { items[i].equipped = items[i].id == emoteId }
            }
        } catch let e as APIError {
            await MainActor.run { self.error = e.errorDescription ?? e.localizedDescription }
        } catch {
            await MainActor.run { self.error = error.localizedDescription }
        }
    }
}

struct EmoteRow: View {
    var item: EmoteShopItem
    var onBuy: () -> Void
    var onEquip: () -> Void

    var body: some View {
        HStack(spacing: 14) {
            RoundedRectangle(cornerRadius: 8)
                .fill(Color(hex: "#" + String(format: "%06X", Int.random(in: 0...0xFFFFFF))) ?? .purple)
                .frame(width: 56, height: 56)
                .overlay(Image(systemName: "figure.dance").foregroundColor(.white))
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(item.name).font(.subheadline).fontWeight(.semibold)
                    if item.builtin { Text(" Nekora").font(.caption2).foregroundColor(.green) }
                    if item.author == "AI" { Text(" AI 生成 / AI").font(.caption2).foregroundColor(.purple) }
                }
                Text(item.description).font(.caption).foregroundColor(.secondary)
                HStack(spacing: 8) {
                    Text("\(item.bpm) BPM").font(.caption2).foregroundColor(.secondary)
                    Text("\(item.style)").font(.caption2).foregroundColor(.blue)
                }
            }
            Spacer()
            if item.equipped {
                Label("装備済み / Equipped", systemImage: "checkmark.circle.fill")
                    .font(.caption).foregroundColor(.green)
            } else if item.owned {
                Button(action: onEquip) {
                    Text("装備 / Equip").font(.caption).fontWeight(.semibold)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Color.green.opacity(0.15)).foregroundColor(.green)
                        .cornerRadius(6)
                }
            } else if item.price == 0 {
                Button(action: onBuy) {
                    Text("無料 / Free").font(.caption).fontWeight(.semibold)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Color.blue.opacity(0.15)).foregroundColor(.blue)
                        .cornerRadius(6)
                }
            } else {
                Button(action: onBuy) {
                    Text("\(item.price) Coin").font(.caption).fontWeight(.semibold)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Color.orange.opacity(0.15)).foregroundColor(.orange)
                        .cornerRadius(6)
                }
            }
        }
        .padding(.vertical, 4)
    }
}
