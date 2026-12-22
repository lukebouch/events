import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

const fixture = (name: string) => readFileSync(new URL(`./test/fixtures/${name}`, import.meta.url), "base64");

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: { PHOTO: fixture("sideways-with-gps.jpg"), WEBP: fixture("metadata.webp"), TEST_MIGRATIONS: await readD1Migrations("./migrations"), HOST_EMAILS: "host@example.com, other@example.com", EMAIL_FROM: "events@example.com" },
        ratelimits: { LIMITER: { namespace_id: "1001", simple: { limit: 1000, period: 60 } } },
      },
    })),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});
