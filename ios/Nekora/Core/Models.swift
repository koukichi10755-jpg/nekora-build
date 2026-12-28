import Foundation
import SwiftUI

// MARK: - User / settings
struct User: Codable, Equatable {
    var id: String
    var username: String
    var displayName: String
    var coins: Int = 0
    var settings: UserSettings = .init()
    var equippedEmote: String?
    var ownedEmotes: [String] = []
    var blocked: [String] = []
    var avatar: Avatar?
    var createdAt: Date = .init()
}

struct UserSettings: Codable, Equatable {
    var hideChat: Bool = false
    var muteVoice: Bool = false
    var notifications: Bool = true
    var privateProfile: Bool = false
}

struct AuthResponse: Codable {
    var token: String
    var user: User
}

// MARK: - Game
struct Game: Codable, Identifiable, Equatable {
    var id: String
    var title: String
    var category: String
    var tags: [String] = []
    var description: String = ""
    var shortDescription: String = ""
    var maxPlayers: Int = 0
    var mode: String = ""
    var thumbnailColor: String = "#2E7D32"
    var thumbnail: String = ""
    var rating: Double = 0
    var visits: Int = 0
}

struct GameDetail: Codable {
    var game: Game
    var playable: Bool = true
}

// MARK: - Coin
struct CoinHistoryEntry: Codable, Identifiable {
    var id: String
    var reason: String
    var delta: Int
    var refId: String?
    var at: Date
}

struct CoinBalance: Codable {
    var balance: Int
    var history: [CoinHistoryEntry]
}

// MARK: - Emote
struct Emote: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var price: Int = 0
    var style: String = "groove"
    var description: String = ""
    var author: String = "Nekora"
    var bpm: Int = 120
    var trackId: String = ""
    var energy: Double = 0
    var builtin: Bool = true
    var owned: Bool = false
    var equipped: Bool = false
}

struct EmoteShopItem: Codable, Identifiable {
    var id: String
    var name: String
    var price: Int
    var style: String
    var description: String
    var author: String
    var bpm: Int
    var trackId: String
    var energy: Double
    var builtin: Bool
    var owned: Bool = false
    var equipped: Bool = false
}

struct EmotesResponse: Decodable {
    var emotes: [EmoteShopItem]
}

struct MusicListResponse: Decodable {
    var tracks: [Track]
}

struct PurchaseResponse: Codable {
    var ok: Bool
    var balance: Int
    var emoteId: String
    var ownedEmotes: [String]
}

struct EquipResponse: Codable {
    var ok: Bool
    var equippedEmote: String?
}

struct CreateAiEmoteRequest: Codable {
    var trackId: String
    var style: String
    var name: String?
    var price: Int = 150
}

struct CreateAiEmoteResponse: Codable {
    var ok: Bool
    var emote: AiEmote
    var dance: DanceData
}

struct AiEmote: Codable {
    var id: String
    var name: String
    var style: String
    var bpm: Int
    var trackId: String
    var energy: Double
    var author: String
}

// MARK: - Music
struct Track: Codable, Identifiable {
    var id: String
    var title: String
    var artist: String
    var bpm: Int
    var beats: Int
    var durationSec: Double
    var style: String
    var mood: String
    var color: String
    var file: String
    var streamUrl: String? = nil
}

struct MusicAnalysis: Codable {
    var track: Track
    var dance: DanceData
}

// MARK: - Dance
struct DanceData: Codable {
    var bpm: Int
    var style: String
    var loop: Bool
    var beats: Int
    var fps: Int
    var durationSec: Double
    var keyframes: [DanceKeyframe]
    var generator: String = "nekora-ai-dance-v1"
}

struct DanceKeyframe: Codable {
    var t: Double
    var pose: [String: Double] // bone.axis -> degrees
}

// MARK: - Avatar
struct Avatar: Codable, Equatable {
    var bodyColor: String = "#3F51B5"
    var shirtColor: String = "#E53935"
    var hatColor: String = "#FFB300"
    var face: String = "smile"
    var username: String = ""
}

struct RobloxLookupResponse: Codable {
    var source: String
    var roblox: RobloxUser?
    var avatar: Avatar?
    var error: String?
}

struct RobloxUser: Codable {
    var id: Int
    var name: String
    var displayName: String
    var created: String
}

// MARK: - Safety
struct ReportResponse: Codable {
    var ok: Bool
    var id: String?
}

struct BlockListResponse: Codable {
    var blocked: [String]
}

// MARK: - Realtime envelope
private enum JSONValue: Decodable {
    case string(String)
    case integer(Int)
    case number(Double)
    case bool(Bool)
    case object([String: JSONValue])
    case array([JSONValue])
    case null

    init(from decoder: Decoder) throws {
        let value = try decoder.singleValueContainer()
        if value.decodeNil() { self = .null }
        else if let v = try? value.decode(Bool.self) { self = .bool(v) }
        else if let v = try? value.decode(Int.self) { self = .integer(v) }
        else if let v = try? value.decode(Double.self) { self = .number(v) }
        else if let v = try? value.decode(String.self) { self = .string(v) }
        else if let v = try? value.decode([String: JSONValue].self) { self = .object(v) }
        else if let v = try? value.decode([JSONValue].self) { self = .array(v) }
        else { self = .null }
    }

    var foundationValue: Any {
        switch self {
        case .string(let v): return v
        case .integer(let v): return v
        case .number(let v): return v
        case .bool(let v): return v
        case .object(let v): return v.mapValues { $0.foundationValue }
        case .array(let v): return v.map { $0.foundationValue }
        case .null: return NSNull()
        }
    }
}

struct WSEnvelope: Decodable {
    var type: String
    var payload: [String: Any]?

    private enum CodingKeys: String, CodingKey { case type, payload }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        type = try container.decode(String.self, forKey: .type)
        let values = try container.decodeIfPresent([String: JSONValue].self, forKey: .payload)
        payload = values?.mapValues { $0.foundationValue }
    }
}

extension WSEnvelope: CustomStringConvertible {
    var description: String { "\(type): \(String(describing: payload))" }
}

// MARK: - Color helpers
extension Color {
    init?(hex: String) {
        var hexSanitized = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        hexSanitized = hexSanitized.replacingOccurrences(of: "#", with: "")
        var rgb: UInt64 = 0
        guard Scanner(string: hexSanitized).scanHexInt64(&rgb) else { return nil }
        let r = Double((rgb >> 16) & 0xFF) / 255
        let g = Double((rgb >> 8) & 0xFF) / 255
        let b = Double(rgb & 0xFF) / 255
        self.init(red: r, green: g, blue: b)
    }
}
