import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { hashToken, randomToken } from "./tokens";

export type Host = { id: string; email: string; name: string };
export type AppEnv = { Bindings: Env; Variables: { host: Host } };

const COOKIE = "session";
const LOGIN_TTL = 15 * 60_000;
const SESSION_TTL = 30 * 86_400_000;

export function isAllowedHost(env: Env, email: string): boolean {
  return (env.ALLOWED_HOSTS as string).split(",").some((e) => e.trim().toLowerCase() === email);
}

export async function createLoginToken(db: D1Database, email: string): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM login_tokens WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db.prepare("INSERT INTO login_tokens (token_hash, email, expires_at) VALUES (?, ?, ?)")
      .bind(await hashToken(token), email, now + LOGIN_TTL),
  ]);
  return token;
}

/** Uses up a login token and starts a session. Returns false if the token is spent or expired. */
export async function redeemLoginToken(c: Context<AppEnv>, token: string): Promise<boolean> {
  const db = c.env.DB;
  const now = Date.now();
  const login = await db.prepare("DELETE FROM login_tokens WHERE token_hash = ? AND expires_at > ? RETURNING email")
    .bind(await hashToken(token), now).first<{ email: string }>();
  if (!login) return false;

  const session = randomToken();
  await db.batch([
    db.prepare("INSERT INTO hosts (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING")
      .bind(crypto.randomUUID(), login.email, now),
    db.prepare("INSERT INTO sessions (token_hash, host_id, expires_at) SELECT ?, id, ? FROM hosts WHERE email = ?")
      .bind(await hashToken(session), now + SESSION_TTL, login.email),
  ]);
  setCookie(c, COOKIE, session, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: SESSION_TTL / 1000,
    secure: new URL(c.req.url).protocol === "https:",
  });
  return true;
}

export async function signOut(c: Context<AppEnv>) {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashToken(token)).run();
  deleteCookie(c, COOKIE, { path: "/" });
}

export const requireHost = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, COOKIE);
  const host = token
    ? await c.env.DB.prepare(
        "SELECT h.id, h.email, h.name FROM sessions s JOIN hosts h ON h.id = s.host_id WHERE s.token_hash = ? AND s.expires_at > ?",
      ).bind(await hashToken(token), Date.now()).first<Host>()
    : null;
  // Checked on every request, so taking someone off the list locks them out at once.
  if (!host || !isAllowedHost(c.env, host.email)) return c.redirect("/login");
  c.set("host", host);
  if (!host.name && c.req.path !== "/profile") return c.redirect("/profile");
  c.header("Cache-Control", "private, no-store");
  await next();
});
