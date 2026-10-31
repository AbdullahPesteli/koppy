// Koppy K19 spike: floating pill (56x44) that drags N files as ONE drag session.
// Build: swiftc -O bridge/hud/KoppyHUD.swift -o /tmp/koppy-hud/KoppyHUD
// Flags: --count N (default 5)  --x X --y Y (bottom-left origin; default bottom-right)
//        --status-file PATH (writes JSON events: shown/dragBegan/dragEnded/click)
import AppKit

var count = 5
var posX: CGFloat? = nil, posY: CGFloat? = nil
var statusFile: String? = nil
var args = Array(CommandLine.arguments.dropFirst())
while !args.isEmpty {
    let a = args.removeFirst()
    switch a {
    case "--count": count = Int(args.removeFirst()) ?? 5
    case "--x": posX = CGFloat(Double(args.removeFirst()) ?? 0)
    case "--y": posY = CGFloat(Double(args.removeFirst()) ?? 0)
    case "--status-file": statusFile = args.removeFirst()
    default: break
    }
}

func log(_ ev: String, _ extra: [String: Any] = [:]) {
    var d = extra; d["event"] = ev; d["t"] = Date().timeIntervalSince1970
    guard let f = statusFile,
          let data = try? JSONSerialization.data(withJSONObject: d),
          var s = String(data: data, encoding: .utf8) else { return }
    s += "\n"
    if let h = FileHandle(forWritingAtPath: f) { h.seekToEndOfFile(); h.write(s.data(using: .utf8)!); try? h.close() }
    else { try? s.write(toFile: f, atomically: true, encoding: .utf8) }
}

// 1) sample PNGs
let dir = "/tmp/koppy-hud"
try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
let colors: [NSColor] = [.systemRed, .systemOrange, .systemGreen, .systemBlue, .systemPurple, .systemTeal, .systemPink, .systemYellow]
var urls: [URL] = []
for i in 1...count {
    let size = NSSize(width: 160, height: 120)
    let img = NSImage(size: size)
    img.lockFocus()
    colors[(i - 1) % colors.count].setFill(); NSRect(origin: .zero, size: size).fill()
    let at: [NSAttributedString.Key: Any] = [.font: NSFont.boldSystemFont(ofSize: 64), .foregroundColor: NSColor.white]
    NSAttributedString(string: "\(i)", attributes: at).draw(at: NSPoint(x: 62, y: 28))
    img.unlockFocus()
    let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
    let u = URL(fileURLWithPath: "\(dir)/\(i).png")
    try! rep.representation(using: .png, properties: [:])!.write(to: u)
    urls.append(u)
}

// 2) drag stack image: up to 3 cards + counter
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
    NSAttributedString(string: "\(n)", attributes: [.font: NSFont.boldSystemFont(ofSize: 14), .foregroundColor: NSColor.white]).draw(at: NSPoint(x: 94, y: 66))
    img.unlockFocus()
    return img
}

final class PillView: NSView, NSDraggingSource {
    var downPoint: NSPoint? = nil
    var dragging = false
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func draw(_ r: NSRect) {
        NSColor(calibratedWhite: 0.12, alpha: 0.92).setFill()
        NSBezierPath(roundedRect: bounds, xRadius: 14, yRadius: 14).fill()
        let s = NSAttributedString(string: "▣ \(count)", attributes: [.font: NSFont.boldSystemFont(ofSize: 17), .foregroundColor: NSColor.white])
        let sz = s.size()
        s.draw(at: NSPoint(x: (bounds.width - sz.width) / 2, y: (bounds.height - sz.height) / 2))
    }
    func draggingSession(_ s: NSDraggingSession, sourceOperationMaskFor c: NSDraggingContext) -> NSDragOperation { .copy }
    override func mouseDown(with e: NSEvent) { downPoint = e.locationInWindow; dragging = false }
    override func mouseDragged(with e: NSEvent) {
        guard let d = downPoint, !dragging, hypot(e.locationInWindow.x - d.x, e.locationInWindow.y - d.y) > 3 else { return }
        dragging = true
        let img = stackImage(count)
        var items: [NSDraggingItem] = []
        for (i, u) in urls.enumerated() {
            let pbi = NSPasteboardItem()
            pbi.setString(u.absoluteString, forType: .fileURL)
            let di = NSDraggingItem(pasteboardWriter: pbi)
            di.setDraggingFrame(NSRect(x: -30 + CGFloat(i) * 2, y: -30 + CGFloat(i) * 2, width: 120, height: 96), contents: img)
            items.append(di)
        }
        beginDraggingSession(with: items, event: e, source: self)
        log("dragBegan", ["items": items.count])
    }
    func draggingSession(_ s: NSDraggingSession, endedAt p: NSPoint, operation op: NSDragOperation) {
        log("dragEnded", ["op": op.rawValue, "x": p.x, "y": p.y])
    }
    override func mouseUp(with e: NSEvent) {
        if !dragging {
            let pb = NSPasteboard.general
            pb.clearContents()
            let ok = pb.writeObjects(urls as [NSURL])
            log("click", ["pasteboardItems": pb.pasteboardItems?.count ?? 0, "ok": ok])
        }
        downPoint = nil; dragging = false
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let screen = NSScreen.main!.visibleFrame
let w: CGFloat = 56, h: CGFloat = 44
let origin = NSPoint(x: posX ?? (screen.maxX - w - 16), y: posY ?? (screen.minY + 16))
let panel = NSPanel(contentRect: NSRect(origin: origin, size: NSSize(width: w, height: h)),
                    styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
panel.isFloatingPanel = true
panel.level = .floating
panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
panel.isOpaque = false
panel.backgroundColor = .clear
panel.hasShadow = true
panel.hidesOnDeactivate = false
panel.contentView = PillView(frame: NSRect(x: 0, y: 0, width: w, height: h))
panel.orderFrontRegardless()
log("shown", ["frame": NSStringFromRect(panel.frame), "pid": ProcessInfo.processInfo.processIdentifier,
              "active": NSWorkspace.shared.frontmostApplication?.localizedName ?? "?"])
app.run()
