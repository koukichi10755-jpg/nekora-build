import SwiftUI

/// AI Emote generator — choose an original track + style, the server generates an
/// original dance routine locked to the tempo (no existing choreography copied).
struct AIDanceView: View {
    @EnvironmentObject var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    @State private var tracks: [Track] = []
    @State private var selectedTrackId: String?
    @State private var selectedStyle: String = "groove"
    @State private var generatedId: String?
    @State private var generatedName = ""
    @State private var generating = false
    @State private var error: String?

    let styles = ["groove", "spin", "robot", "wave", "funk"]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    SectionView(title: "音楽を選択 / Choose music") {
                        ForEach(tracks) { t in
                            TrackPickRow(track: t, selected: selectedTrackId == t.id) {
                                selectedTrackId = t.id
                            }
                        }
                    }

                    SectionView(title: "ダンススタイル / Dance style") {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 12) {
                                ForEach(styles, id: \.self) { s in
                                    StylePill(style: s, selected: selectedStyle == s) {
                                        selectedStyle = s
                                    }
                                }
                            }
                            .padding(.horizontal)
                        }
                    }

                    HStack {
                        Text("エモート名 / Emote name").font(.caption2).foregroundColor(.secondary)
                        TextField("AI ダンス", text: $generatedName).textFieldStyle(.roundedBorder)
                    }
                    .padding(.horizontal)

                    Button { Task { await generate() } } label: {
                        HStack {
                            if generating { ProgressView() }
                            Text("AI エモートを生成 / Generate AI emote")
                        }
                        .frame(maxWidth: .infinity)
                        .padding()
                        .background(Color.purple)
                        .foregroundColor(.white)
                        .cornerRadius(12)
                    }
                    .disabled(generating || selectedTrackId == nil)

                    if let generatedId = generatedId {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("生成完了 / Generated").font(.headline)
                            HStack {
                                Image(systemName: "figure.dance").foregroundColor(.purple)
                                VStack(alignment: .leading) {
                                    Text(generatedName.isEmpty ? "AI Emote" : generatedName).font(.subheadline).fontWeight(.semibold)
                                    Text("\(selectedStyle) · \(tracks.first(where: { $0.id == selectedTrackId })?.bpm ?? 0) BPM").font(.caption).foregroundColor(.secondary)
                                }
                                Spacer()
                                Button("購入 / Buy (150 Coin)") {
                                    Task { await buyAiEmote(id: generatedId) }
                                }
                                .font(.caption).foregroundColor(.green)
                            }
                        }
                        .padding()
                        .background(Color.purple.opacity(0.1))
                        .cornerRadius(10)
                        .padding(.horizontal)
                    }

                    if let error = error {
                        Text(error).foregroundColor(.red).font(.caption).padding(.horizontal)
                    }

                    Spacer(minLength: 30)
                }
            }
            .navigationTitle("AI エモート生成 / AI Emote")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("完了 / Done") { dismiss() }
                }
            }
        }
        .task { await loadTracks() }
    }

    private func loadTracks() async {
        guard let token = session.token else { return }
        do {
            let data = try await APIClient.shared.get("/music", token: token)
            let resp = try JSONDecoder().decode(MusicListResponse.self, from: data)
            await MainActor.run { self.tracks = resp.tracks }
        } catch let e as APIError {
            await MainActor.run { self.error = e.errorDescription ?? e.localizedDescription }
        } catch {
            await MainActor.run { self.error = error.localizedDescription }
        }
    }

    private func generate() async {
        guard let trackId = selectedTrackId, let token = session.token else { return }
        generating = true
        error = nil
        do {
            let data = try await APIClient.shared.post("/emotes/ai", token: token, body: [
                "trackId": trackId,
                "style": selectedStyle,
                "name": generatedName.isEmpty ? NSNull() : generatedName,
                "price": 150
            ])
            let resp = try JSONDecoder().decode(CreateAiEmoteResponse.self, from: data)
            await MainActor.run {
                self.generating = false
                self.generatedId = resp.emote.id
                if resp.emote.name.isEmpty { self.generatedName = resp.emote.name }
                // auto-own it: refresh shop state handled on next emote view open
            }
        } catch let e as APIError {
            await MainActor.run { self.generating = false; self.error = e.errorDescription ?? e.localizedDescription }
        } catch {
            await MainActor.run { self.generating = false; self.error = error.localizedDescription }
        }
    }

    private func buyAiEmote(id: String) async {
        // AI-generated emotes are free for their creator (server marks owned).
        // If priced, it's a normal purchase; here creator-owned so just refresh.
        guard let token = session.token else { return }
        do {
            _ = try await APIClient.shared.post("/emotes/\(id)/purchase", token: token)
            // handled server-side as owned for creator
        } catch { /* ignore purchase errors for creator-owned */ }
    }
}

struct TrackPickRow: View {
    var track: Track
    var selected: Bool
    var onSelect: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "music.note")
                .foregroundColor(selected ? .purple : .secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(track.title).font(.subheadline).fontWeight(.semibold)
                Text("\(track.artist) · \(track.bpm) BPM · \(track.mood)").font(.caption).foregroundColor(.secondary)
            }
            Spacer()
            if selected {
                Image(systemName: "checkmark.circle.fill").foregroundColor(.purple)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: onSelect)
        .padding(.vertical, 4)
        .padding(.horizontal)
    }
}

struct StylePill: View {
    var style: String
    var selected: Bool
    var onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            Text(style.capitalized)
                .font(.subheadline).fontWeight(.semibold)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .background(selected ? Color.purple : Color(.systemGray6))
                .foregroundColor(selected ? .white : .primary)
                .cornerRadius(10)
        }
    }
}
