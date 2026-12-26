import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { store } from "./store.js";

const JWT_SECRET_KEY =
  process.env.JWT_SECRET_KEY || crypto.randomBytes(32).toString("hex");
const JWT_ALGORITHM = process.env.JWT_ALGORITHM || "HS256";
const ACCESS_TOKEN_EXPIRE_SECONDS = 60 * 60 * 24 * 7; // 7 days

function prehash(password) {
  return crypto.createHash("sha256").update(password).digest("hex");
}

export function hashPassword(password) {
  return bcrypt.hashSync(prehash(password), 10);
}

export function verifyPassword(plain, hashed) {
  if (!plain || !hashed) return false;
  return bcrypt.compareSync(prehash(plain), hashed);
}

export function createAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      company_id: user.company_id,
      role: user.role || null,
    },
    JWT_SECRET_KEY,
    {
      algorithm: JWT_ALGORITHM,
      expiresIn: ACCESS_TOKEN_EXPIRE_SECONDS,
    }
  );
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) {
    return res.status(401).json({ detail: "Not authenticated" });
  }
  const token = header.slice(7).trim();
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET_KEY, { algorithms: [JWT_ALGORITHM] });
  } catch {
    return res.status(401).json({ detail: "Invalid or expired token" });
  }
  const userId = Number(payload.sub);
  if (!Number.isInteger(userId)) {
    return res.status(401).json({ detail: "Invalid or expired token" });
  }
  const user = store.users.find((u) => u.id === userId && u.is_active);
  if (!user) {
    return res.status(401).json({ detail: "Invalid or expired token" });
  }
  req.user = user;
  next();
}

export function checkSameCompany(resourceCompanyId, user, res) {
  if (resourceCompanyId !== user.company_id) {
    res.status(404).json({ detail: "Not found" });
    return false;
  }
  return true;
}

export function checkNotViewer(user, action, res) {
  if (user.role === "viewer") {
    res.status(403).json({
      detail: `Viewer accounts don't have permission to ${action}.`,
    });
    return false;
  }
  return true;
}

export function checkPlatformAdmin(user, res) {
  if (user.role !== "scriptedlines_admin") {
    res.status(404).json({ detail: "Not found" });
    return false;
  }
  return true;
}
