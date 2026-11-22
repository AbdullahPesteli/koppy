import AppKit
let pb = NSPasteboard.general
var out:[String]=[]
for it in pb.pasteboardItems ?? [] { for t in it.types { out.append("\(t.rawValue):\(it.data(forType:t)?.count ?? -1)") } }
print(pb.changeCount, out.joined(separator:","))
