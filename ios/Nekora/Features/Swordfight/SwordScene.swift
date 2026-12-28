import SceneKit
import SwiftUI

/// SceneKit 3D arena for Swordfight — renders authoritative server state locally.
/// Multiplayer: positions/kills come from the server; this scene only interpolates
/// for visual smoothness and draws the arena + player avatars.
final class SwordScene: ObservableObject {
    let scene = SCNScene()
    var localKills = 0
    var localDeaths = 0
    var localAlive = false
    var respawnRemaining = 0
    var round = 0
    var modeName = "クラシック"

    private let cameraNode = SCNNode()
    private var playerNodes: [String: SCNNode] = [:]
    private var arenaNode: SCNNode!
    private var localUserId = ""
    private var lastSwingTime = TimeInterval(0)

    init() {
        buildArena()
        setupCamera()
        setupLighting()
    }

    private func buildArena() {
        // ground
        let ground = SCNBox(width: 30, height: 0.2, length: 30, chamferRadius: 0)
        ground.materials.first?.diffuse.contents = UIColor.systemGreen.withAlphaComponent(0.55)
        let groundNode = SCNNode(geometry: ground)
        groundNode.position = SCNVector3(0, -0.1, 0)
        scene.rootNode.addChildNode(groundNode)

        // tier platforms (0, 2, 4 height) as semi-transparent discs/boxes
        let tiers: [(x: Float, z: Float, r: Float, y: Float)] = [
            (-10, -10, 5, 2), (10, 10, 5, 2), (0, -10, 6, 4), (10, -10, 3, 4)
        ]
        for t in tiers {
            let box = SCNBox(width: CGFloat(t.r * 2), height: 0.4, length: CGFloat(t.r * 2), chamferRadius: 0)
            box.materials.first?.diffuse.contents = UIColor.secondarySystemBackground.withAlphaComponent(0.9)
            let n = SCNNode(geometry: box)
            n.position = SCNVector3(t.x, t.y, t.z)
            scene.rootNode.addChildNode(n)
        }

        arenaNode = scene.rootNode
    }

    private func setupCamera() {
        cameraNode.camera = SCNCamera()
        cameraNode.position = SCNVector3(0, 12, 20)
        cameraNode.look(at: SCNVector3(0, 0, 0))
        scene.rootNode.addChildNode(cameraNode)
    }

    private func setupLighting() {
        let light = SCNNode()
        light.light = SCNLight()
        light.light?.type = .omni
        light.position = SCNVector3(0, 15, 10)
        scene.rootNode.addChildNode(light)
        let amb = SCNNode()
        amb.light = SCNLight()
        amb.light?.type = .ambient
        amb.light?.intensity = 600
        scene.rootNode.addChildNode(amb)
    }

    func applyState(_ payload: [String: Any]?) {
        guard let p = payload,
              let players = p["players"] as? [String: [String: Any]] else { return }
        for (uid, pd) in players {
            guard let x = pd["x"] as? Double, let y = pd["y"] as? Double, let z = pd["z"] as? Double,
                  let yaw = pd["yaw"] as? Double, let hp = pd["hp"] as? Int,
                  let alive = pd["alive"] as? Bool else { continue }
            if uid == localUserId {
                localKills = (pd["kills"] as? Int) ?? 0
                localDeaths = (pd["deaths"] as? Int) ?? 0
                localAlive = alive
                respawnRemaining = max(0, Int((pd["respawnAt"] as? Double ?? 0) - Date().timeIntervalSince1970 * 1000) / 1000)
            }
            updatePlayer(uid: uid, x: Float(x), y: Float(y), z: Float(z), yaw: Float(yaw), hp: hp, alive: alive)
        }
    }

    private func updatePlayer(uid: String, x: Float, y: Float, z: Float, yaw: Float, hp: Int, alive: Bool) {
        let node: SCNNode
        if let existing = playerNodes[uid] {
            node = existing
        } else {
            node = makePlayerNode(uid: uid)
            playerNodes[uid] = node
            scene.rootNode.addChildNode(node)
        }
        // smooth move
        SCNTransaction.begin()
        SCNTransaction.animationDuration = 0.08
        SCNTransaction.animationTimingFunction = CAMediaTimingFunction(name: .linear)
        node.position = SCNVector3(x, y, z)
        node.eulerAngles = SCNVector3(0, yaw, 0)
        SCNTransaction.commit()
        node.isHidden = !alive
        node.geometry?.firstMaterial?.diffuse.contents = alive ? UIColor.systemGreen : UIColor.systemRed
    }

    private func makePlayerNode(uid: String) -> SCNNode {
        let body = SCNBox(width: 0.6, height: 1.6, length: 0.6, chamferRadius: 0.05)
        body.materials.first?.diffuse.contents = UIColor.systemGreen
        let node = SCNNode(geometry: body)
        node.position = SCNVector3(0, 0.8, 0)
        return node
    }

    func applyKill(_ payload: [String: Any]?) {
        guard let p = payload,
              let killerId = p["killerId"] as? String, killerId == localUserId else { return }
        localKills += 1
    }

    func applyRoundStart(_ payload: [String: Any]?) {
        guard let p = payload else { return }
        round = (p["round"] as? Int) ?? 0
        modeName = (p["modeName"] as? String) ?? "クラシック"
    }

    func applyRoundEnd(_ payload: [String: Any]?) {
        // local player state will be refreshed by next room.state
    }

    func applyEmote(_ payload: [String: Any]?) {
        // client plays equipped emote animation (placeholder for animation system)
    }

    func applyCoins(_ payload: [String: Any]?) {
        guard let p = payload, let delta = p["delta"] as? Int,
              let balance = p["balance"] as? Int else { return }
        if delta > 0 { localKills = max(0, localKills) } // visual hint only
        // actual coin balance lives in SessionStore; server is authoritative
        _ = balance
    }

    func move(x: Float, z: Float, yaw: Float) {
        // local input intent; sent to server as game.input (handled in SwordfightView)
    }

    func stop() { /* no-op: velocity handled by server */ }

    func swing() {
        let now = CACurrentMediaTime()
        guard now - lastSwingTime > 0.55 else { return }
        lastSwingTime = now
    }

    func setLocalUserId(_ id: String) {
        localUserId = id
    }
}
