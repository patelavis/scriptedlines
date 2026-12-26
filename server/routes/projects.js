import { Router } from "express";
import { store, getNextId, nowIso } from "../store.js";
import { requireAuth, checkSameCompany, checkNotViewer } from "../auth.js";

const router = Router();

const VALID_GRADES = new Set([
  "Custom",
  "Premium",
  "Standard",
  "Commercial",
  "Institutional",
]);
const VALID_STANDARDS = new Set(["AWMAC", "AWI", "WI"]);
const VALID_STATUSES = new Set(["active", "archived"]);

function projectToDict(p) {
  const drawingCount = store.drawings.filter((d) => d.project_id === p.id).length;
  return {
    id: p.id,
    company_id: p.company_id,
    created_by: p.created_by,
    project_name: p.project_name,
    project_number: p.project_number,
    job_number: p.job_number,
    description: p.description,
    project_grade: p.project_grade || null,
    standard: p.standard || null,
    client_name: p.client_name,
    client_address: p.client_address,
    client_phone: p.client_phone,
    client_fax: p.client_fax,
    client_email: p.client_email,
    jobsite_name: p.jobsite_name,
    jobsite_address: p.jobsite_address,
    jobsite_phone: p.jobsite_phone,
    jobsite_fax: p.jobsite_fax,
    jobsite_email: p.jobsite_email,
    contractor_name: p.contractor_name,
    architect_name: p.architect_name,
    estimator_name: p.estimator_name,
    project_manager: p.project_manager,
    draftsman: p.draftsman,
    drawn_by: p.drawn_by,
    checked_by: p.checked_by,
    scheduled_start_date: p.scheduled_start_date || null,
    scheduled_completion_date: p.scheduled_completion_date || null,
    project_budget: p.project_budget ?? null,
    compliance_leed: Boolean(p.compliance_leed),
    compliance_fsc: Boolean(p.compliance_fsc),
    compliance_fr: Boolean(p.compliance_fr),
    status: p.status || null,
    is_inactive: Boolean(p.is_inactive),
    drawing_count: drawingCount,
    created_at: p.created_at || null,
    updated_at: p.updated_at || null,
  };
}

function checkWriteAccess(project, user, res) {
  if (project.company_id !== user.company_id) {
    if (user.role === "scriptedlines_admin") {
      res.status(403).json({
        detail:
          "ScriptedLines admins have read-only access and can't create or edit projects outside their own company.",
      });
      return false;
    }
    res.status(404).json({ detail: "Not found" });
    return false;
  }
  return true;
}

function validateJobNumber(jobNumber, userId, excludeId, res) {
  if (!jobNumber || !String(jobNumber).trim()) return true;
  const trimmed = String(jobNumber).trim();
  const existing = store.projects.find(
    (p) =>
      p.created_by === userId &&
      p.job_number === trimmed &&
      !p.is_inactive &&
      p.id !== excludeId
  );
  if (existing) {
    res.status(400).json({
      detail: `Job number '${jobNumber}' is already used by project #${existing.project_number} — ${existing.project_name}`,
    });
    return false;
  }
  return true;
}

router.post("/projects", requireAuth, (req, res) => {
  if (!checkNotViewer(req.user, "create projects", res)) return;
  const data = req.body || {};
  if (!data.project_name || !String(data.project_name).trim()) {
    return res.status(400).json({ detail: "Project name is required" });
  }
  if (!validateJobNumber(data.job_number, req.user.id, null, res)) return;

  if (data.project_grade && !VALID_GRADES.has(data.project_grade)) {
    return res
      .status(400)
      .json({ detail: `Invalid project_grade: ${data.project_grade}` });
  }
  if (data.standard && !VALID_STANDARDS.has(data.standard)) {
    return res
      .status(400)
      .json({ detail: `Invalid standard: ${data.standard}` });
  }

  const count = store.projects.filter((p) => p.created_by === req.user.id).length;
  const project = {
    id: getNextId("projects"),
    company_id: req.user.company_id,
    created_by: req.user.id,
    project_name: data.project_name,
    project_number: count + 1,
    job_number: data.job_number || "",
    description: data.description || "",
    project_grade: data.project_grade || null,
    standard: data.standard || null,
    client_name: data.client_name || "",
    client_address: data.client_address || "",
    client_phone: data.client_phone || "",
    client_fax: data.client_fax || "",
    client_email: data.client_email || "",
    jobsite_name: data.jobsite_name || "",
    jobsite_address: data.jobsite_address || "",
    jobsite_phone: data.jobsite_phone || "",
    jobsite_fax: data.jobsite_fax || "",
    jobsite_email: data.jobsite_email || "",
    contractor_name: data.contractor_name || "",
    architect_name: data.architect_name || "",
    estimator_name: data.estimator_name || "",
    project_manager: data.project_manager || "",
    draftsman: data.draftsman || "",
    drawn_by: data.drawn_by || "",
    checked_by: data.checked_by || "",
    scheduled_start_date: data.scheduled_start_date || null,
    scheduled_completion_date: data.scheduled_completion_date || null,
    project_budget:
      data.project_budget !== undefined && data.project_budget !== null
        ? Number(data.project_budget)
        : null,
    compliance_leed: Boolean(data.compliance_leed),
    compliance_fsc: Boolean(data.compliance_fsc),
    compliance_fr: Boolean(data.compliance_fr),
    status: "active",
    is_inactive: false,
    created_at: nowIso(),
    updated_at: null,
  };

  store.projects.push(project);
  res.json({ status: "ok", project: projectToDict(project) });
});

router.get("/projects", requireAuth, (req, res) => {
  let projects = store.projects.filter((p) => !p.is_inactive);
  if (req.user.role !== "scriptedlines_admin") {
    projects = projects.filter((p) => p.company_id === req.user.company_id);
  }
  projects.sort((a, b) => a.project_number - b.project_number);

  const active = projects
    .filter((p) => p.status === "active")
    .map(projectToDict);
  const archived = projects
    .filter((p) => p.status === "archived")
    .map(projectToDict);

  res.json({
    status: "ok",
    groups: [
      { label: "Active", projects: active },
      { label: "Archived", projects: archived },
    ],
  });
});

router.get("/projects/:id", requireAuth, (req, res) => {
  const projectId = Number(req.params.id);
  const project = store.projects.find(
    (p) => p.id === projectId && !p.is_inactive
  );
  if (!project) return res.status(404).json({ detail: "Project not found" });
  if (req.user.role !== "scriptedlines_admin") {
    if (!checkSameCompany(project.company_id, req.user, res)) return;
  }
  res.json({ status: "ok", project: projectToDict(project) });
});

router.put("/projects/:id", requireAuth, (req, res) => {
  const projectId = Number(req.params.id);
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) return res.status(404).json({ detail: "Project not found" });
  if (!checkWriteAccess(project, req.user, res)) return;
  if (!checkNotViewer(req.user, "edit projects", res)) return;

  const updates = req.body || {};
  if (updates.job_number !== undefined && updates.job_number !== null) {
    if (!validateJobNumber(updates.job_number, project.created_by, projectId, res))
      return;
  }
  if (updates.project_grade !== undefined && updates.project_grade !== null) {
    if (!VALID_GRADES.has(updates.project_grade)) {
      return res.status(400).json({ detail: "Invalid project_grade" });
    }
    project.project_grade = updates.project_grade;
  }
  if (updates.standard !== undefined && updates.standard !== null) {
    if (!VALID_STANDARDS.has(updates.standard)) {
      return res.status(400).json({ detail: "Invalid standard" });
    }
    project.standard = updates.standard;
  }
  if (updates.status !== undefined && updates.status !== null) {
    if (!VALID_STATUSES.has(updates.status)) {
      return res.status(400).json({ detail: "Invalid status" });
    }
    project.status = updates.status;
  }

  const fields = [
    "project_name",
    "job_number",
    "description",
    "client_name",
    "client_address",
    "client_phone",
    "client_fax",
    "client_email",
    "jobsite_name",
    "jobsite_address",
    "jobsite_phone",
    "jobsite_fax",
    "jobsite_email",
    "contractor_name",
    "architect_name",
    "estimator_name",
    "project_manager",
    "draftsman",
    "drawn_by",
    "checked_by",
    "scheduled_start_date",
    "scheduled_completion_date",
    "project_budget",
    "compliance_leed",
    "compliance_fsc",
    "compliance_fr",
  ];
  for (const field of fields) {
    if (updates[field] !== undefined && updates[field] !== null) {
      project[field] = updates[field];
    }
  }
  project.updated_at = nowIso();
  res.json({ status: "ok", project: projectToDict(project) });
});

router.delete("/projects/:id", requireAuth, (req, res) => {
  const projectId = Number(req.params.id);
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) return res.status(404).json({ detail: "Project not found" });
  if (!checkWriteAccess(project, req.user, res)) return;
  if (!checkNotViewer(req.user, "archive projects", res)) return;
  project.is_inactive = true;
  project.status = "archived";
  project.updated_at = nowIso();
  res.json({ status: "ok", message: `Project ${projectId} archived` });
});

export default router;
