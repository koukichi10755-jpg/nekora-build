import SwiftUI

struct RootView: View {
    @EnvironmentObject var session: SessionStore

    var body: some View {
        NavigationStack {
            if session.token == nil || session.user == nil {
                LoginView()
            } else {
                HomeView()
            }
        }
    }
}
