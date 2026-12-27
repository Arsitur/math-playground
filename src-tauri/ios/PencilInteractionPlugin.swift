import UIKit
import WebKit

/// Bridges native Apple Pencil interactions (`UIPencilInteraction`) to the Math Playground WebView.
///
/// Emits:
/// - `pencil://double-tap` on iOS 12.1+ (`UIPencilInteractionDelegate.pencilInteractionDidTap`)
/// - `pencil://squeeze` on iOS 17.5+ (`UIPencilInteractionDelegate.pencilInteraction(_:didReceiveSqueeze:)`)
public final class PencilInteractionPlugin: NSObject, UIPencilInteractionDelegate {
    public typealias EventEmitter = (_ eventName: String, _ payload: [String: Any]) -> Void

    private weak var webView: WKWebView?
    private let interaction = UIPencilInteraction()
    private let emit: EventEmitter

    public init(webView: WKWebView, emit: EventEmitter? = nil) {
        self.webView = webView
        if let emit {
            self.emit = emit
        } else {
            self.emit = { [weak webView] eventName, payload in
                guard let webView,
                      let data = try? JSONSerialization.data(withJSONObject: payload),
                      let json = String(data: data, encoding: .utf8)
                else {
                    return
                }
                let js = """
                window.__TAURI_INTERNALS__?.invoke?.('plugin:event|emit', {
                  event: '\(eventName)',
                  payload: \(json)
                });
                """
                DispatchQueue.main.async {
                    webView.evaluateJavaScript(js, completionHandler: nil)
                }
            }
        }
        super.init()
        interaction.delegate = self
    }

    /// Attaches the `UIPencilInteraction` to the host `WKWebView`.
    public func attach() {
        guard let webView else { return }
        if !(webView.interactions.contains { $0 === interaction }) {
            webView.addInteraction(interaction)
        }
    }

    /// Detaches the `UIPencilInteraction` from the host `WKWebView`.
    public func detach() {
        webView?.removeInteraction(interaction)
    }

    // MARK: - UIPencilInteractionDelegate (iOS 12.1+)

    public func pencilInteractionDidTap(_ interaction: UIPencilInteraction) {
        let action = String(describing: UIPencilInteraction.preferredTapAction)
        emit("pencil://double-tap", [
            "preferredTapAction": action
        ])
    }

    // MARK: - Apple Pencil Pro Squeeze (iOS 17.5+)

    @available(iOS 17.5, *)
    public func pencilInteraction(
        _ interaction: UIPencilInteraction,
        didReceiveSqueeze squeeze: UIPencilInteraction.Squeeze
    ) {
        let phase: String
        switch squeeze.phase {
        case .began:
            phase = "began"
        case .changed:
            phase = "changed"
        case .ended:
            phase = "ended"
        case .cancelled:
            phase = "cancelled"
        @unknown default:
            phase = "cancelled"
        }

        var payload: [String: Any] = [
            "phase": phase,
            "preferredSqueezeAction": String(describing: UIPencilInteraction.preferredSqueezeAction)
        ]

        if let webView, let pose = squeeze.hoverPose {
            let point = pose.location(in: webView)
            payload["x"] = Double(point.x)
            payload["y"] = Double(point.y)
        }

        emit("pencil://squeeze", payload)
    }
}
