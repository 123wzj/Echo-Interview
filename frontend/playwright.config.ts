import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:18769", channel: "chrome" },
  webServer: {
    command:
      process.env.GITHUB_ACTIONS === "true"
        ? "python -m backend.tests.serve_ui"
        : "conda run --no-capture-output -n interview-agent python -m backend.tests.serve_ui",
    cwd: "..",
    url: "http://127.0.0.1:18769/api/health",
    reuseExistingServer: false,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 840 } } },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
