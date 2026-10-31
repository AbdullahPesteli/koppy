# Koppy K19 — HUD spike (native pill + 5-file drag)

Base 7c0ea2d, branch `koppy/k19-hud-spike`. Time spent: ~25 min. Single goal: prove a native pill can start ONE drag session carrying N files.

Files: `bridge/hud/KoppyHUD.swift` (single file; `scripts/hud-build.sh` builds it), `bridge/hud/drop-test.html`, evidence in `docs/hud-spike/`.
Environment: macOS 26.4.1, Swift 6.3.2, arm64, 2 displays (main 3312x1863 pt). Input was synthesized with `cliclick`.

## Result: PASS (a, b, c, d)

| Step | Result | Evidence |
|---|---|---|
| (a) Over a full-screen app, no focus steal | PASS for visibility; PARTIAL for focus. Safari in its own full-screen Space (AXFullScreen) with the pill (56x44, `.canJoinAllSpaces` + `.fullScreenAuxiliary`, `.floating`) visible bottom-right; frontmost app was Safari. Focus-steal: see first caveat. | `docs/hud-spike/a-fullscreen.png` |
| (b) Drop into a Finder window | PASS. 1 drag, **5 files** (1–5.png) appeared in the destination folder; Finder status bar shows "5 öğe". | `b-finder-5files.png` |
| (c) Drop into `drop-test.html` (Safari) | PASS. `files.length = 5`, `items.length = 5`, names 1–5.png, `image/png`. | `c-safari-drop.png` |
| (d) Click writes files to pasteboard | PASS. A click wrote 5 file URLs to `NSPasteboard.general`; read back with `readObjects(NSURL, fileURLsOnly)` = 5 (1.png…5.png). | `status-events.jsonl` |

Event log: `dragBegan items=5`, `dragEnded op=1 (copy)`, `click pasteboardItems=5`.

## Caveats and what was NOT proven
- **(a) focus-steal measurement is partial.** The frontmost app was Safari while the pill was visible in full screen, and the pill was clicked once while Safari was full screen. But the check right after that click returned "Hermes", not Safari: a Space switch had happened from my own earlier Ctrl+Cmd+F keystrokes, so I cannot attribute it cleanly to the pill. Cleaner re-test needed (click the pill while a known app is frontmost, compare before/after, with no other input). Also, in the earlier drag runs the frontmost app read Finder (before the Finder drag) and Safari (after the Safari drag), consistent with no steal, but not a controlled measurement.
- Only Safari was tested as the web target. Chrome, Firefox and ChatGPT web's own drop handlers were not tested; each site may filter by type or limit the count.
- Only 5 items tried. Larger N and big files not measured.
- Multi-monitor: only the main display used. The second display has a negative-y origin (522,-1452), so placement needs per-screen logic.
- Spike uses `NSScreen.main!`; the panel does not follow the user across displays.
- A leftover Finder window ("dest") was not closed by AppleScript (error -10010); harmless.

## Risks
- **Signing and notarization:** the spike is an unsigned local binary. A shipped HUD needs Developer ID signing, hardened runtime and notarization. A nonactivating panel needs no special entitlement. A sandboxed app must use security-scoped access to the real clipboard-history files.
- **TCC:** the drag itself needs no permission. Accessibility / Screen Recording only if we want to auto-paste or detect the drop target. The test harness used Accessibility (cliclick, System Events), not the product.
- **Files must exist on disk:** drag sends `file://` URLs. Clipboard images held in memory must be written to a stable temp directory first (lifetime and cleanup policy needed), or use `NSFilePromiseProvider` for lazy materialization.
- **Multi-monitor / Spaces:** handle screen add/remove and per-display position (`NSScreen.screens`).
- **Targets that read only the pasteboard** (not drag) need the click path (d), then the user presses Cmd+V.
- Mission Control / Stage Manager interplay not checked.

## Estimate for 0.10
- Productize the pill (persisted position, drag to move, multi-display, show/hide, login item): 2–3 days
- Real data from the bridge (history → temp files, multi-select UI, `NSFilePromiseProvider`): 3–4 days
- Signing, notarization, installer and update path: 2 days
- Tests on Chrome, Firefox, ChatGPT, Gemini, Slack, Finder and full-screen scenarios: 2 days
- Total roughly 9–11 working days (~2 weeks); main uncertainty is per-site drop behavior.

## Alternative if a target rejects the drag
Click-to-pasteboard (d) and the user pastes, or the bridge posts a synthetic Cmd+V (needs Accessibility).
