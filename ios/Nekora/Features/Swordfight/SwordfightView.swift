import SwiftUI
import SceneKit

/// Swordfight 3D arena — launch flow step 6→7 (green Play → ゲーム開始).
/// Authoritative multiplayer over WebSocket; local input drives the local player,
/// the server simulates hit/respawn/scoring.
struct SwordfightView: View {
    @EnvironmentObject var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    let game: Game
    @StateObject private var scene = SwordScene()
    @State private var ws: WebSocketClient?
    @State private var showingEnd = false
    @State private var matchResult: MatchEnd?
    @State private var error: String?

    var body: some View {
        ZStack(alignment: .bottom) {
            SceneView(scene: scene.scene, options: [.allowsCameraControl, .autoenablesDefaultLighting])
                .ignoresSafeArea()
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { value in
                            let dx = Float(value.translation.width) * 0.005
                            let dz = Float(value.translation.height) * 0.005
                            scene.move(x: dx, z: dz, yaw: -dx)
                        }
                        .onEnded { _ in scene.stop() }
                )
            VStack {
                HStack {
                    Text("\(scene.localKills) kills · \(scene.localDeaths) deaths")
                        .font(.headline).padding(6).background(Color.black.opacity(0.45)).foregroundColor(.white).cornerRadius(8)
                    Spacer()
                    Text("ラウンド \(scene.round) / \(scene.modeName)")
                        .font(.headline).padding(6).background(Color.black.opacity(0.45)).foregroundColor(.white).cornerRadius(8)
                }
                .padding()
                Spacer()
                if scene.localAlive {
                    Button(action: swing) {
                        Image(systemName: "sword.fill")
                            .font(.system(size: 44))
                            .foregroundColor(.green)
                            .frame(width: 80, height: 80)
                            .background(Color.black.opacity(0.35))
                            .cornerRadius(40)
                    }
                    .padding(.bottom, 30)
                } else {
                    Text("リスポーンまで \(scene.respawnRemaining) 秒 / Respawning…")
                        .font(.headline).padding(8).background(Color.black.opacity(0.45)).foregroundColor(.white).cornerRadius(8)
                        .padding(.bottom, 40)
                }
            }
            if showingEnd, let r = matchResult {
                Color.black.opacity(0.5).ignoresSafeArea()
                VStack(spacing: 16) {
                    Text("試合終了 / Match over").font(.title2).fontWeight(.bold)
                    Text("\(r.winnerName ?? "誰も / nobody") が勝利 / won").font(.headline)
                    Button(action: { showingEnd = false }) {
                        Text("ロビーに戻る / Back to lobby").font(.headline)
                            .frame(maxWidth: .infinity).padding()
                            .background(Color.green).foregroundColor(.white).cornerRadius(12)
                    }
                }
                .padding(40)
                .background(Color(.systemBackground)).cornerRadius(20)
                .padding()
            }
        }
        .navigationTitle("Swordfight")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button("終了 / Leave") {
                    ws?.disconnect()
                    dismiss()
                }
            }
        }
        .task { await connect() }
        .onDisappear { ws?.disconnect() }
    }

    private func connect() async {
        guard let token = session.token else { return }
        ws = WebSocketClient(token: token, onText: { text in
            Task { await handle(text) }
        })
        ws?.connect()
        // join room
        let msg: [String: Any] = ["type": "game.join", "payload": ["modeId": "classic"]]
        if let data = try? JSONSerialization.data(withJSONObject: msg) { ws?.send(data: data) }
    }

    private func handle(_ text: String) async {
        guard let data = text.data(using: .utf8),
              let env = try? JSONDecoder().decode(WSEnvelope.self, from: data) else { return }
        switch env.type {
        case "room.state":
            await MainActor.run { scene.applyState(env.payload) }
        case "room.kill":
            await MainActor.run { scene.applyKill(env.payload) }
        case "round.start":
            await MainActor.run { scene.applyRoundStart(env.payload) }
        case "round.end":
            await MainActor.run { scene.applyRoundEnd(env.payload) }
        case "match.end":
            await MainActor.run {
                if let payload = env.payload,
                   let data = try? JSONSerialization.data(withJSONObject: payload),
                   let result = try? JSONDecoder().decode(MatchEnd.self, from: data) {
                    self.matchResult = result
                } else {
                    self.matchResult = MatchEnd(winnerId: nil, winnerName: nil, scores: [:])
                }
                self.showingEnd = true
            }
        case "room.emote":
            await MainActor.run { scene.applyEmote(env.payload) }
        case "coins.update":
            await MainActor.run { scene.applyCoins(env.payload) }
        case "error":
            await MainActor.run { self.error = (env.payload?["message"] as? String) ?? String(describing: env.payload ?? [:]) }
        default: break
        }
    }

    private func swing() {
        scene.swing()
        let msg: [String: Any] = ["type": "game.input", "payload": ["type": "swing"]]
        if let data = try? JSONSerialization.data(withJSONObject: msg) { ws?.send(data: data) }
    }
}

struct MatchEnd: Decodable {
    var winnerId: String?
    var winnerName: String?
    var scores: [String: [String: Int]]
}
