(function (root, factory) {
    const api = factory();
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    } else {
        root.KoppyGoogleCopy = api;
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const MAX_IMAGE_BYTES = 80 * 1024 * 1024;
    const MAX_IMAGE_PIXELS = 40 * 1024 * 1024;
    const MAX_IMAGE_DIMENSION = 16384;
    const MAX_EMBEDDED_IMAGE_URL_CHARS = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 128;

    function maxEmbeddedImageUrlChars(maxBytes) {
        return Math.ceil(Number(maxBytes || MAX_IMAGE_BYTES) * 4 / 3) + 128;
    }
    // Recent copies are retained only inside this tab. Every Cmd+C still writes
    // exactly one portable PNG to the system clipboard; the optional native
    // Bridge will later turn an explicitly accepted list into multi-item paste.
    // These limits prevent a long picking session from holding unbounded image
    // data in memory.
    const MAX_STACK_ITEMS = 10;
    const MAX_STACK_BYTES = 150 * 1024 * 1024;
    const REQUEST_TIMEOUT_MS = 20000;
    const GOOGLE_HOSTNAMES = new Set(["google.com", "google.com.tr"]);
    const GOOGLE_METADATA_CACHE = new WeakMap();
    // The clipboard itself gets one portable type (PNG), but the input is detected
    // from its bytes rather than trusting a server's Content-Type/extension.
    const ALLOWED_IMAGE_TYPES = new Set([
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/gif",
        "image/bmp",
        "image/x-icon",
        "image/vnd.microsoft.icon",
        "image/avif",
        "image/svg+xml",
    ]);
    const DOCUMENT_TYPES = new Set([
        "application/pdf",
        "application/illustrator",
        "application/postscript",
        "application/eps",
        "application/x-eps",
    ]);
    // A number of asset libraries use text-only download links rather than an
    // <img>. Include ordinary image-file links too; the response is still
    // signature-checked before it ever reaches the clipboard.
    const COPYABLE_FILE_URL_PATTERN = /\.(?:pdf|ai|eps|ps|svg|png|apng|jpe?g|webp|gif|bmp|ico|avif|heic)(?:$|[?#])/i;

    function isGoogleHostname(hostnameLike) {
        const hostname = String(hostnameLike || "").toLowerCase();
        const registrable = hostname.replace(/^www\./, "");
        return GOOGLE_HOSTNAMES.has(registrable);
    }

    function isGoogleImagesLocation(locationLike) {
        if (!locationLike || !isGoogleHostname(locationLike.hostname)) return false;
        if (String(locationLike.pathname || "") !== "/search") return false;
        const params = new URLSearchParams(String(locationLike.search || ""));
        return params.get("tbm") === "isch" || params.get("udm") === "2";
    }

    function isNormalGoogleSearchLocation(locationLike) {
        let location = locationLike;
        try {
            if (typeof locationLike === "string") location = new URL(locationLike);
        } catch (_) { return false; }
        if (!location || !isGoogleHostname(location.hostname) || String(location.pathname || "") !== "/search") return false;
        return !isGoogleImagesLocation(location);
    }

    function isPrivateIpv4(hostname) {
        const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
        if (!match) return false;
        const octets = match.slice(1).map(Number);
        if (octets.some(value => value > 255)) return true;
        const [a, b] = octets;
        return a === 0 || a === 10 || a === 127 ||
            (a === 100 && b >= 64 && b <= 127) ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && (b === 0 || b === 168)) ||
            (a === 198 && (b === 18 || b === 19 || b === 51)) ||
            (a === 203 && b === 0) ||
            a >= 224;
    }

    function mappedIpv4FromIpv6(host) {
        const dotted = host.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
        if (dotted) return dotted[1];
        const hexadecimal = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
        if (!hexadecimal) return null;
        const high = parseInt(hexadecimal[1], 16);
        const low = parseInt(hexadecimal[2], 16);
        return [high >> 8, high & 255, low >> 8, low & 255].join(".");
    }

    function isPrivateHost(hostname) {
        const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
        if (!host) return true;
        if (host === "localhost" || /\.(?:localhost|local|localdomain|lan|home|internal)$/.test(host) || host.endsWith(".home.arpa")) return true;
        if (isPrivateIpv4(host)) return true;
        const mappedIpv4 = mappedIpv4FromIpv6(host);
        if (mappedIpv4 && isPrivateIpv4(mappedIpv4)) return true;
        if (!host.includes(".") && !host.includes(":")) return true;
        if (host === "::" || host === "::1" || /^f[ef][0-9a-f]{2}:/i.test(host) || /^(?:fc|fd)[0-9a-f]{2}:/i.test(host)) return true;
        if (/^2001:(?:db8|0?1[0-9a-f]|0?2[0-9a-f]):/i.test(host) || /^64:ff9b:1:/i.test(host)) return true;
        return false;
    }

    function isKnownGoogleThumbnail(url) {
        try {
            const parsed = new URL(url);
            return /^encrypted-tbn\d*\.gstatic\.com$/i.test(parsed.hostname) ||
                (/\.gstatic\.com$/i.test(parsed.hostname) && /\/images\?q=tbn:/i.test(parsed.pathname + parsed.search));
        } catch (_) {
            return true;
        }
    }

    function normalizeCandidateUrl(rawUrl, baseUrl) {
        if (typeof rawUrl !== "string") return null;
        let value = rawUrl.trim().replace(/&amp;/g, "&");
        if (!value || /^data:|^blob:/i.test(value)) return null;
        try {
            if (/^https?%3A/i.test(value)) value = decodeURIComponent(value);
        } catch (_) {}
        let parsed;
        try {
            parsed = new URL(value, baseUrl || "https://www.google.com/");
        } catch (_) {
            return null;
        }
        if (parsed.protocol !== "https:" || parsed.username || parsed.password || isPrivateHost(parsed.hostname)) return null;
        parsed.hash = "";
        return parsed.href;
    }

    // K12: minimum intrinsic/rendered size (CSS px) for a Google non-result item to be
    // copied. Smaller = tracking pixel / icon / logo chip -> visible "not an image" error.
    const MIN_NON_RESULT_IMAGE_PX = 32;

    function isTinyIntrinsicImage(element) {
        if (!element || String(element.nodeName).toUpperCase() !== "IMG" || !element.complete) return false;
        const nw = Number(element.naturalWidth || 0), nh = Number(element.naturalHeight || 0);
        if (!nw || !nh) return false;
        return nw < MIN_NON_RESULT_IMAGE_PX || nh < MIN_NON_RESULT_IMAGE_PX;
    }

    function isTinyNonResultItem(element) {
        if (!element || String(element.nodeName).toUpperCase() !== "IMG") return false;
        const src = String(element.currentSrc || element.src || "");
        return /^data:/i.test(src) && isTinyIntrinsicImage(element);
    }

    function embeddedImageCandidate(rawUrl, element, source) {
        // Google normal web search sometimes puts its result thumbnails straight
        // in the DOM as a data:image/... URL. They have no fetchable HTTPS URL,
        // but are still real pixels the user is looking at. Keep this path
        // deliberately narrow: image only, base64 only, and never for tiny UI
        // icons. It is decoded locally by requestImageWithGM below; no network
        // request or privileged URL fetch is involved.
        if (typeof rawUrl !== "string" || rawUrl.length > MAX_EMBEDDED_IMAGE_URL_CHARS) return null;
        const value = rawUrl.trim();
        // SVG is intentionally not accepted here. Embedded SVG may carry remote
        // references; the Google result path is for inert raster previews only.
        if (!/^data:image\/(?:png|jpe?g|webp|gif|bmp);base64,[a-z0-9+/]*={0,2}$/i.test(value)) return null;
        const rect = element && typeof element.getBoundingClientRect === "function" ? element.getBoundingClientRect() : null;
        const width = Number(element && (element.clientWidth || element.width) || (rect && rect.width) || 0);
        const height = Number(element && (element.clientHeight || element.height) || (rect && rect.height) || 0);
        if (width < 40 || height < 40) return null;
        if (isTinyIntrinsicImage(element)) return null;
        return { url: value, element, source: source || "embedded-preview", isThumbnailFallback: true, isEmbeddedPreview: true };
    }

    function parseGoogleImageUrl(rawHref, baseUrl) {
        if (!rawHref) return null;
        let link;
        try {
            link = new URL(rawHref, baseUrl || "https://www.google.com/");
        } catch (_) {
            return null;
        }
        for (const key of ["imgurl", "mediaurl"]) {
            const value = link.searchParams.get(key);
            const normalized = normalizeCandidateUrl(value, baseUrl);
            if (normalized && !isKnownGoogleThumbnail(normalized)) return normalized;
        }
        return null;
    }

    function parseSrcset(srcset, baseUrl) {
        if (!srcset) return [];
        // K33: HTML srcset grammar — a URL is a whitespace-delimited run and MAY contain commas
        // (CDN transforms such as ?tr=w_400,h_266); only a comma after the URL/descriptor separates entries.
        const entries = [];
        const text = String(srcset);
        let at = 0;
        while (at < text.length) {
            while (at < text.length && /[\s,]/.test(text[at])) at += 1;
            if (at >= text.length) break;
            let end = at;
            while (end < text.length && !/\s/.test(text[end])) end += 1;
            let url = text.slice(at, end);
            at = end;
            let descriptor = "";
            if (/,+$/.test(url)) url = url.replace(/,+$/, "");
            else {
                const comma = text.indexOf(",", at);
                descriptor = text.slice(at, comma === -1 ? text.length : comma).trim();
                at = comma === -1 ? text.length : comma + 1;
            }
            const d = descriptor.match(/^(\d+(?:\.\d+)?)(w|x)$/);
            entries.push([url, url, d ? d[1] : undefined, d ? d[2] : undefined]);
        }
        return entries.map(match => {
            if (!match) return null;
            const url = normalizeCandidateUrl(match[1], baseUrl);
            if (!url || isKnownGoogleThumbnail(url)) return null;
            const score = match[2] ? Number(match[2]) * (match[3] === "x" ? 10000 : 1) : 1;
            return { url, score };
        }).filter(Boolean).sort((a, b) => b.score - a.score);
    }

    function elementAndAncestors(element, limit) {
        const nodes = [];
        let current = element;
        while (current && current.nodeType === 1 && nodes.length < (limit || 6)) {
            nodes.push(current);
            current = current.parentElement;
        }
        return nodes;
    }

    function imageUrlsFromAttributes(element, baseUrl) {
        // Google, galleries and lazy loaders do not agree on a single original-image
        // attribute. Keep every safe candidate so a stale/broken first URL can fall
        // through to the next one during the actual Cmd+C request.
        const preferred = [
            "data-ou", "data-iurl", "data-original", "data-original-src", "data-original-url",
            "data-full", "data-full-src", "data-full-url", "data-image-url", "data-zoom-image",
            "data-src", "data-lazy-src", "data-lzy-src", "data-url",
        ];
        const results = [];
        const seen = new Set();
        for (const node of elementAndAncestors(element, 6)) {
            for (const name of preferred) {
                const value = node.getAttribute && node.getAttribute(name);
                const normalized = normalizeCandidateUrl(value, baseUrl);
                if (normalized && !isKnownGoogleThumbnail(normalized) && !seen.has(normalized)) {
                    seen.add(normalized);
                    results.push({ url: normalized, source: name });
                }
            }
        }
        return results;
    }

    function imageUrlFromAttributes(element, baseUrl) {
        return imageUrlsFromAttributes(element, baseUrl)[0] || null;
    }

    function imageSourceSet(element, baseUrl, includeDirectSource, excludeKnownGoogleThumbnails) {
        const sources = [];
        const seen = new Set();
        const shouldExcludeThumbnail = excludeKnownGoogleThumbnails !== false;
        const add = (raw, source) => {
            const normalized = normalizeCandidateUrl(raw, baseUrl);
            const isThumbnail = normalized && isKnownGoogleThumbnail(normalized);
            if (!normalized || (shouldExcludeThumbnail && isThumbnail) || seen.has(normalized)) return;
            seen.add(normalized);
            sources.push({ url: normalized, source, isThumbnailFallback: !shouldExcludeThumbnail && isThumbnail });
        };
        // Deterministic order: the largest declared candidate across the <img>
        // srcset AND every <picture><source> wins, not whichever list is read first.
        // K33: lazy loaders keep the real candidates in data-srcset / data-lazy-srcset.
        const srcsetAttrs = ["srcset", "data-srcset", "data-lazy-srcset"];
        const scored = [];
        srcsetAttrs.forEach(name => parseSrcset(element && element.getAttribute && element.getAttribute(name), baseUrl)
            .forEach(candidate => scored.push({ url: candidate.url, score: candidate.score, source: name === "srcset" ? "srcset" : name })));
        const picture = element && element.closest && element.closest("picture");
        if (picture && picture.querySelectorAll) {
            picture.querySelectorAll("source").forEach(node => {
                srcsetAttrs.forEach(name => parseSrcset(node.getAttribute(name), baseUrl).forEach(candidate => scored.push({ url: candidate.url, score: candidate.score, source: "picture-srcset" })));
            });
        }
        scored.sort((a, b) => b.score - a.score).forEach(candidate => add(candidate.url, candidate.source));
        if (includeDirectSource !== false) {
            add(element && element.currentSrc, "currentSrc");
            add(element && (element.src || (element.getAttribute && element.getAttribute("src"))), "src");
        }
        return sources;
    }

    function imageUrlsFromBackground(element, baseUrl) {
        if (!element) return [];
        const windowLike = element.ownerDocument && element.ownerDocument.defaultView;
        let value = "";
        try {
            value = windowLike && typeof windowLike.getComputedStyle === "function"
                ? windowLike.getComputedStyle(element).backgroundImage
                : element.style && element.style.backgroundImage;
        } catch (_) {}
        if (!value || value === "none") return [];
        const text = String(value);
        const matches = text.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/gi);
        const candidates = [];
        const seen = new Set();
        let order = 0;
        for (const match of matches) {
            const normalized = normalizeCandidateUrl(match[2], baseUrl);
            if (!normalized || seen.has(normalized)) continue;
            seen.add(normalized);
            // K33: image-set(url(a) 1x, url(b) 6x) — the descriptor right after the url() ranks it.
            const tail = text.slice(match.index + match[0].length, match.index + match[0].length + 16).match(/^\s*(\d+(?:\.\d+)?)(x|dppx)\b/i);
            candidates.push({ url: normalized, source: "background-image", score: tail ? Number(tail[1]) : 0, order: order++ });
        }
        return candidates.sort((a, b) => (b.score - a.score) || (a.order - b.order)).map(c => ({ url: c.url, source: c.source }));
    }

    // K33: <a href="big.jpg"><img thumb></a> — the link target is the real image (Pinterest / galleries).
    function linkedImageUrls(element, baseUrl) {
        const anchor = element && element.closest && element.closest("a[href]");
        if (!anchor) return [];
        const raw = anchor.getAttribute("href");
        const url = normalizeCandidateUrl(raw, baseUrl);
        if (!url) return [];
        return /\.(?:png|apng|jpe?g|webp|gif|bmp|avif|svg)(?:$|[?#])/i.test(url) ? [{ url, source: "href" }] : [];
    }

    // K38: a small visible element (placeholder / thumbnail) whose real picture sits on a near ancestor.
    const NEAR_ANCESTOR_LEVELS = 4;
    const NEAR_SMALL_RENDERED_PX = 200;
    const NEAR_SMALL_NATURAL_PX = 400;
    const NEAR_MAX_IMGS_IN_ANCESTOR = 4;
    // Big-source attribute names are derived by pattern, not listed per site.
    const BIG_SOURCE_ATTR = /^data-(?:[a-z]+-)?(?:hi-?res|high-?res|large(?:-[a-z]+)*|big(?:-[a-z]+)*|zoom(?:-[a-z]+)*|full(?:-[a-z]+)*|a-image-source)$/i;

    function isSmallVisibleElement(element) {
        if (!element || !element.getBoundingClientRect) return false;
        let rendered = 0;
        try { rendered = Number(element.getBoundingClientRect().width || 0); } catch (_) { rendered = 0; }
        const natural = Number(element.naturalWidth || 0);
        return (rendered > 0 && rendered < NEAR_SMALL_RENDERED_PX) || (natural > 0 && natural < NEAR_SMALL_NATURAL_PX);
    }

    // Returns [{url, source, size}] best-first: known real size (desc), then declared order.
    function nearAncestorCandidates(element, baseUrl) {
        if (!element || !element.parentElement) return [];
        const isImgElement = String(element.nodeName).toUpperCase() === "IMG";
        if (isImgElement && !isSmallVisibleElement(element)) return [];
        const ownNatural = Number(element.naturalWidth || 0);
        const found = [];
        const seen = new Set();
        const add = (raw, source, size) => {
            const url = normalizeCandidateUrl(raw, baseUrl);
            if (!url || seen.has(url) || isKnownGoogleThumbnail(url)) return;
            seen.add(url);
            found.push({ url, source, size: size || 0, order: found.length });
        };
        // e) a non-<img> overlay (zoom lens, hover layer, background tile) over a loaded <img>: that <img> is the subject.
        if (!isImgElement && typeof element.getBoundingClientRect === "function" && element.ownerDocument && typeof element.ownerDocument.elementsFromPoint === "function") {
            try {
                const rect = element.getBoundingClientRect();
                const stack = element.ownerDocument.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) || [];
                stack.slice(0, 10).filter(node => node !== element && String(node.nodeName).toUpperCase() === "IMG" && node.complete && Number(node.naturalWidth || 0) > 0)
                    .forEach(img => add(img.currentSrc || img.src, "near-under", Number(img.naturalWidth || 0)));
            } catch (_) {}
        }
        let node = element;
        for (let level = 0; node && node.nodeType === 1 && level <= NEAR_ANCESTOR_LEVELS; level += 1, node = node.parentElement) {
            const tag = String(node.nodeName).toUpperCase();
            if (tag === "BODY" || tag === "HTML") break;
            // b) a larger, already-loaded <img> inside this ancestor (skip crowded containers = galleries)
            const imgs = level > 0 && node.querySelectorAll ? Array.from(node.querySelectorAll("img")) : [];
            if (imgs.length && imgs.length <= NEAR_MAX_IMGS_IN_ANCESTOR) {
                imgs.filter(img => img !== element && Number(img.naturalWidth || 0) > Math.max(ownNatural, 0) && img.complete)
                    .forEach(img => add(img.currentSrc || img.src, "near-img", Number(img.naturalWidth || 0)));
            }
            // c) the ancestor link when it points at an image file
            if (tag === "A") {
                const href = node.getAttribute("href");
                const url = normalizeCandidateUrl(href, baseUrl);
                if (url && /\.(?:png|apng|jpe?g|webp|gif|bmp|avif)(?:$|[?#])/i.test(url)) add(url, "near-href", 0);
            }
            // d) big-source attributes: data-large*, data-*-hires, data-a-image-source ... and {url:[w,h]} maps
            if (node.attributes) {
                for (const attr of Array.from(node.attributes)) {
                    const value = String(attr.value || "");
                    if (BIG_SOURCE_ATTR.test(attr.name)) add(value, "near-" + attr.name, 0);
                    else if (/^data-/i.test(attr.name) && value.charAt(0) === "{" && value.length < 20000) {
                        try {
                            const map = JSON.parse(value);
                            Object.keys(map || {}).forEach(key => { const dim = map[key]; add(key, "near-" + attr.name, Array.isArray(dim) ? Number(dim[0]) || 0 : 0); });
                        } catch (_) {}
                    }
                }
            }
        }
        const floor = Math.max(ownNatural, 0);
        return found
            .filter(c => !c.size || c.size > floor)
            .sort((a, b) => (b.size - a.size) || (a.order - b.order));
    }

    function imageUrlsFromMediaElement(element, baseUrl) {
        if (!element || !element.getAttribute) return [];
        const tagName = String(element.nodeName || "").toUpperCase();
        const entries = [];
        const add = (raw, source) => {
            const url = normalizeCandidateUrl(raw, baseUrl);
            if (url && !entries.some(candidate => candidate.url === url)) entries.push({ url, source });
        };
        if (tagName === "VIDEO") add(element.poster || element.getAttribute("poster"), "poster");
        if (tagName === "IMAGE") {
            add(element.href && element.href.baseVal, "svg-href");
            add(element.getAttribute("href"), "svg-href");
            add(element.getAttribute("xlink:href"), "svg-xlink-href");
        }
        return entries;
    }

    function canvasCandidate(element) {
        return {
            url: "inline:canvas", element, source: "canvas", volatile: true,
            load() {
                return new Promise((resolve, reject) => {
                    try {
                        element.toBlob(blob => blob && blob.size ? resolve({ blob, finalUrl: "inline:canvas" })
                            : reject(new Error("Canvas boş — görsel alınamadı")), "image/png");
                    } catch (error) {
                        reject(new Error(error && error.name === "SecurityError"
                            ? "Canvas başka bir siteden görsel içeriyor (CORS) — tarayıcı kopyalamaya izin vermiyor"
                            : "Canvas görseli alınamadı"));
                    }
                });
            },
        };
    }

    // K40: a <video> is a copy surface. The candidate paints the frame that is on screen at the
    // instant of Cmd+C at the video's NATURAL resolution (videoWidth x videoHeight, never the CSS box).
    const VIDEO_PROTECTED_MESSAGE = "Bu videonun karesi tarayıcı tarafından korunuyor (CORS/DRM)";
    const videoCanvases = typeof WeakMap === "function" ? new WeakMap() : null;
    function videoCanvasFor(element) {
        const doc = element.ownerDocument;
        let canvas = videoCanvases && videoCanvases.get(element);
        if (!canvas) { canvas = doc.createElement("canvas"); if (videoCanvases) videoCanvases.set(element, canvas); }
        return canvas;
    }
    function videoNaturalSize(element) {
        return { width: Number(element.videoWidth) || 0, height: Number(element.videoHeight) || 0 };
    }
    function paintVideoFrame(element) {
        const size = videoNaturalSize(element);
        if (!size.width || !size.height) throw new Error("Video henüz kare üretmedi — oynatıp tekrar dene");
        if (element.mediaKeys) throw new Error(VIDEO_PROTECTED_MESSAGE);
        const canvas = videoCanvasFor(element);
        canvas.width = size.width; canvas.height = size.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(element, 0, 0, element.videoWidth, element.videoHeight);
        return canvas;
    }
    // Silent hover warm-up: sizes the canvas and learns about taint with a 1x1 read. No UI, no clipboard.
    function warmVideoFrame(element) {
        try {
            const canvas = paintVideoFrame(element);
            canvas.getContext("2d").getImageData(0, 0, 1, 1);
            return { ok: true };
        } catch (error) { return { ok: false, error }; }
    }
    function videoDrawable(element) {
        return Number(element.readyState) >= 2 && videoNaturalSize(element).width > 0;
    }
    // K40-fix: give a not-yet-drawable video one short chance (<=400 ms, one loadeddata/seeked) before giving up.
    function waitVideoDrawable(element, ms) {
        if (videoDrawable(element)) return Promise.resolve(true);
        return new Promise(resolve => {
            let timer = null;
            const done = () => {
                if (timer) clearTimeout(timer);
                ["loadeddata", "seeked"].forEach(name => { try { element.removeEventListener(name, done); } catch (_) {} });
                resolve(videoDrawable(element));
            };
            ["loadeddata", "seeked"].forEach(name => { try { element.addEventListener(name, done, { once: true }); } catch (_) {} });
            timer = setTimeout(done, ms);
        });
    }
    function videoFrameCandidate(element) {
        return {
            url: "inline:video-frame", element, source: "video-frame", volatile: true,
            load() {
                return new Promise((resolve, reject) => {
                    try {
                        const canvas = paintVideoFrame(element); // synchronous: the frame of THIS instant
                        // Distinct frames of one video must not collapse into one "duplicate" stack card.
                        this.url = "inline:video-frame@" + (Math.round((Number(element.currentTime) || 0) * 1000) / 1000);
                        canvas.toBlob(blob => blob && blob.size ? resolve({ blob, finalUrl: "inline:video-frame" })
                            : reject(new Error("Video karesi boş — alınamadı")), "image/png");
                    } catch (error) {
                        reject(error && error.name === "SecurityError" ? new Error(VIDEO_PROTECTED_MESSAGE)
                            : error instanceof Error ? error : new Error("Video karesi alınamadı"));
                    }
                });
            },
        };
    }

    function svgCandidate(element) {
        return {
            url: "inline:svg", element, source: "inline-svg", volatile: true,
            load() {
                return new Promise((resolve, reject) => {
                    try {
                        const doc = element.ownerDocument;
                        const win = doc && doc.defaultView;
                        const clone = element.cloneNode(true);
                        const rect = element.getBoundingClientRect();
                        const vb = (element.viewBox && element.viewBox.baseVal) || null;
                        let width = vb && vb.width || Number(element.getAttribute("width")) || rect.width;
                        let height = vb && vb.height || Number(element.getAttribute("height")) || rect.height;
                        // Never export smaller than what is on screen.
                        const scale = Math.max(1, rect.width / (width || 1), rect.height / (height || 1));
                        width = Math.round(width * scale); height = Math.round(height * scale);
                        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
                        clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
                        clone.setAttribute("width", String(width));
                        clone.setAttribute("height", String(height));
                        if (!clone.getAttribute("viewBox") && vb === null) clone.setAttribute("viewBox", "0 0 " + Math.round(rect.width) + " " + Math.round(rect.height));
                        // Page CSS does not reach an SVG loaded as an image: bake in the paint properties.
                        if (win && typeof win.getComputedStyle === "function") {
                            const live = [element].concat(Array.from(element.querySelectorAll("*")));
                            const copy = [clone].concat(Array.from(clone.querySelectorAll("*")));
                            const props = ["fill", "stroke", "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "color", "font-family", "font-size", "font-weight"];
                            for (let i = 0; i < live.length && i < 2000; i += 1) {
                                const computed = win.getComputedStyle(live[i]);
                                props.forEach(name => { const v = computed.getPropertyValue(name); if (v && copy[i] && copy[i].style) copy[i].style.setProperty(name, v); });
                            }
                        }
                        const markup = new win.XMLSerializer().serializeToString(clone);
                        resolve({ blob: new win.Blob([markup], { type: "image/svg+xml" }), finalUrl: "inline:svg" });
                    } catch (error) {
                        reject(new Error("SVG görseli alınamadı"));
                    }
                });
            },
        };
    }

    // K33: blob: and non-base64/SVG data: image sources (no network involved).
    function inlineImageUrl(raw) {
        const value = String(raw || "").trim();
        if (/^blob:/i.test(value)) return value;
        if (/^data:image\/(?:svg\+xml|png|jpe?g|webp|gif|bmp|avif)[;,]/i.test(value)) return value.length <= MAX_EMBEDDED_IMAGE_URL_CHARS ? value : null;
        return null;
    }

    function documentUrlsFromElement(element, baseUrl) {
        if (!element || !element.getAttribute) return [];
        const tagName = String(element.nodeName || "").toUpperCase();
        const entries = [];
        const add = (raw, source, explicitDownload) => {
            const url = normalizeCandidateUrl(raw, baseUrl);
            if (url && (COPYABLE_FILE_URL_PATTERN.test(url) || explicitDownload || tagName === "OBJECT" || tagName === "EMBED" || tagName === "IFRAME") && !entries.some(candidate => candidate.url === url)) {
                entries.push({ url, source, documentCandidate: true });
            }
        };
        if (tagName === "OBJECT") add(element.data || element.getAttribute("data"), "object-data");
        if (tagName === "EMBED" || tagName === "IFRAME") add(element.src || element.getAttribute("src"), tagName.toLowerCase() + "-src");
        if (tagName === "A") add(element.href || element.getAttribute("href"), "document-link", element.hasAttribute("download"));
        const anchor = element.closest && element.closest("a[href]");
        if (anchor && anchor !== element) add(anchor.href, "document-link", anchor.hasAttribute("download"));
        return entries;
    }

    function isDocumentSurface(element) {
        if (!element || element.nodeType !== 1 || element.isConnected === false) return false;
        const tagName = String(element.nodeName || "").toUpperCase();
        if (tagName === "OBJECT" || tagName === "EMBED" || tagName === "IFRAME") return documentUrlsFromElement(element, element.ownerDocument && element.ownerDocument.baseURI).length > 0;
        if (tagName === "A" && element.hasAttribute("download")) return true;
        return documentUrlsFromElement(element, element.ownerDocument && element.ownerDocument.baseURI).length > 0;
    }

    function isCopySurface(element) {
        return isImageSurface(element) || isDocumentSurface(element);
    }

    // K33: canvas and inline <svg> are real pixels the user is looking at. Icon-sized ones
    // (toolbar glyphs, buttons) stay native so a plain ⌘C is never hijacked.
    const MIN_INLINE_SURFACE_PX = 48;
    function inlineSurfaceKind(element) {
        const tagName = String(element && element.nodeName || "").toUpperCase();
        if (tagName !== "CANVAS" && tagName !== "SVG") return null;
        if (tagName === "SVG" && element.ownerSVGElement) return null; // nested <svg>: the outer one is the surface
        const rect = typeof element.getBoundingClientRect === "function" ? element.getBoundingClientRect() : null;
        const width = Number(element.clientWidth || (rect && rect.width) || 0), height = Number(element.clientHeight || (rect && rect.height) || 0);
        if (width < MIN_INLINE_SURFACE_PX || height < MIN_INLINE_SURFACE_PX) return null;
        if (element.closest && element.closest("button, [role='button'], input, select")) return null;
        return tagName === "CANVAS" ? "canvas" : "svg";
    }

    function isImageSurface(element) {
        if (!element || element.nodeType !== 1 || element.isConnected === false) return false;
        const tagName = String(element.nodeName || "").toUpperCase();
        if (tagName === "IMG") return true;
        if (inlineSurfaceKind(element)) return true;
        if (tagName === "VIDEO") return true; // K40: every video is a surface; Cmd+C copies the current frame
        if (tagName === "IMAGE" && element.getAttribute && (element.getAttribute("href") || element.getAttribute("xlink:href"))) return true;
        return imageUrlsFromBackground(element, element.ownerDocument && element.ownerDocument.baseURI).length > 0;
    }

    function isLikelyLoadedPreview(element) {
        if (!element) return false;
        const rect = typeof element.getBoundingClientRect === "function" ? element.getBoundingClientRect() : null;
        const width = Number(element.clientWidth || element.width || (rect && rect.width) || 0);
        const height = Number(element.clientHeight || element.height || (rect && rect.height) || 0);
        // Google thumbnails are commonly external CDN URLs too. Only its visibly
        // expanded preview can safely act as a direct-source fallback.
        return width >= 320 || height >= 240;
    }

    function decodeGoogleJsonString(value) {
        try {
            return JSON.parse('"' + value + '"');
        } catch (_) {
            return value.replace(/\\u003d/gi, "=").replace(/\\u0026/gi, "&").replace(/\\\//g, "/");
        }
    }

    function googleDocIdForElement(element) {
        const result = element && element.closest && element.closest("[data-docid]");
        if (result && result.getAttribute("data-docid")) return result.getAttribute("data-docid");
        for (const node of elementAndAncestors(element, 8)) {
            const jsdata = node.getAttribute && node.getAttribute("jsdata");
            const match = jsdata && jsdata.match(/(?:^|\s)XZxcdf;([^;\s]+);/);
            if (match) return match[1];
        }
        return null;
    }

    function imageUrlFromGoogleMetadata(element, documentLike, baseUrl) {
        const docId = googleDocIdForElement(element);
        if (!docId || !documentLike || !documentLike.scripts) return null;
        const scripts = Array.from(documentLike.scripts);
        let cache = GOOGLE_METADATA_CACHE.get(documentLike);
        if (!cache || cache.scriptCount !== scripts.length) {
            cache = { scriptCount: scripts.length, candidates: new Map() };
            GOOGLE_METADATA_CACHE.set(documentLike, cache);
        }
        if (cache.candidates.has(docId)) return cache.candidates.get(docId);

        const marker = '"' + docId + '",';
        let candidate = null;
        for (const script of scripts) {
            const text = script.textContent || "";
            const offset = text.indexOf(marker);
            if (offset === -1) continue;
            const tail = text.slice(offset + marker.length, offset + marker.length + 4096);
            const record = tail.match(/^\s*\[\s*"((?:\\.|[^"\\])*)"\s*,\s*(\d+)\s*,\s*(\d+)\s*\]\s*,\s*\[\s*"((?:\\.|[^"\\])*)"\s*,\s*(\d+)\s*,\s*(\d+)\s*\]/);
            if (!record) continue;
            const thumbnail = normalizeCandidateUrl(decodeGoogleJsonString(record[1]), baseUrl);
            const original = normalizeCandidateUrl(decodeGoogleJsonString(record[4]), baseUrl);
            if (!thumbnail || !isKnownGoogleThumbnail(thumbnail) || !original || isKnownGoogleThumbnail(original)) continue;
            candidate = {
                url: original,
                source: "google-metadata",
                width: Number(record[5]),
                height: Number(record[6]),
            };
            break;
        }
        if (candidate) cache.candidates.set(docId, candidate);
        return candidate;
    }

    function resolveGoogleImageCandidates(element, options) {
        const settings = options || {};
        if (!element || String(element.nodeName).toUpperCase() !== "IMG") return [];
        const baseUrl = settings.baseUrl || "https://www.google.com/search?udm=2";
        const candidates = [];
        const seen = new Set();
        const add = (url, source, extra) => {
            const normalized = normalizeCandidateUrl(url, baseUrl);
            if (!normalized || isKnownGoogleThumbnail(normalized) || seen.has(normalized)) return;
            seen.add(normalized);
            candidates.push(Object.assign({ url: normalized, element, source }, extra || {}));
        };
        if (typeof settings.resolvePic === "function") {
            try {
                const resolved = settings.resolvePic(element) || {};
                const source = "picviewer:" + (resolved.type || "unknown");
                // Some Picviewer rules intentionally set src and imgSrc to the same
                // original URL. The old equality guard discarded that valid answer.
                add(resolved.src, source);
                if (Array.isArray(resolved.srcs)) resolved.srcs.forEach(url => add(url, source + "-srcs"));
                add(resolved.imgSrc, "picviewer-visible");
            } catch (_) {}
        }

        const anchor = element.closest && element.closest("a[href]");
        const fromLink = parseGoogleImageUrl(anchor && anchor.href, baseUrl);
        add(fromLink, "imgurl");

        const fromMetadata = imageUrlFromGoogleMetadata(element, settings.document || element.ownerDocument, baseUrl);
        if (fromMetadata) add(fromMetadata.url, fromMetadata.source, { width: fromMetadata.width, height: fromMetadata.height });

        imageUrlsFromAttributes(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source));

        // A Google result can turn into a loaded, non-gstatic preview while its
        // metadata is still late. That visible source is safe to try; known Google
        // thumbnails remain explicitly excluded in imageSourceSet/add above.
        imageSourceSet(element, baseUrl, isLikelyLoadedPreview(element), true).forEach(candidate => add(candidate.url, candidate.source));
        // A Google result sometimes exposes only its encrypted thumbnail. It is not an
        // original, but it is still a real image the user can explicitly choose to copy.
        // Keep it strictly last and label it, so we never pretend it is high resolution.
        if (!candidates.length) {
            const thumbnail = normalizeCandidateUrl(element.currentSrc || element.src || (element.getAttribute && element.getAttribute("src")), baseUrl);
            if (thumbnail && isKnownGoogleThumbnail(thumbnail)) {
                candidates.push({ url: thumbnail, element, source: "google-thumbnail", isThumbnailFallback: true });
            }
        }
        return candidates;
    }

    function resolveGoogleImage(element, options) {
        return resolveGoogleImageCandidates(element, options)[0] || null;
    }

    function resolveQuickHoverImageCandidates(element, options) {
        const settings = options || {};
        if (!isCopySurface(element)) return [];
        const baseUrl = settings.baseUrl || (element.ownerDocument && element.ownerDocument.baseURI) || "https://example.invalid/";
        const candidates = [];
        const seen = new Set();
        const add = (url, source, extra) => {
            const normalized = normalizeCandidateUrl(url, baseUrl);
            if (!normalized || seen.has(normalized)) return;
            seen.add(normalized);
            candidates.push(Object.assign({ url: normalized, element, source }, extra || {}));
        };

        // Picviewer already knows how to resolve many site-specific previews. Prefer that
        // answer, but do not require a site rule: the visible image remains a safe fallback.
        // K33: a Picviewer rule answer ranks BELOW the page's own declared largest source
        // (srcset / picture) and data-full|original|src, but above the visible currentSrc/src:
        // a "scale"/tpRule answer must never beat a 1600w candidate with its 320px guess.
        let rule = null;
        if (String(element.nodeName).toUpperCase() === "IMG" && typeof settings.resolvePic === "function") {
            try { rule = settings.resolvePic(element) || {}; } catch (_) { rule = null; }
        }
        const addRule = () => {
            if (!rule) return;
            add(rule.src, "quickhover:" + (rule.type || "resolved"));
            if (Array.isArray(rule.srcs)) rule.srcs.forEach(url => add(url, "quickhover-srcs"));
        };

        // K33 source ladder (best first): picture>source / srcset largest -> data-full/original/src ->
        // linked href (thumbnail inside <a href=big.jpg>) -> currentSrc -> src -> CSS background -> inline.
        const isImg = String(element.nodeName).toUpperCase() === "IMG";
        const sets = isImg ? imageSourceSet(element, baseUrl, true, false) : [];
        sets.filter(candidate => /srcset$/i.test(candidate.source)).forEach(candidate => add(candidate.url, candidate.source, candidate));
        imageUrlsFromAttributes(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source));
        linkedImageUrls(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source));
        // K38: small element -> larger source on a near ancestor (opt-in: the controller enables it after hover idle).
        if (settings.nearAncestors) nearAncestorCandidates(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source, { size: candidate.size }));
        addRule();
        imageUrlsFromMediaElement(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source));
        sets.filter(candidate => !/srcset$/i.test(candidate.source)).forEach(candidate => add(candidate.url, candidate.source, candidate));
        imageUrlsFromBackground(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source));
        documentUrlsFromElement(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source, candidate));
        if (rule) add(rule.imgSrc, "quickhover-visible");
        const kind = inlineSurfaceKind(element);
        if (String(element.nodeName).toUpperCase() === "VIDEO") {
            // The frame comes FIRST and, once the video has decoded anything, ALONE: a taint/DRM
            // failure must be reported, never papered over by copying the poster as if it were the frame.
            const decoded = videoDrawable(element);
            candidates.length = 0; seen.clear();
            if (decoded) candidates.push(videoFrameCandidate(element));
            else { // not drawable yet: try the frame once more after a short wait, then the poster (honestly labelled)
                imageUrlsFromMediaElement(element, baseUrl).forEach(candidate => add(candidate.url, candidate.source, { settle: () => waitVideoDrawable(element, 400) }));
                candidates.push(videoFrameCandidate(element));
            }
        } else if (kind === "canvas") candidates.push(canvasCandidate(element));
        else if (kind === "svg") candidates.push(svgCandidate(element));
        else if (isImg) {
            const inline = inlineImageUrl(element.currentSrc || element.src || (element.getAttribute && element.getAttribute("src")));
            if (inline && !seen.has(inline)) {
                // Google result thumbnails / tiny UI icons keep the legacy narrow embedded-preview rules.
                let host = "";
                try { host = new URL(baseUrl).hostname; } catch (_) { host = ""; }
                const legacy = /^data:/i.test(inline) && (/(^|\.)google\./i.test(host) || isTinyIntrinsicImage(element));
                if (!legacy) { seen.add(inline); candidates.push({ url: inline, element, source: /^blob:/i.test(inline) ? "blob" : "data-uri", inline: true }); }
            }
        }
        if (!isImg) {
            // CSS-background surface drawn from a data:/blob: url()
            const bgRaw = (() => { try { const w = element.ownerDocument && element.ownerDocument.defaultView; return w && w.getComputedStyle(element).backgroundImage || ""; } catch (_) { return ""; } })();
            for (const m of String(bgRaw).matchAll(/url\(\s*(["']?)((?:blob|data):.*?)\1\s*\)/gi)) {
                const inline = inlineImageUrl(m[2]);
                if (inline && !seen.has(inline)) { seen.add(inline); candidates.push({ url: inline, element, source: "background-inline", inline: true }); }
            }
        }
        // K38: sizes measured once at idle (real naturalWidth) beat declared order; ties keep the ladder order.
        if (settings.knownSizes && candidates.length > 1) {
            const size = c => Number(settings.knownSizes.get(c.url) || 0);
            let best = 0;
            candidates.forEach((c, i) => { if (size(c) > size(candidates[best])) best = i; });
            if (best > 0) candidates.unshift(candidates.splice(best, 1)[0]);
        }
        // This is intentionally last: a resolver, lazy-load field or normal
        // HTTPS src is always more useful than Google's embedded result preview.
        if (!candidates.length && settings.allowEmbeddedPreview !== false && String(element.nodeName).toUpperCase() === "IMG") {
            const embedded = embeddedImageCandidate(element.currentSrc || element.src || (element.getAttribute && element.getAttribute("src")), element, "embedded-preview");
            if (embedded) candidates.push(embedded);
        }
        return candidates;
    }

    function parseResponseHeaders(rawHeaders) {
        const headers = Object.create(null);
        String(rawHeaders || "").split(/\r?\n/).forEach(line => {
            const separator = line.indexOf(":");
            if (separator <= 0) return;
            headers[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim();
        });
        return headers;
    }

    function isCopyableDeclaredType(mime) {
        if (!mime || mime === "application/octet-stream" || mime === "binary/octet-stream") return true;
        return ALLOWED_IMAGE_TYPES.has(mime) || DOCUMENT_TYPES.has(mime) || mime.startsWith("image/");
    }

    function requestImageWithGM(url, gmRequest, options) {
        const settings = options || {};
        // K33: hotlink protection — refererMode "none" sends an empty Referer, "origin" the image host's own origin.
        let requestHeaders = null;
        if (settings.refererMode === "none") requestHeaders = { Referer: "" };
        else if (settings.refererMode === "origin") { try { requestHeaders = { Referer: new URL(url).origin + "/" }; } catch (_) {} }
        const maxBytes = settings.maxBytes || MAX_IMAGE_BYTES;
        const timeout = settings.timeout || REQUEST_TIMEOUT_MS;
        const maxRedirects = Number.isInteger(settings.maxRedirects) ? settings.maxRedirects : 5;
        const onProgress = typeof settings.onProgress === "function" ? settings.onProgress : null;
        // Reject before a regexp capture, whitespace normalization or atob can
        // allocate a second attacker-controlled string. Keep this exact raster
        // allowlist in sync with embeddedImageCandidate above.
        const embedded = typeof url === "string" && url.length <= maxEmbeddedImageUrlChars(maxBytes) && url.match(/^data:(image\/(?:png|jpe?g|webp|gif|bmp));base64,([a-z0-9+/]*={0,2})$/i);
        if (embedded) {
            let cancelled = false;
            const mime = embedded[1].toLowerCase();
            const encoded = embedded[2];
            const estimatedBytes = Math.floor(encoded.length * 3 / 4);
            return {
                promise: new Promise((resolve, reject) => {
                    if (estimatedBytes > maxBytes) return reject(new Error("Gömülü görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor"));
                    try {
                        const binary = atob(encoded);
                        if (cancelled) return reject(new Error("Görsel indirme iptal edildi"));
                        const bytes = new Uint8Array(binary.length);
                        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
                        if (bytes.byteLength > maxBytes) throw new Error("Gömülü görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor");
                        if (onProgress) onProgress({ loaded: bytes.byteLength, total: bytes.byteLength, lengthComputable: true });
                        resolve({ blob: new Blob([bytes], { type: mime }), finalUrl: "embedded-image" });
                    } catch (error) {
                        reject(error instanceof Error ? error : new Error("Gömülü görsel çözülemedi"));
                    }
                }),
                abort() { cancelled = true; },
            };
        }
        const safeUrl = normalizeCandidateUrl(url, "https://www.google.com/");
        if (!safeUrl) {
            return {
                promise: Promise.reject(new Error("Güvenli olmayan görsel adresi reddedildi")),
                abort() {},
            };
        }
        let requestHandle;
        let settled = false;
        const promise = new Promise((resolve, reject) => {
            if (typeof gmRequest !== "function") return reject(new Error("GM_xmlhttpRequest kullanılamıyor"));
            const fail = error => {
                if (settled) return;
                settled = true;
                reject(error);
            };
            const request = (requestUrl, redirectCount) => {
                requestHandle = gmRequest({
                    method: "GET",
                    url: requestUrl,
                    responseType: "blob",
                    anonymous: true,
                    headers: requestHeaders || undefined,
                    // Do not let the privileged userscript fetch an unchecked redirect.
                    // Each Location is normalized (HTTPS + no private host) before its
                    // next request, which permits normal CDN migrations like Pixar → OpenUSD.
                    redirect: "manual",
                    timeout,
                    onprogress(progress) {
                        if (onProgress) onProgress(progress);
                        if (Number(progress.loaded || 0) <= maxBytes && (!progress.lengthComputable || Number(progress.total || 0) <= maxBytes)) return;
                        fail(new Error("Görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor"));
                        if (requestHandle && typeof requestHandle.abort === "function") requestHandle.abort();
                    },
                    onload(response) {
                        if (settled) return;
                        try {
                            const headers = parseResponseHeaders(response.responseHeaders);
                            if (response.status >= 300 && response.status < 400) {
                                if (redirectCount >= maxRedirects) throw new Error("Görsel çok fazla yönlendirme yaptı");
                                const nextUrl = normalizeCandidateUrl(headers.location, requestUrl);
                                if (!nextUrl) throw new Error("Görsel güvenli olmayan bir adrese yönlendirildi");
                                request(nextUrl, redirectCount + 1);
                                return;
                            }
                            if (response.status < 200 || response.status >= 300) throw new Error("Görsel isteği HTTP " + response.status + " döndürdü");
                            const finalUrl = normalizeCandidateUrl(response.finalUrl || requestUrl, requestUrl);
                            if (!finalUrl) throw new Error("Görsel güvenli olmayan bir adrese yönlendirildi");
                            const declaredLength = Number(headers["content-length"] || 0);
                            if (declaredLength > maxBytes) throw new Error("Görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor");
                            const blob = response.response;
                            if (!blob || typeof blob.size !== "number" || blob.size === 0) throw new Error("Görsel yanıtı boş");
                            if (blob.size > maxBytes) throw new Error("Görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor");
                            const mime = String(blob.type || headers["content-type"] || "").split(";", 1)[0].toLowerCase();
                            // Servers frequently label AI/PDF and newer image formats as
                            // octet-stream. Accept only potential media here; byte-signature
                            // validation happens before decoding below.
                            if (!isCopyableDeclaredType(mime)) throw new Error("Bu yanıt bir görsel veya belge değil: " + (mime || "bilinmiyor"));
                            settled = true;
                            resolve({ blob: blob.type === mime ? blob : new Blob([blob], { type: mime }), finalUrl });
                        } catch (error) {
                            fail(error);
                        }
                    },
                    onerror() { fail(new Error("Görsel indirilemedi")); },
                    ontimeout() { fail(new Error("Görsel indirme zaman aşımına uğradı")); },
                    onabort() { fail(new Error("Görsel indirme iptal edildi")); },
                });
            };
            request(safeUrl, 0);
        });
        return {
            promise,
            abort() {
                if (requestHandle && typeof requestHandle.abort === "function") requestHandle.abort();
            },
        };
    }

    // Page-origin CORS fetch first (no Tampermonkey cross-origin prompt); the
    // privileged GM request is only the fallback when CORS/network fails.
    function requestImageFetchFirst(url, gmRequest, options) {
        const settings = options || {};
        const fetchImpl = settings.fetchImpl;
        const maxBytes = settings.maxBytes || MAX_IMAGE_BYTES;
        const timeout = settings.timeout || REQUEST_TIMEOUT_MS;
        const isLocalFetch = typeof url === "string" && /^(?:blob:|data:image\/svg\+xml)/i.test(url);
        const safeUrl = isLocalFetch ? url : typeof url === "string" && !/^data:/i.test(url) ? normalizeCandidateUrl(url, "https://www.google.com/") : null;
        if (!safeUrl || typeof fetchImpl !== "function") return requestImageWithGM(url, gmRequest, settings);
        if (isLocalFetch) {
            // blob:/data: never touch the network: a plain local fetch, no GM, no CORS ladder.
            const localPromise = fetchImpl(safeUrl).then(async response => {
                if (!response || !response.ok) throw new Error("Görsel okunamadı (" + (/^blob:/i.test(url) ? "blob" : "data") + ")");
                const body = await response.blob();
                if (!body || !body.size) throw new Error("Görsel yanıtı boş");
                if (body.size > maxBytes) throw new Error("Görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor");
                const mime = String(body.type || "").split(";", 1)[0].toLowerCase();
                return { blob: body, finalUrl: /^blob:/i.test(url) ? "blob-image" : "data-image", mime };
            }, () => { throw new Error("Görsel okunamadı — sayfa blob/data adresini artık vermiyor"); });
            return { promise: localPromise, abort() {} };
        }
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        let handle = null;
        let aborted = false;
        let timer = null;
        const viaGM = () => {
            if (aborted) return Promise.reject(new Error("Görsel indirme iptal edildi"));
            // A progress event / any response byte proves the request is flowing (slow download,
            // not a Tampermonkey permission prompt): no permission notice, say it is downloading.
            let flowing = false;
            const gmSettings = Object.assign({}, settings, { onProgress: progress => {
                if (!flowing) { flowing = true; if (typeof settings.onDownloading === "function") settings.onDownloading(); }
                if (typeof settings.onProgress === "function") settings.onProgress(progress);
            } });
            const wait = setTimeout(() => { if (!flowing && typeof settings.onPermissionWait === "function") settings.onPermissionWait(); }, settings.permissionWaitMs || 1500);
            // K33: a 401/403 from the host is usually hotlink protection: retry once with an empty
            // Referer, then once with the host's own origin as Referer, before giving up.
            const attempt = mode => {
                handle = requestImageWithGM(url, gmRequest, Object.assign({}, gmSettings, { refererMode: mode }));
                return handle.promise;
            };
            const modes = [null, "none", "origin"];
            const run = async index => {
                try { return await attempt(modes[index]); }
                catch (error) {
                    if (aborted || index + 1 >= modes.length || !/HTTP 40[13]\b/.test(error && error.message || "")) throw error;
                    return run(index + 1);
                }
            };
            return run(0).then(r => { clearTimeout(wait); return r; }, e => { clearTimeout(wait); throw e; });
        };
        const viaImageCanvas = () => new Promise((resolve, reject) => {
            const image = new settings.Image();
            image.crossOrigin = "anonymous";
            image.referrerPolicy = "no-referrer";
            image.onload = () => {
                try {
                    const canvas = settings.document.createElement("canvas");
                    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
                    canvas.getContext("2d").drawImage(image, 0, 0);
                    canvas.toBlob(blob => blob && blob.size ? resolve({ blob, finalUrl: safeUrl }) : reject(new Error("canvas empty")), "image/png");
                } catch (error) { reject(error); }
            };
            image.onerror = () => reject(new Error("img failed"));
            image.src = safeUrl;
        });
        const promise = (async () => {
            try {
                timer = setTimeout(() => { if (controller) controller.abort(); }, timeout);
                const response = await fetchImpl(safeUrl, { mode: "cors", credentials: "omit", redirect: "follow", signal: controller ? controller.signal : undefined });
                if (!response || !response.ok) throw new Error("fetch HTTP " + (response && response.status));
                const mime = String(response.headers.get("content-type") || "").split(";", 1)[0].toLowerCase();
                if (!isCopyableDeclaredType(mime)) throw new Error("fetch non-image");
                const declared = Number(response.headers.get("content-length") || 0);
                if (declared > maxBytes) throw new Error("Görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor");
                const body = await response.blob();
                if (!body || !body.size) throw new Error("fetch empty");
                if (body.size > maxBytes) throw new Error("Görsel " + Math.round(maxBytes / 1024 / 1024) + " MB güvenlik sınırını aşıyor");
                if (typeof settings.onProgress === "function") settings.onProgress({ loaded: body.size, total: body.size, lengthComputable: true });
                return { blob: body.type === mime ? body : new Blob([body], { type: mime }), finalUrl: response.url || safeUrl };
            } catch (error) {
                if (aborted) throw new Error("Görsel indirme iptal edildi");
                if (error && /güvenlik sınırını/.test(error.message || "")) throw error;
                try { return await viaGM(); }
                catch (gmError) {
                    if (aborted || !settings.Image || !settings.document) throw gmError;
                    // Last resort: a no-referrer <img> + canvas (works for same-origin or CORS-enabled hosts only).
                    try { return await viaImageCanvas(); } catch (_) { throw gmError; }
                }
            } finally {
                clearTimeout(timer);
            }
        })();
        return {
            promise,
            abort() {
                aborted = true;
                if (controller) controller.abort();
                if (handle) handle.abort();
            },
        };
    }

    function ascii(bytes, start, length) {
        return String.fromCharCode(...bytes.slice(start, start + length));
    }

    function hasPdfSignature(bytes) {
        // Illustrator files saved with PDF compatibility have a normal PDF header.
        return ascii(bytes, 0, 5) === "%PDF-";
    }

    function hasPostscriptSignature(bytes) {
        return ascii(bytes, 0, 2) === "%!" && /^(?:%!PS|%!Adobe)/.test(ascii(bytes, 0, 32));
    }

    async function detectClipboardAsset(blob) {
        const bytes = new Uint8Array(await blob.slice(0, 8192).arrayBuffer());
        const declared = String(blob.type || "").split(";", 1)[0].toLowerCase();
        const startsText = ascii(bytes, 0, Math.min(bytes.length, 512)).replace(/^\uFEFF/, "").trimStart();
        const raster = mime => ({ kind: "raster", mime, label: mime });
        if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") return raster("image/png");
        if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return raster("image/jpeg");
        if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return raster("image/webp");
        if (bytes.length >= 10 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) return raster("image/gif");
        if (bytes.length >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) return raster("image/bmp");
        if (bytes.length >= 8 && bytes[0] === 0 && bytes[1] === 0 && (bytes[2] === 1 || bytes[2] === 2) && bytes[3] === 0) return raster("image/x-icon");
        if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
            const brand = ascii(bytes, 8, 4).toLowerCase();
            if (/^(?:avif|avis|mif1|msf1)$/.test(brand)) return raster("image/avif");
            if (/^(?:heic|heix|hevc|hevx)$/.test(brand)) return raster("image/heic");
        }
        if (/^<svg(?:\s|>)/i.test(startsText) || /^<\?xml[\s\S]{0,256}<svg(?:\s|>)/i.test(startsText)) return raster("image/svg+xml");
        if (hasPdfSignature(bytes)) return { kind: "pdf", mime: "application/pdf", label: declared === "application/illustrator" ? "AI (PDF uyumlu)" : "PDF" };
        if (hasPostscriptSignature(bytes)) return { kind: "postscript", mime: declared || "application/postscript", label: declared === "application/illustrator" || /illustrator/i.test(startsText) ? "AI/PostScript" : "PostScript/EPS" };
        if (ALLOWED_IMAGE_TYPES.has(declared)) return raster(declared);
        if (DOCUMENT_TYPES.has(declared)) return { kind: declared === "application/pdf" ? "pdf" : "postscript", mime: declared, label: declared };
        return { kind: "unknown", mime: declared || "bilinmiyor", label: declared || "bilinmeyen veri" };
    }

    async function probeRasterDimensions(blob) {
        const headerBudget = blob.type === "image/jpeg" ? 4 * 1024 * 1024 : 256 * 1024;
        const bytes = new Uint8Array(await blob.slice(0, headerBudget).arrayBuffer());
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const mime = String(blob.type || "").toLowerCase();
        if (mime === "image/png" && bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
            return { width: view.getUint32(16), height: view.getUint32(20) };
        }
        if (mime === "image/jpeg" && bytes.length >= 10 && bytes[0] === 0xff && bytes[1] === 0xd8) {
            let offset = 2;
            while (offset + 8 < bytes.length) {
                if (bytes[offset] !== 0xff) { offset += 1; continue; }
                while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
                const marker = bytes[offset++];
                if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
                if (offset + 2 > bytes.length) break;
                const length = view.getUint16(offset);
                if (length < 2 || offset + length > bytes.length) break;
                if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 7) {
                    return { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
                }
                offset += length;
            }
        }
        if (mime === "image/webp" && bytes.length >= 30 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") {
            const chunk = String.fromCharCode(...bytes.slice(12, 16));
            if (chunk === "VP8X") {
                const width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
                const height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
                return { width, height };
            }
            if (chunk === "VP8 " && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
                return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
            }
            if (chunk === "VP8L" && bytes[20] === 0x2f) {
                const bits = view.getUint32(21, true);
                return { width: 1 + (bits & 0x3fff), height: 1 + (bits >>> 14 & 0x3fff) };
            }
        }
        if (mime === "image/gif" && bytes.length >= 10 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) {
            return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
        }
        if (mime === "image/bmp" && bytes.length >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
            const dibSize = view.getUint32(14, true);
            if (dibSize >= 40 && bytes.length >= 26) return { width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
        }
        throw new Error("Görsel başlığı güvenli biçimde doğrulanamadı");
    }

    function validateImageDimensions(width, height, environment) {
        const maxDimension = Number(environment.maxDimension || MAX_IMAGE_DIMENSION);
        const maxPixels = Number(environment.maxPixels || MAX_IMAGE_PIXELS);
        if (!width || !height) throw new Error("Görsel boyutu okunamadı");
        if (width > maxDimension || height > maxDimension || width * height > maxPixels) {
            throw new Error("Görsel güvenli piksel sınırını aşıyor: " + width + "×" + height);
        }
    }

    function createOutputCanvas(width, height, environment) {
        let canvas;
        if (environment.OffscreenCanvas) {
            canvas = new environment.OffscreenCanvas(width, height);
        } else if (environment.document && environment.document.createElement) {
            canvas = environment.document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
        } else {
            throw new Error("PNG dönüştürme yüzeyi kullanılamıyor");
        }
        const context = canvas.getContext("2d");
        if (!context) throw new Error("PNG dönüştürme yüzeyi açılamadı");
        return { canvas, context };
    }

    async function canvasToPng(canvas, environment) {
        let png;
        if (typeof canvas.convertToBlob === "function") {
            png = await canvas.convertToBlob({ type: "image/png" });
        } else {
            png = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG üretilemedi")), "image/png"));
        }
        if (!png || png.size > Number(environment.maxBytes || MAX_IMAGE_BYTES)) {
            throw new Error("Üretilen PNG güvenli boyut sınırını aşıyor");
        }
        return png;
    }

    async function imageBitmapToPng(bitmap, environment) {
        const width = bitmap.width;
        const height = bitmap.height;
        validateImageDimensions(width, height, environment);
        const output = createOutputCanvas(width, height, environment);
        output.context.drawImage(bitmap, 0, 0);
        return { blob: await canvasToPng(output.canvas, environment), width, height };
    }

    async function svgImageToPng(blob, environment) {
        const env = environment || {};
        const documentLike = env.document;
        const ImageCtor = env.Image || (documentLike && documentLike.defaultView && documentLike.defaultView.Image);
        const UrlCtor = env.URL || (typeof URL === "function" ? URL : null);
        if (!ImageCtor || !UrlCtor || typeof UrlCtor.createObjectURL !== "function" || typeof UrlCtor.revokeObjectURL !== "function") {
            throw new Error("Tarayıcı SVG dönüştürme yüzeyini desteklemiyor");
        }
        const objectUrl = UrlCtor.createObjectURL(blob);
        let image;
        try {
            image = await new Promise((resolve, reject) => {
                const candidate = new ImageCtor();
                candidate.onload = () => resolve(candidate);
                candidate.onerror = () => reject(new Error("SVG görsel olarak yüklenemedi"));
                candidate.src = objectUrl;
            });
            const width = Number(image.naturalWidth || image.width || 0);
            const height = Number(image.naturalHeight || image.height || 0);
            validateImageDimensions(width, height, env);
            const output = createOutputCanvas(width, height, env);
            output.context.drawImage(image, 0, 0, width, height);
            return { blob: await canvasToPng(output.canvas, env), width, height };
        } finally {
            UrlCtor.revokeObjectURL(objectUrl);
        }
    }

    async function normalizeImageToPng(blob, environment) {
        const env = environment || {};
        const probeDimensions = env.probeDimensions || probeRasterDimensions;
        const detected = env.detectAsset ? await env.detectAsset(blob) : await detectClipboardAsset(blob);
        if (!detected || detected.kind !== "raster") {
            throw new Error("Bu veri tarayıcıda çözülebilen bir görsel değil: " + (detected && detected.label || "bilinmiyor"));
        }
        const normalizedInput = blob.type === detected.mime ? blob : new Blob([blob], { type: detected.mime });
        try {
            const headerDimensions = await probeDimensions(normalizedInput);
            validateImageDimensions(headerDimensions.width, headerDimensions.height, env);
        } catch (error) {
            if (!["image/avif", "image/x-icon", "image/vnd.microsoft.icon", "image/svg+xml", "image/heic"].includes(detected.mime)) throw error;
        }
        const createBitmap = env.createImageBitmap || (typeof createImageBitmap === "function" ? createImageBitmap : null);
        // Firefox/Zen can fetch an SVG but rejects it in createImageBitmap().
        // A blob URL loaded in an <img> is still same-origin to this isolated
        // userscript and lets the canvas produce the clipboard's PNG format.
        if (detected.mime === "image/svg+xml") {
            if (createBitmap) {
                try {
                    const bitmap = await createBitmap(normalizedInput);
                    try { return await imageBitmapToPng(bitmap, env); }
                    finally { if (typeof bitmap.close === "function") bitmap.close(); }
                } catch (_) {}
            }
            return svgImageToPng(normalizedInput, env);
        }
        if (!createBitmap) throw new Error("Tarayıcı görsel çözücüsü kullanılamıyor");
        let bitmap;
        try {
            bitmap = await createBitmap(normalizedInput);
        } catch (_) {
            throw new Error("Tarayıcı bu görsel biçimini çözemiyor: " + detected.mime);
        }
        try {
            validateImageDimensions(bitmap.width, bitmap.height, env);
            if (detected.mime === "image/png") return { blob: normalizedInput, width: bitmap.width, height: bitmap.height };
            return await imageBitmapToPng(bitmap, env);
        } finally {
            if (bitmap && typeof bitmap.close === "function") bitmap.close();
        }
    }

    let pdfModulePromise = null;
    let pdfWorkerUrl = null;

    function decodeBundledModule(base64) {
        if (typeof base64 !== "string" || !base64) return null;
        if (typeof atob !== "function" || typeof TextDecoder !== "function") throw new Error("PDF çözücü kodu okunamadı");
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        return new TextDecoder().decode(bytes);
    }

    async function loadBundledPdfJs(environment) {
        if (typeof globalThis !== "undefined" && globalThis.KoppyPdfjs) return globalThis.KoppyPdfjs;
        if (pdfModulePromise) return pdfModulePromise;
        const UrlCtor = environment.URL || (typeof URL === "function" ? URL : null);
        const BlobCtor = environment.Blob || (typeof Blob === "function" ? Blob : null);
        const source = environment.pdfModuleSource || decodeBundledModule(environment.pdfModuleBase64 || (typeof globalThis !== "undefined" && globalThis.KoppyPdfModuleBase64));
        if (!UrlCtor || !BlobCtor || !source) throw new Error("PDF çözücüsü yüklenemedi");
        const moduleUrl = UrlCtor.createObjectURL(new BlobCtor([source], { type: "text/javascript" }));
        pdfModulePromise = import(moduleUrl).then(pdfjsLib => {
            if (typeof globalThis !== "undefined") globalThis.KoppyPdfjs = pdfjsLib;
            return pdfjsLib;
        }).catch(error => {
            pdfModulePromise = null;
            throw error;
        }).finally(() => UrlCtor.revokeObjectURL(moduleUrl));
        return pdfModulePromise;
    }

    function ensurePdfWorker(environment, pdfjsLib) {
        if (!pdfjsLib.GlobalWorkerOptions) throw new Error("PDF çözücü worker ayarı kullanılamıyor");
        if (pdfWorkerUrl) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
            return;
        }
        const UrlCtor = environment.URL || (typeof URL === "function" ? URL : null);
        const BlobCtor = environment.Blob || (typeof Blob === "function" ? Blob : null);
        const source = environment.pdfWorkerSource || decodeBundledModule(environment.pdfWorkerBase64 || (typeof globalThis !== "undefined" && globalThis.KoppyPdfWorkerBase64));
        if (!UrlCtor || !BlobCtor || !source) throw new Error("PDF çözücü worker'ı başlatılamıyor");
        pdfWorkerUrl = UrlCtor.createObjectURL(new BlobCtor([source], { type: "text/javascript" }));
        pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    }

    async function renderPdfToPng(blob, environment) {
        const env = environment || {};
        const pdfjsLib = env.pdfjsLib || await loadBundledPdfJs(env);
        if (!pdfjsLib || typeof pdfjsLib.getDocument !== "function") throw new Error("PDF çözücüsü yüklenemedi");
        ensurePdfWorker(env, pdfjsLib);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let loadingTask;
        let documentProxy;
        try {
            loadingTask = pdfjsLib.getDocument({
                data: bytes,
                disableRange: true,
                disableStream: true,
                disableAutoFetch: true,
                isEvalSupported: false,
                useWorkerFetch: false,
                enableXfa: false,
                stopAtErrors: true,
            });
            documentProxy = await loadingTask.promise;
            const page = await documentProxy.getPage(1);
            const naturalViewport = page.getViewport({ scale: 1 });
            const naturalWidth = Number(naturalViewport.width);
            const naturalHeight = Number(naturalViewport.height);
            if (!naturalWidth || !naturalHeight) throw new Error("PDF ilk sayfa boyutu okunamadı");
            const maxDimension = Number(env.maxDimension || MAX_IMAGE_DIMENSION);
            const maxPixels = Number(env.maxPixels || MAX_IMAGE_PIXELS);
            const scale = Math.min(2, maxDimension / Math.max(naturalWidth, naturalHeight), Math.sqrt(maxPixels / (naturalWidth * naturalHeight)));
            if (!Number.isFinite(scale) || scale <= 0) throw new Error("PDF ilk sayfası güvenli piksel sınırını aşıyor");
            const viewport = page.getViewport({ scale });
            const width = Math.max(1, Math.ceil(viewport.width));
            const height = Math.max(1, Math.ceil(viewport.height));
            validateImageDimensions(width, height, env);
            const output = createOutputCanvas(width, height, env);
            await page.render({ canvasContext: output.context, viewport }).promise;
            return { blob: await canvasToPng(output.canvas, env), width, height, documentType: "pdf" };
        } catch (error) {
            const message = error && error.message ? error.message : "PDF çözülemedi";
            throw new Error("PDF ilk sayfası kopyalanamadı: " + message);
        } finally {
            if (documentProxy && typeof documentProxy.destroy === "function") await documentProxy.destroy();
            else if (loadingTask && typeof loadingTask.destroy === "function") await loadingTask.destroy();
        }
    }

    async function normalizeClipboardAssetToPng(blob, environment) {
        const detected = await detectClipboardAsset(blob);
        if (detected.kind === "raster") return normalizeImageToPng(blob, Object.assign({}, environment, { detectAsset: async () => detected }));
        if (detected.kind === "pdf") return renderPdfToPng(blob, environment);
        if (detected.kind === "postscript") {
            throw new Error(detected.label + " dosyası PDF uyumlu değil. Bu AI/EPS çeşidi tarayıcıda güvenli biçimde render edilemiyor");
        }
        throw new Error("Bilinmeyen dosya biçimi: " + detected.label);
    }

    function isEditableTarget(target) {
        if (!target || target.nodeType !== 1) return false;
        const name = String(target.localName || target.nodeName || "").toLowerCase();
        if (name === "input" || name === "textarea" || name === "select") return true;
        if (target.isContentEditable || target.getAttribute && target.getAttribute("contenteditable") === "true") return true;
        return Boolean(target.closest && target.closest("[contenteditable='true'], input, textarea, select"));
    }

    function isCopyGesture(event, windowLike, options) {
        const allowAlt = Boolean(options && options.allowAlt);
        if (!event || event.repeat || (!allowAlt && event.altKey) || event.shiftKey) return false;
        const platform = windowLike && windowLike.navigator && (windowLike.navigator.userAgentData && windowLike.navigator.userAgentData.platform || windowLike.navigator.platform || "");
        const modifier = /mac/i.test(String(platform)) ? event.metaKey : (event.metaKey || event.ctrlKey);
        // On a Turkish macOS layout ⌥C can report `key: "ç"`; the physical
        // key stays KeyC. Accept both so the collector shortcut is layout-safe.
        const isC = String(event.key || "").toLowerCase() === "c" || String(event.code || "") === "KeyC";
        if (!modifier || !isC) return false;
        if (isEditableTarget(event.target)) return false;
        const selection = windowLike && typeof windowLike.getSelection === "function" ? windowLike.getSelection() : null;
        return !(selection && String(selection).trim());
    }

    function isModifierRelease(event) {
        const key = String(event && event.key || "").toLowerCase();
        return key === "control" || key === "meta" || key === "alt" || key === "shift";
    }

    function isLikelyResultImage(image) {
        if (!isCopySurface(image)) return false;
        const rect = typeof image.getBoundingClientRect === "function" ? image.getBoundingClientRect() : null;
        const width = Number(image.clientWidth || image.width || (rect && rect.width) || 0);
        const height = Number(image.clientHeight || image.height || (rect && rect.height) || 0);
        // Keep ordinary UI chrome out, but a real visible image can be small
        // (logos, diagrams and inline SVG assets often are). Downloadable PDF/AI
        // links are intentionally text-sized too.
        if (isDocumentSurface(image)) return width >= 12 && height >= 12;
        return width >= 18 && height >= 18;
    }

    function isGoogleResultImage(image) {
        if (!image || !image.closest) return false;
        if (image.closest("[data-docid], [jscontroller='aw2uhd']")) return true;
        const anchor = image.closest("a[href]");
        if (anchor && parseGoogleImageUrl(anchor.href, image.ownerDocument && image.ownerDocument.baseURI)) return true;
        if (imageUrlFromAttributes(image, image.ownerDocument && image.ownerDocument.baseURI)) return true;
        const rawSrc = image.currentSrc || image.src || "";
        return Boolean(rawSrc && isKnownGoogleThumbnail(rawSrc));
    }

    function createToast(documentLike) {
        let timer;
        return function notify(message, kind) {
            if (!documentLike || !documentLike.documentElement) return;
            let toast = documentLike.getElementById("koppy-copy-toast");
            if (!toast) {
                toast = documentLike.createElement("div");
                toast.id = "koppy-copy-toast";
                toast.setAttribute("aria-live", "polite");
                toast.setAttribute("aria-atomic", "true");
                Object.assign(toast.style, {
                    position: "fixed",
                    left: "50%",
                    bottom: "calc(28px + env(safe-area-inset-bottom, 0px))",
                    transform: "translateX(-50%)",
                    zIndex: "2147483647",
                    padding: "9px 14px",
                    borderRadius: "10px",
                    color: "#fff",
                    font: "600 13px/1.35 -apple-system, BlinkMacSystemFont, sans-serif",
                    boxShadow: "0 8px 30px rgba(0,0,0,.28)",
                    pointerEvents: "none",
                    boxSizing: "border-box",
                    maxWidth: "min(86vw, 440px)",
                    textAlign: "center",
                    overflowWrap: "anywhere",
                    wordBreak: "break-word",
                });
                documentLike.documentElement.appendChild(toast);
            }
            toast.textContent = String(message);
            toast.setAttribute("role", kind === "error" ? "alert" : "status");
            toast.style.background = kind === "error" ? "rgba(176, 38, 38, .94)" : kind === "progress" ? "rgba(36, 76, 130, .95)" : "rgba(22, 111, 62, .94)";
            toast.style.display = "block";
            clearTimeout(timer);
            if (kind !== "progress") timer = setTimeout(() => { toast.style.display = "none"; }, kind === "error" ? 3000 : 1800);
        };
    }

    function createCopyFeedback(documentLike, windowLike) {
        let timer;
        let indicator;
        const doc = documentLike;
        const win = windowLike || (doc && doc.defaultView);

        function visibleRect(element) {
            if (!element || typeof element.getBoundingClientRect !== "function") return null;
            const rect = element.getBoundingClientRect();
            if (!rect || rect.width < 1 || rect.height < 1) return null;
            return rect;
        }

        function preferredTarget(source) {
            if (!doc || !source) return source;
            // Only a preview which literally contains the source can claim the
            // feedback. A global “latest preview” can belong to an earlier hover
            // and caused the bar/outline to jump across unrelated page graphics.
            const ownPreview = source.closest && source.closest(".pv-pic-window-container.preview");
            if (ownPreview) {
                const ownBox = ownPreview.querySelector(".pv-pic-window-imgbox");
                if (visibleRect(ownBox)) return ownBox;
            }
            return source;
        }

        let activeSource = null;
        let activeKind = "progress";
        let listening = false;

        function ensure() {
            if (!doc || !doc.documentElement) return null;
            if (indicator) return indicator;
            const root = doc.createElement("div");
            root.id = "koppy-copy-feedback";
            root.setAttribute("aria-live", "polite");
            root.setAttribute("aria-atomic", "true");
            Object.assign(root.style, {
                position: "fixed", display: "none", pointerEvents: "none", zIndex: "2147483647",
                height: "3px", borderRadius: "999px", overflow: "visible",
                background: "rgba(8, 14, 23, .64)", boxShadow: "0 1px 8px rgba(0,0,0,.28)",
            });
            const fill = doc.createElement("div");
            fill.className = "koppy-copy-feedback-fill";
            Object.assign(fill.style, {
                width: "0%", height: "100%", borderRadius: "inherit", background: "#7c9cff",
                transition: "width 160ms ease, background-color 160ms ease",
            });
            const label = doc.createElement("span");
            label.className = "koppy-copy-feedback-label";
            Object.assign(label.style, {
                position: "absolute", left: "0", bottom: "8px", whiteSpace: "nowrap",
                padding: "4px 7px", borderRadius: "6px", color: "#f4f7fb",
                background: "rgba(11, 14, 19, .86)", font: "600 11px/1.2 -apple-system, BlinkMacSystemFont, sans-serif",
                letterSpacing: ".01em", boxShadow: "0 3px 12px rgba(0,0,0,.22)",
            });
            const stackChip = doc.createElement("span");
            stackChip.className = "koppy-copy-feedback-stack";
            stackChip.setAttribute("aria-hidden", "true");
            Object.assign(stackChip.style, {
                position: "absolute", right: "0", bottom: "8px", display: "none", whiteSpace: "nowrap",
                padding: "4px 7px", borderRadius: "6px", color: "#dbe5ff", background: "rgba(38, 53, 87, .94)",
                border: "1px solid rgba(124,156,255,.55)", font: "700 11px/1.2 -apple-system, BlinkMacSystemFont, sans-serif",
                letterSpacing: ".01em", boxShadow: "0 3px 12px rgba(0,0,0,.22)", opacity: "0", transform: "translateY(4px)",
                transition: "opacity 180ms ease, transform 180ms ease",
            });
            root.append(fill, label, stackChip);
            doc.documentElement.appendChild(root);
            const sourceOutline = doc.createElement("div");
            sourceOutline.className = "koppy-copy-source-outline";
            Object.assign(sourceOutline.style, {
                position: "fixed", display: "none", pointerEvents: "none", zIndex: "2147483646",
                boxSizing: "border-box", border: "1.5px solid #7c9cff", borderRadius: "5px",
                boxShadow: "0 0 0 2px rgba(124,156,255,.17)", transition: "border-color 160ms ease, box-shadow 160ms ease",
            });
            doc.documentElement.appendChild(sourceOutline);
            indicator = { root, fill, label, stackChip, sourceOutline, element: null, source: null };
            return indicator;
        }

        function place(element, kind) {
            const item = ensure();
            if (!item || !element) return null;
            const target = preferredTarget(element);
            const rect = visibleRect(target);
            if (!rect) return null;
            const viewportWidth = Number(win && win.innerWidth || 0);
            const left = Math.max(4, Math.min(rect.left, Math.max(4, viewportWidth - 12)));
            const width = Math.max(20, Math.min(rect.width, Math.max(20, viewportWidth - left - 4)));
            Object.assign(item.root.style, {
                left: Math.round(left) + "px",
                top: Math.round(Math.max(4, rect.bottom - 4)) + "px",
                width: Math.round(width) + "px",
            });
            item.element = target;
            item.source = element;

            const sourceRect = visibleRect(element);
            if (sourceRect && target !== element) {
                const color = kind === "error" ? "#ff7185" : kind === "success" ? "#62cf91" : "#7c9cff";
                Object.assign(item.sourceOutline.style, {
                    display: "block",
                    left: Math.round(sourceRect.left - 2) + "px",
                    top: Math.round(sourceRect.top - 2) + "px",
                    width: Math.round(sourceRect.width + 4) + "px",
                    height: Math.round(sourceRect.height + 4) + "px",
                    borderColor: color,
                    boxShadow: "0 0 0 2px " + (kind === "error" ? "rgba(255,113,133,.16)" : kind === "success" ? "rgba(98,207,145,.16)" : "rgba(124,156,255,.17)"),
                });
            } else {
                item.sourceOutline.style.display = "none";
            }
            return item;
        }

        function hide() {
            clearTimeout(timer);
            if (!indicator) return;
            indicator.root.style.display = "none";
            indicator.stackChip.style.display = "none";
            indicator.sourceOutline.style.display = "none";
            activeSource = null;
        }

        // K31: keep the indicator glued to its source on scroll/resize, hide if the source left the view.
        function reposition() {
            if (!indicator || !activeSource || indicator.root.style.display === "none") return;
            const rect = visibleRect(preferredTarget(activeSource));
            const vh = Number(win && win.innerHeight || 0);
            if (!rect || rect.bottom < 0 || (vh && rect.top > vh) || !place(activeSource, activeKind)) hide();
        }

        function show(element, label, percent, kind) {
            const item = place(element, kind);
            if (!item) return;
            clearTimeout(timer);
            activeSource = element;
            activeKind = kind;
            if (!listening && win && typeof win.addEventListener === "function") {
                listening = true;
                win.addEventListener("scroll", reposition, true);
                win.addEventListener("resize", reposition, true);
            }
            // A stuck "preparing" state must never linger: auto-close after 8 s.
            if (kind === "progress") timer = setTimeout(hide, 8000);
            item.label.textContent = label;
            item.stackChip.style.display = "none";
            item.stackChip.style.opacity = "0";
            item.stackChip.style.transform = "translateY(4px)";
            item.root.style.display = "block";
            item.fill.style.background = kind === "error" ? "#ff7185" : kind === "success" ? "#62cf91" : "#7c9cff";
            item.fill.style.width = Math.max(0, Math.min(100, Number(percent) || 0)) + "%";
        }

        return {
            start(element) { show(element, "Kopyalanıyor", 12, "progress"); },
            progress(element, fraction) { show(element, "Kopyalanıyor", 12 + Math.max(0, Math.min(1, Number(fraction) || 0)) * 76, "progress"); },
            decoding(element) { show(element, "Panoya hazırlanıyor", 92, "progress"); },
            complete(element, width, height, isThumbnailFallback, stackResult) {
                const stackCount = stackResult && stackResult.added && stackResult.state && Number(stackResult.state.count);
                const copiedLabel = (isThumbnailFallback ? "Önizleme kopyalandı · " : "Kopyalandı · ") + width + "×" + height;
                show(element, copiedLabel, 100, "success");
                if (stackCount && indicator) {
                    indicator.stackChip.textContent = "+1 Stack · " + stackCount + " görsel";
                    indicator.stackChip.style.display = "block";
                    const reducedMotion = win && typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
                    if (reducedMotion) {
                        indicator.stackChip.style.opacity = "1";
                        indicator.stackChip.style.transform = "none";
                    } else {
                        const reveal = () => {
                            if (!indicator) return;
                            indicator.stackChip.style.opacity = "1";
                            indicator.stackChip.style.transform = "translateY(0)";
                        };
                        if (win && typeof win.requestAnimationFrame === "function") win.requestAnimationFrame(reveal);
                        else setTimeout(reveal, 0);
                    }
                }
                timer = setTimeout(() => {
                    if (!indicator) return;
                    indicator.root.style.display = "none";
                    indicator.stackChip.style.display = "none";
                    indicator.sourceOutline.style.display = "none";
                }, 1500);
            },
            fail(element, message) {
                show(element, message || "Kopyalanamadı", 100, "error");
                timer = setTimeout(() => {
                    if (!indicator) return;
                    indicator.root.style.display = "none";
                    indicator.stackChip.style.display = "none";
                    indicator.sourceOutline.style.display = "none";
                }, 2400);
            },
        };
    }

    // Minimal persistence for the stack: one IndexedDB object store holding
    // {seq, blob, ...metadata}. Blobs are structured-cloneable, so the real PNG
    // bytes survive reloads and tab closes within the same origin.
    function createIndexedDbStack(indexedDBLike, name) {
        if (!indexedDBLike || typeof indexedDBLike.open !== "function") return null;
        const STORE = "items";
        let dbPromise = null;
        function open() {
            if (dbPromise) return dbPromise;
            dbPromise = new Promise((resolve, reject) => {
                const request = indexedDBLike.open(name || "koppy-stack", 1);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "seq" });
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error || new Error("IndexedDB açılamadı"));
            });
            dbPromise.catch(() => { dbPromise = null; });
            return dbPromise;
        }
        return {
            async load() {
                const db = await open();
                return new Promise((resolve, reject) => {
                    const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
                    request.onsuccess = () => resolve((request.result || []).sort((x, y) => x.seq - y.seq));
                    request.onerror = () => reject(request.error);
                });
            },
            async replace(items) {
                const db = await open();
                return new Promise((resolve, reject) => {
                    const tx = db.transaction(STORE, "readwrite");
                    const store = tx.objectStore(STORE);
                    store.clear();
                    items.forEach((item, seq) => store.put(Object.assign({}, item, { seq })));
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                    tx.onabort = () => reject(tx.error || new Error("IndexedDB yazımı iptal edildi"));
                });
            },
        };
    }

    // The only on-page surface: a small fixed "▣ N" badge, visible for N >= 2.
    // Click writes everything to the clipboard; right click clears the list.
    function createStackBadge(documentLike, options) {
        const doc = documentLike;
        const onAccept = options && options.onAccept;
        const onClear = options && options.onClear;
        let root;
        let label;
        let count = 0;
        let ackTimer;

        function ensure() {
            if (root || !doc || !doc.documentElement) return root;
            root = doc.createElement("button");
            root.type = "button";
            root.id = "koppy-stack-cursor";
            Object.assign(root.style, {
                position: "fixed", display: "none", right: "16px", bottom: "16px", zIndex: "2147483647",
                minWidth: "44px", minHeight: "32px", padding: "0 10px", borderRadius: "999px", border: "1px solid rgba(124,156,255,.72)",
                color: "#eff3ff", background: "rgba(38,53,87,.94)", boxShadow: "0 5px 16px rgba(0,0,0,.25)",
                font: "700 11px/1 -apple-system, BlinkMacSystemFont, sans-serif", whiteSpace: "nowrap", cursor: "pointer",
            });
            label = doc.createElement("span");
            root.appendChild(label);
            root.title = "Tıkla: hepsini panoya yaz · sağ tık: temizle";
            root.addEventListener("click", event => {
                event.preventDefault();
                if (typeof onAccept === "function") onAccept(count);
            });
            root.addEventListener("contextmenu", event => {
                event.preventDefault();
                if (typeof onClear === "function") onClear();
            });
            doc.documentElement.appendChild(root);
            return root;
        }

        function render() {
            if (!root) return;
            label.textContent = "▣ " + count;
            root.setAttribute("aria-label", count + " görseli panoya yaz");
            root.style.background = "rgba(38,53,87,.94)";
        }

        return {
            // Visible only for N >= 2; with one image it must not exist on screen.
            sync(next) {
                count = Math.max(0, Number(next) || 0);
                if (count < 2) {
                    if (root) root.style.display = "none";
                    return;
                }
                const item = ensure();
                if (!item) return;
                if (!ackTimer) render();
                item.style.display = "block";
            },
            acknowledge() {
                if (!root) return;
                clearTimeout(ackTimer);
                label.textContent = "✓ " + count;
                root.style.background = "rgba(31,112,73,.98)";
                ackTimer = setTimeout(() => { ackTimer = null; render(); }, 850);
            },
        };
    }

    async function prepareClipboardImage(candidate, options) {
        const settings = options || {};
        if (!candidate || !candidate.url) throw new Error("Orijinal görsel adresi bulunamadı");
        if (typeof settings.requestImage !== "function" || typeof settings.normalizeImage !== "function") {
            throw new Error("Görsel hazırlama bağımlılıkları eksik");
        }
        const request = settings.requestImage(candidate.url);
        if (typeof settings.onRequest === "function") settings.onRequest(request);
        const downloaded = await request.promise;
        const prepared = await settings.normalizeImage(downloaded.blob);
        return prepared.blob;
    }

    // K21: best-effort mirror of every successful copy into the bridge's
    // shared stack (POST /v1/stack/add). Never throws to the caller; any failure
    // rejects with a short errorKind so the controller can log one quiet line.
    const STACK_BRIDGE_URL = "http://127.0.0.1:47651";
    const STACK_TOKEN_KEY = "koppy.bridgeToken";
    function createStackPush(settings) {
        const cfg = settings || {};
        const bridgeUrl = cfg.bridgeUrl || STACK_BRIDGE_URL;
        function http() {
            if (cfg.httpRequest !== undefined) return cfg.httpRequest;
            return typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : null;
        }
        async function token() {
            try {
                if (typeof cfg.getToken === "function") return String(await cfg.getToken() || "").trim();
                if (typeof GM_getValue === "function") return String(await GM_getValue(STACK_TOKEN_KEY, "") || "").trim();
            } catch (_) { /* no token */ }
            return "";
        }
        return async function push(blob, name) {
            const request = http();
            if (typeof request !== "function") return { skipped: "no-http" };
            const secret = await token();
            if (!secret) return { skipped: "no-token" };
            const mime = blob && blob.type === "image/jpeg" ? "image/jpeg" : "image/png";
            const safeName = String(name || "koppy.png").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64);
            return new Promise((resolve, reject) => {
                let done = false;
                // FIX-K32: no answer within ~1.5 s usually means Tampermonkey is waiting for the
                // cross-origin permission; tell the controller once (request stays pending).
                let flowing = false;
                const waitTimer = typeof setTimeout === "function" && typeof cfg.onPermissionWait === "function"
                    ? setTimeout(() => { if (!done && !flowing) { try { cfg.onPermissionWait(); } catch (_) { /* quiet */ } } }, cfg.permissionWaitMs || 1500) : null;
                const settle = () => { if (waitTimer) clearTimeout(waitTimer); };
                const fail = kind => { if (!done) { done = true; settle(); reject(Object.assign(new Error(kind), { errorKind: kind })); } };
                try {
                    request({
                        method: "POST", url: bridgeUrl + (cfg.path || "/v1/stack/add"), data: blob, anonymous: true, timeout: cfg.timeout || 15000, onprogress() { flowing = true; },
                        headers: { "Content-Type": mime, "X-Koppy-Token": secret, "X-Koppy-Name": safeName },
                        onload(response) {
                            if (done) return;
                            const status = Number(response && response.status);
                            if (status === 401) return fail("unauthorized");
                            if (status !== 200) return fail("http-" + status);
                            let body = null;
                            try { body = JSON.parse(response.responseText); } catch (_) { return fail("bad-response"); }
                            done = true; settle();
                            resolve({ pushed: true, count: body && body.count, evicted: body && body.evicted || null, duplicate: Boolean(body && body.duplicate) });
                        },
                        onerror() { fail("unreachable"); },
                        ontimeout() { fail("timeout"); },
                        onabort() { fail("aborted"); },
                    });
                } catch (_) { fail("unreachable"); }
            });
        };
    }

    // K39: same transport, other endpoint. POST /v1/clipboard/file makes the bridge write the
    // PNG to ~/Library/Caches/Koppy/clip and set public.png + public.tiff + public.file-url on
    // the pasteboard in one write, so file-based consumers (BTT clipboard drag, Finder) work.
    function createClipboardFilePush(settings) {
        return createStackPush(Object.assign({}, settings, { path: "/v1/clipboard/file" }));
    }

    function createController(dependencies) {
        const deps = dependencies || {};
        const diagnostics = deps.diagnostics || (typeof globalThis !== "undefined" && globalThis.KoppyDiagnostics);
        function diagnostic(event, fields) {
            if (diagnostics && typeof diagnostics.record === "function") diagnostics.record(event, fields);
        }
        function errorKind(cause) {
            const message = String(cause && cause.message || "").toLowerCase();
            if (/iptal|abort|cancel/.test(message)) return "cancelled";
            if (/zaman|timeout/.test(message)) return "timeout";
            if (/http|403|404|yanıt/.test(message)) return "response";
            if (/görsel|png|decode|format|mime|belge/.test(message)) return "decode";
            return "unknown";
        }
        const documentLike = deps.document;
        const windowLike = deps.window || (documentLike && documentLike.defaultView);
        const locationLike = deps.location || (windowLike && windowLike.location);
        const navigatorLike = deps.navigator || (windowLike && windowLike.navigator);
        const ClipboardItemCtor = deps.ClipboardItem || (windowLike && windowLike.ClipboardItem);
        const notify = deps.notify || createToast(documentLike);
        const feedback = deps.feedback || createCopyFeedback(documentLike, windowLike);
        const normalizeImage = deps.normalizeImage || (blob => normalizeClipboardAssetToPng(blob, {
            createImageBitmap: windowLike && windowLike.createImageBitmap && windowLike.createImageBitmap.bind(windowLike),
            OffscreenCanvas: windowLike && windowLike.OffscreenCanvas,
            document: documentLike,
            Worker: windowLike && windowLike.Worker,
            URL: windowLike && windowLike.URL,
            Image: windowLike && windowLike.Image,
            Blob: windowLike && windowLike.Blob,
            pdfjsLib: deps.pdfjsLib,
            pdfModuleSource: deps.pdfModuleSource,
            pdfModuleBase64: deps.pdfModuleBase64,
            pdfWorkerSource: deps.pdfWorkerSource,
            pdfWorkerBase64: deps.pdfWorkerBase64,
            maxBytes: deps.maxBytes || MAX_IMAGE_BYTES,
            maxPixels: deps.maxPixels || MAX_IMAGE_PIXELS,
            maxDimension: deps.maxDimension || MAX_IMAGE_DIMENSION,
        }));
        const requestImage = deps.requestImage || ((url, onProgress) => requestImageFetchFirst(url, deps.gmRequest, {
            maxBytes: deps.maxBytes || MAX_IMAGE_BYTES,
            timeout: deps.timeout || REQUEST_TIMEOUT_MS,
            onProgress,
            fetchImpl: deps.fetch || (windowLike && windowLike.fetch ? windowLike.fetch.bind(windowLike) : null),
            Image: windowLike && windowLike.Image,
            document: documentLike,
            permissionWaitMs: deps.permissionWaitMs || 1500,
            onPermissionWait: () => warnBridge("permission"),
            onDownloading: () => notify("Koppy: Görsel iniyor…", "progress"),
        }));
        let current = null;
        let activeCopy = null;
        let activePreview = null;
        let documentPreview = null;
        let lastPointer = null;
        let started = false;
        const stack = {
            items: [],
            bytes: 0,
            accepted: false,
            delivering: false,
            listeners: new Set(),
        };
        const stackStore = deps.stackStore !== undefined
            ? deps.stackStore
            : createIndexedDbStack(windowLike && windowLike.indexedDB, "koppy-stack");
        const stackBadge = createStackBadge(documentLike, { onAccept: () => acceptStack(), onClear: () => clearStack() });
        let persistQueue = Promise.resolve();
        const stackPush = deps.stackPush !== undefined ? deps.stackPush : createStackPush({
            httpRequest: deps.httpRequest, getToken: deps.getToken, bridgeUrl: deps.bridgeUrl,
            permissionWaitMs: deps.permissionWaitMs, onPermissionWait: () => warnBridge("permission"),
        });
        const filePush = deps.filePush !== undefined ? deps.filePush : createClipboardFilePush({
            httpRequest: deps.httpRequest, getToken: deps.getToken, bridgeUrl: deps.bridgeUrl,
            permissionWaitMs: deps.permissionWaitMs, onPermissionWait: () => warnBridge("permission"),
        });
        let pushSeq = 0;
        let itemSeq = 0;
        const stackOnCopy = () => typeof deps.isStackOnCopy === "function" ? deps.isStackOnCopy() !== false : true; // K36 switch
        let lastCopyAt = 0; // K35: ms timestamp of the last successful Cmd+C (panel "Son kopya")
        // FIX-K32: one quiet notice per failure class per page session; a successful push resets.
        const BRIDGE_WARNINGS = {
            "no-token": "Koppy: HUD'a bağlanmadı — Kontrol Merkezi › Köprü › Bağlantıyı test et",
            unauthorized: "Koppy: HUD'a bağlanmadı — Kontrol Merkezi › Köprü › Bağlantıyı test et",
            unreachable: "Koppy: HUD kapalı — kopyalar bu sayfada saklanıyor",
            permission: "Koppy: Tampermonkey izni gerekiyor — açılan sekmede 'Tüm alan adlarına her zaman izin ver' (bir kez yeterli)",
        };
        const bridgeWarned = new Set();
        function warnBridge(kind) {
            const key = kind === "timeout" ? "unreachable" : kind;
            if (!BRIDGE_WARNINGS[key] || bridgeWarned.has(key)) return;
            bridgeWarned.add(key);
            // Delay past the 1.8 s success toast so "Kopyalandı" is never clobbered.
            const show = () => { try { notify(BRIDGE_WARNINGS[key], key === "permission" ? "progress" : "error"); } catch (_) { /* never block the copy */ } };
            if (key === "permission" || typeof setTimeout !== "function") show(); else setTimeout(show, 2000);
        }
        let undoSnapshot = null;
        let ready = Promise.resolve(false);

        function stackState() {
            return {
                // Kept for older integrations. Recent Copies has no armed mode,
                // cooldown or automatic clipboard action.
                enabled: false,
                parked: false,
                count: stack.items.length,
                bytes: stack.bytes,
                ready: stack.items.length >= 2,
                accepted: stack.accepted,
                delivering: stack.delivering,
                maxItems: MAX_STACK_ITEMS,
                maxBytes: MAX_STACK_BYTES,
            };
        }

        function persistStack() {
            if (!stackStore) return persistQueue;
            const snapshot = stack.items.map(item => Object.assign({}, item));
            persistQueue = persistQueue.then(() => stackStore.replace(snapshot)).catch(cause => {
                diagnostic("stack_persist_failed", { errorKind: errorKind(cause) });
            });
            return persistQueue;
        }

        function restoreStack() {
            if (!stackStore) return ready;
            ready = stackStore.load().then(saved => {
                // Anything collected while loading stays newest.
                const live = stack.items;
                const merged = [];
                saved.concat(live).forEach(item => {
                    if (!item || !item.blob || merged.some(known => known.fingerprint === item.fingerprint)) return;
                    merged.push({ key: item.key || "r" + merged.length + "-" + item.bytes, name: item.name, blob: item.blob, bytes: item.bytes, width: item.width, height: item.height, source: item.source, fingerprint: item.fingerprint, isThumbnailFallback: Boolean(item.isThumbnailFallback) });
                });
                while (merged.length > MAX_STACK_ITEMS) merged.shift();
                stack.items = merged;
                stack.bytes = merged.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0);
                diagnostic("stack_restored", { imageCount: merged.length, totalBytes: stack.bytes });
                emitStackChange();
                return true;
            }).catch(cause => {
                diagnostic("stack_restore_failed", { errorKind: errorKind(cause) });
                return false;
            });
            return ready;
        }

        function snapshotForUndo() {
            undoSnapshot = { items: stack.items.slice(), bytes: stack.bytes };
        }

        function undoStack() {
            if (!undoSnapshot) return { undone: false, state: stackState() };
            stack.items = undoSnapshot.items;
            stack.bytes = undoSnapshot.bytes;
            undoSnapshot = null;
            stack.accepted = false;
            stack.delivering = false;
            diagnostic("stack_undone", { imageCount: stack.items.length, totalBytes: stack.bytes });
            persistStack();
            return { undone: true, state: emitStackChange() };
        }

        function emitStackChange() {
            const state = stackState();
            stackBadge.sync(state.count);
            stack.listeners.forEach(listener => {
                try { listener(state); } catch (_) {}
            });
            return state;
        }

        function clearStack() {
            // Blob references are the only retained resources. Dropping the array
            // releases them for garbage collection and deliberately leaves macOS'
            // existing clipboard untouched.
            if (stack.items.length) snapshotForUndo();
            stack.items = [];
            stack.bytes = 0;
            stack.accepted = false;
            stack.delivering = false;
            diagnostic("stack_cleared", { imageCount: 0, totalBytes: 0 });
            persistStack();
            return emitStackChange();
        }

        // K36: the strip's × removes one item from this page's bundle (the bridge copy is removed by the deck).
        function removeStackItem(match) {
            const m = match || {};
            const index = stack.items.findIndex(item => (m.key && item.key === m.key) || (m.name && item.name === m.name));
            if (index === -1) return stackState();
            snapshotForUndo();
            const [gone] = stack.items.splice(index, 1);
            stack.bytes = Math.max(0, stack.bytes - (Number(gone && gone.bytes) || 0));
            stack.accepted = false;
            stack.delivering = false;
            diagnostic("stack_item_removed", { imageCount: stack.items.length, totalBytes: stack.bytes });
            persistStack();
            return emitStackChange();
        }

        function getStackItems() {
            return stack.items.map(item => ({ key: item.key, name: item.name, bytes: item.bytes, blob: item.blob }));
        }

        function addToStack(prepared) {
            const blob = prepared && prepared.blob;
            const bytes = Math.max(0, Number(blob && blob.size) || 0);
            if (!blob || bytes > MAX_STACK_BYTES) {
                return { added: false, reason: "byte-limit", state: stackState() };
            }
            // Normal Cmd+C still refreshes the macOS clipboard every time. Recent
            // Copies is a later, opt-in batch decision, so retrying the same source
            // must not silently inflate it with duplicate cards.
            const fingerprint = String(prepared && prepared.candidateUrl || "") + "|" + Number(prepared && prepared.width || 0) + "x" + Number(prepared && prepared.height || 0);
            if (fingerprint && stack.items.some(item => item.fingerprint === fingerprint)) {
                return { added: false, reason: "duplicate", state: stackState() };
            }
            let evicted = 0;
            let evictedBy = null;
            const before = { items: stack.items.slice(), bytes: stack.bytes };
            while (stack.items.length && (stack.items.length >= MAX_STACK_ITEMS || stack.bytes + bytes > MAX_STACK_BYTES)) {
                evictedBy = stack.items.length >= MAX_STACK_ITEMS ? "count" : "bytes";
                const oldest = stack.items.shift();
                stack.bytes -= Number(oldest && oldest.bytes) || 0;
                evicted += 1;
            }
            // Eviction is never silent: one line says so, and ⌘Z restores.
            undoSnapshot = evicted ? before : null;
            itemSeq += 1;
            stack.items.push({
                key: "i" + Date.now().toString(36) + "-" + itemSeq,
                name: "koppy-" + Date.now().toString(36) + "-" + itemSeq + ".png",
                blob,
                bytes,
                width: prepared.width,
                height: prepared.height,
                source: prepared.source,
                fingerprint,
                isThumbnailFallback: Boolean(prepared.isThumbnailFallback),
            });
            stack.bytes += bytes;
            stack.accepted = false;
            stack.delivering = false;
            diagnostic("stack_added", { imageCount: stack.items.length, totalBytes: stack.bytes, width: prepared.width, height: prepared.height, candidateSource: prepared.source || "unknown" });
            persistStack();
            return { added: true, evicted, evictedBy, previous: before, state: emitStackChange() };
        }

        function blobOf(prepared) { return prepared && prepared.blob; }

        // Fire-and-forget: the copy flow never awaits the bridge.
        function mirrorToBridge(blob, stacked, name) {
            if (typeof stackPush !== "function" || !blob) return;
            pushSeq += 1;
            let outcome;
            try { outcome = Promise.resolve(stackPush(blob, name || "koppy-" + Date.now().toString(36) + "-" + pushSeq + ".png")); }
            catch (_) { outcome = Promise.reject({ errorKind: "unknown" }); }
            outcome.then(result => {
                if (result && result.skipped === "no-token") { warnBridge("no-token"); return; }
                if (!result || result.skipped) return;
                bridgeWarned.clear();
                diagnostic("stack_push_ok", { outcome: result.duplicate ? "duplicate" : "added", imageCount: result.count });
                if (result.evicted && !stacked.evicted) {
                    if (!undoSnapshot && stacked.previous) undoSnapshot = stacked.previous;
                    notify("en eski görsel çıkarıldı (sınır " + MAX_STACK_ITEMS + ") · ⌘Z geri al", "progress");
                }
            }, cause => {
                const kind = String(cause && cause.errorKind || "unknown");
                diagnostic("stack_push_failed", { errorKind: kind });
                warnBridge(kind);
            });
        }

        // K39: also hand the same PNG to the bridge as a real file on the pasteboard
        // (best-effort, fire-and-forget; same one-shot warning language as the stack mirror).
        function mirrorFileToBridge(blob) {
            if (typeof filePush !== "function" || !blob) return;
            let outcome;
            try { outcome = Promise.resolve(filePush(blob, "koppy-clip.png")); }
            catch (_) { outcome = Promise.reject({ errorKind: "unknown" }); }
            outcome.then(result => {
                if (result && result.skipped === "no-token") { warnBridge("no-token"); return; }
                if (!result || result.skipped) return;
                diagnostic("clipboard_file_ok", {});
            }, cause => {
                const kind = String(cause && cause.errorKind || "unknown");
                diagnostic("clipboard_file_failed", { errorKind: kind });
                warnBridge(kind);
            });
        }

        function acceptStack() {
            if (stack.items.length < 2) return stackState();
            diagnostic("stack_delivery_start", { imageCount: stack.items.length, totalBytes: stack.bytes });
            if (typeof deps.onRecentCopiesAccepted !== "function") {
                diagnostic("stack_delivery_failed", { imageCount: stack.items.length, errorKind: "bridge-missing", errorCode: "bridge-unavailable" });
                notify("Tarayıcı panoya tek görsel yazabilir; çoklu yapıştırma için Koppy Bridge gerekli", "error");
                return stackState();
            }
            let output;
            try {
                output = deps.onRecentCopiesAccepted(stack.items.slice(), stackState());
            } catch (cause) {
                diagnostic("stack_delivery_failed", { imageCount: stack.items.length, errorKind: errorKind(cause) });
                const message = cause && cause.message || "çoklu pano yazımı başlatılamadı";
                notify("Koppy: " + message, "error");
                return stackState();
            }
            if (!output || typeof output.then !== "function") {
                stack.accepted = true;
                stack.delivering = false;
                const state = emitStackChange();
                notify(state.count + " görsel panoda · tek ⌘V ile yapıştır", "success");
                stackBadge.acknowledge();
                diagnostic("stack_delivery_complete", { imageCount: state.count, totalBytes: stack.bytes });
                return state;
            }
            stack.accepted = false;
            stack.delivering = true;
            const pending = emitStackChange();
            notify(pending.count + " görsel gerçek panoya aktarılıyor…", "progress");
            return output.then(result => {
                stack.delivering = false;
                stack.accepted = true;
                const state = emitStackChange();
                const count = Number(result && result.count) || state.count;
                notify(count + " görsel panoda · tek ⌘V ile yapıştır", "success");
                stackBadge.acknowledge();
                diagnostic("stack_delivery_complete", { imageCount: count, totalBytes: stack.bytes });
                return state;
            }).catch(cause => {
                stack.delivering = false;
                stack.accepted = false;
                const state = emitStackChange();
                const message = cause && cause.message || "çoklu pano yazılamadı";
                notify("Koppy: " + message, "error");
                diagnostic("stack_delivery_failed", { imageCount: stack.items.length, totalBytes: stack.bytes, errorKind: errorKind(cause) });
                return Object.assign({ failed: true, error: message }, state);
            });
        }

        function cancelState(state) {
            if (!state) return;
            state.cancelled = true;
            if (state.activeRequest && typeof state.activeRequest.abort === "function") state.activeRequest.abort();
            state.activeRequest = null;
        }

        // K29: Gecko only honours navigator.clipboard.write() while the keydown's transient
        // user activation is alive and does NOT wait for a slow Promise<Blob> (a ~5 s
        // GM_xmlhttpRequest download made the write fail with "Clipboard write is not
        // allowed." on real Zen/Firefox). So on Gecko the image is warmed on hover and the
        // finished PNG is handed to ClipboardItem as a ready Blob inside the keydown.
        const isGecko = deps.gecko !== undefined ? Boolean(deps.gecko) : Boolean(navigatorLike && /\bGecko\/\d/.test(String(navigatorLike.userAgent || "")) && /Firefox\//.test(String(navigatorLike.userAgent || "")));
        let readyCache = null; // { signature, prepared }

        const SILENT_FEEDBACK = { start() {}, progress() {}, decoding() {}, complete() {}, fail() {} };

        function warmCurrent(target) {
            if (!isGecko || !target || !target.candidates.length || target.warm) return;
            if (readyCache && readyCache.signature === target.signature) return;
            const state = { element: target.element, candidates: target.candidates.slice(), candidate: target.candidate, activeRequest: null, cancelled: false };
            const promise = prepareFromCandidates(state, SILENT_FEEDBACK).then(prepared => {
                if (!state.cancelled || target.warm && target.warm.pinned) readyCache = { signature: target.signature, prepared };
                return prepared;
            });
            promise.catch(() => {});
            target.warm = { state, promise, pinned: false };
        }

        function cancelCurrent() {
            cancelState(current);
            if (current && current.warm && !current.warm.pinned) cancelState(current.warm.state);
            current = null;
        }

        function cancelAll() {
            cancelCurrent();
            cancelState(activeCopy);
            activeCopy = null;
            closeDocumentPreview();
        }

        function isDocumentPreviewGesture(event) {
            if (typeof deps.isPreviewGesture === "function") {
                try { return Boolean(deps.isPreviewGesture(event)); } catch (_) { return false; }
            }
            const platform = windowLike && windowLike.navigator && (windowLike.navigator.userAgentData && windowLike.navigator.userAgentData.platform || windowLike.navigator.platform || "");
            return /mac/i.test(String(platform)) ? Boolean(event && event.metaKey) : Boolean(event && event.ctrlKey);
        }

        function ensureDocumentPreview() {
            if (!documentLike || !documentLike.documentElement) return null;
            if (documentPreview) return documentPreview;
            const root = documentLike.createElement("div");
            root.id = "koppy-document-preview";
            root.setAttribute("aria-live", "polite");
            Object.assign(root.style, {
                position: "fixed", display: "none", pointerEvents: "none", zIndex: "2147483645",
                boxSizing: "border-box", padding: "8px", borderRadius: "10px", overflow: "hidden",
                background: "rgba(11, 14, 19, .94)", border: "1px solid rgba(124,156,255,.58)",
                boxShadow: "0 12px 34px rgba(0,0,0,.38)", color: "#f4f7fb",
                font: "600 11px/1.25 -apple-system, BlinkMacSystemFont, sans-serif",
            });
            const image = documentLike.createElement("img");
            image.alt = "";
            Object.assign(image.style, { display: "none", maxWidth: "440px", maxHeight: "330px", objectFit: "contain", background: "#fff", borderRadius: "5px" });
            const label = documentLike.createElement("div");
            Object.assign(label.style, { marginTop: "7px", whiteSpace: "nowrap" });
            root.append(image, label);
            documentLike.documentElement.appendChild(root);
            documentPreview = { root, image, label, objectUrl: null };
            return documentPreview;
        }

        function placeDocumentPreview(item) {
            if (!item || !item.root || !lastPointer) return;
            const viewportWidth = Number(windowLike && windowLike.innerWidth || 0);
            const viewportHeight = Number(windowLike && windowLike.innerHeight || 0);
            const width = Math.max(180, Math.min(456, Number(item.root.offsetWidth || 260)));
            const height = Math.max(38, Math.min(Math.max(38, viewportHeight - 12), Number(item.root.offsetHeight || 44)));
            const preferRight = lastPointer.x + 18 + width <= viewportWidth - 8;
            const left = preferRight ? lastPointer.x + 18 : Math.max(8, lastPointer.x - width - 18);
            const top = Math.max(8, Math.min(lastPointer.y + 16, Math.max(8, viewportHeight - height - 8)));
            item.root.style.left = Math.round(left) + "px";
            item.root.style.top = Math.round(top) + "px";
        }

        function closeDocumentPreview() {
            if (activePreview) cancelState(activePreview);
            activePreview = null;
            if (typeof deps.hideDocumentPreview === "function") {
                try { deps.hideDocumentPreview(); } catch (_) {}
            }
            if (!documentPreview) return;
            if (documentPreview.objectUrl && windowLike && windowLike.URL && typeof windowLike.URL.revokeObjectURL === "function") {
                windowLike.URL.revokeObjectURL(documentPreview.objectUrl);
            }
            documentPreview.objectUrl = null;
            documentPreview.image.removeAttribute("src");
            documentPreview.image.style.display = "none";
            documentPreview.root.style.display = "none";
        }

        async function previewHoveredDocument() {
            if (!current || !current.candidates.length || !isDocumentSurface(current.element) || activePreview) return;
            const state = {
                element: current.element,
                candidates: current.candidates.slice(),
                activeRequest: null,
                cancelled: false,
            };
            activePreview = state;
            const nativePreview = typeof deps.showDocumentPreview === "function";
            const preview = nativePreview ? null : ensureDocumentPreview();
            if (preview) {
                preview.image.style.display = "none";
                preview.label.textContent = "Belge önizlemesi hazırlanıyor…";
                preview.root.style.display = "block";
                placeDocumentPreview(preview);
            }
            let lastError = null;
            try {
                for (const candidate of state.candidates) {
                    if (state.cancelled) return;
                    try {
                        const request = requestImage(candidate.url);
                        state.activeRequest = request;
                        const downloaded = await request.promise;
                        state.activeRequest = null;
                        if (state.cancelled) return;
                        const prepared = await normalizeImage(downloaded.blob);
                        if (state.cancelled) return;
                        if (nativePreview) {
                            try {
                                if (deps.showDocumentPreview({ blob: prepared.blob, element: state.element, pointer: lastPointer })) return;
                            } catch (_) {}
                        }
                        if (!preview) throw new Error("Tarayıcı belge önizlemesini desteklemiyor");
                        const objectUrl = windowLike && windowLike.URL && typeof windowLike.URL.createObjectURL === "function"
                            ? windowLike.URL.createObjectURL(prepared.blob) : null;
                        if (!objectUrl) throw new Error("Tarayıcı belge önizlemesini desteklemiyor");
                        if (preview.objectUrl) windowLike.URL.revokeObjectURL(preview.objectUrl);
                        preview.objectUrl = objectUrl;
                        preview.image.src = objectUrl;
                        preview.image.style.display = "block";
                        preview.label.textContent = "Belge önizlemesi · ⌘C ile kopyala";
                        placeDocumentPreview(preview);
                        return;
                    } catch (error) {
                        state.activeRequest = null;
                        if (state.cancelled) return;
                        lastError = error;
                    }
                }
                if (!state.cancelled) {
                    preview.label.textContent = "Belge önizlenemedi";
                    placeDocumentPreview(preview);
                    if (lastError) notify("Koppy: " + (lastError.message || "Belge önizlenemedi"), "error");
                }
            } finally {
                if (activePreview === state) activePreview = null;
            }
        }

        // K38: near-ancestor search runs once per element, deferred to idle after hover (never inside the keydown).
        const nearReady = typeof WeakSet === "function" ? new WeakSet() : { has() { return false; }, add() {} };
        const knownSizesOf = typeof WeakMap === "function" ? new WeakMap() : { get() { return undefined; }, set() {} };
        // Measure (once) the real size of the few top candidates that the declared order cannot rank:
        // an <img src> that is NOT part of its own srcset (CDNs often serve a bigger width for it).
        function probeTopSizes(image) {
            const base = (documentLike && documentLike.baseURI) || (locationLike && locationLike.href);
            const ImageCtor = windowLike && windowLike.Image;
            if (!ImageCtor || String(image.nodeName).toUpperCase() !== "IMG" || !image.getAttribute) return Promise.resolve(null);
            const set = parseSrcset(image.getAttribute("srcset"), base);
            const src = normalizeCandidateUrl(image.getAttribute("src"), base);
            if (!set.length || !src || /^(?:data|blob):/i.test(src) || set.some(c => c.url === src)) return Promise.resolve(null);
            const urls = [set[0].url, src];
            const sizes = new Map();
            return Promise.all(urls.map(url => new Promise(resolve => {
                try {
                    const probe = new ImageCtor();
                    const timer = (windowLike.setTimeout || setTimeout).call(windowLike, () => resolve(), 6000);
                    probe.onload = () => { sizes.set(url, Number(probe.naturalWidth || 0)); resolve(); };
                    probe.onerror = () => resolve();
                    probe.src = url;
                } catch (_) { resolve(); }
            }))).then(() => sizes);
        }
        function scheduleNearSearch(image) {
            if (!image || nearReady.has(image)) return;
            const run = () => {
                if (nearReady.has(image)) return;
                nearReady.add(image);
                if (current && current.element === image) setHoveredImage(image, true);
                probeTopSizes(image).then(sizes => {
                    if (!sizes || !sizes.size) return;
                    knownSizesOf.set(image, sizes);
                    if (current && current.element === image) setHoveredImage(image, true);
                }).catch(() => {});
            };
            if (windowLike && typeof windowLike.requestIdleCallback === "function") windowLike.requestIdleCallback(run, { timeout: 250 });
            else (windowLike && windowLike.setTimeout ? windowLike.setTimeout.bind(windowLike) : setTimeout)(run, 60);
        }

        function resolveCandidates(image) {
            if (!isGoogleImagesLocation(locationLike)) {
                return resolveQuickHoverImageCandidates(image, {
                    nearAncestors: nearReady.has(image),
                    knownSizes: knownSizesOf.get(image),
                    resolvePic: deps.resolvePic,
                    baseUrl: locationLike && locationLike.href,
                });
            }
            if (String(image && image.nodeName).toUpperCase() !== "IMG") {
                // K12: CSS-background / non-IMG surface on Google (outside result cards).
                const rect = typeof image.getBoundingClientRect === "function" ? image.getBoundingClientRect() : null;
                const w = Number(image.clientWidth || (rect && rect.width) || 0), h = Number(image.clientHeight || (rect && rect.height) || 0);
                if (w < MIN_NON_RESULT_IMAGE_PX || h < MIN_NON_RESULT_IMAGE_PX) return [];
                return resolveQuickHoverImageCandidates(image, { resolvePic: deps.resolvePic, baseUrl: locationLike && locationLike.href });
            }
            return resolveGoogleImageCandidates(image, {
                resolvePic: deps.resolvePic,
                baseUrl: locationLike && locationLike.href,
                document: documentLike,
            });
        }

        function setHoveredImage(image, force) {
            if (!isLikelyResultImage(image)) {
                cancelCurrent();
                return;
            }
            if (!force && current && current.element === image) return;
            const candidates = resolveCandidates(image);
            const signature = candidates.map(candidate => candidate.url).join("\n");
            if (current && current.element === image && current.signature === signature) return;
            cancelCurrent();
            current = {
                element: image,
                candidates,
                candidate: candidates[0] || null,
                signature,
                activeRequest: null,
                cancelled: false,
                copying: false,
                isGoogleResult: isGoogleImagesLocation(locationLike) && (isGoogleResultImage(image) || (String(image.nodeName).toUpperCase() !== "IMG" && candidates.length > 0) || isTinyNonResultItem(image)),
                notAnImage: isGoogleImagesLocation(locationLike) && isTinyNonResultItem(image) && !isGoogleResultImage(image),
            };
            if (!nearReady.has(image)) scheduleNearSearch(image);
            const warmTarget = current;
            if (String(image.nodeName).toUpperCase() === "VIDEO") warmVideoFrame(image); // K40: silent, no indicator
            if (isGecko && candidates.length && String(image.nodeName).toUpperCase() !== "VIDEO") {
                const timer = (windowLike && windowLike.setTimeout ? windowLike.setTimeout.bind(windowLike) : setTimeout);
                timer(() => { if (current === warmTarget) warmCurrent(warmTarget); }, 120);
            }
            diagnostic("candidate_resolved", { imageCount: candidates.length, candidateSource: candidates[0] && candidates[0].source || "none", candidateKind: current.isGoogleResult ? "google" : "page" });
        }

        function pointerInsideCurrent() {
            if (!current || !current.element || !lastPointer || typeof current.element.getBoundingClientRect !== "function") return Boolean(current);
            const rect = current.element.getBoundingClientRect();
            return lastPointer.x >= rect.left && lastPointer.x <= rect.right && lastPointer.y >= rect.top && lastPointer.y <= rect.bottom;
        }

        function surfaceFromNodes(nodes) {
            for (const node of nodes || []) {
                if (isCopySurface(node)) return node;
            }
            return null;
        }

        function nearestImageSurface(node) {
            let current = node;
            let remaining = 8;
            while (current && remaining-- > 0) {
                if (isCopySurface(current)) return current;
                current = current.parentElement || (current.getRootNode && current.getRootNode().host) || null;
            }
            return null;
        }

        function deepElementFromPoint(rootNode, x, y) {
            if (!rootNode || typeof rootNode.elementFromPoint !== "function") return null;
            let target = rootNode.elementFromPoint(x, y);
            while (target && target.shadowRoot && typeof target.shadowRoot.elementFromPoint === "function") {
                const nested = target.shadowRoot.elementFromPoint(x, y);
                if (!nested || nested === target) break;
                target = nested;
            }
            return target;
        }

        function imageAtPointer(event) {
            const path = typeof event.composedPath === "function" ? event.composedPath() : [];
            let image = surfaceFromNodes(path);
            if (!image) image = nearestImageSurface(event.target);
            if (!image && event.target && event.target.closest) {
                const result = event.target.closest("[data-docid], [jscontroller='aw2uhd']");
                const possible = result && result.querySelector && result.querySelector("img");
                if (possible && typeof possible.getBoundingClientRect === "function") {
                    const rect = possible.getBoundingClientRect();
                    if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) image = possible;
                }
            }
            if (!image && documentLike && typeof documentLike.elementsFromPoint === "function" && Number.isFinite(event.clientX)) {
                // K33: a transparent overlay (link/button/hover layer) sits above the image — look through it.
                let stack = [];
                try { stack = documentLike.elementsFromPoint(event.clientX, event.clientY) || []; } catch (_) {}
                for (const node of stack.slice(0, 8)) {
                    if (node.id === "koppy-copy-toast" || /^koppy-/.test(node.id || "")) continue;
                    if (isCopySurface(node)) { image = node; break; }
                    const shadowHit = node.shadowRoot && deepElementFromPoint(documentLike, event.clientX, event.clientY);
                    if (shadowHit && isCopySurface(shadowHit)) { image = shadowHit; break; }
                }
            }
            return image || null;
        }

        function imageAtLastPointer() {
            if (!lastPointer || !documentLike || typeof documentLike.elementFromPoint !== "function") return null;
            const target = deepElementFromPoint(documentLike, lastPointer.x, lastPointer.y);
            return imageAtPointer({
                target,
                clientX: lastPointer.x,
                clientY: lastPointer.y,
                composedPath() {
                    const path = [];
                    let current = target;
                    while (current) {
                        path.push(current);
                        current = current.parentElement || (current.getRootNode && current.getRootNode().host) || null;
                    }
                    return path;
                },
            });
        }

        function refreshRoute() { cancelAll(); }

        function onPointerMove(event) {
            lastPointer = { x: event.clientX, y: event.clientY };
            const image = imageAtPointer(event);
            if (image) {
                setHoveredImage(image, false);
                if (isDocumentPreviewGesture(event)) void previewHoveredDocument();
            }
            else if (!pointerInsideCurrent()) cancelCurrent();
        }

        async function prepareFromCandidates(state, fb) {
            // K31: warm-up passes SILENT_FEEDBACK so hover never opens/moves the indicator.
            fb = fb || feedback;
            let lastError = null;
            for (const candidate of state.candidates) {
                if (state.cancelled) throw new Error("Görsel hazırlama iptal edildi");
                // poster candidates of a not-yet-drawable video: one short wait, then the real frame wins if it became drawable
                if (typeof candidate.settle === "function" && await candidate.settle()) continue;
                if (state.cancelled) throw new Error("Görsel hazırlama iptal edildi");
                try {
                    diagnostic("candidate_attempt", { candidateSource: candidate.source || "unknown", candidateKind: candidate.isThumbnailFallback ? "thumbnail" : "primary" });
                    const request = typeof candidate.load === "function"
                        ? { promise: candidate.load(), abort() {} }
                        : requestImage(candidate.url, progress => {
                            if (!progress || !progress.lengthComputable || !progress.total) return;
                            fb.progress(state.element, Number(progress.loaded || 0) / Number(progress.total));
                        });
                    state.activeRequest = request;
                    const downloaded = await request.promise;
                    state.activeRequest = null;
                    if (state.cancelled) throw new Error("Görsel hazırlama iptal edildi");
                    fb.decoding(state.element);
                    const prepared = await normalizeImage(downloaded.blob);
                    if (state.cancelled) throw new Error("Görsel hazırlama iptal edildi");
                    diagnostic("candidate_prepared", { candidateSource: candidate.source || "unknown", mime: downloaded.blob && downloaded.blob.type || "unknown", width: prepared.width, height: prepared.height, totalBytes: prepared.blob && prepared.blob.size || 0 });
                    return Object.assign({ source: candidate.source, candidateUrl: candidate.url, isThumbnailFallback: Boolean(candidate.isThumbnailFallback) }, prepared);
                } catch (error) {
                    state.activeRequest = null;
                    if (state.cancelled) throw error;
                    diagnostic("candidate_failed", { candidateSource: candidate.source || "unknown", errorKind: errorKind(error) });
                    lastError = error;
                }
            }
            throw lastError || new Error("Orijinal görsel adresi bulunamadı");
        }

        async function copyHoveredImage(event) {
            if (!isCopyGesture(event, windowLike)) {
                return { status: "not-applicable" };
            }
            const copyFlowId = diagnostics && typeof diagnostics.flowId === "function" ? diagnostics.flowId() : "copy";
            // Google can replace or move a result without another pointer event. Re-read the
            // element below the pointer at the instant of Cmd+C, so a stale hover never falls
            // through to a browser/upstream URL copy.
            const liveImage = imageAtLastPointer();
            if (liveImage) setHoveredImage(liveImage, true);
            if (!pointerInsideCurrent()) return { status: "not-applicable" };
            if (activeCopy) {
                event.preventDefault();
                if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
                else if (typeof event.stopPropagation === "function") event.stopPropagation();
                notify("Koppy: Görsel zaten hazırlanıyor…", "progress");
                diagnostic("copy_failed", { flowId: copyFlowId, errorKind: "busy", errorCode: "copy-in-progress" });
                return { status: "failed", reason: "copy-in-progress" };
            }
            setHoveredImage(current.element, true);
            if (!current || !current.candidates.length) {
                // On Google pages a non-result image keeps native behaviour; on every
                // other page a hovered image we cannot resolve must fail visibly.
                if (!current || (isGoogleImagesLocation(locationLike) && !current.isGoogleResult)) return { status: "not-applicable" };
                event.preventDefault();
                if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
                else if (typeof event.stopPropagation === "function") event.stopPropagation();
                notify(current.notAnImage ? "Koppy: bu öğe görsel değil" : "Koppy: kopyalanamadı: kaynak çözülemedi", "error");
                diagnostic("copy_failed", { flowId: copyFlowId, errorKind: "candidate", errorCode: "candidate-not-found" });
                return { status: "failed", reason: "candidate-not-found" };
            }

            event.preventDefault();
            if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
            else if (typeof event.stopPropagation === "function") event.stopPropagation();

            if (!navigatorLike || !navigatorLike.clipboard || typeof navigatorLike.clipboard.write !== "function" || !ClipboardItemCtor) {
                notify("Koppy: Tarayıcı resim panosunu desteklemiyor", "error");
                diagnostic("copy_failed", { flowId: copyFlowId, errorKind: "clipboard", errorCode: "clipboard-unavailable" });
                return { status: "failed", reason: "clipboard-unavailable" };
            }
            const stateAtCopy = current;
            const copyState = {
                element: stateAtCopy.element,
                candidates: stateAtCopy.candidates.slice(),
                candidate: stateAtCopy.candidate,
                activeRequest: null,
                cancelled: false,
            };
            activeCopy = copyState;
            diagnostic("copy_start", { flowId: copyFlowId, imageCount: copyState.candidates.length, candidateSource: copyState.candidate && copyState.candidate.source || "unknown" });
            feedback.start(copyState.element);
            notify("Koppy: Görsel hazırlanıyor…", "progress");
            const cached = isGecko && readyCache && readyCache.signature === stateAtCopy.signature ? readyCache.prepared : null;
            const warm = isGecko && !cached && stateAtCopy.warm ? stateAtCopy.warm : null;
            if (warm) warm.pinned = true;
            const preparedPromise = cached ? Promise.resolve(cached) : warm ? warm.promise : prepareFromCandidates(copyState);
            if (warm) copyState.activeRequest = { abort() { cancelState(warm.state); } };
            try {
                // Gecko + finished PNG: pass the Blob itself (synchronously available).
                const clipboardBlobPromise = cached ? cached.blob : preparedPromise.then(result => result.blob);
                if (clipboardBlobPromise && typeof clipboardBlobPromise.catch === "function") clipboardBlobPromise.catch(() => {});
                const writePromise = Promise.resolve(navigatorLike.clipboard.write([
                    new ClipboardItemCtor({ "image/png": clipboardBlobPromise }),
                ]));
                const [prepared] = await Promise.all([preparedPromise, writePromise]);
                const stacked = stackOnCopy() ? addToStack(prepared) : { added: false, off: true, state: stackState() };
                lastCopyAt = Date.now();
                mirrorFileToBridge(blobOf(prepared));
                if (stacked.added) mirrorToBridge(blobOf(prepared), stacked, stack.items[stack.items.length - 1].name);
                // Normal Cmd+C remains visually and behaviorally a normal copy.
                // The only passive affordance is the calm two-or-more Copies badge.
                feedback.complete(copyState.element, prepared.width, prepared.height, prepared.isThumbnailFallback, null);
                let message = (prepared.isThumbnailFallback ? "Önizleme kopyalandı: " : "Kopyalandı: ") + prepared.width + "×" + prepared.height;
                if (prepared.source === "video-frame") message += " · video karesi";
                else if (prepared.source === "poster") message += " · kapak görseli (video hazır değil)";
                if (stacked.reason === "byte-limit") message += " · Son Kopyalar'a sığmadı";
                if (stacked.reason === "duplicate") message += " · Son Kopyalar'da zaten var";
                notify(message, stacked.reason ? "progress" : "success");
                if (stacked.evicted) {
                    notify("en eski görsel çıkarıldı (sınır " + (stacked.evictedBy === "bytes" ? "150 MB" : MAX_STACK_ITEMS) + ") · ⌘Z geri al", "progress");
                }
                diagnostic("copy_complete", { flowId: copyFlowId, width: prepared.width, height: prepared.height, totalBytes: prepared.blob && prepared.blob.size || 0, candidateSource: prepared.source || "unknown" });
                return {
                    status: "copied",
                    width: prepared.width,
                    height: prepared.height,
                    source: prepared.source,
                    isThumbnailFallback: prepared.isThumbnailFallback,
                    stacked: stacked.added,
                    stackStarted: stacked.added && stacked.state.count === 2,
                    stack: stacked.state,
                };
            } catch (error) {
                if (isGecko && !copyState.cancelled && /NotAllowed|not allowed/i.test(String(error && (error.name + " " + error.message)))) {
                    // Image was not ready inside the keydown's activation window. Finish
                    // preparing it, cache it, and tell the user to press again (never silent).
                    try {
                        const late = await preparedPromise;
                        readyCache = { signature: stateAtCopy.signature, prepared: late };
                        feedback.fail(copyState.element, "Hazır");
                        notify("Koppy: Görsel hazır — ⌘C'ye tekrar bas", "progress");
                        diagnostic("copy_failed", { flowId: copyFlowId, errorKind: "activation", errorCode: "gecko-retry" });
                        return { status: "failed", reason: "gecko-retry" };
                    } catch (_) { /* fall through to the normal failure path */ }
                }
                cancelState(copyState);
                const message = error && error.message ? error.message : "Bilinmeyen hata";
                feedback.fail(copyState.element, "Kopyalanamadı");
                notify("Koppy: " + message, "error");
                diagnostic("copy_failed", { flowId: copyFlowId, errorKind: errorKind(error) });
                return { status: "failed", reason: message };
            } finally {
                copyState.activeRequest = null;
                if (activeCopy === copyState) activeCopy = null;
            }
        }

        function onKeyDown(event) {
            if (isUndoGesture(event) && undoSnapshot) {
                event.preventDefault();
                undoStack();
                notify("geri alındı · " + stack.items.length + " görsel", "progress");
                return;
            }
            if (isDocumentPreviewGesture(event)) void previewHoveredDocument();
            void copyHoveredImage(event);
        }

        function isUndoGesture(event) {
            if (!event || String(event.key).toLowerCase() !== "z" || event.shiftKey || event.altKey) return false;
            if (!(event.metaKey || event.ctrlKey)) return false;
            const target = event.target;
            const tag = target && target.tagName ? String(target.tagName).toLowerCase() : "";
            return !(tag === "input" || tag === "textarea" || tag === "select" || (target && target.isContentEditable));
        }

        function onKeyUp(event) {
            if (isModifierRelease(event)) closeDocumentPreview();
        }

        const controller = {
            start() {
                if (started || !documentLike) return false;
                if (windowLike && windowLike.top && windowLike.self && windowLike.top !== windowLike.self) return false;
                documentLike.addEventListener("pointermove", onPointerMove, true);
                documentLike.addEventListener("keydown", onKeyDown, true);
                documentLike.addEventListener("keyup", onKeyUp, true);
                if (windowLike && windowLike.addEventListener) {
                    windowLike.addEventListener("popstate", refreshRoute);
                    windowLike.addEventListener("hashchange", refreshRoute);
                }
                if (windowLike && windowLike.navigation && windowLike.navigation.addEventListener) {
                    windowLike.navigation.addEventListener("currententrychange", refreshRoute);
                }
                started = true;
                refreshRoute();
                restoreStack();
                return true;
            },
            destroy() {
                if (!started) return;
                documentLike.removeEventListener("pointermove", onPointerMove, true);
                documentLike.removeEventListener("keydown", onKeyDown, true);
                documentLike.removeEventListener("keyup", onKeyUp, true);
                if (windowLike && windowLike.removeEventListener) {
                    windowLike.removeEventListener("popstate", refreshRoute);
                    windowLike.removeEventListener("hashchange", refreshRoute);
                }
                if (windowLike && windowLike.navigation && windowLike.navigation.removeEventListener) {
                    windowLike.navigation.removeEventListener("currententrychange", refreshRoute);
                }
                cancelAll();
                // Memory only: the persisted list must survive destroy/reload.
                stack.items = [];
                stack.bytes = 0;
                stack.accepted = false;
                stack.delivering = false;
                stackBadge.sync(0);
                started = false;
            },
            setHoveredImage,
            copyHoveredImage,
            refreshRoute,
            getState() { return current; },
            getStackState: stackState,
            getStackItems,
            removeStackItem,
            getLastCopyAt() { return lastCopyAt; },
            clearStack,
            undoStack,
            whenReady() { return ready; },
            acceptRecentCopies: acceptStack,
            getDiagnostics() { return diagnostics && typeof diagnostics.snapshot === "function" ? diagnostics.snapshot() : null; },
            onStackChange(listener) {
                if (typeof listener !== "function") return () => {};
                stack.listeners.add(listener);
                return () => stack.listeners.delete(listener);
            },
        };
        // The build integration uses this one controller instance to wire the
        // compact Control Deck. Keep it read-only by convention: callers get
        // methods, not the retained Blob array itself.
        if (typeof globalThis !== "undefined") globalThis.KoppyCopyController = controller;
        return controller;
    }

    return {
        ALLOWED_IMAGE_TYPES,
        MAX_IMAGE_BYTES,
        MAX_IMAGE_DIMENSION,
        MAX_IMAGE_PIXELS,
        MAX_STACK_BYTES,
        MAX_STACK_ITEMS,
        createController,
        createStackPush,
        createClipboardFilePush,
        createCopyFeedback,
        createToast,
        detectClipboardAsset,
        isCopyGesture,
        isGoogleImagesLocation,
        isKnownGoogleThumbnail,
        isPrivateHost,
        normalizeCandidateUrl,
        normalizeClipboardAssetToPng,
        normalizeImageToPng,
        parseGoogleImageUrl,
        parseSrcset,
        prepareClipboardImage,
        probeRasterDimensions,
        requestImageWithGM,
        requestImageFetchFirst,
        renderPdfToPng,
        resolveGoogleImage,
        resolveGoogleImageCandidates,
        resolveQuickHoverImageCandidates,
    };
});
