import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const upstreamPath = path.join(root, "vendor/picviewer-ce-plus/Picviewer CE+.user.js");
const modulePath = path.join(root, "src/google-images-copy.js");
const bridgeModulePath = path.join(root, "src/koppy-bridge.js");
const diagnosticsModulePath = path.join(root, "src/koppy-diagnostics.js");
const settingsModulePath = path.join(root, "src/koppy-settings-ui.js");
const previewModulePath = path.join(root, "src/koppy-preview-fit.js");
const controlDeckModulePath = path.join(root, "src/koppy-control-deck.js");
const runtimeDir = path.join(root, "vendor/runtime");
const outputDir = path.join(root, "dist");
const outputPath = process.env.KOPPY_BUILD_OUT ? path.resolve(process.env.KOPPY_BUILD_OUT) : path.join(outputDir, "Koppy.user.js");
// Single version authority: package.json. Injected into the @version metadata and the bridge SCRIPT_VERSION.
const koppyVersion = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
if (!/^\d+\.\d+\.\d+$/.test(koppyVersion)) throw new Error(`Invalid package.json version: ${koppyVersion}`);
// Planned single release branch (not yet created/published); override via KOPPY_RELEASE_BRANCH.
const releaseBranch = process.env.KOPPY_RELEASE_BRANCH || "release";
const marker = "        // 注册按键";

let source = fs.readFileSync(upstreamPath, "utf8");
const googleModuleSource = fs.readFileSync(modulePath, "utf8");
const bridgeModuleRaw = fs.readFileSync(bridgeModulePath, "utf8");
const versionPlaceholderLine = 'const SCRIPT_VERSION = "__KOPPY_VERSION__";';
if (bridgeModuleRaw.split(versionPlaceholderLine).length !== 2) throw new Error("Bridge SCRIPT_VERSION placeholder must appear exactly once");
const bridgeModuleSource = bridgeModuleRaw.replace(versionPlaceholderLine, () => `const SCRIPT_VERSION = "${koppyVersion}";`);
const diagnosticsModuleSource = fs.readFileSync(diagnosticsModulePath, "utf8");
const settingsModuleSource = fs.readFileSync(settingsModulePath, "utf8");
const previewModuleSource = fs.readFileSync(previewModulePath, "utf8");
const controlDeckModuleSource = fs.readFileSync(controlDeckModulePath, "utf8");
// Keep the current, audited PDF.js modules local and pinned in the built script.
// They are loaded as browser modules only when a PDF/AI-PDF is copied; inserting
// ESM syntax directly into Picviewer’s legacy wrapper would make the userscript
// fail to parse before any feature could start.
const pdfJsSource = fs.readFileSync(path.join(root, "node_modules/pdfjs-dist/build/pdf.mjs"), "utf8");
const pdfWorkerSource = fs.readFileSync(path.join(root, "node_modules/pdfjs-dist/build/pdf.worker.mjs"), "utf8");
const moduleSource = `${settingsModuleSource}\n\n${diagnosticsModuleSource}\n\n        let koppyReturnToDeck = false;
        globalThis.KoppySettingsUI.install({
            config: GM_config,
            document: document,
            window: window,
            beforeOpen: () => {
                const searchDataField = GM_config.fields["gallery.searchData"];
                if (searchDataField && searchDataField.value === "") searchDataField.value = defaultSearchData;
                const customRulesField = GM_config.fields.customRules;
                if (customRulesField) {
                    customRulesField.default = "[]";
                    if (typeof customRulesField.value !== "string" || customRulesField.value.indexOf("Example, can be deleted safely") !== -1) {
                        customRulesField.value = "[]";
                    }
                }
            },
            onOpenState: () => { isConfigOpen = true; },
            onCloseState: () => {
                isConfigOpen = false;
                if (koppyReturnToDeck) {
                    koppyReturnToDeck = false;
                    GM_config.__koppyReturnToDeck = false;
                    koppyControlDeck.show();
                }
            },
});\n\n${controlDeckModuleSource}\n\n${previewModuleSource}\n\n${bridgeModuleSource}\n\n${googleModuleSource}\n\n        const koppyBridge = globalThis.KoppyBridge.create({ diagnostics: globalThis.KoppyDiagnostics });\n        const koppyCreateController = globalThis.KoppyGoogleCopy.createController;\n        globalThis.KoppyGoogleCopy.createController = dependencies => koppyCreateController(Object.assign({}, dependencies, {\n            diagnostics: globalThis.KoppyDiagnostics,\n            onRecentCopiesAccepted: items => koppyBridge.writeImages(items),\n        }));`;
const runtimeHashes = new Map(fs.readFileSync(path.join(runtimeDir, "SHA256SUMS"), "utf8").trim().split("\n").map(line => {
    const match = line.match(/^([0-9a-f]{64})\s+(.+)$/);
    if (!match) throw new Error(`Invalid runtime hash line: ${line}`);
    return [match[2], match[1]];
}));
function readVerifiedRuntime(name) {
    const content = fs.readFileSync(path.join(runtimeDir, name));
    const actual = createHash("sha256").update(content).digest("hex");
    const expected = runtimeHashes.get(name);
    if (!expected || actual !== expected) throw new Error(`Runtime dependency hash mismatch: ${name}`);
    return content.toString("utf8");
}
const bundledRequires = [
    "gm-config.js",
    "pvcep-rules.js",
    "pvcep-lang.js",
].map(readVerifiedRuntime);
const videoJsSource = readVerifiedRuntime("video-8.23.3.min.js");
const videoCssSource = readVerifiedRuntime("video-js-8.23.3.min.css");

const replacements = new Map([
    ["// @name                 Picviewer CE+", "// @name                 Koppy"],
    ["// @name:zh-CN           Picviewer CE+", "// @name:zh-CN           Koppy"],
    ["// @name:zh-TW           Picviewer CE+", "// @name:zh-TW           Koppy"],
    ["// @name:ja              Picviewer CE+", "// @name:ja              Koppy"],
    ["// @name:pt-BR           Picviewer CE+", "// @name:pt-BR           Koppy"],
    ["// @name:ru              Picviewer CE+", "// @name:ru              Koppy"],
    ["// @author               NLF && ywzhaiqi && hoothin", "// @author               NLF && ywzhaiqi && hoothin; Koppy fork by pestly"],
    ["// @version              2026.2.6.1", "// @version              " + koppyVersion],
    ["// @namespace            https://github.com/hoothin/UserScripts", "// @namespace            https://github.com/AbdullahPesteli/koppy"],
    ["// @homepage             https://pv.hoothin.com/", "// @homepage             https://github.com/AbdullahPesteli/koppy"],
    ["// @supportURL           https://github.com/hoothin/UserScripts/issues", "// @supportURL           https://github.com/AbdullahPesteli/koppy/issues"],
]);

for (const [from, to] of replacements) {
    if (!source.includes(from)) throw new Error(`Upstream metadata marker missing: ${from}`);
    source = source.replace(from, to);
}

// K30: @updateURL points at the tiny header-only Koppy.meta.js so Tampermonkey's
// periodic check downloads a few KB instead of the ~6 MB script; @downloadURL stays the full script.
const rawBase = "https://raw.githubusercontent.com/AbdullahPesteli/koppy/" + releaseBranch + "/dist/";
const updateUrl = rawBase + "Koppy.meta.js";
const downloadUrl = rawBase + "Koppy.user.js";
const koppyUpdateMetadata = "// @updateURL            " + updateUrl + "\n// @downloadURL          " + downloadUrl;
const koppySupportUrl = "// @supportURL           https://github.com/AbdullahPesteli/koppy/issues";
if (!source.includes(koppySupportUrl)) throw new Error("Koppy support URL marker missing after metadata replacement");
source = source.replace(koppySupportUrl, koppySupportUrl + "\n" + koppyUpdateMetadata);

const remoteRequires = [
    "// @require              https://update.greasyfork.org/scripts/6158/23710/GM_config%20CN.js",
    "// @require              https://update.greasyfork.org/scripts/438080/1738227/pvcep_rules.js",
    "// @require              https://update.greasyfork.org/scripts/440698/1740314/pvcep_lang.js",
];
for (const remoteRequire of remoteRequires) {
    if (!source.includes(remoteRequire)) throw new Error(`Upstream @require marker missing: ${remoteRequire}`);
    source = source.replace(remoteRequire + "\n", "");
}

const upstreamContributionMetadata = [
    "// @contributionURL      https://ko-fi.com/hoothin",
    "// @contributionAmount   1",
];
for (const metadataLine of upstreamContributionMetadata) {
    if (!source.includes(metadataLine)) throw new Error(`Upstream contribution marker missing: ${metadataLine}`);
    source = source.replace(metadataLine + "\n", "");
}

const metadataEnd = "// ==/UserScript==\n";
if (!source.includes(metadataEnd)) throw new Error("Userscript metadata end marker missing");
const pdfRuntimeBootstrap = `globalThis.KoppyPdfModuleBase64 = ${JSON.stringify(Buffer.from(pdfJsSource).toString("base64"))};
globalThis.KoppyPdfWorkerBase64 = ${JSON.stringify(Buffer.from(pdfWorkerSource).toString("base64"))};`;
source = source.replace(metadataEnd, metadataEnd + "\n" + bundledRequires.join("\n\n") + "\n\n" + pdfRuntimeBootstrap + "\n\n");

const insecureFrameMount = "document.body.appendChild((this.frame = this.create('iframe', {";
if (!source.includes(insecureFrameMount)) throw new Error("GM_config frame mount marker missing");
source = source.replace(insecureFrameMount, "globalThis.KoppySettingsUI.mountFrame((this.frame = this.create('iframe', {");

const legacyTabRead = "var curTab = localStorage.getItem('picviewerCE.config.curTab') || 0;";
const legacyTabWrite = "localStorage.setItem('picviewerCE.config.curTab', curTab)";
if (!source.includes(legacyTabRead) || !source.includes(legacyTabWrite)) throw new Error("GM_config tab state markers missing");
source = source.replace(legacyTabRead, "var curTab = this.__koppyTab || 0;");
source = source.replace(legacyTabWrite, "this.__koppyTab = curTab");

const legacySaveAndClose = `                        config.save();
                        config.close();`;
if (!source.includes(legacySaveAndClose)) throw new Error("GM_config save/close marker missing");
source = source.replace(legacySaveAndClose, `                        if (config.save() !== false) config.close();`);

const legacySaveMethod = `    save: function () {
        var forgotten = this.write();
        this.onSave(forgotten); // Call the save() callback function
    },`;
const verifiedSaveMethod = `    save: function () {
        var forgotten = this.write();
        if (forgotten === false) return false;
        try {
            this.onSave(forgotten); // Call the save() callback function
            return true;
        } catch (e) {
            this.log("GM_config failed to apply settings!");
            return false;
        }
    },`;
if (!source.includes(legacySaveMethod)) throw new Error("GM_config save method marker missing");
source = source.replace(legacySaveMethod, verifiedSaveMethod);

const legacyWriteMethod = `        try {
            this.setValue(store || this.id, this.stringify(obj || values));
        } catch(e) {
            this.log("GM_config failed to save settings!");
        }

        return forgotten;`;
const verifiedWriteMethod = `        try {
            var storageKey = store || this.id;
            var serializedValue = this.stringify(obj || values);
            this.setValue(storageKey, serializedValue);
            if (this.getValue(storageKey, null) !== serializedValue) {
                this.log("GM_config settings read-back verification failed!");
                return false;
            }
        } catch(e) {
            this.log("GM_config failed to save settings!");
            return false;
        }

        return forgotten;`;
if (!source.includes(legacyWriteMethod)) throw new Error("GM_config write method marker missing");
source = source.replace(legacyWriteMethod, verifiedWriteMethod);

const videoLoaderStart = source.indexOf("    function loadVideoJsLibrary() {");
const videoLoaderEnd = source.indexOf("    async function initVideojs(media, imgSrc) {", videoLoaderStart);
if (videoLoaderStart === -1 || videoLoaderEnd === -1) throw new Error("Upstream Video.js loader markers missing");
const bundledVideoLoader = `    function loadVideoJsLibrary() {
        if (window.videoJsStatus === 'loaded' && window.videojs) return Promise.resolve();
        if (window.koppyVideoJsPromise) return window.koppyVideoJsPromise;
        window.videoJsStatus = 'loading';
        window.koppyVideoJsPromise = Promise.resolve().then(() => {
${videoJsSource}
            if (!document.getElementById('imagus-videojs-styles')) {
                const styleElement = document.createElement('style');
                styleElement.textContent = ${JSON.stringify(videoCssSource)};
                styleElement.id = 'imagus-videojs-styles';
                document.head.appendChild(styleElement);
            }
            window.videoJsStatus = 'loaded';
        }).catch(error => {
            window.videoJsStatus = 'failed';
            window.koppyVideoJsPromise = null;
            throw error;
        });
        return window.koppyVideoJsPromise;
    }
`;
source = source.slice(0, videoLoaderStart) + bundledVideoLoader + source.slice(videoLoaderEnd);

if (!source.includes(marker)) throw new Error("Koppy injection marker missing from upstream userscript");
const upstreamAboutStart = '                    let about = doc.getElementById(this.id + "_section_4");\n                    if (about) {';
const upstreamAboutEnd = "\n                },\n                save: function() {";
const upstreamAboutStartIndex = source.indexOf(upstreamAboutStart);
const upstreamAboutEndIndex = source.indexOf(upstreamAboutEnd, upstreamAboutStartIndex);
if (upstreamAboutStartIndex === -1 || upstreamAboutEndIndex === -1) {
    throw new Error("Upstream settings about block markers missing");
}
source = source.slice(0, upstreamAboutStartIndex)
    + '                    const about = doc.getElementById(this.id + "_section_4");\n'
    + '                    if (about) about.dataset.koppyAbout = "local";'
    + source.slice(upstreamAboutEndIndex);

const legacyFrameRemount = "            document.documentElement.appendChild(GM_config.frame);";
if (!source.includes(legacyFrameRemount)) throw new Error("Upstream settings frame remount marker missing");
source = source.replace(legacyFrameRemount, "            globalThis.KoppySettingsUI.mountFrame(GM_config.frame, document);");

const legacyTabInit = "                    if (localStorage && localStorage.getItem && localStorage.getItem('picviewerCE.config.curTab') === null) {\n                        localStorage.setItem('picviewerCE.config.curTab', 4);\n                    }";
if (!source.includes(legacyTabInit)) throw new Error("Upstream settings tab init marker missing");
source = source.replace(legacyTabInit, "                    this.__koppyTab = Number.isInteger(this.__koppyTab) ? this.__koppyTab : 4;");

const automaticUpstreamTabs = [
    '_GM_openInTab("https://pv.hoothin.com/open-settings", {active:true});',
    '_GM_openInTab("https://pv.hoothin.com/first-run", {active:true});',
];
for (const openCall of automaticUpstreamTabs) {
    if (!source.includes(openCall)) throw new Error(`Upstream automatic tab marker missing: ${openCall}`);
    source = source.replace(openCall, "void 0; // Koppy never opens upstream tabs automatically.");
}
const legacyImportTabWrite = "localStorage.setItem('picviewerCE.config.curTab', 4);";
if (!source.includes(legacyImportTabWrite)) throw new Error("Upstream imported-rule tab marker missing");
source = source.replace(legacyImportTabWrite, "GM_config.__koppyTab = 4;");

// Tampermonkey has a flat menu, so Picviewer's six historical commands plus
// Koppy's controls produced an unreadable extension dropdown. The control deck
// is now the single entry point; it exposes Gallery and quick actions on
// demand, plus full settings and updates in its footer. The underlying
// Picviewer features remain in the build.
const upstreamMenuStart = '        _GM_registerMenuCommand(i18n("openConfig"), openPrefs);';
const upstreamMenuEnd = '        _GM_registerMenuCommand(i18n("ruleRequest"), () => {\n            _GM_openInTab("https://github.com/hoothin/UserScripts/issues/new?labels=Picviewer%20CE%2B&template=custom-rule-request.md&title=Request%20Picviewer%20CE%2B%20support%20for%20" + location.hostname, {active:true});\n        });';
const upstreamMenuStartIndex = source.indexOf(upstreamMenuStart);
const upstreamMenuEndIndex = source.indexOf(upstreamMenuEnd, upstreamMenuStartIndex);
if (upstreamMenuStartIndex === -1 || upstreamMenuEndIndex === -1) throw new Error("Upstream menu block markers missing");
source = source.slice(0, upstreamMenuStartIndex)
    + '        // Koppy exposes these controls through its compact Control Deck.\n'
    + source.slice(upstreamMenuEndIndex + upstreamMenuEnd.length);

const executableRuleLoad = `                        if (prefs.customRules.indexOf("name:") !== -1) {
                            if (!isunsafe()) {
                                customRules = unsafeWindow.eval(createScript(prefs.customRules));
                            }
                        } else {
                            customRules = JSON.parse(prefs.customRules);
                        }`;
const declarativeRuleLoad = `                        customRules = JSON.parse(prefs.customRules, (key, value) => {
                            if (key === "__proto__" || key === "prototype" || key === "constructor") {
                                throw new Error("Unsafe custom rule key: " + key);
                            }
                            return value;
                        });`;
if (!source.includes(executableRuleLoad)) throw new Error("Executable custom-rule load marker missing");
source = source.replace(executableRuleLoad, declarativeRuleLoad);

const customRuleSaveStart = "                    saveBtn.addEventListener('click', e => {";
const customRuleSaveEnd = "\n                    }, true);\n                    closeBtn.textContent=i18n(\"closeBtn\");";
const customRuleSaveStartIndex = source.indexOf(customRuleSaveStart);
const customRuleSaveEndIndex = source.indexOf(customRuleSaveEnd, customRuleSaveStartIndex);
if (customRuleSaveStartIndex === -1 || customRuleSaveEndIndex === -1) {
    throw new Error("Custom-rule save validator markers missing");
}
const declarativeRuleSave = `                    saveBtn.addEventListener('click', e => {
                        if (!customInput.value) return;
                        try {
                            const parsedRules = JSON.parse(customInput.value, (key, value) => {
                                if (key === "__proto__" || key === "prototype" || key === "constructor") {
                                    throw new Error("Unsafe key: " + key);
                                }
                                return value;
                            });
                            if (!Array.isArray(parsedRules)) throw new Error("Rules must be a JSON array.");
                            if (parsedRules.some(rule => !rule || Array.isArray(rule) || typeof rule !== "object")) {
                                throw new Error("Every rule must be a JSON object.");
                            }
                            customInput.value = JSON.stringify(parsedRules, null, 4);
                        } catch (err) {
                            e.stopPropagation();
                            e.preventDefault();
                            alert("Kurallar yalnızca geçerli bir JSON dizisi olabilir: " + err.message);
                        }
                    }, true);`;
source = source.slice(0, customRuleSaveStartIndex)
    + declarativeRuleSave
    + source.slice(customRuleSaveEndIndex + "\n                    }, true);".length);

const openPrefsSecureEntry = "        function openPrefs() {\n            if (window.top != window.self) return;";
if (!source.includes(openPrefsSecureEntry)) throw new Error("Upstream openPrefs marker missing");
source = source.replace(openPrefsSecureEntry, openPrefsSecureEntry
    + "\n            globalThis.KoppySettingsUI.openSecure();\n            return;");
// Keep FloatBar's real start/data/shown/open controller and keyboard listeners.
// Only its legacy presentation tree stays detached: no paint and no hitboxes,
// regardless of saved button order. Do not disable show(): open() needs shown.
const legacyFloatBarMount = "container.id='pv-float-bar-container';\n                getBody(document).appendChild(container);";
if (source.split(legacyFloatBarMount).length !== 2) throw new Error("Expected one upstream FloatBar mount");
source = source.replace(legacyFloatBarMount, "container.id='pv-float-bar-container'; // KOPPY_DETACHED_LEGACY_FLOATBAR");

const integration = `${moduleSource}\n\n        let koppyDocumentPreview = null;\n        let koppyDocumentPreviewUrl = null;\n        const koppyHideDocumentPreview = () => {\n            const preview = koppyDocumentPreview;\n            koppyDocumentPreview = null;\n            if (preview && !preview.removed) preview.remove();\n            if (koppyDocumentPreviewUrl) {\n                URL.revokeObjectURL(koppyDocumentPreviewUrl);\n                koppyDocumentPreviewUrl = null;\n            }\n            if (uniqueImgWin === preview || (uniqueImgWin && uniqueImgWin.removed)) uniqueImgWin = null;\n        };\n        const koppyShowDocumentPreview = ({ blob, element, pointer }) => {\n            if (!blob || !element || !pointer || typeof URL.createObjectURL !== "function") return false;\n            koppyHideDocumentPreview();\n            const url = URL.createObjectURL(blob);\n            const previewImage = document.createElement("img");\n            const data = { src: url, imgSrc: url, img: element, type: "koppy-document", noActual: true };\n            uniqueImgWinInitX = pointer.x;\n            uniqueImgWinInitY = pointer.y;\n            const preview = new ImgWindowC(previewImage, data, null, null, true);\n            koppyDocumentPreview = preview;\n            koppyDocumentPreviewUrl = url;\n            preview.imgWindow.classList.add("preview");\n            preview.imgWindow.dataset.koppyDocumentPreview = "true";\n            preview.imgWindow.addEventListener("pv-removeImgWindow", () => {\n                if (koppyDocumentPreview === preview) koppyDocumentPreview = null;\n                if (koppyDocumentPreviewUrl === url) {\n                    URL.revokeObjectURL(url);\n                    koppyDocumentPreviewUrl = null;\n                }\n                if (uniqueImgWin === preview) uniqueImgWin = null;\n            }, { once: true });\n            uniqueImgWin = preview;\n            return true;\n        };\n        globalThis.KoppyGoogleCopy.createController({\n            document: document,\n            window: window,\n            location: location,\n            navigator: navigator,\n            ClipboardItem: typeof ClipboardItem === "undefined" ? null : ClipboardItem,\n            gmRequest: _GM_xmlhttpRequest,\n            httpRequest: _GM_xmlhttpRequest,\n            isStackOnCopy: () => _GM_getValue("koppy.stackOnCopy", true) !== false,\n            resolvePic: findPic,\n            isPreviewGesture: event => checkPreview(event),\n            showDocumentPreview: koppyShowDocumentPreview,\n            hideDocumentPreview: koppyHideDocumentPreview,\n        }).start();\n        globalThis.KoppyPreviewFit.install({ ImgWindowC: ImgWindowC, prefs: prefs, window: window });\n\n`;
const diagnosticsPersistence = `        const _GM_setValue = typeof GM_setValue === "function" ? GM_setValue : () => {};
        const _GM_getValue = typeof GM_getValue === "function" ? GM_getValue : (key, fallback) => fallback;
        if (globalThis.KoppyDiagnostics && typeof globalThis.KoppyDiagnostics.configure === "function") {
            globalThis.KoppyDiagnostics.configure({
                persist: snapshot => _GM_setValue("koppy.diagnostics.v1", JSON.stringify(snapshot)),
            });
        }
`;
const controlDeckIntegration = `        const koppyOpenUpdate = globalThis.KoppyControlDeck.createUpdateChecker({
            url: ${JSON.stringify(updateUrl)}, version: GM_info.script.version,
            request: options => GM_xmlhttpRequest(options),
        });
        const koppyLatestVersion = globalThis.KoppyControlDeck.createLatestVersionFetcher({
            url: ${JSON.stringify(updateUrl)}, request: options => GM_xmlhttpRequest(options),
        });
        const koppyCopyDiagnostics = () => {
            const text = globalThis.KoppyDiagnostics && globalThis.KoppyDiagnostics.summaryText
                ? globalThis.KoppyDiagnostics.summaryText() : "Koppy tanı verisi henüz oluşmadı";
            _GM_setClipboard(text, "text");
            _GM_notification("Koppy tanı özeti panoya kopyalandı");
        };
        const koppyOpenStitcher = () => {
            if (ImgWindowC.all && ImgWindowC.all.length) ImgWindowC.all.slice(0).forEach(win => win.remove(true));
            if (!stitcher) return false;
            stitcher.openSelect();
            return true;
        };
        const koppyOpenGallery = () => Promise.resolve(openGallery()).then(gallery => gallery || false);
        const koppyToggleFloatBar = () => {
            hideIcon = !hideIcon;
            storage.setListItem("hideIcon", location.hostname, hideIcon);
            if (hideIcon) document.head.appendChild(hideIconStyle);
            else if (hideIconStyle.parentNode) hideIconStyle.parentNode.removeChild(hideIconStyle);
            return { hidden: hideIcon };
        };
        const koppyIsFloatBarHidden = () => Boolean(hideIcon);
        const koppyToggleShortcuts = () => {
            const originPattern = location.origin.replace(/^https?/, "https?").replace(/\\./g, "\\\\.");
            const pattern = "^" + originPattern + location.pathname.replace(/[^\\/]*$/, "");
            const list = normalizeDisableKeySites(prefs.floatBar.disableKeySites);
            const disabled = list.indexOf(pattern) === -1;
            saveDisableKeySites(disabled ? [pattern].concat(list) : list.filter(item => item !== pattern));
            return { disabled: disabled };
        };
        const koppyAreShortcutsDisabled = () => {
            const originPattern = location.origin.replace(/^https?/, "https?").replace(/\\./g, "\\\\.");
            const pattern = "^" + originPattern + location.pathname.replace(/[^\\/]*$/, "");
            return normalizeDisableKeySites(prefs.floatBar.disableKeySites).indexOf(pattern) !== -1;
        };
        const koppyControlDeck = globalThis.KoppyControlDeck.install({
            config: GM_config,
            prefs: prefs,
            document: document,
            window: window,
            getFloatBar: () => floatBar,
            getPreview: () => uniqueImgWin,
            openFullSettings: section => {
                koppyReturnToDeck = true;
                GM_config.__koppyReturnToDeck = true;
                GM_config.__koppyTab = section === "control" || section === "behavior" ? 0 : 4;
                globalThis.KoppySettingsUI.openSecure();
            },
            openUpdate: koppyOpenUpdate,
            installedVersion: GM_info.script.version,
            updateUrl: ${JSON.stringify(updateUrl)},
            copyUpdateUrl: () => _GM_setClipboard(${JSON.stringify(downloadUrl)}, "text"),
            openRawUpdate: () => _GM_openInTab(${JSON.stringify(updateUrl)}, {active:true}),
            openGallery: koppyOpenGallery,
            openStitcher: koppyOpenStitcher,
            toggleFloatBar: koppyToggleFloatBar,
            isFloatBarHidden: koppyIsFloatBarHidden,
            toggleShortcuts: koppyToggleShortcuts,
            areShortcutsDisabled: koppyAreShortcutsDisabled,
            copyDiagnostics: koppyCopyDiagnostics,
            getStackState: () => globalThis.KoppyCopyController.getStackState(),
            getLastCopyAt: () => globalThis.KoppyCopyController.getLastCopyAt(),
            getBridgeStatus: () => koppyBridge.stackStatus(),
            getBridgeFile: id => koppyBridge.stackFile(id),
            removeBridgeItem: id => koppyBridge.stackRemove(id),
            clearBridgeStack: () => koppyBridge.stackClear(),
            getStackItems: () => globalThis.KoppyCopyController.getStackItems(),
            removeStackItem: match => globalThis.KoppyCopyController.removeStackItem(match),
            getStackOnCopy: () => _GM_getValue("koppy.stackOnCopy", true) !== false,
            setStackOnCopy: value => _GM_setValue("koppy.stackOnCopy", Boolean(value)),
            getLatestVersion: koppyLatestVersion,
            clearStack: () => globalThis.KoppyCopyController.clearStack(),
            onStackChange: listener => globalThis.KoppyCopyController.onStackChange(listener),
        });
        if (koppyControlDeck) _GM_registerMenuCommand("Koppy · Kontrol Merkezi", () => koppyControlDeck.toggle());

`;
source = source.replace(marker, diagnosticsPersistence + integration + controlDeckIntegration + marker);

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, source);
console.log(`Built ${path.relative(root, outputPath)} (${source.length} bytes)`);

// K30: Koppy.meta.js is sliced from the SAME final source (single authority, no hand-written copy).
const metaStartToken = "// ==UserScript==";
const metaEndToken = "// ==/UserScript==";
const metaStart = source.indexOf(metaStartToken);
const metaEnd = source.indexOf(metaEndToken);
if (metaStart !== 0 || metaEnd === -1) throw new Error("Userscript metadata block must open the built file");
const metaSource = source.slice(0, metaEnd + metaEndToken.length) + "\n";
const metaPath = path.join(path.dirname(outputPath), "Koppy.meta.js");
fs.writeFileSync(metaPath, metaSource);
console.log(`Built ${path.relative(root, metaPath)} (${metaSource.length} bytes)`);
