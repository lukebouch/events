// Applies database migrations, then deploys. Wrangler can't read a D1 ID from the environment,
// so this writes a copy of the config with D1_DATABASE_ID filled in.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const PLACEHOLDER = "00000000-0000-0000-0000-000000000000";
const id = process.env.D1_DATABASE_ID?.trim() ?? "";
if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
  console.error("Set D1_DATABASE_ID to your D1 database's ID. In Cloudflare, it's a build variable: Settings > Build.");
  process.exit(1);
}

const source = readFileSync("wrangler.jsonc", "utf8");
if (!source.includes(PLACEHOLDER)) throw new Error("wrangler.jsonc no longer has the placeholder database_id.");
const config = "wrangler.deploy.jsonc";
writeFileSync(config, source.replace(PLACEHOLDER, id));

const wrangler = (...args) => execFileSync("npx", ["wrangler", ...args, "--config", config], { stdio: "inherit" });
try {
  wrangler("d1", "migrations", "apply", "DB", "--remote");
  wrangler("deploy");
} catch (err) {
  process.exit(err.status || 1); // Wrangler has already printed the reason.
}
