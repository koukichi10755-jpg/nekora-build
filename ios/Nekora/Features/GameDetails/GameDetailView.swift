import SwiftUI

/// Game details screen — step 5 of the launch flow.
/// Tapping the green Play button starts Swordfight (3D arena multiplayer).
struct GameDetailView: View {
    @EnvironmentObject var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    let game: Game
    @State private var showPlay = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                RoundedRectangle(cornerRadius: 16)
                    .fill(Color(hex: game.thumbnailColor) ?? .green.opacity(0.25))
                    .frame(height: 200)
                    .overlay(
                        VStack(spacing: 8) {
                            Image(systemName: "gamecontroller.fill").font(.system(size: 60)).foregroundColor(.white)
                            Text(game.title).font(.title2).fontWeight(.bold).foregroundColor(.white)
                            Text(game.category).font(.subheadline).foregroundColor(.white.opacity(0.85))
                        }
                    )
                VStack(alignment: .leading, spacing: 12) {
                    Text(game.title).font(.title2).fontWeight(.bold).padding(.horizontal)
                    Text(game.description).font(.body).padding(.horizontal).foregroundColor(.secondary)

                    HStack(spacing: 16) {
                        StatBadge(label: "プレイヤー / Players", value: "\(game.maxPlayers)")
                        StatBadge(label: "モード / Mode", value: game.mode)
                        StatBadge(label: "評価 / Rating", value: String(format: "%.1f", game.rating))
                    }
                    .padding(.horizontal)

                    Divider().padding(.horizontal)

                    // Green Play button — the launch-flow gate
                    Button(action: { showPlay = true }) {
                        Text("Play")
                            .font(.headline).fontWeight(.bold)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 18)
                            .background(Color.green)
                            .foregroundColor(.white)
                            .cornerRadius(14)
                            .shadow(color: Color.green.opacity(0.35), radius: 8, x: 0, y: 4)
                    }
                    .padding(.horizontal)
                    .padding(.top, 8)
                    .fullScreenCover(isPresented: $showPlay) {
                        SwordfightView(game: game)
                    }
                }
                .padding(.top, 12)
                Spacer(minLength: 30)
            }
        }
        .navigationTitle(game.title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct StatBadge: View {
    var label: String
    var value: String
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption2).foregroundColor(.secondary)
            Text(value).font(.subheadline).fontWeight(.semibold)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(Color(.systemGray6))
        .cornerRadius(8)
    }
}
