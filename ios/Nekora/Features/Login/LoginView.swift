import SwiftUI

/// Login screen — first step of the launch flow (Nekora → Login → Home → Game Details → Play).
struct LoginView: View {
    @EnvironmentObject var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    @State private var username = ""
    @State private var password = ""
    @State private var isLoginMode = true
    @State private var isProcessing = false
    @State private var error: String?
    @State private var apiClient = APIClient.shared

    var body: some View {
        VStack(spacing: 24) {
            Spacer()

            Image(systemName: "gamecontroller.fill")
                .resizable().scaledToFit().frame(width: 70, height: 70)
                .foregroundColor(.green)
            Text("Nekora")
                .font(.system(size: 56, weight: .bold, design: .rounded))
                .foregroundStyle(.green)
            Text("iOS Game Client")
                .font(.subheadline)
                .foregroundColor(.secondary)

            VStack(spacing: 14) {
                TextField("ユーザー名 / Username", text: $username)
                    .textFieldStyle(.roundedBorder)
                    .autocapitalization(.none)
                    .disableAutocorrection(true)
                SecureField("パスワード / Password", text: $password)
                    .textFieldStyle(.roundedBorder)
            }
            .padding(.horizontal, 32)

            Button(action: performAuth) {
                Group {
                    if isProcessing { ProgressView() }
                    else { Text(isLoginMode ? "ログイン / Login" : "新規登録 / Sign up") }
                }
                .frame(maxWidth: .infinity)
                .padding()
                .background(Color.green)
                .foregroundColor(.white)
                .cornerRadius(12)
            }
            .disabled(isProcessing || username.count < 3 || password.count < 6)

            if let error = error {
                Text(error).foregroundColor(.red).font(.footnote)
            }

            HStack(spacing: 6) {
                Text(isLoginMode ? "新規アカウント？ / New?" : "既にアカウントをお持ちですか？ / Already?")
                    .foregroundColor(.secondary)
                Button(action: { isLoginMode.toggle() }) {
                    Text(isLoginMode ? "登録 / Sign up" : "ログイン / Login")
                        .foregroundColor(.green)
                }
            }
            .padding(.top, 8)

            Spacer()
        }
        .padding()
        .background(Color(.systemBackground))
    }

    private func performAuth() {
        isProcessing = true
        error = nil
        Task {
            do {
                let result: AuthResponse
                if isLoginMode {
                    let data = try await apiClient.post("/auth/login", token: nil, body: [
                        "username": username, "password": password
                    ])
                    result = try JSONDecoder().decode(AuthResponse.self, from: data)
                } else {
                    let data = try await apiClient.post("/auth/register", token: nil, body: [
                        "username": username, "password": password, "displayName": username
                    ])
                    result = try JSONDecoder().decode(AuthResponse.self, from: data)
                }
                await MainActor.run {
                    session.save(token: result.token, user: result.user)
                }
            } catch let e as APIError {
                await MainActor.run { self.error = e.errorDescription ?? e.localizedDescription; self.isProcessing = false }
            } catch {
                await MainActor.run { self.error = error.localizedDescription; self.isProcessing = false }
            }
            await MainActor.run { self.isProcessing = false }
        }
    }
}
