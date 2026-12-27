import { createHash, randomBytes } from "node:crypto";
import { parse } from "cookie";
import type { Request, Response } from "express";
import type { Pool } from "pg";

const cookieName = "gameon_demo";
const lifetimeSeconds = 30 * 24 * 60 * 60;

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function sessionUser(db: Pool, request: Request) {
  const token = parse(request.headers.cookie ?? "")[cookieName];
  if (!token) return;

  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM users WHERE session_hash = $1 AND session_expires_at > now()",
    [tokenHash(token)],
  );
  return rows[0]?.id;
}

export async function startSession(db: Pool, request: Request, response: Response) {
  if (!(await sessionUser(db, request))) {
    const token = randomBytes(32).toString("base64url");
    await db.query(
      `INSERT INTO users (name, session_hash, session_expires_at)
       VALUES ('Demo player', $1, now() + make_interval(secs => $2))`,
      [tokenHash(token), lifetimeSeconds],
    );
    response.cookie(cookieName, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: request.secure || process.env.NODE_ENV === "production",
      maxAge: lifetimeSeconds * 1000,
      path: "/api",
    });
  }

  response.sendStatus(204);
}
