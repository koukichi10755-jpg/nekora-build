import Foundation

final class WebSocketClient {
    private var task: URLSessionWebSocketTask?
    private let urlSession = URLSession(configuration: .default)
    private var token: String
    var onText: ((String) -> Void)?

    init(token: String, baseURL: String? = nil, onText: ((String) -> Void)? = nil) {
        self.token = token
        self.onText = onText
        let host = baseURL ?? ProcessInfo.processInfo.environment["NEKORA_WS_URL"] ?? "ws://localhost:8080"
        var comp = URLComponents(string: host)
        comp?.path = "/ws"
        comp?.queryItems = [URLQueryItem(name: "token", value: token)]
        if let url = comp?.url {
            task = urlSession.webSocketTask(with: url)
        }
    }

    func connect() {
        task?.resume()
        receive()
    }

    func disconnect() {
        task?.cancel(with: .goingAway, reason: nil)
    }

    func send(data: Data) {
        task?.send(.data(data)) { error in
            if let error = error { print("[ws] send error: \(error)") }
        }
    }

    func send(text: String) {
        task?.send(.string(text)) { error in
            if let error = error { print("[ws] send error: \(error)") }
        }
    }

    private func receive() {
        task?.receive { [weak self] result in
            switch result {
            case .success(.string(let str)):
                self?.onText?(str)
                self?.receive()
            case .success(.data(let data)):
                if let str = String(data: data, encoding: .utf8) {
                    self?.onText?(str)
                }
                self?.receive()
            case .failure(let error):
                print("[ws] receive error: \(error)")
            @unknown default: break
            }
        }
    }
}
