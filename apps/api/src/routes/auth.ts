import bcrypt from "bcryptjs";
import { Router, type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config } from "../config.ts";
import { query } from "../db.ts";
import { HttpError } from "../lib/http.ts";

const COOKIE = "session";
const SESSION_DAYS = 7;

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const credentials = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(200),
});

function setSession(res: Response, userId: string) {
  const token = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: `${SESSION_DAYS}d` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.secureCookies,
    maxAge: SESSION_DAYS * 24 * 3600 * 1000,
    path: "/",
  });
}

/** Every data route goes through this. It is the only place a userId comes from. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next(new HttpError(401, "Please sign in."));
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    // The account may have been deleted since the token was issued.
    const { rowCount } = await query("SELECT 1 FROM users WHERE id = $1", [payload.sub]);
    if (!rowCount) return next(new HttpError(401, "Please sign in."));
    req.userId = payload.sub;
    next();
  } catch {
    next(new HttpError(401, "Please sign in."));
  }
}

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

export const authRouter = Router();

authRouter.post("/signup", authLimiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const hash = await bcrypt.hash(password, 12);
  const result = await query<{ id: string }>(
    "INSERT INTO users(email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id",
    [email, hash],
  );
  if (!result.rowCount) throw new HttpError(409, "An account with this email already exists.");
  setSession(res, result.rows[0].id);
  res.status(201).json({ user: { id: result.rows[0].id, email } });
});

authRouter.post("/login", authLimiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const { rows } = await query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE email = $1",
    [email],
  );
  // Compare against a dummy hash when the user doesn't exist so timing doesn't reveal accounts.
  const hash = rows[0]?.password_hash ?? "$2b$12$C6UzMDM.H6dfI/f/IKcEeO5kh6Hn5hCN7OtTfEwSyb4sKfuFMVkGa";
  const ok = await bcrypt.compare(password, hash);
  if (!rows[0] || !ok) throw new HttpError(401, "Wrong email or password.");
  setSession(res, rows[0].id);
  res.json({ user: { id: rows[0].id, email } });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE, { path: "/" });
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const { rows } = await query("SELECT id, email FROM users WHERE id = $1", [req.userId]);
  res.json({ user: rows[0] });
});
