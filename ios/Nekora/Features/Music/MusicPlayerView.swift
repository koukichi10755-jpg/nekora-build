import SwiftUI
import AVFoundation

/// Music player — original synthesised tracks with volume and play/pause,
/// linked to Emote (music-driven emote).
struct MusicPlayerView: View {
    @EnvironmentObject var session: SessionStore
    @State private var tracks: [Track] = []
    @State private var selected: Track?
    @State private var isPlaying = false
    @State private var volume: Float = 0.8
    @State private var error: String?
    @State private var player: AVAudioPlayer?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    SectionView(title: "音楽一覧 / Music tracks") {
                        ForEach(tracks) { t in
                            TrackRow(track: t, isSelected: selected?.id == t.id,
                                     isPlaying: isPlaying && selected?.id == t.id) {
                                select(t)
                            }
                        }
                    }

                    if let selected = selected {
                        VStack(spacing: 16) {
                            RoundedRectangle(cornerRadius: 16)
                                .fill(Color(hex: selected.color) ?? .blue.opacity(0.2))
                                .frame(height: 140)
                                .overlay(
                                    VStack(spacing: 6) {
                                        Image(systemName: "music.note").font(.system(size: 56)).foregroundColor(.white)
                                        Text(selected.title).font(.title2).fontWeight(.bold).foregroundColor(.white)
                                        Text(selected.artist).font(.subheadline).foregroundColor(.white.opacity(0.9))
                                    }
                                )
                            VStack(alignment: .leading, spacing: 12) {
                                HStack {
                                    Text("テンポ / BPM").font(.caption2).foregroundColor(.secondary)
                                    Spacer()
                                    Text("\(selected.bpm)").font(.subheadline).fontWeight(.semibold)
                                }
                                HStack {
                                    Text("スタイル / Style").font(.caption2).foregroundColor(.secondary)
                                    Spacer()
                                    Text(selected.style).font(.subheadline).fontWeight(.semibold)
                                }
                                HStack {
                                    Text("再生時間 / Duration").font(.caption2).foregroundColor(.secondary)
                                    Spacer()
                                    Text(String(format: "%.1f s", selected.durationSec)).font(.subheadline).fontWeight(.semibold)
                                }
                            }
                            .padding()

                            Button(action: { togglePlay() }) {
                                Image(systemName: isPlaying ? "pause.circle.fill" : "play.circle.fill")
                                    .font(.system(size: 56))
                                    .foregroundColor(.green)
                            }

                            VStack(alignment: .leading, spacing: 6) {
                                Text("ボリューム / Volume").font(.caption2).foregroundColor(.secondary)
                                Slider(value: $volume, in: 0...1) { editing in
                                    if !editing { setVolume(volume) }
                                }
                            }
                            .padding(.top, 8)
                        }
                        .padding()
                    }

                    Spacer(minLength: 30)
                }
            }
            .navigationTitle("音楽 / Music")
            .navigationBarTitleDisplayMode(.inline)
        }
        .task { await loadTracks() }
    }

    private func loadTracks() async {
        guard let token = sessionToken else { return }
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

    private var sessionToken: String? { session.token }

    private func select(_ track: Track) {
        selected = track
        play(track)
    }

    private func play(_ track: Track) {
        player?.stop()
        guard let url = URL(string: "http://localhost:8080" + (track.streamUrl ?? "/music/\(track.id).mp3")) else { return }
        do {
            player = try AVAudioPlayer(contentsOf: url)
            player?.volume = volume
            player?.numberOfLoops = -1
            player?.play()
            isPlaying = true
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func togglePlay() {
        if isPlaying { player?.pause() } else { player?.play() }
        isPlaying.toggle()
    }

    private func setVolume(_ v: Float) {
        player?.volume = v
    }
}

struct TrackRow: View {
    var track: Track
    var isSelected: Bool
    var isPlaying: Bool
    var onSelect: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: isPlaying ? "music.note.fill" : "music.note")
                .foregroundColor(isPlaying ? .green : .secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(track.title).font(.subheadline).fontWeight(.semibold)
                Text("\(track.artist) · \(track.bpm) BPM · \(track.style)").font(.caption).foregroundColor(.secondary)
            }
            Spacer()
            if isSelected {
                Image(systemName: isPlaying ? "pause.fill" : "play.fill").foregroundColor(.green)
            } else {
                Image(systemName: "chevron.right").foregroundColor(.secondary)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: onSelect)
        .padding(.vertical, 4)
    }
}
