import AppKit
import Foundation

// K39 tests: POST /v1/clipboard/file. Own bridge process (temp port, token, dirs, NAMED pasteboard
// "KoppyK39Test-<pid>"); the general pasteboard and installed bridge are never touched.
let args = CommandLine.arguments
guard args.count >= 2 else { fputs("usage: ClipboardFileTests <bridge-binary>\n", stderr); exit(2) }
let tmp = NSTemporaryDirectory() + "koppy-k39-test-\(getpid())"
try? FileManager.default.createDirectory(atPath: tmp, withIntermediateDirectories: true)
let tokenFile = tmp + "/token", stackDir = tmp + "/stack", clipDir = tmp + "/clip"
let pbName = "KoppyK39Test-\(getpid())"
let port = 49000 + Int(getpid() % 1000)
let proc = Process()
proc.executableURL = URL(fileURLWithPath: args[1])
proc.arguments = ["--port", "\(port)", "--token-file", tokenFile, "--stack-dir", stackDir, "--clip-dir", clipDir, "--pasteboard", pbName]
proc.standardOutput = FileHandle.nullDevice
try proc.run()
defer { proc.terminate() }
for _ in 0..<50 { if FileManager.default.fileExists(atPath: tokenFile) { break }; usleep(100_000) }
usleep(300_000)
let token = (try? String(contentsOfFile: tokenFile, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

var passed = 0, failed = 0
func check(_ name: String, _ cond: Bool) { if cond { passed += 1; print("PASS \(name)") } else { failed += 1; print("FAIL \(name)") } }
func call(_ method: String, _ path: String, body: Data? = nil, type: String? = nil, auth: Bool = true) -> (Int, Data) {
    var req = URLRequest(url: URL(string: "http://127.0.0.1:\(port)\(path)")!)
    req.httpMethod = method; req.httpBody = body
    if auth { req.setValue(token, forHTTPHeaderField: "X-Koppy-Token") }
    if let type { req.setValue(type, forHTTPHeaderField: "Content-Type") }
    let sem = DispatchSemaphore(value: 0)
    var out: (Int, Data) = (0, Data())
    URLSession(configuration: .ephemeral).dataTask(with: req) { d, r, _ in out = ((r as? HTTPURLResponse)?.statusCode ?? 0, d ?? Data()); sem.signal() }.resume()
    sem.wait()
    return out
}
func obj(_ d: Data) -> [String: Any] { (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:] }
func png(_ seed: Int, size: Int = 48) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let p = rep.bitmapData!
    for i in 0..<(size * size) { p[i * 4] = UInt8((seed * 37 + i) & 255); p[i * 4 + 1] = UInt8((seed * 11 + i / 3) & 255); p[i * 4 + 2] = UInt8((seed * 5) & 255); p[i * 4 + 3] = 255 }
    return rep.representation(using: .png, properties: [:])!
}
let board = NSPasteboard(name: NSPasteboard.Name(pbName))

check("bridge started", !token.isEmpty)
check("401 without token", call("POST", "/v1/clipboard/file", body: png(0), type: "image/png", auth: false).0 == 401)
check("415 wrong content-type", call("POST", "/v1/clipboard/file", body: png(0), type: "image/gif").0 == 415)
check("415 not a PNG", call("POST", "/v1/clipboard/file", body: Data("nope".utf8), type: "image/png").0 == 415)
check("400 empty body", call("POST", "/v1/clipboard/file", body: Data(), type: "image/png").0 == 400)
check("404 GET", call("GET", "/v1/clipboard/file").0 == 404)

let one = png(1)
let r = call("POST", "/v1/clipboard/file", body: one, type: "image/png")
let j = obj(r.1)
check("200 clipboard/file", r.0 == 200 && j["ok"] as? Bool == true)
let path = j["path"] as? String ?? ""
check("file at clip/<sha256>.png (64 hex), 0600", path.hasPrefix(clipDir + "/") && path.range(of: "/[0-9a-f]{64}\\.png$", options: .regularExpression) != nil
      && ((try? FileManager.default.attributesOfItem(atPath: path))?[.posixPermissions] as? NSNumber)?.intValue == 0o600)
check("file bytes == body", (try? Data(contentsOf: URL(fileURLWithPath: path))) == one)

let types = board.pasteboardItems?.first?.types.map { $0.rawValue } ?? []
check("one pasteboard item", board.pasteboardItems?.count == 1)
check("pasteboard has public.file-url", types.contains("public.file-url"))
check("pasteboard has public.png", types.contains("public.png"))
check("pasteboard has public.tiff", types.contains("public.tiff"))
check("file-url resolves to the cached file", {
    guard let s = board.pasteboardItems?.first?.string(forType: .fileURL), let u = URL(string: s) else { return false }
    return u.path == path
}())
check("png on pasteboard == body", board.pasteboardItems?.first?.data(forType: .png) == one)
check("readObjects(NSURL fileURLs) yields the file", {
    let urls = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
    return urls.first?.path == path
}())

// idempotent: same bytes -> same file, no second file
_ = call("POST", "/v1/clipboard/file", body: one, type: "image/png")
check("same bytes reuse one file", ((try? FileManager.default.contentsOfDirectory(atPath: clipDir)) ?? []).count == 1)

// stack flow unaffected
let st = call("POST", "/v1/stack/add", body: one, type: "image/png")
check("stack/add still 200", st.0 == 200 && obj(st.1)["count"] as? Int == 1)

// LRU: 60 distinct files -> 50 kept, newest present, first (oldest) evicted
var firstPath = path
for seed in 100..<160 { usleep(2_000); _ = call("POST", "/v1/clipboard/file", body: png(seed), type: "image/png") }
let left = (try? FileManager.default.contentsOfDirectory(atPath: clipDir)) ?? []
check("clip/ capped at 50 files", left.count == 50)
check("oldest file evicted", !FileManager.default.fileExists(atPath: firstPath))
firstPath = ""
let lastBody = png(159)
check("newest file kept + on pasteboard", {
    guard let s = board.pasteboardItems?.first?.string(forType: .fileURL), let u = URL(string: s) else { return false }
    return FileManager.default.fileExists(atPath: u.path) && (try? Data(contentsOf: u)) == lastBody
}())

print("\(passed) passed, \(failed) failed")
exit(failed == 0 ? 0 : 1)
