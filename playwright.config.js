const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
    testDir: "./tests/e2e",
    // gecko-copy.spec.js runs only in the firefox project (K29); the rest stay on Chrome.
    projects: [
        { name: "chrome", testIgnore: /gecko-copy\.spec\.js/, use: { channel: "chrome" } },
        { name: "firefox", testMatch: /(gecko-copy|stack-live|surface-v3)\.spec\.js/, use: { browserName: "firefox", permissions: [], launchOptions: process.env.KOPPY_FIREFOX ? { executablePath: process.env.KOPPY_FIREFOX } : {} } },
    ],
    timeout: 30000,
    fullyParallel: false,
    workers: 1,
    reporter: "list",
    use: {
        headless: true,
        permissions: ["clipboard-read", "clipboard-write"],
        screenshot: "only-on-failure",
        launchOptions: {
            args: [
                // Settings UI lives in a sandboxed data: iframe. As an out-of-process child
                // frame its input is routed via the browser process; under host CPU
                // contention focus/click/keyup get dropped. Keep frames in-process.
                "--disable-site-isolation-trials",
                "--disable-features=IsolateOrigins,site-per-process",
            ],
        },
    },
});
