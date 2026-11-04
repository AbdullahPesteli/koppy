import AppKit
import Foundation

// Stack API tests. Spawns its OWN bridge process (temp port, token file, stack dir);
// never touches the installed LaunchAgent. Run: bridge/tests/run.sh
let args = CommandLine.arguments
guard args.count >= 2 else { fputs("usage: StackAPITests <bridge-binary>\n", stderr); exit(2) }
let tmp = NSTemporaryDirectory() + "koppy-stack-test-\(getpid())"
try? FileManager.default.createDirectory(atPath: tmp, withIntermediateDirectories: true)
let tokenFile = tmp + "/token", stackDir = tmp + "/stack"
let port = 48000 + Int(getpid() % 1000)
let proc = Process()
proc.executableURL = URL(fileURLWithPath: args[1])
proc.arguments = ["--port", "\(port)", "--token-file", tokenFile, "--stack-dir", stackDir]
proc.standardOutput = FileHandle.nullDevice
try proc.run()
defer { proc.terminate() }
for _ in 0..<50 { if FileManager.default.fileExists(atPath: tokenFile) { break }; usleep(100_000) }
usleep(300_000)
let token = (try? String(contentsOfFile: tokenFile, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

var passed = 0, failed = 0
func check(_ name: String, _ cond: Bool) {
    if cond { passed += 1; print("PASS \(name)") } else { failed += 1; print("FAIL \(name)") }
}

func call(_ method: String, _ path: String, body: Data? = nil, type: String? = nil, name: String? = nil, auth: Bool = true) -> (Int, Data) {
    var req = URLRequest(url: URL(string: "http://127.0.0.1:\(port)\(path)")!)
    req.httpMethod = method
    req.httpBody = body
    if auth { req.setValue(token, forHTTPHeaderField: "X-Koppy-Token") }
    if let type { req.setValue(type, forHTTPHeaderField: "Content-Type") }
    if let name { req.setValue(name, forHTTPHeaderField: "X-Koppy-Name") }
    let sem = DispatchSemaphore(value: 0)
    var out: (Int, Data) = (0, Data())
    URLSession(configuration: .ephemeral).dataTask(with: req) { d, r, _ in
        out = ((r as? HTTPURLResponse)?.statusCode ?? 0, d ?? Data()); sem.signal()
    }.resume()
    sem.wait()
    return out
}
func obj(_ d: Data) -> [String: Any] { (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:] }

func png(_ seed: Int, size: Int = 48) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let p = rep.bitmapData!
    for i in 0..<(size * size) {
        p[i * 4] = UInt8((seed * 37 + i) & 255); p[i * 4 + 1] = UInt8((seed * 11 + i / 3) & 255)
        p[i * 4 + 2] = UInt8((seed * 5) & 255); p[i * 4 + 3] = 255
    }
    return rep.representation(using: .png, properties: [:])!
}
func jpeg(_ seed: Int) -> Data {
    NSBitmapImageRep(data: png(seed))!.representation(using: .jpeg, properties: [:])!
}

// health reachable?
check("bridge started (token present)", !token.isEmpty)

// 401
check("401 add without token", call("POST", "/v1/stack/add", body: png(0), type: "image/png", auth: false).0 == 401)
check("401 list without token", call("GET", "/v1/stack", auth: false).0 == 401)

// empty list
var r = call("GET", "/v1/stack")
check("list empty", r.0 == 200 && obj(r.1)["count"] as? Int == 0)

// add
r = call("POST", "/v1/stack/add", body: png(1), type: "image/png", name: "shot one.png")
var j = obj(r.1)
let firstID = j["id"] as? String ?? ""
check("add 200 + hex16 id", r.0 == 200 && firstID.count == 16 && j["count"] as? Int == 1 && j["evicted"] == nil)

// file 0600 on disk
let attrs = try? FileManager.default.attributesOfItem(atPath: "\(stackDir)/\(firstID).png")
check("file stored 0600", (attrs?[.posixPermissions] as? NSNumber)?.intValue == 0o600)

// duplicate
r = call("POST", "/v1/stack/add", body: png(1), type: "image/png")
j = obj(r.1)
check("duplicate flagged, count not increased", r.0 == 200 && j["duplicate"] as? Bool == true && j["count"] as? Int == 1 && j["id"] as? String == firstID)

// jpeg accepted
r = call("POST", "/v1/stack/add", body: jpeg(2), type: "image/jpeg")
check("jpeg accepted", r.0 == 200 && obj(r.1)["count"] as? Int == 2)

// list
r = call("GET", "/v1/stack")
j = obj(r.1)
let items = j["items"] as? [[String: Any]] ?? []
check("list has 2 items with fields", items.count == 2 && items[0]["name"] as? String == "shot one.png" && items[0]["path"] as? String == "\(stackDir)/\(firstID).png" && items[0]["addedAt"] != nil && items[0]["bytes"] != nil)

// file + path
r = call("GET", "/v1/stack/file/\(firstID)")
check("file returns PNG bytes", r.0 == 200 && r.1.starts(with: [0x89, 0x50, 0x4E, 0x47]))
r = call("GET", "/v1/stack/path/\(firstID)")
check("path returns file path", r.0 == 200 && obj(r.1)["path"] as? String == "\(stackDir)/\(firstID).png")
check("file unknown id 404", call("GET", "/v1/stack/file/0123456789abcdef").0 == 404)
check("path traversal id rejected", call("GET", "/v1/stack/file/..%2f..%2fetc").0 == 404)

// 415
check("415 wrong content-type", call("POST", "/v1/stack/add", body: png(3), type: "image/gif").0 == 415)
check("415 type/content mismatch", call("POST", "/v1/stack/add", body: Data("not an image at all".utf8), type: "image/png").0 == 415)

// 413
check("413 item > 25MB", call("POST", "/v1/stack/add", body: Data(repeating: 0x89, count: 26 * 1024 * 1024), type: "image/png").0 == 413)

// remove
r = call("POST", "/v1/stack/remove", body: Data("{\"id\":\"\(firstID)\"}".utf8), type: "application/json")
check("remove -> count 1", r.0 == 200 && obj(r.1)["count"] as? Int == 1)
check("removed file gone from disk", !FileManager.default.fileExists(atPath: "\(stackDir)/\(firstID).png"))
check("remove unknown 404", call("POST", "/v1/stack/remove", body: Data("{\"id\":\"\(firstID)\"}".utf8), type: "application/json").0 == 404)

// eviction at 10 items: stack currently has 1 (jpeg). Add 9 more => 10, then 1 more => evicts oldest.
var ids: [String] = []
var lastEvicted: String? = nil
var oldest = ""
if let it = obj(call("GET", "/v1/stack").1)["items"] as? [[String: Any]], let f = it.first?["id"] as? String { oldest = f }
for seed in 10..<20 {
    usleep(5_000)
    let rr = call("POST", "/v1/stack/add", body: png(seed), type: "image/png")
    let jj = obj(rr.1)
    ids.append(jj["id"] as? String ?? "")
    if let e = jj["evicted"] as? String { lastEvicted = e }
}
r = call("GET", "/v1/stack")
check("count capped at 10", obj(r.1)["count"] as? Int == 10)
check("oldest evicted and reported in response", lastEvicted == oldest && !oldest.isEmpty)
check("evicted file removed from disk", !FileManager.default.fileExists(atPath: "\(stackDir)/\(oldest).png"))

// clear
r = call("POST", "/v1/stack/clear")
check("clear -> count 0", r.0 == 200 && obj(r.1)["count"] as? Int == 0)
r = call("GET", "/v1/stack")
check("list empty after clear", obj(r.1)["count"] as? Int == 0)
let left = ((try? FileManager.default.contentsOfDirectory(atPath: stackDir)) ?? []).filter { $0.hasSuffix(".png") }
check("no png left on disk", left.isEmpty)

print("RESULT passed=\(passed) failed=\(failed)")
try? FileManager.default.removeItem(atPath: tmp)
proc.terminate()
exit(failed == 0 ? 0 : 1)
