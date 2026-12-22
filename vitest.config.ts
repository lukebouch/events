import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: { TEST_MIGRATIONS: await readD1Migrations("./migrations"), ALLOWED_HOSTS: "host@example.com, other@example.com", EMAIL_FROM: "events@example.com" },
        ratelimits: { LIMITER: { namespace_id: "1001", simple: { limit: 1000, period: 60 } } },
      },
    })),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});
