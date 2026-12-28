import Foundation

/// Thin async/await wrapper around URLSession. Bearer token is added automatically.
final class APIClient {
    static let shared = APIClient()
    let baseURL: URL
    private let session: URLSession

    init(baseURL: URL? = nil) {
        let str = baseURL ?? URL(string: ProcessInfo.processInfo.environment["NEKORA_BASE_URL"] ?? "http://localhost:8080")!
        self.baseURL = str
        self.session = URLSession(configuration: .default)
    }

    private func request(_ path: String, method: String, token: String?, body: Data? = nil) async throws -> (HTTPURLResponse, Data) {
        var url = baseURL
        if path.hasPrefix("http") { url = URL(string: path)! } else {
            url = baseURL.appendingPathComponent(path)
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body = body { req.httpBody = body }
        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (http, data)
    }

    func get(_ path: String, token: String?) async throws -> Data {
        let (http, data) = try await request(path, method: "GET", token: token)
        guard (200...299).contains(http.statusCode) else { throw APIError.http(http.statusCode, String(data: data, encoding: .utf8) ?? "") }
        return data
    }

    func post(_ path: String, token: String?, body: [String: Any]? = nil) async throws -> Data {
        let b = body.map { try? JSONSerialization.data(withJSONObject: $0) } ?? nil
        let (http, data) = try await request(path, method: "POST", token: token, body: b)
        guard (200...299).contains(http.statusCode) else { throw APIError.http(http.statusCode, String(data: data, encoding: .utf8) ?? "") }
        return data
    }

    func delete(_ path: String, token: String?) async throws -> Data {
        let (http, data) = try await request(path, method: "DELETE", token: token)
        guard (200...299).contains(http.statusCode) else { throw APIError.http(http.statusCode, String(data: data, encoding: .utf8) ?? "") }
        return data
    }
}

enum APIError: Error, LocalizedError {
    case http(Int, String)
    case decoding(Error)
    case network(Error)
    case unknown(Error)

    var errorDescription: String? {
        switch self {
        case .http(let code, let msg): return "Server error \(code): \(msg)"
        case .decoding(let e): return "Decode error: \(e.localizedDescription)"
        case .network(let e): return "Network error: \(e.localizedDescription)"
        case .unknown(let e): return e.localizedDescription
        }
    }
}
