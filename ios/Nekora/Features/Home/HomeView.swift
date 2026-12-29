import SwiftUI

/// Home screen — launch flow step 3 (Login → Home → Game Details → Play).
struct HomeView: View {
    @EnvironmentObject var session: SessionStore

    @State private var games: [Game] = []
    @State private var recent: [Game] = []
    @State private var recommended: [Game] = []
    @State private var searchText = ""
    @State private var isLoading = false
    @State private var error: String?
    @State private var showingSettings = false

    var filteredGames: [Game] {
        if searchText.isEmpty { return games }
        let q = searchText.lowercased()
        return games.filter { $0.title.lowercased().contains(q) || $0.description.lowercased().contains(q) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(session.user?.displayName ?? "Guest")
                                    .font(.title2).fontWeight(.semibold)
                                Text("\(session.coins) Coin")
                                    .font(.subheadline).fontWeight(.medium)
                                    .foregroundColor(.green)
                            }
                            Text(session.user?.username ?? "")
                                .font(.caption).foregroundColor(.secondary)
                        }
                        Spacer()
                        Button(action: { showingSettings = true }) {
                            Image(systemName: "gearshape.fill")
                                .font(.title2)
                                .foregroundColor(.green)
                        }
                    }
                    .padding()

                    Divider()

                    HStack {
                        Text("Emote").font(.headline)
                        Spacer()
                        NavigationLink(destination: EmoteListView()) {
                            Text("全てのエモート / All emotes")
                                .font(.subheadline).foregroundColor(.green)
                        }
                    }
                    .padding(.horizontal)
                    .padding(.vertical, 8)

                    HStack {
                        Image(systemName: "magnifyingglass").foregroundColor(.secondary)
                        TextField("ゲームを検索 / Search games", text: $searchText)
                    }
                    .padding(10)
                    .background(Color(.systemGray6))
                    .cornerRadius(10)
                    .padding(.horizontal)

                    if !recent.isEmpty {
                        SectionView(title: "最近プレイしたゲーム / Recently played") {
                            GameCardRow(games: recent)
                        }
                    }

                    SectionView(title: "おすすめゲーム / Recommended") {
                        GameCardRow(games: recommended)
                    }

                    SectionView(title: "ゲーム一覧 / Game list") {
                        GameCardRow(games: filteredGames)
                    }

                    if isLoading {
                        ProgressView().frame(maxWidth: .infinity).padding()
                    }

                    if let error = error {
                        Text(error).foregroundColor(.red).font(.caption).padding(.horizontal)
                    }

                    Spacer(minLength: 20)
                }
            }
            .navigationTitle("Nekora")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button(action: { session.clear() }) {
                        Image(systemName: "rectangle.portrait.and.arrow.right")
                            .foregroundColor(.red)
                    }
                }
            }
            .sheet(isPresented: $showingSettings) {
                SettingsView()
            }
        }
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard let token = session.token else { return }
        isLoading = true
        error = nil
        defer { isLoading = false }

        do {
            let gamesData = try await APIClient.shared.get("/games", token: token)
            let gamesResponse = try JSONDecoder().decode(GamesResponse.self, from: gamesData)
            let safeGames = gamesResponse.games.filter { isSwordfightListing($0) && !containsCondoHint($0) }

            let recentData = try await APIClient.shared.get("/games/recent", token: token)
            let recentResponse = try JSONDecoder().decode(GamesResponse.self, from: recentData)

            await MainActor.run {
                self.games = safeGames
                self.recommended = Array(safeGames.prefix(6))
                self.recent = recentResponse.games.filter { isSwordfightListing($0) && !containsCondoHint($0) }
            }
        } catch let e as APIError {
            await MainActor.run { self.error = e.errorDescription ?? e.localizedDescription }
        } catch {
            await MainActor.run { self.error = error.localizedDescription }
        }
    }

    private func isSwordfightListing(_ g: Game) -> Bool {
        let hay = (g.title + " " + g.description + " " + g.category + " " + g.tags.joined(separator: " ")).lowercased()
        return hay.contains("swordfight") || hay.contains("sword fight")
    }

    private func containsCondoHint(_ g: Game) -> Bool {
        let hay = (g.title + " " + g.description + " " + g.category + " " + g.tags.joined(separator: " ")).lowercased()
        return ["condo", "condos", "condominium"].contains { hay.contains($0) }
    }
}

private struct GamesResponse: Decodable {
    let games: [Game]
}

struct SectionView<Content: View>: View {
    var title: String
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.headline).padding(.horizontal)
            content
        }
        .padding(.vertical, 6)
    }
}

struct GameCardRow: View {
    var games: [Game]
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 12) {
                ForEach(games) { g in
                    NavigationLink(destination: GameDetailView(game: g)) {
                        GameCard(game: g)
                    }
                }
            }
            .padding(.horizontal)
        }
    }
}

struct GameCard: View {
    var game: Game
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            RoundedRectangle(cornerRadius: 12)
                .fill(Color(hex: game.thumbnailColor) ?? .green.opacity(0.25))
                .frame(width: 150, height: 90)
                .overlay(
                    VStack {
                        Image(systemName: "gamecontroller.fill").font(.title).foregroundColor(.white)
                        Text(game.title).font(.caption).fontWeight(.semibold).foregroundColor(.white)
                            .padding(.top, 6).lineLimit(1)
                    }
                )
            Text(game.title).font(.caption).fontWeight(.medium).lineLimit(2)
        }
        .frame(width: 150)
    }
}
