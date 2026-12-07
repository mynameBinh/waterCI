import AVFoundation
import CallKit
import ExpoModulesCore

// Báo cho iOS biết app đang trong một cuộc gọi thật (CallKit).
// Không có CallKit, iOS chỉ coi app là "phát nhạc nền": mic có thể bị cắt khi ra nền,
// và app khác (game, video) giành âm thanh làm app bị treo -> ICE failed.
// Không cần entitlement / PushKit nên cài bằng Apple ID miễn phí (Sideloadly) vẫn chạy.
public class CoupleCallKitModule: Module {
  private lazy var bridge = CallBridge(module: self)

  public func definition() -> ModuleDefinition {
    Name("CoupleCallKit")

    Events("onEnd", "onMute", "onActivate", "onDeactivate")

    // Bắt đầu cuộc gọi CallKit (dùng cho cả hai phía; nghe máy trong app nên không cần giao diện cuộc gọi đến).
    AsyncFunction("start") { (name: String, promise: Promise) in
      self.bridge.start(name: name, promise: promise)
    }.runOnQueue(.main)

    AsyncFunction("connected") {
      self.bridge.connected()
    }.runOnQueue(.main)

    AsyncFunction("end") {
      self.bridge.end()
    }.runOnQueue(.main)

    AsyncFunction("setMuted") { (muted: Bool) in
      self.bridge.setMuted(muted)
    }.runOnQueue(.main)
  }

  fileprivate func emit(_ name: String, _ body: [String: Any?] = [:]) {
    sendEvent(name, body)
  }
}

private final class CallBridge: NSObject, CXProviderDelegate {
  private weak var module: CoupleCallKitModule?
  private let provider: CXProvider
  private let controller = CXCallController()
  private var uuid: UUID?
  private var muted = false

  init(module: CoupleCallKitModule) {
    self.module = module
    let cfg = CXProviderConfiguration()
    cfg.supportsVideo = false
    cfg.maximumCallGroups = 1
    cfg.maximumCallsPerCallGroup = 1
    cfg.supportedHandleTypes = [.generic]
    cfg.includesCallsInRecents = false
    provider = CXProvider(configuration: cfg)
    super.init()
    provider.setDelegate(self, queue: nil)
  }

  func start(name: String, promise: Promise) {
    if uuid != nil {
      promise.resolve(true)
      return
    }
    let id = UUID()
    uuid = id
    muted = false
    let title = name.isEmpty ? "Cuộc gọi thoại" : name
    let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: title))
    action.isVideo = false
    controller.request(CXTransaction(action: action)) { [weak self] error in
      DispatchQueue.main.async {
        guard let self else { return }
        if error != nil {
          if self.uuid == id { self.uuid = nil }
          promise.resolve(false)
          return
        }
        let update = CXCallUpdate()
        update.localizedCallerName = title
        update.remoteHandle = CXHandle(type: .generic, value: title)
        update.hasVideo = false
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        self.provider.reportCall(with: id, updated: update)
        promise.resolve(true)
      }
    }
  }

  func connected() {
    guard let id = uuid else { return }
    provider.reportOutgoingCall(with: id, connectedAt: nil)
  }

  func end() {
    guard let id = uuid else { return }
    uuid = nil // đặt trước để CXEndCallAction biết là JS tự kết thúc, không bắn onEnd ngược lại
    controller.request(CXTransaction(action: CXEndCallAction(call: id))) { [weak self] error in
      if error != nil {
        DispatchQueue.main.async {
          self?.provider.reportCall(with: id, endedAt: nil, reason: .remoteEnded)
        }
      }
    }
  }

  func setMuted(_ value: Bool) {
    guard let id = uuid, value != muted else { return }
    muted = value
    controller.request(CXTransaction(action: CXSetMutedCallAction(call: id, muted: value))) { _ in }
  }

  // MARK: CXProviderDelegate

  func providerDidReset(_ provider: CXProvider) {
    if uuid != nil {
      uuid = nil
      module?.emit("onEnd")
    }
  }

  func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playAndRecord, mode: .voiceChat)
    provider.reportOutgoingCall(with: action.callUUID, startedConnectingAt: nil)
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    if action.callUUID == uuid { // người dùng bấm kết thúc ở màn hình khoá / Dynamic Island
      uuid = nil
      module?.emit("onEnd")
    }
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    if action.callUUID == uuid && action.isMuted != muted {
      muted = action.isMuted
      module?.emit("onMute", ["muted": action.isMuted])
    }
    action.fulfill()
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    module?.emit("onActivate")
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    module?.emit("onDeactivate")
  }
}
