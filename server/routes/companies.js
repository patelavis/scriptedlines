import crypto from "node:crypto";
import { Router } from "express";
import { store, getNextId, nowIso } from "../store.js";
import {
  createAccessToken,
  hashPassword,
  requireAuth,
  checkSameCompany,
} from "../auth.js";

const router = Router();
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateJoinCode(length = 8) {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = "";
    for (let i = 0; i < length; i++) {
      code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    }
    if (!store.companies.some((c) => c.join_code === code)) return code;
  }
  throw new Error("Could not generate a unique join code");
}

function companyToDict(c) {
  return {
    id: c.id,
    company_name: c.company_name,
    company_address: c.company_address,
    company_city: c.company_city,
    company_province: c.company_province,
    company_postal_code: c.company_postal_code,
    company_phone: c.company_phone,
    company_fax: c.company_fax,
    company_email: c.company_email,
    company_website: c.company_website,
    logo_url: c.logo_url,
    is_active: c.is_active,
    is_platform_org: c.is_platform_org,
    created_at: c.created_at || null,
    updated_at: c.updated_at || null,
  };
}

router.post("/companies/register", (req, res) => {
  const {
    company_name,
    first_name,
    last_name,
    email,
    password,
    initials = "",
  } = req.body || {};

  if (!company_name || !String(company_name).trim()) {
    return res.status(400).json({ detail: "Company name is required" });
  }
  if (!first_name || !last_name || !email || !password) {
    return res.status(400).json({ detail: "Missing required user fields" });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  if (store.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    return res.status(400).json({ detail: "Email already registered" });
  }

  const ts = nowIso();
  const company = {
    id: getNextId("companies"),
    company_name: String(company_name).trim(),
    company_address: "",
    company_city: "",
    company_province: "",
    company_postal_code: "",
    company_phone: "",
    company_fax: "",
    company_email: "",
    company_website: "",
    logo_url: "",
    join_code: generateJoinCode(),
    platform_admin_secret_hash: null,
    is_active: true,
    is_platform_org: false,
    created_at: ts,
    updated_at: null,
  };
  store.companies.push(company);

  const user = {
    id: getNextId("users"),
    company_id: company.id,
    first_name: String(first_name).trim(),
    last_name: String(last_name).trim(),
    email: normalizedEmail,
    password_hash: hashPassword(password),
    initials: initials || "",
    role: "owner",
    is_active: true,
    last_login: null,
    created_at: ts,
    updated_at: null,
  };
  store.users.push(user);

  const access_token = createAccessToken(user);
  res.json({
    status: "ok",
    user: {
      id: user.id,
      company_id: user.company_id,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      role: user.role,
    },
    company: { ...companyToDict(company), join_code: company.join_code },
    access_token,
    token_type: "bearer",
  });
});

router.get("/companies/:id", requireAuth, (req, res) => {
  const companyId = Number(req.params.id);
  if (!checkSameCompany(companyId, req.user, res)) return;
  const company = store.companies.find((c) => c.id === companyId && c.is_active);
  if (!company) return res.status(404).json({ detail: "Company not found" });
  res.json({ status: "ok", company: companyToDict(company) });
});

router.put("/companies/:id", requireAuth, (req, res) => {
  const companyId = Number(req.params.id);
  if (!checkSameCompany(companyId, req.user, res)) return;
  if (req.user.role !== "owner" && req.user.role !== "admin") {
    return res
      .status(403)
      .json({ detail: "Only an owner or admin can edit company details" });
  }
  const company = store.companies.find((c) => c.id === companyId);
  if (!company) return res.status(404).json({ detail: "Company not found" });

  const allowed = [
    "company_name",
    "company_address",
    "company_city",
    "company_province",
    "company_postal_code",
    "company_phone",
    "company_fax",
    "company_email",
    "company_website",
    "logo_url",
  ];
  for (const field of allowed) {
    if (req.body && req.body[field] !== undefined && req.body[field] !== null) {
      company[field] = req.body[field];
    }
  }
  company.updated_at = nowIso();
  res.json({ status: "ok", company: companyToDict(company) });
});

router.get("/companies/:id/join-code", requireAuth, (req, res) => {
  const companyId = Number(req.params.id);
  if (!checkSameCompany(companyId, req.user, res)) return;
  if (req.user.role !== "owner" && req.user.role !== "admin") {
    return res
      .status(403)
      .json({ detail: "Only an owner or admin can view the join code" });
  }
  const company = store.companies.find((c) => c.id === companyId);
  if (!company) return res.status(404).json({ detail: "Company not found" });
  res.json({ status: "ok", join_code: company.join_code });
});

router.post("/companies/:id/join-code/regenerate", requireAuth, (req, res) => {
  const companyId = Number(req.params.id);
  if (!checkSameCompany(companyId, req.user, res)) return;
  if (req.user.role !== "owner" && req.user.role !== "admin") {
    return res
      .status(403)
      .json({ detail: "Only an owner or admin can regenerate the join code" });
  }
  const company = store.companies.find((c) => c.id === companyId);
  if (!company) return res.status(404).json({ detail: "Company not found" });
  company.join_code = generateJoinCode();
  company.updated_at = nowIso();
  res.json({ status: "ok", join_code: company.join_code });
});

router.get("/companies/:id/users", requireAuth, (req, res) => {
  const companyId = Number(req.params.id);
  if (!checkSameCompany(companyId, req.user, res)) return;
  if (req.user.role !== "owner" && req.user.role !== "admin") {
    return res
      .status(403)
      .json({ detail: "Only an owner or admin can view company users" });
  }
  const users = store.users
    .filter((u) => u.company_id === companyId && u.is_active)
    .map((u) => ({
      id: u.id,
      company_id: u.company_id,
      first_name: u.first_name,
      last_name: u.last_name,
      email: u.email,
      role: u.role,
      initials: u.initials || "",
      last_login: u.last_login || null,
      created_at: u.created_at || null,
    }));
  res.json({ status: "ok", users });
});

export default router;
