import SwiftUI

/// Real-time chat room with Hide Chat / block enforcement (via WS + server filter).
struct ChatView: View {
    @EnvironmentObject var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    @State private var messages: [ChatMessage] = []
    @State private var input = ""
    @State private var ws: WebSocketClient?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollViewReader { proxy in
                    ScrollView {
                        ForEach(messages) { m in
                            MessageRow(message: m)
                        }
                    }
                    .onChange(of: messages.count) { _ in
                        if let last = messages.last { withAnimation { proxy.scrollTo(last.id, anchor: .bottom) } }
                    }
                }
                Divider()
                HStack {
                    TextField("メッセージを入力 / Message", text: $input)
                        .textFieldStyle(.roundedBorder)
                        .onSubmit { send() }
                    Button(action: send) { Image(systemName: "paperplane.fill").foregroundColor(.green) }
                        .disabled(input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                .padding()
            }
            .navigationTitle("チャット / Chat")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("完了 / Done") { dismiss() }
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
    }

    private func handle(_ text: String) async {
        do {
            if let data = text.data(using: .utf8),
               let env = try? JSONDecoder().decode(WSEnvelope.self, from: data),
               env.type == "chat.message" {
                let d = try JSONSerialization.data(withJSONObject: env.payload ?? [:], options: [])
                if let msg = try? JSONDecoder().decode(ChatMessage.self, from: d) {
                    await MainActor.run { self.messages.append(msg) }
                }
            }
        } catch { /* ignore malformed */ }
    }

    private func send() {
        guard let ws = ws, !input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        let msg: [String: Any] = ["type": "chat.send", "payload": ["text": input]]
        if let data = try? JSONSerialization.data(withJSONObject: msg) {
            ws.send(data: data)
            input = ""
        }
    }
}

struct ChatMessage: Codable, Identifiable {
    var id: String
    var room: String
    var userId: String
    var username: String
    var text: String
    var at: Date
}

struct MessageRow: View {
    var message: ChatMessage
    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Text(message.username).font(.caption2).foregroundColor(.secondary)
            Text(message.text).font(.body)
            Spacer()
            Text(message.at, formatter: timeFormatter).font(.caption2).foregroundColor(.secondary)
        }
        .padding(.horizontal)
        .padding(.vertical, 2)
    }
}

private let timeFormatter: DateFormatter = {
    let f = DateFormatter(); f.timeStyle = .short; return f
}()
