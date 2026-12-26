import { Router } from "express";
import { store, getNextId, nowIso, DEMO_ACCOUNTS } from "../store.js";
import {
  createAccessToken,
  hashPassword,
  verifyPassword,
  requireAuth,
  checkSameCompany,
} from "../auth.js";

const router = Router();
const VALID_ROLES = new Set([
  "owner",
  "admin",
  "draftsman",
  "viewer",
  "scriptedlines_admin",
]);

function userToDict(u) {
  return {
    id: u.id,
    company_id: u.company_id,
    first_name: u.first_name,
    last_name: u.last_name,
    email: u.email,
    role: u.role || null,
    initials: u.initials || "",
    is_active: u.is_active,
    last_login: u.last_login || null,
    created_at: u.created_at || null,
  };
}

router.post("/users/register", (req, res) => {
  const {
    first_name,
    last_name,
    email,
    password,
    initials = "",
    join_code,
    platform_admin_secret,
  } = req.body || {};

  if (!first_name || !last_name || !email || !password) {
    return res.status(400).json({ detail: "Missing required registration fields" });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    return res.status(400).json({ detail: "Email already registered" });
  }

  let isPlatformAdmin = false;
  let company = null;

  if (platform_admin_secret) {
    company = store.companies.find((c) => c.is_platform_org);
    if (!company) {
      return res
        .status(500)
        .json({ detail: "Internal ScriptedLines company not configured" });
    }
    if (
      !company.platform_admin_secret_hash ||
      !verifyPassword(platform_admin_secret, company.platform_admin_secret_hash)
    ) {
      return res.status(400).json({ detail: "Invalid admin code" });
    }
    isPlatformAdmin = true;
  }

  if (!isPlatformAdmin) {
    if (!join_code) {
      return res.status(400).json({ detail: "Company join code is required" });
    }
    const code = String(join_code).trim().toUpperCase().replace(/-/g, "");
    company = store.companies.find((c) => c.join_code === code);
    if (!company) {
      return res.status(404).json({ detail: "Invalid company code" });
    }
  }

  const user = {
    id: getNextId("users"),
    company_id: company.id,
    first_name: String(first_name).trim(),
    last_name: String(last_name).trim(),
    email: normalizedEmail,
    password_hash: hashPassword(password),
    initials: initials || "",
    role: isPlatformAdmin ? "scriptedlines_admin" : "draftsman",
    is_active: true,
    last_login: null,
    created_at: nowIso(),
    updated_at: null,
  };

  store.users.push(user);
  const access_token = createAccessToken(user);
  res.json({
    status: "ok",
    user: userToDict(user),
    access_token,
    token_type: "bearer",
  });
});

router.post("/users/login", (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const user = store.users.find(
    (u) => u.email.toLowerCase() === normalizedEmail && u.is_active
  );

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ detail: "Invalid email or password" });
  }

  user.last_login = nowIso();
  const access_token = createAccessToken(user);
  res.json({
    status: "ok",
    user: userToDict(user),
    access_token,
    token_type: "bearer",
  });
});

function isQuickLoginEnabled() {
  return process.env.DISABLE_DEMO_ACCESS !== "true";
}

router.get("/users/demo-status", (_req, res) => {
  res.json({
    status: "ok",
    quick_login_enabled: isQuickLoginEnabled(),
    accounts: isQuickLoginEnabled() ? DEMO_ACCOUNTS : [],
  });
});

router.post("/users/quick-session", (req, res) => {
  if (!isQuickLoginEnabled()) {
    return res.status(404).json({ detail: "Not found" });
  }
  const requestedRole = String(req.body?.role || "owner").trim();
  const demoEntry = DEMO_ACCOUNTS.find((a) => a.role === requestedRole);
  if (!demoEntry) {
    return res.status(400).json({ detail: "Unknown demo role" });
  }
  const user = store.users.find(
    (u) => u.email.toLowerCase() === demoEntry.email.toLowerCase() && u.is_active
  );
  if (!user) {
    return res.status(404).json({ detail: "Demo account not found" });
  }
  user.last_login = nowIso();
  const access_token = createAccessToken(user);
  res.json({
    status: "ok",
    user: userToDict(user),
    access_token,
    token_type: "bearer",
  });
});

router.get("/users/me", requireAuth, (req, res) => {
  res.json({ status: "ok", user: userToDict(req.user) });
});

router.get("/users/:id", requireAuth, (req, res) => {
  const userId = Number(req.params.id);
  const user = store.users.find((u) => u.id === userId && u.is_active);
  if (!user) return res.status(404).json({ detail: "User not found" });
  if (!checkSameCompany(user.company_id, req.user, res)) return;
  res.json({ status: "ok", user: userToDict(user) });
});

router.put("/users/:id", requireAuth, (req, res) => {
  const userId = Number(req.params.id);
  const user = store.users.find((u) => u.id === userId);
  if (!user) return res.status(404).json({ detail: "User not found" });
  if (!checkSameCompany(user.company_id, req.user, res)) return;

  const isSelf = user.id === req.user.id;
  const isAdmin = req.user.role === "owner" || req.user.role === "admin";
  if (!isSelf && !isAdmin) {
    return res.status(403).json({ detail: "Not allowed to edit this user" });
  }

  const { first_name, last_name, initials, role } = req.body || {};
  if (role !== undefined && role !== null && !isAdmin) {
    return res
      .status(403)
      .json({ detail: "Only an owner or admin can change roles" });
  }
  if (role === "scriptedlines_admin") {
    return res.status(403).json({
      detail:
        "ScriptedLines Admin can only be granted at registration, not by changing a role",
    });
  }

  if (first_name !== undefined && first_name !== null) user.first_name = first_name;
  if (last_name !== undefined && last_name !== null) user.last_name = last_name;
  if (initials !== undefined && initials !== null) user.initials = initials;
  if (role !== undefined && role !== null && VALID_ROLES.has(role)) {
    user.role = role;
  }
  user.updated_at = nowIso();

  res.json({ status: "ok", user: userToDict(user) });
});

export default router;
