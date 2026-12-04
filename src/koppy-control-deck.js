(function (root, factory) {
    const api = factory();
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.KoppyControlDeck = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    // K42 surface v4: the bundle comes first; live counts, bytes, and status stay grounded in the bridge/local data.
    const ACCENT = "#C9A227";
    const MODIFIERS = [
        { id: "ctrl", label: "⌃", name: "Control" },
        { id: "alt", label: "⌥", name: "Option" },
        { id: "shift", label: "⇧", name: "Shift" },
        { id: "command", label: "⌘", name: "Command" },
    ];
    const BRIDGE_LABELS = { connected: "Bağlı", closed: "Kapalı", "key-stale": "Anahtar eski", "no-token": "Anahtar yok", unknown: "…" };

    function createUpdateChecker(options) {
        return () => new Promise((resolve, reject) => {
            const fail = () => reject(new Error("yayın okunamadı"));
            try { options.request({
                method: "GET", url: options.url, cache: false, timeout: 5000,
                onerror: fail, ontimeout: fail, onabort: fail,
                onload(response) {
                    const match = String(response.responseText || "").match(/^\/\/\s*@version\s+(\d+(?:\.\d+)*)(?=\s|$)/m);
                    if (response.status !== 200 || !match || !/^\d+(?:\.\d+)*$/.test(options.version)) return fail();
                    const published = match[1].split(".").map(Number);
                    const installed = options.version.split(".").map(Number);
                    const difference = published.map((part, index) => part - (installed[index] || 0)).find(part => part !== 0) || 0;
                    resolve(difference > 0 ? match[1] + " hazır" : "Güncel (" + options.version + ")");
                },
            }); } catch (_) { fail(); }
        });
    }

    function createLatestVersionFetcher(options) {
        return () => new Promise((resolve, reject) => {
            const fail = () => reject(new Error("yayın okunamadı"));
            try { options.request({
                method: "GET", url: options.url, cache: false, timeout: 5000,
                onerror: fail, ontimeout: fail, onabort: fail,
                onload(response) {
                    const match = String(response.responseText || "").match(/^\/\/\s*@version\s+(\d+(?:\.\d+)*)(?=\s|$)/m);
                    if (response.status !== 200 || !match) return fail();
                    resolve(match[1]);
                },
            }); } catch (_) { fail(); }
        });
    }

    function activeModifier(prefs) {
        const keys = prefs && prefs.floatBar && prefs.floatBar.globalkeys || {};
        return (MODIFIERS.find(item => keys[item.id]) || MODIFIERS[3]).id;
    }

    function previewEnabled(prefs) {
        const keys = prefs && prefs.floatBar && prefs.floatBar.globalkeys || {};
        return MODIFIERS.some(item => keys[item.id]);
    }

    // Pure helpers (unit-tested).
    function formatAgo(timestamp, now) {
        const at = Number(timestamp || 0);
        if (!at) return "—";
        const seconds = Math.max(0, Math.floor((Number(now || Date.now()) - at) / 1000));
        if (seconds < 1) return "şimdi";
        if (seconds < 60) return seconds + " sn önce";
        if (seconds < 3600) return Math.floor(seconds / 60) + " dk önce";
        if (seconds < 86400) return Math.floor(seconds / 3600) + " sa önce";
        return Math.floor(seconds / 86400) + " gün önce";
    }

    function formatAgoShort(timestamp, now) {
        const at = Number(timestamp || 0);
        if (!at) return "";
        const seconds = Math.max(0, Math.floor((Number(now || Date.now()) - at) / 1000));
        if (seconds < 1) return "şimdi";
        if (seconds < 60) return seconds + " sn";
        if (seconds < 3600) return Math.floor(seconds / 60) + " dk";
        if (seconds < 86400) return Math.floor(seconds / 3600) + " sa";
        return Math.floor(seconds / 86400) + " gün";
    }

    function formatBytes(bytes) {
        const value = Math.max(0, Number(bytes) || 0);
        if (value < 1024) return value + " B";
        if (value < 1024 * 1024) return Math.round(value / 1024) + " KB";
        return (Math.round(value / 1024 / 1024 * 10) / 10).toString().replace(".", ",") + " MB";
    }

    function compareVersions(installed, published) {
        const a = String(installed || "").split(".").map(Number);
        const b = String(published || "").split(".").map(Number);
        if (a.some(Number.isNaN) || b.some(Number.isNaN) || !a.length || !b.length) return null;
        const length = Math.max(a.length, b.length);
        for (let i = 0; i < length; i += 1) {
            const diff = (b[i] || 0) - (a[i] || 0);
            if (diff) return diff > 0 ? 1 : -1;
        }
        return 0;
    }

    function fold(text) {
        return String(text || "").replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/[çğöşü]/g, ch => ({ "ç": "c", "ğ": "g", "ö": "o", "ş": "s", "ü": "u" })[ch]);
    }

    // The default list (empty query or "koppy") is the four core commands; extra tools only match by their own words.
    function matchCommands(commands, query) {
        const q = fold(query).trim();
        if (!q || q === "koppy") return commands.filter(item => item.core);
        return commands.filter(item => fold(item.label + " " + (item.words || "")).includes(q) || (item.core && "koppy".startsWith(q)));
    }

    function statusModel(input) {
        const o = input || {};
        const state = o.bridgeState || "unknown";
        const label = "Köprü " + (BRIDGE_LABELS[state] || BRIDGE_LABELS.unknown);
        const ago = formatAgoShort(o.lastCopyAt, o.now);
        const copy = ago ? "Son kopya " + ago : "Son kopya yok";
        const summaryCopy = ago ? (ago === "şimdi" ? "şimdi" : ago + " önce") : "";
        const installed = String(o.installedVersion || "");
        const cmp = o.latestVersion ? compareVersions(installed, o.latestVersion) : null;
        const version = installed ? installed : "";
        if (o.latestVersionError) return { mode: "problem", text: [label, copy, "Sürüm denetlenemedi"].filter(Boolean).join(" · "), action: "update", actionLabel: "Yenile" };
        if (state === "closed") return { mode: "problem", text: [label, summaryCopy ? "· " + summaryCopy : "", version ? "· " + version : ""].filter(Boolean).join(" "), action: "reconnect", actionLabel: "Yeniden bağlan" };
        if (state === "key-stale" || state === "no-token") return { mode: "problem", text: [label, summaryCopy ? "· " + summaryCopy : "", version ? "· " + version : ""].filter(Boolean).join(" "), action: "key", actionLabel: "Yeniden bağlan" };
        const statusText = [label, summaryCopy ? "· " + summaryCopy : "", version ? "· " + version : ""].filter(Boolean).join(" ");
        if (cmp === 1) return { mode: "update", text: statusText, action: "update", actionLabel: "Yenile" };
        return { mode: state === "connected" ? "ok" : "problem", text: statusText, action: state === "connected" ? null : "reconnect", actionLabel: state === "connected" ? "" : "Yeniden bağlan" };
    }

    function create(doc, tag, className, text) {
        const element = doc.createElement(tag);
        if (className) element.className = className;
        if (text != null) element.textContent = text;
        return element;
    }

    const STYLE = `
        :host { all: initial; }
        *, *::before, *::after { box-sizing: border-box; }
        [hidden] { display: none !important; }
        .panel { position: fixed; right: 20px; top: 82px; width: min(340px, calc(100vw - 32px)); transform: translateY(-4px); opacity: 0; pointer-events: none; color: #f5f5f7; background: #18191c; border: 1px solid #25272b; border-radius: 16px; max-height: calc(100vh - 100px); overflow-y: auto; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; transition: opacity 140ms ease, transform 140ms ease; }
        .panel.open { opacity: 1; transform: none; pointer-events: auto; } .panel.dragging { transition: none; }
        button, input { appearance: none; font: inherit; color: inherit; }
        button { cursor: pointer; }
        .header { display: flex; align-items: center; gap: 6px; padding: 10px 12px 0; }
        .title { display: flex; min-width: 0; margin-right: auto; align-items: center; gap: 8px; cursor: grab; user-select: none; touch-action: none; } .panel.dragging .title { cursor: grabbing; }
        .mark { width: 20px; height: 20px; display: grid; place-items: center; border-radius: 5px; background: #292b30; font-size: 12px; font-weight: 700; }
        .brand { font-size: 14px; font-weight: 600; letter-spacing: -.01em; }
        .kbd { height: 22px; padding: 0 7px; border: 1px solid #34373d; border-radius: 6px; background: transparent; color: #a1a1a6; font-size: 11px; } .kbd:hover { color: #f5f5f7; border-color: #636366; }
        .icon { width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: #a1a1a6; font-size: 19px; line-height: 1; } .icon:hover { color: #f5f5f7; background: #292b30; }
        .palette { position: absolute; z-index: 2; top: 10px; right: 10px; left: 10px; margin: 0; border: 1px solid #34373d; border-radius: 10px; background: #17181b; box-shadow: 0 12px 32px rgba(0,0,0,.42); }
        .palette-input { display: block; width: 100%; height: 38px; padding: 0 10px; border: 0; border-bottom: 1px solid #34373d; border-radius: 10px 10px 0 0; background: transparent; color: #f5f5f7; font-size: 13px; outline: 0; } .palette-input::placeholder { color: #777a80; }
        .palette:focus-within { border-color: #4b4d52; }
        .cmds { margin: 0; padding: 4px 0; list-style: none; }
        .cmd { position: relative; display: flex; justify-content: space-between; gap: 8px; min-height: 38px; align-items: center; padding: 6px 10px 6px 14px; color: #d1d1d6; cursor: default; } .cmd::before { position: absolute; top: 5px; bottom: 5px; left: 0; width: 3px; background: transparent; content: ""; } .cmd[aria-selected="true"] { background: #24262a; color: #fff; } .cmd[aria-selected="true"]::before { background: ${ACCENT}; } .cmd.none { color: #8e8e93; }
        .cmd-hint { color: #8e8e93; font-size: 11px; font-variant-numeric: tabular-nums; } .cmd[aria-selected="true"] .cmd-hint { color: #a1a1a6; }
        .palette-hint { padding: 8px 12px; border-top: 1px solid #34373d; color: #909197; font-size: 11px; }
        .bundle { padding: 0 14px 0; }
        .filmstrip { height: 44px; margin: 0 -14px; overflow: hidden; }
        .filmtrack { display: flex; height: 44px; padding-left: 0; }
        .frame { position: relative; flex: 0 0 44px; width: 44px; height: 44px; overflow: hidden; margin-right: -2px; border-radius: 0 7px 7px 0; background: #27292e; }
        .frame:first-child { border-radius: 7px 7px 7px 0; }
        .frame:last-child { margin-right: 0; }
        .frame-img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .frame-overflow { display: grid; place-items: center; background: #292b30; color: #d1d1d6; font-size: 12px; font-weight: 600; }
        .bundle-summary { display: flex; min-height: 80px; align-items: center; gap: 12px; padding: 4px 2px 8px; }
        .bundle-count { color: #f5f5f7; font-size: 40px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
        .bundle-meta { color: #92949a; font-size: 11px; white-space: nowrap; }
        .bundle-clear { margin-left: auto; padding: 8px 4px; border: 0; background: transparent; color: #e6e6e9; font-size: 13px; }
        .bundle-clear:hover { color: #fff; }
        .empty { min-height: 80px; padding: 0 2px; align-content: center; color: #a1a1a6; font-size: 12px; }
        .empty strong { font: inherit; }
        .foot { display: none; }
        .link { padding: 2px 0; border: 0; background: transparent; color: ${ACCENT}; font-size: 12px; } .link:hover { text-decoration: underline; }
        .line { display: flex; width: 100%; min-height: 34px; align-items: center; gap: 6px; margin: 0; padding: 0 14px; border: 0; border-top: 1px solid #34363b; background: #1b1d21; color: #92949a; font-size: 11px; text-align: left; font-variant-numeric: tabular-nums; }
        .status-dot { display: none; }
        .line-text { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .line-action { flex: none; color: #c7c8cc; text-decoration: none; }
        button.line { cursor: pointer; } button.line:hover { background: #212327; }
        .switches { border-top: 1px solid #34363b; padding: 2px 14px 0; }
        .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; } .row + .row { border-top: 1px solid #2d2f34; }
        .row-label { font-size: 15px; }
        .sw { position: relative; flex: none; width: 44px; height: 26px; padding: 0; border: 0; border-radius: 13px; background: #42444a; transition: background 120ms ease; } .sw::after { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #fff; transition: transform 120ms ease; }
        .sw[aria-checked="true"] { background: #42444a; box-shadow: inset 0 0 0 1px ${ACCENT}; } .sw[aria-checked="true"]::after { transform: translateX(18px); }
        .palette-trigger { display: flex; width: 100%; min-height: 46px; align-items: center; justify-content: center; gap: 6px; margin: 10px 0 12px; border: 0; border-radius: 10px; background: #292b30; color: #ededf0; font-size: 14px; }
        .palette-trigger:hover { background: #303238; }
        button:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; } .line:focus-visible { outline-offset: -2px; }
        @media (max-width: 600px) { .panel { right: 8px; left: 8px; top: auto; bottom: 8px; width: auto; } .panel.manual { right: auto; bottom: auto; } }
        @media (prefers-reduced-motion: reduce) { .panel, .sw, .sw::after { transition: none; } }
    `;

    function install(options) {
        const settings = options || {};
        const doc = settings.document;
        const win = settings.window || (doc && doc.defaultView);
        const config = settings.config;
        const prefs = settings.prefs;
        if (!doc || !doc.documentElement || !config || !prefs) return false;
        if (config.__koppyControlDeck) return config.__koppyControlDeck;

        let host;
        let root;
        let panel;
        let body;
        let palette;
        let paletteInput;
        let paletteList;
        let lineNode;
        let isOpen = false;
        let paletteOpen = false;
        let paletteIndex = 0;
        let paletteVisible = [];
        let flash = null;
        let flashTimer;
        let lastModifier = null;
        let stackOnCopy = typeof settings.getStackOnCopy === "function" ? settings.getStackOnCopy() !== false : true;
        let bridgeInfo = { state: settings.bridgeState || "unknown", count: null, bytes: 0, items: null, text: "" };
        let latestVersion = Object.prototype.hasOwnProperty.call(settings, "latestVersion") ? settings.latestVersion : null;
        let latestFetchedAt = latestVersion || settings.latestVersionError ? Date.now() : 0;
        let statusSeq = 0;
        let tickTimer;
        let tickCount = 0;
        let refreshTimer;
        let drag;
        let returnFocus = null;
        const thumbs = new Map(); // tile key -> { blob, url, thumb }
        let stackState = typeof settings.getStackState === "function"
            ? settings.getStackState()
            : { enabled: false, count: 0, bytes: 0, maxItems: 10, maxBytes: 150 * 1024 * 1024 };

        if (typeof settings.onStackChange === "function") {
            settings.onStackChange(nextState => {
                stackState = nextState || stackState;
                if (isOpen) { renderBody(); scheduleBridgeRefresh(); }
            });
        }

        function isUserEvent(event) {
            return settings.requireTrusted === false || Boolean(event && event.isTrusted);
        }

        function save(values) {
            const entries = Object.entries(values || {});
            if (!entries.length) return false;
            for (const [key] of entries) {
                if (!config.fields || !config.fields[key]) return false;
            }
            entries.forEach(([key, value]) => config.set(key, value));
            return config.save() !== false;
        }

        function localItems() {
            return typeof settings.getStackItems === "function" ? (settings.getStackItems() || []) : [];
        }

        // One list of tiles: the bridge's shared bundle when it has items, else this page's own bundle.
        function tiles() {
            if (bridgeInfo.state === "connected" && Array.isArray(bridgeInfo.items) && bridgeInfo.items.length) {
                return bridgeInfo.items.map(item => ({ key: "b:" + item.id, source: "bridge", id: item.id, name: item.name || "koppy.png", bytes: Number(item.bytes) || 0 }));
            }
            return localItems().map(item => ({ key: "l:" + item.key, source: "local", id: item.key, name: item.name || "koppy.png", bytes: Number(item.bytes) || 0, blob: item.blob }));
        }

        function lastCopyAt() { return typeof settings.getLastCopyAt === "function" ? Number(settings.getLastCopyAt() || 0) : 0; }

        function setFlash(text, error) {
            flash = { text, error: Boolean(error) };
            clearTimeout(flashTimer);
            flashTimer = win && win.setTimeout ? win.setTimeout(() => { flash = null; updateLine(); }, 4000) : null;
            updateLine();
        }

        function releaseFocus() {
            const active = root && root.activeElement;
            if (active && typeof active.blur === "function") active.blur();
        }

        function openSettings() {
            releaseFocus();
            hide();
            if (typeof settings.openFullSettings === "function") settings.openFullSettings("control");
        }

        // ---- thumbnails ---------------------------------------------------------------------------
        // The tile shows the real file (object URL): a native image drag from the strip then carries the
        // original bytes, never a downsampled copy. If a strict page CSP blocks blob: images, fall back to a data URL.
        function ensureThumb(tile, img) {
            let entry = thumbs.get(tile.key);
            const show = () => {
                img.dataset.dragUrl = entry.url || "";
                img.addEventListener("error", () => {
                    if (entry.dataUrl || typeof FileReader === "undefined") { img.dataset.broken = "true"; return; }
                    const reader = new FileReader();
                    reader.onload = () => { entry.dataUrl = String(reader.result); if (img.isConnected) img.src = entry.dataUrl; };
                    reader.readAsDataURL(entry.blob);
                }, { once: true });
                img.src = entry.dataUrl || entry.url;
            };
            const fill = blob => {
                if (!blob) return;
                entry = thumbs.get(tile.key) || { blob, url: null, dataUrl: null };
                entry.blob = blob;
                if (!entry.url && typeof URL !== "undefined" && URL.createObjectURL) entry.url = URL.createObjectURL(blob);
                thumbs.set(tile.key, entry);
                if (img.isConnected) show();
            };
            if (entry) return show();
            if (tile.blob) return fill(tile.blob);
            if (typeof settings.getBridgeFile === "function") {
                Promise.resolve().then(() => settings.getBridgeFile(tile.id)).then(fill).catch(() => { img.dataset.broken = "true"; });
            }
        }

        function pruneThumbs(live) {
            for (const [key, entry] of thumbs) {
                if (live.has(key)) continue;
                if (entry.url && URL.revokeObjectURL) URL.revokeObjectURL(entry.url);
                thumbs.delete(key);
            }
        }

        function dragStart(event, tile, img) {
            const dt = event.dataTransfer;
            if (!dt) return;
            const entry = thumbs.get(tile.key);
            const url = entry && entry.url || img.dataset.dragUrl;
            const type = entry && entry.blob && entry.blob.type || "image/png";
            const name = /\.(png|jpe?g|webp|gif)$/i.test(tile.name) ? tile.name : tile.name + ".png";
            dt.effectAllowed = "copy";
            if (url) {
                try { dt.setData("DownloadURL", type + ":" + name + ":" + url); } catch (_) { /* Gecko: native image drag below */ }
            }
            try { if (dt.setDragImage) dt.setDragImage(img, 28, 28); } catch (_) { /* optional */ }
        }

        // ---- removal -------------------------------------------------------------------------------
        function removeTile(tile) {
            if (tile.source === "bridge") {
                if (typeof settings.removeBridgeItem === "function") {
                    Promise.resolve().then(() => settings.removeBridgeItem(tile.id)).then(refreshBridge).catch(() => setFlash("Köprüden kaldırılamadı", true));
                }
                if (typeof settings.removeStackItem === "function") stackState = settings.removeStackItem({ name: tile.name }) || stackState;
                bridgeInfo.items = (bridgeInfo.items || []).filter(item => item.id !== tile.id);
            } else if (typeof settings.removeStackItem === "function") {
                stackState = settings.removeStackItem({ key: tile.id }) || stackState;
            }
            renderBody();
        }

        function clearAll() {
            if (typeof settings.clearStack === "function") stackState = settings.clearStack() || stackState;
            bridgeInfo.items = bridgeInfo.state === "connected" ? [] : bridgeInfo.items;
            bridgeInfo.count = bridgeInfo.state === "connected" ? 0 : bridgeInfo.count;
            if (typeof settings.clearBridgeStack === "function") {
                Promise.resolve().then(() => settings.clearBridgeStack()).then(refreshBridge).catch(() => setFlash("Köprüdeki demet temizlenemedi", true));
            }
            renderBody();
        }

        // ---- status line ---------------------------------------------------------------------------
        function model() {
            return statusModel({
                bridgeState: bridgeInfo.state, lastCopyAt: lastCopyAt(), now: Date.now(),
                installedVersion: settings.installedVersion, latestVersion,
                latestVersionError: settings.latestVersionError === true,
            });
        }

        function runAction(action) {
            if (action === "update") {
                if (typeof settings.getLatestVersion === "function") {
                    setFlash("Sürüm denetlenemedi", true);
                    Promise.resolve().then(() => settings.getLatestVersion()).then(version => {
                        latestVersion = version || null;
                        settings.latestVersionError = false;
                        latestFetchedAt = Date.now();
                        updateLine();
                    }).catch(() => {
                        settings.latestVersionError = true;
                        updateLine();
                    });
                }
            }
            else if (action === "install") {
                if (typeof settings.openDownload === "function") settings.openDownload(settings.downloadUrl);
            }
            else if (action === "reconnect") { setFlash("Köprüye bağlanılıyor…"); refreshBridge().then(() => { if (bridgeInfo.state === "connected") setFlash("Köprü bağlandı"); else setFlash("Köprü yanıt vermedi", true); }); }
            else if (action === "key") { setFlash("Köprü bağlantısı yenilenemedi", true); openSettings(); }
        }

        function renderLine() {
            const status = model();
            const shown = flash && flash.persistent ? status : flash ? { mode: flash.error ? "problem" : "ok", text: flash.text, action: null, actionLabel: "" } : status;
            const actionable = Boolean(shown.action);
            const node = create(doc, actionable ? "button" : "div", "line " + shown.mode);
            if (actionable) { node.type = "button"; node.dataset.action = shown.action; }
            else { node.setAttribute("role", "status"); node.setAttribute("aria-live", "polite"); }
            node.dataset.focusKey = "line";
            node.dataset.line = "true";
            const text = create(doc, "span", "line-text", shown.text);
            node.append(create(doc, "span", "status-dot"), text);
            if (actionable) {
                node.append(create(doc, "span", "line-action", shown.actionLabel));
                node.setAttribute("aria-label", shown.text + ". " + shown.actionLabel);
                node.addEventListener("click", event => { if (isUserEvent(event)) runAction(shown.action); });
            }
            if (shown.action === "install" && flash && flash.persistent) flash = null;
            if (bridgeInfo.text) node.title = bridgeInfo.text;
            return node;
        }

        // In-place refresh: the line text ticks every second without touching focus.
        function updateLine() {
            if (!body || !lineNode || !lineNode.isConnected) return;
            const next = renderLine();
            const same = lineNode.className === next.className && lineNode.tagName === next.tagName;
            if (same) {
                const focused = root.activeElement === lineNode;
                lineNode.replaceChildren(...next.childNodes);
                lineNode.title = next.title;
                if (next.getAttribute("aria-label")) lineNode.setAttribute("aria-label", next.getAttribute("aria-label")); else lineNode.removeAttribute("aria-label");
                if (focused) lineNode.focus({ preventScroll: true });
                if (lineNode.dataset.action !== next.dataset.action) { lineNode.replaceWith(next); lineNode = next; }
                else if (next.dataset.action) { lineNode.onclick = () => runAction(next.dataset.action); }
            } else {
                const focused = root.activeElement === lineNode;
                lineNode.replaceWith(next);
                lineNode = next;
                if (focused && next.focus) next.focus({ preventScroll: true });
            }
        }

        // ---- body ----------------------------------------------------------------------------------
        function renderBody() {
            if (!root || !body) return;
            const focused = root.activeElement;
            const focusKey = focused && focused.dataset ? focused.dataset.focusKey : "";
            body.textContent = "";

            const list = tiles();
            pruneThumbs(new Set(list.map(tile => tile.key)));
            const section = create(doc, "section", "bundle");
            section.setAttribute("aria-label", "Demet");
            if (!list.length) {
                section.append(create(doc, "p", "empty", "Henüz kopya yok — görselin üstüne gel, ⌘C"));
            } else {
                const strip = create(doc, "div", "filmstrip");
                strip.setAttribute("role", "list");
                strip.setAttribute("aria-label", "Demetteki görseller");
                const track = create(doc, "div", "filmtrack");
                const visibleCount = Math.min(list.length, 4);
                list.slice(0, visibleCount).forEach((tile, index) => {
                    const frame = create(doc, "div", "frame");
                    frame.setAttribute("role", "listitem");
                    frame.setAttribute("aria-label", (index + 1) + ". görsel · " + formatBytes(tile.bytes));
                    const img = create(doc, "img", "frame-img");
                    img.alt = (index + 1) + ". görsel · " + formatBytes(tile.bytes);
                    ensureThumb(tile, img);
                    frame.appendChild(img);
                    track.appendChild(frame);
                });
                if (list.length > 4) {
                    const overflow = create(doc, "div", "frame frame-overflow", "+" + (list.length - 3));
                    overflow.setAttribute("role", "listitem");
                    overflow.setAttribute("aria-label", (list.length - 3) + " görsel daha");
                    track.appendChild(overflow);
                }
                strip.appendChild(track);
                section.appendChild(strip);

                const total = list.reduce((sum, tile) => sum + tile.bytes, 0);
                const summary = create(doc, "div", "bundle-summary");
                summary.dataset.cell = "stack";
                summary.append(create(doc, "span", "bundle-count", String(list.length)), create(doc, "span", "bundle-meta", "görsel · " + formatBytes(total)));
                const clear = create(doc, "button", "bundle-clear", "Temizle");
                clear.type = "button";
                clear.dataset.focusKey = "clear";
                clear.setAttribute("aria-label", "Demeti temizle");
                clear.addEventListener("click", event => { if (isUserEvent(event)) clearAll(); });
                summary.appendChild(clear);
                section.appendChild(summary);
            }
            body.appendChild(section);

            lineNode = renderLine();
            body.appendChild(lineNode);

            const switches = create(doc, "section", "switches");
            switches.setAttribute("aria-label", "Davranış");
            const modifier = MODIFIERS.find(item => item.id === activeModifier(prefs)) || MODIFIERS[3];
            const previewLabel = activeModifier(prefs) === "command" ? "⌘" : modifier.label;
            switches.appendChild(switchRow("preview", "Önizleme " + previewLabel + " basılı", previewEnabled(prefs), () => {
                const on = previewEnabled(prefs);
                if (on) lastModifier = activeModifier(prefs);
                const wanted = on ? null : (lastModifier || "command");
                const values = {};
                MODIFIERS.forEach(item => { values["floatBar.globalkeys." + item.id] = item.id === wanted; });
                if (save(values)) renderBody(); else setFlash("Kaydedilemedi; değişiklik uygulanmadı", true);
            }, "Kapalıyken hiçbir tuş önizleme açmaz; ⌘C etkilenmez"));
            switches.appendChild(switchRow("stack", "Demete ekle", stackOnCopy, () => {
                stackOnCopy = !stackOnCopy;
                if (typeof settings.setStackOnCopy === "function") settings.setStackOnCopy(stackOnCopy);
                renderBody();
            }, "Kapalıyken ⌘C yalnız panoya kopyalar"));
            body.appendChild(switches);

            if (focusKey) {
                const target = root.querySelector('[data-focus-key="' + focusKey + '"]');
                if (target && !target.disabled && typeof target.focus === "function") target.focus({ preventScroll: true });
            }
        }

        function switchRow(key, label, on, onToggle, hint) {
            const item = create(doc, "div", "row");
            const text = create(doc, "span", "row-label", label);
            text.id = "row-" + key;
            const control = create(doc, "button", "sw");
            control.type = "button";
            control.dataset.focusKey = "sw-" + key;
            control.setAttribute("role", "switch");
            control.setAttribute("aria-checked", String(on));
            control.setAttribute("aria-labelledby", text.id);
            control.title = hint;
            control.addEventListener("click", event => { if (isUserEvent(event)) onToggle(); });
            item.append(text, control);
            return item;
        }

        // ---- command list (⌘K) ---------------------------------------------------------------------
        function commands() {
            const count = tiles().length;
            return [
                { id: "settings", label: "Tüm ayarlar", hint: "", words: "ayar ayarlar tercihler", core: false, run: () => { if (typeof settings.openFullSettings === "function") settings.openFullSettings("control"); } },
                { id: "clear", label: "Demeti temizle", hint: count ? count + " görsel" : "boş", words: "temizle sil bosalt", core: true, run: () => { if (count) clearAll(); setFlash(count ? "Demet temizlendi · pano aynen korundu" : "Demet zaten boş"); } },
                { id: "bridge", label: "Köprüyü test et", hint: "", words: "baglanti kopru hud", core: true, run: () => {
                    setFlash("Köprü sınanıyor…");
                    refreshBridge().then(() => {
                        if (bridgeInfo.state === "connected") setFlash("Köprü çalışıyor" + (Number.isInteger(bridgeInfo.count) ? " · demette " + bridgeInfo.count + " görsel" : ""));
                        else setFlash("Köprü " + (BRIDGE_LABELS[bridgeInfo.state] || "…").toLowerCase() + (bridgeInfo.text ? " — " + bridgeInfo.text : ""), true);
                    });
                } },
                { id: "update", label: "Sürümü kontrol et", hint: settings.installedVersion || "", words: "guncelle guncelleme surum versiyon kontrol", core: true, run: () => { runAction("update"); } },
                { id: "move", label: "Çubuğu taşı", hint: "", words: "cubuk tasi konum", core: true, run: () => {
                    closePalette();
                    hide();
                    if (typeof settings.openMoveBar === "function") settings.openMoveBar();
                    else setFlash("Çubuğu taşımak için sayfadaki Koppy çubuğunu sürükleyin");
                } },
            ];
        }

        function renderPalette() {
            if (!paletteList) return;
            paletteVisible = matchCommands(commands(), paletteInput.value);
            if (paletteIndex >= paletteVisible.length) paletteIndex = Math.max(0, paletteVisible.length - 1);
            paletteList.textContent = "";
            const oldHint = palette.querySelector(".palette-hint");
            if (oldHint) oldHint.remove();
            paletteVisible.forEach((item, index) => {
                const option = create(doc, "li", "cmd");
                option.id = "cmd-" + item.id;
                option.setAttribute("role", "option");
                option.setAttribute("aria-selected", String(index === paletteIndex));
                option.append(create(doc, "span", "cmd-label", item.label), create(doc, "span", "cmd-hint", item.hint || ""));
                option.addEventListener("mousemove", () => { if (paletteIndex !== index) { paletteIndex = index; markActive(); } });
                option.addEventListener("click", event => { if (isUserEvent(event)) runCommand(item); });
                paletteList.appendChild(option);
            });
            if (!paletteVisible.length) paletteList.appendChild(Object.assign(create(doc, "li", "cmd none", "Eşleşen komut yok"), {}));
            const active = paletteVisible[paletteIndex];
            if (active) paletteInput.setAttribute("aria-activedescendant", "cmd-" + active.id); else paletteInput.removeAttribute("aria-activedescendant");
            if (paletteOpen && palette) {
                const hint = create(doc, "div", "palette-hint", "↑↓ gez · ↵ seç · esc kapat");
                palette.appendChild(hint);
            }
        }

        function markActive() {
            [...paletteList.children].forEach((node, index) => node.setAttribute("aria-selected", String(index === paletteIndex)));
            const active = paletteVisible[paletteIndex];
            if (active) paletteInput.setAttribute("aria-activedescendant", "cmd-" + active.id);
        }

        function runCommand(item) {
            closePalette(item.id !== "settings");
            item.run();
        }

        function openPalette() {
            if (!palette) return;
            returnFocus = root.activeElement;
            paletteOpen = true;
            palette.hidden = false;
            panel.dataset.palette = "open";
            paletteInput.value = "";
            paletteIndex = 0;
            renderPalette();
            paletteInput.focus({ preventScroll: true });
        }

        function closePalette(restore) {
            if (!paletteOpen) return;
            paletteOpen = false;
            palette.hidden = true;
            panel.dataset.palette = "closed";
            if (restore !== false) {
                const target = returnFocus && returnFocus.isConnected ? returnFocus : root.querySelector('[data-focus-key="palette"]');
                if (target && target.focus) target.focus({ preventScroll: true });
            }
            returnFocus = null;
        }

        function onPaletteKey(event) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!paletteVisible.length) return;
                paletteIndex = (paletteIndex + (event.key === "ArrowDown" ? 1 : -1) + paletteVisible.length) % paletteVisible.length;
                markActive();
            } else if (event.key === "Enter") {
                event.preventDefault();
                if (!isUserEvent(event)) return;
                const item = paletteVisible[paletteIndex];
                if (item) runCommand(item);
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closePalette(true);
            }
        }

        // ---- bridge / version refresh --------------------------------------------------------------
        function refreshBridge() {
            const seq = ++statusSeq;
            if (typeof settings.getBridgeStatus !== "function") return Promise.resolve();
            return Promise.resolve().then(() => settings.getBridgeStatus()).then(info => {
                if (seq !== statusSeq || !info) return;
                bridgeInfo = {
                    state: info.state || "unknown", count: Number.isInteger(info.count) ? info.count : null,
                    bytes: Number(info.bytes) || 0, items: Array.isArray(info.items) ? info.items : null, text: info.text || "",
                };
                if (isOpen) { renderBody(); }
            }).catch(() => { if (seq === statusSeq) { bridgeInfo = { state: "closed", count: null, bytes: 0, items: null, text: "" }; if (isOpen) renderBody(); } });
        }

        function scheduleBridgeRefresh() {
            if (!win || !win.setTimeout) return;
            clearTimeout(refreshTimer);
            refreshTimer = win.setTimeout(refreshBridge, 700);
        }

        function refreshStatus() {
            refreshBridge();
            const now = Date.now();
            if (typeof settings.getLatestVersion === "function" && (!latestVersion || now - latestFetchedAt > 600000)) {
                latestFetchedAt = now;
                Promise.resolve().then(() => settings.getLatestVersion()).then(version => {
                    latestVersion = version || null;
                    latestFetchedAt = Date.now();
                    settings.latestVersionError = false;
                    updateLine();
                }).catch(() => {
                    latestFetchedAt = Date.now();
                    settings.latestVersionError = true;
                    updateLine();
                });
            }
        }

        function tick() {
            clearTimeout(tickTimer);
            if (!isOpen || !win || typeof win.setTimeout !== "function") return;
            tickTimer = win.setTimeout(() => {
                tickCount += 1;
                updateLine();
                if (tickCount % 5 === 0) refreshBridge();
                tick();
            }, 1000);
        }

        // ---- shell ---------------------------------------------------------------------------------
        function ensure() {
            if (host) return;
            host = doc.createElement("koppy-control-deck");
            host.setAttribute("data-koppy-ui", "control-deck");
            Object.assign(host.style, { position: "fixed", inset: "0", zIndex: "2147483646", pointerEvents: "none" });
            root = host.attachShadow({ mode: "open" });
            const style = create(doc, "style");
            style.textContent = STYLE;
            panel = create(doc, "aside", "panel");
            panel.setAttribute("role", "dialog");
            panel.setAttribute("aria-label", "Koppy");
            panel.dataset.palette = "closed";

            const header = create(doc, "header", "header");
            const title = create(doc, "div", "title");
            title.title = "Sürükleyerek konumlandır";
            title.append(create(doc, "span", "mark", "K"), create(doc, "strong", "brand", "Koppy"));
            title.addEventListener("pointerdown", beginDrag);
            const trigger = create(doc, "button", "palette-trigger", "Tüm komutlar ⌘K");
            trigger.type = "button";
            trigger.dataset.focusKey = "palette";
            trigger.setAttribute("aria-label", "Tüm komutlar ⌘K");
            trigger.setAttribute("aria-haspopup", "listbox");
            trigger.addEventListener("click", event => { if (isUserEvent(event)) (paletteOpen ? closePalette : openPalette)(); });
            const close = create(doc, "button", "icon", "×");
            close.type = "button";
            close.title = "Kapat";
            close.dataset.focusKey = "close";
            close.setAttribute("aria-label", "Canlı kontrolü kapat");
            close.addEventListener("click", hide);
            header.append(title, close);

            palette = create(doc, "div", "palette");
            palette.hidden = true;
            paletteInput = create(doc, "input", "palette-input");
            paletteInput.type = "text";
            paletteInput.placeholder = "Koppy";
            paletteInput.autocomplete = "off";
            paletteInput.spellcheck = false;
            paletteInput.setAttribute("role", "combobox");
            paletteInput.setAttribute("aria-label", "Komut ara");
            paletteInput.setAttribute("aria-expanded", "true");
            paletteInput.setAttribute("aria-controls", "koppy-commands");
            paletteInput.setAttribute("aria-autocomplete", "list");
            paletteInput.addEventListener("input", () => { paletteIndex = 0; renderPalette(); });
            paletteInput.addEventListener("keydown", onPaletteKey);
            paletteList = create(doc, "ul", "cmds");
            paletteList.id = "koppy-commands";
            paletteList.setAttribute("role", "listbox");
            paletteList.setAttribute("aria-label", "Komutlar");
            palette.append(paletteInput, paletteList);

            body = create(doc, "div", "body");
            panel.append(header, body, palette, trigger);
            root.append(style, panel);
            doc.documentElement.appendChild(host);
            renderBody();
        }

        function show() {
            if (config.isOpen) {
                if (typeof settings.openFullSettings === "function") settings.openFullSettings("control");
                return false;
            }
            ensure();
            isOpen = true;
            stackState = typeof settings.getStackState === "function" ? settings.getStackState() : stackState;
            panel.classList.add("open");
            renderBody();
            refreshStatus();
            tick();
            // The host covers the viewport but must never become a glass pane: only the panel takes pointer events.
            host.style.pointerEvents = "none";
            return true;
        }

        function hide() {
            if (!host) return;
            closePalette(false);
            isOpen = false;
            clearTimeout(tickTimer);
            clearTimeout(refreshTimer);
            panel.classList.remove("open");
            host.style.pointerEvents = "none";
        }

        function toggle() { return isOpen ? (hide(), false) : show(); }

        function beginDrag(event) {
            if (!isUserEvent(event) || event.button !== 0 || !panel) return;
            const rect = panel.getBoundingClientRect();
            drag = { pointerId: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
            panel.classList.add("dragging");
            const target = event.currentTarget;
            if (target && typeof target.setPointerCapture === "function") target.setPointerCapture(event.pointerId);
            event.preventDefault();
        }

        function moveDrag(event) {
            if (!drag || event.pointerId !== drag.pointerId || !panel) return;
            const rect = panel.getBoundingClientRect();
            const maxLeft = Math.max(8, win.innerWidth - rect.width - 8);
            const maxTop = Math.max(8, win.innerHeight - rect.height - 8);
            panel.style.left = Math.round(Math.max(8, Math.min(maxLeft, event.clientX - drag.x))) + "px";
            panel.style.top = Math.round(Math.max(8, Math.min(maxTop, event.clientY - drag.y))) + "px";
            panel.style.right = "auto";
            panel.style.bottom = "auto";
            panel.classList.add("manual");
        }

        function endDrag(event) {
            if (!drag || event.pointerId !== drag.pointerId) return;
            drag = null;
            panel.classList.remove("dragging");
        }

        function closeWhenClickingOutside(event) {
            const path = typeof event.composedPath === "function" ? event.composedPath() : [];
            const insidePanel = path.length ? path.includes(panel) : panel && panel.contains(event.target);
            if (isOpen && !insidePanel) hide();
        }

        doc.addEventListener("pointerdown", closeWhenClickingOutside, true);
        doc.addEventListener("mousedown", closeWhenClickingOutside, true);
        doc.addEventListener("pointermove", moveDrag, true);
        doc.addEventListener("pointerup", endDrag, true);
        doc.addEventListener("pointercancel", endDrag, true);
        doc.addEventListener("keydown", event => {
            if (!isOpen) return;
            if (event.key === "Escape") {
                event.preventDefault();
                if (paletteOpen) closePalette(true); else hide();
            } else if ((event.metaKey || event.ctrlKey) && !event.altKey && String(event.key).toLowerCase() === "k") {
                if (!isUserEvent(event)) return;
                event.preventDefault();
                event.stopPropagation();
                if (paletteOpen) closePalette(true); else openPalette();
            }
        }, true);

        config.__koppyControlDeck = { show, hide, toggle, isOpen: () => isOpen, refresh: renderBody, openPalette };
        return config.__koppyControlDeck;
    }

    return { MODIFIERS, activeModifier, install, createUpdateChecker, createLatestVersionFetcher, formatAgo, formatAgoShort, formatBytes, compareVersions, previewEnabled, matchCommands, statusModel };
});
