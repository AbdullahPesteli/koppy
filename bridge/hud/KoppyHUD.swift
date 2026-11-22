// Koppy K22 HUD v0: corner pill showing the bridge stack ("▣ N").
//   click = all files to pasteboard · drag = one N-file drag session · right-click = clear stack
//   drop files on pill = POST /v1/stack/add · option-drag = move pill (position saved in UserDefaults)
// Build: swiftc -O bridge/hud/KoppyHUD.swift -o KoppyHUD   (see scripts/hud-build.sh)
// Flags: --port N (47651) --token-file PATH (~/.koppy/bridge-token) --poll SECONDS (2)
//        --status-file PATH (JSON-lines events) --defaults-suite NAME (test isolation)
import AppKit

var port = 47651
var tokenFile = NSHomeDirectory() + "/.koppy/bridge-token"
var pollSeconds = 2.0
var statusFile: String? = nil
var suiteName: String? = nil
var args = Array(CommandLine.arguments.dropFirst())
while !args.isEmpty {
    let a = args.removeFirst()
    guard !args.isEmpty else { break }
    switch a {
    case "--port": port = Int(args.removeFirst()) ?? port
    case "--token-file": tokenFile = args.removeFirst()
    case "--poll": pollSeconds = Double(args.removeFirst()) ?? 2
    case "--status-file": statusFile = args.removeFirst()
    case "--defaults-suite": suiteName = args.removeFirst()
    default: break
    }
}
let defaults = suiteName.flatMap { UserDefaults(suiteName: $0) } ?? UserDefaults.standard

func log(_ ev: String, _ extra: [String: Any] = [:]) {
    var d = extra; d["event"] = ev; d["t"] = Date().timeIntervalSince1970
    guard let f = statusFile,
          let data = try? JSONSerialization.data(withJSONObject: d),
          var s = String(data: data, encoding: .utf8) else { return }
    s += "\n"
    if let h = FileHandle(forWritingAtPath: f) { h.seekToEndOfFile(); h.write(s.data(using: .utf8)!); try? h.close() }
    else { try? s.write(toFile: f, atomically: true, encoding: .utf8) }
}

// ---- Bridge client (blocking; call off the main thread except where noted) ----
enum Bridge {
    static func token() -> String? {
        guard let t = try? String(contentsOfFile: tokenFile, encoding: .utf8) else { return nil }
        let v = t.trimmingCharacters(in: .whitespacesAndNewlines); return v.isEmpty ? nil : v
    }
    @discardableResult
    static func request(_ method: String, _ path: String, body: Data? = nil, type: String? = nil,
                        name: String? = nil) -> (Int, [String: Any]?) {
        guard let tok = token(), let url = URL(string: "http://127.0.0.1:\(port)\(path)") else { return (-1, nil) }
        var r = URLRequest(url: url, timeoutInterval: 5)
        r.httpMethod = method
        r.setValue(tok, forHTTPHeaderField: "X-Koppy-Token")
        if let type = type { r.setValue(type, forHTTPHeaderField: "Content-Type") }
        if let name = name { r.setValue(name, forHTTPHeaderField: "X-Koppy-Name") }
        r.httpBody = body
        var out: (Int, [String: Any]?) = (-1, nil)
        let sem = DispatchSemaphore(value: 0)
        URLSession.shared.dataTask(with: r) { data, resp, _ in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            out = (code, data.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] })
            sem.signal()
        }.resume()
        sem.wait()
        return out
    }
    static func list() -> [[String: Any]]? {
        let (c, j) = request("GET", "/v1/stack")
        guard c == 200, let items = j?["items"] as? [[String: Any]] else { return nil }
        return items
    }
    static func paths() -> [URL] {
        (list() ?? []).compactMap { it in
            guard let id = it["id"] as? String else { return nil }
            let (c, j) = request("GET", "/v1/stack/path/\(id)")
            guard c == 200, let p = j?["path"] as? String, FileManager.default.fileExists(atPath: p) else { return nil }
            return URL(fileURLWithPath: p)
        }
    }
}

func stackImage(_ n: Int) -> NSImage {
    let s = NSSize(width: 120, height: 96)
    let img = NSImage(size: s)
    img.lockFocus()
    for k in (0..<min(3, n)).reversed() {
        let r = NSRect(x: 6 + CGFloat(k) * 10, y: 6 + CGFloat(k) * 10, width: 64, height: 48)
        NSColor.white.setFill(); NSBezierPath(roundedRect: r, xRadius: 6, yRadius: 6).fill()
        NSColor.gray.setStroke(); NSBezierPath(roundedRect: r, xRadius: 6, yRadius: 6).stroke()
    }
    let badge = NSRect(x: 84, y: 62, width: 30, height: 24)
    NSColor.systemBlue.setFill(); NSBezierPath(roundedRect: badge, xRadius: 12, yRadius: 12).fill()
    NSAttributedString(string: "\(n)", attributes: [.font: NSFont.boldSystemFont(ofSize: 14), .foregroundColor: NSColor.white])
        .draw(at: NSPoint(x: 94, y: 66))
    img.unlockFocus()
    return img
}

let pillW: CGFloat = 64, pillH: CGFloat = 44
var panel: NSPanel!
var pill: PillView!
var count = 0

func primaryVisible() -> NSRect { (NSScreen.screens.first ?? NSScreen.main!).visibleFrame }

func defaultOrigin() -> NSPoint {
    let s = primaryVisible()
    return NSPoint(x: s.maxX - pillW - 16, y: s.minY + 16)
}
func savedOrigin() -> NSPoint {
    guard defaults.object(forKey: "hud.x") != nil else { return defaultOrigin() }
    let p = NSPoint(x: defaults.double(forKey: "hud.x"), y: defaults.double(forKey: "hud.y"))
    let r = NSRect(origin: p, size: NSSize(width: pillW, height: pillH))
    return NSScreen.screens.contains(where: { $0.frame.intersects(r) }) ? p : defaultOrigin()
}

func setCount(_ n: Int) {
    let changed = n != count
    count = n
    pill.needsDisplay = true
    if n > 0 {
        if !panel.isVisible { panel.setFrameOrigin(savedOrigin()); panel.orderFrontRegardless() }
    } else if panel.isVisible { panel.orderOut(nil) }
    if changed { log("count", ["count": n, "visible": n > 0]) }
}

func refresh() {
    DispatchQueue.global().async {
        let items = Bridge.list()
        DispatchQueue.main.async {
            if let items = items { setCount(items.count) }
            else { log("pollFailed") }
        }
    }
}

final class PillView: NSView, NSDraggingSource {
    var downPoint: NSPoint? = nil
    var downScreen: NSPoint? = nil
    var winStart: NSPoint? = nil
    var dragging = false
    var moving = false
    var highlight = false { didSet { needsDisplay = true } }
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override init(frame: NSRect) {
        super.init(frame: frame)
        registerForDraggedTypes([.fileURL])
    }
    required init?(coder: NSCoder) { fatalError() }

    override func draw(_ r: NSRect) {
        NSColor(calibratedWhite: 0.12, alpha: 0.92).setFill()
        let path = NSBezierPath(roundedRect: bounds.insetBy(dx: 1, dy: 1), xRadius: 14, yRadius: 14)
        path.fill()
        if highlight { NSColor.systemBlue.setStroke(); path.lineWidth = 2.5; path.stroke() }
        let s = NSAttributedString(string: "▣ \(count)", attributes: [.font: NSFont.boldSystemFont(ofSize: 17), .foregroundColor: NSColor.white])
        let sz = s.size()
        s.draw(at: NSPoint(x: (bounds.width - sz.width) / 2, y: (bounds.height - sz.height) / 2))
    }

    override func mouseDown(with e: NSEvent) {
        downPoint = e.locationInWindow; downScreen = NSEvent.mouseLocation
        winStart = window?.frame.origin; dragging = false
        moving = e.modifierFlags.contains(.option)
    }
    override func mouseDragged(with e: NSEvent) {
        guard let d = downPoint, let ds = downScreen else { return }
        if moving, let ws = winStart {
            let m = NSEvent.mouseLocation
            window?.setFrameOrigin(NSPoint(x: ws.x + m.x - ds.x, y: ws.y + m.y - ds.y)); dragging = true; return
        }
        guard !dragging, hypot(e.locationInWindow.x - d.x, e.locationInWindow.y - d.y) > 4 else { return }
        dragging = true
        let urls = Bridge.paths()   // short local call; needed synchronously for the drag session
        guard !urls.isEmpty else { log("dragSkipped", ["reason": "no files"]); return }
        let items: [NSDraggingItem] = urls.enumerated().map { (i, u) in
            let di = NSDraggingItem(pasteboardWriter: u as NSURL)
            let f = NSRect(x: 4 + CGFloat(i) * 2, y: 4 + CGFloat(i) * 2, width: 48, height: 36)
            di.setDraggingFrame(f, contents: i == 0 ? stackImage(urls.count) : NSImage(size: NSSize(width: 1, height: 1)))
            return di
        }
        beginDraggingSession(with: items, event: e, source: self)
        log("dragBegan", ["items": items.count])
    }
    func draggingSession(_ s: NSDraggingSession, sourceOperationMaskFor c: NSDraggingContext) -> NSDragOperation { .copy }
    func draggingSession(_ s: NSDraggingSession, endedAt p: NSPoint, operation op: NSDragOperation) {
        log("dragEnded", ["op": op.rawValue, "x": p.x, "y": p.y])
    }
    override func mouseUp(with e: NSEvent) {
        defer { downPoint = nil; dragging = false; moving = false }
        if moving, dragging, let o = window?.frame.origin {
            defaults.set(Double(o.x), forKey: "hud.x"); defaults.set(Double(o.y), forKey: "hud.y")
            log("moved", ["x": o.x, "y": o.y]); return
        }
        if !dragging {
            DispatchQueue.global().async {
                let urls = Bridge.paths()
                DispatchQueue.main.async {
                    let pb = NSPasteboard.general
                    pb.clearContents()
                    let ok = urls.isEmpty ? false : pb.writeObjects(urls as [NSURL])
                    log("click", ["pasteboardItems": pb.pasteboardItems?.count ?? 0, "ok": ok, "stack": urls.count])
                }
            }
        }
    }
    override func rightMouseDown(with e: NSEvent) {
        DispatchQueue.global().async {
            let (c, j) = Bridge.request("POST", "/v1/stack/clear")
            DispatchQueue.main.async { log("clear", ["status": c, "count": j?["count"] ?? -1]); refresh() }
        }
    }

    // ---- drop target ----
    override func draggingEntered(_ s: NSDraggingInfo) -> NSDragOperation {
        if s.draggingSource as? PillView === self { return [] }   // never re-add our own bundle
        highlight = true; return .copy
    }
    override func draggingExited(_ s: NSDraggingInfo?) { highlight = false }
    override func prepareForDragOperation(_ s: NSDraggingInfo) -> Bool { true }
    override func performDragOperation(_ s: NSDraggingInfo) -> Bool {
        highlight = false
        guard let urls = s.draggingPasteboard.readObjects(forClasses: [NSURL.self],
                options: [.urlReadingFileURLsOnly: true]) as? [URL], !urls.isEmpty else { return false }
        DispatchQueue.global().async {
            var added = 0, skipped = 0, dup = 0, failed = 0
            for u in urls {
                let ext = u.pathExtension.lowercased()
                let type = ext == "png" ? "image/png" : (ext == "jpg" || ext == "jpeg") ? "image/jpeg" : nil
                guard let t = type, let data = try? Data(contentsOf: u) else { skipped += 1; continue }
                let (c, j) = Bridge.request("POST", "/v1/stack/add", body: data, type: t, name: u.lastPathComponent)
                if c == 200 { if j?["duplicate"] as? Bool == true { dup += 1 } else { added += 1 } } else { failed += 1 }
            }
            DispatchQueue.main.async { log("drop", ["files": urls.count, "added": added, "duplicate": dup, "skipped": skipped, "failed": failed]); refresh() }
        }
        return true
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
panel = NSPanel(contentRect: NSRect(origin: savedOrigin(), size: NSSize(width: pillW, height: pillH)),
                styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
panel.isFloatingPanel = true
panel.level = .floating
panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
panel.isOpaque = false
panel.backgroundColor = .clear
panel.hasShadow = true
panel.hidesOnDeactivate = false
pill = PillView(frame: NSRect(x: 0, y: 0, width: pillW, height: pillH))
panel.contentView = pill
log("started", ["pid": ProcessInfo.processInfo.processIdentifier, "port": port,
        "frame": "\(panel.frame.origin.x),\(panel.frame.origin.y),\(panel.frame.width),\(panel.frame.height)",
        "screens": NSScreen.screens.map { "\($0.frame.origin.x),\($0.frame.origin.y),\($0.frame.width),\($0.frame.height)" }.joined(separator: "|")])
refresh()
Timer.scheduledTimer(withTimeInterval: pollSeconds, repeats: true) { _ in refresh() }
app.run()
