import { Router } from "express";
import { store, getNextId, nowIso } from "../store.js";
import { requireAuth, checkSameCompany } from "../auth.js";

const router = Router();

function templateToDict(t) {
  return {
    id: t.id,
    project_id: t.project_id,
    company_name: t.company_name || "",
    company_address: t.company_address || "",
    company_phone: t.company_phone || "",
    company_fax: t.company_fax || "",
    company_email: t.company_email || "",
    company_website: t.company_website || "",
    client_name: t.client_name || "",
    client_address: t.client_address || "",
    jobsite_name: t.jobsite_name || "",
    jobsite_address: t.jobsite_address || "",
    contractor_name: t.contractor_name || "",
    architect_name: t.architect_name || "",
    drawn_by: t.drawn_by || "",
    checked_by: t.checked_by || "",
    project_manager: t.project_manager || "",
    important_notes: t.important_notes || "",
    material_notes: t.material_notes || "",
    finish_schedule: t.finish_schedule || [],
    awmac_member: Boolean(t.awmac_member),
    awi_member: Boolean(t.awi_member),
    compliance_note: t.compliance_note || "",
    approval_stamp_text: t.approval_stamp_text || "",
    approval_name: t.approval_name || "",
    approval_date: t.approval_date || null,
    created_at: t.created_at || null,
    updated_at: t.updated_at || null,
  };
}

router.get("/templates/project/:projectId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) return res.status(404).json({ detail: "Project not found" });
  if (!checkSameCompany(project.company_id, req.user, res)) return;

  let template = store.templates.find((t) => t.project_id === projectId);
  if (!template) {
    template = {
      id: getNextId("templates"),
      project_id: projectId,
      company_name: "",
      company_address: "",
      company_phone: "",
      company_fax: "",
      company_email: "",
      company_website: "",
      client_name: project.client_name || "",
      client_address: project.client_address || "",
      jobsite_name: project.jobsite_name || "",
      jobsite_address: project.jobsite_address || "",
      contractor_name: project.contractor_name || "",
      architect_name: project.architect_name || "",
      drawn_by: project.drawn_by || "",
      checked_by: project.checked_by || "",
      project_manager: project.project_manager || "",
      important_notes: "",
      material_notes: "",
      finish_schedule: [],
      awmac_member: false,
      awi_member: false,
      compliance_note: "",
      approval_stamp_text: "",
      approval_name: "",
      approval_date: null,
      created_at: nowIso(),
      updated_at: null,
    };
    store.templates.push(template);
  }
  res.json({ status: "ok", template: templateToDict(template) });
});

router.put("/templates/project/:projectId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) return res.status(404).json({ detail: "Project not found" });
  if (!checkSameCompany(project.company_id, req.user, res)) return;

  const template = store.templates.find((t) => t.project_id === projectId);
  if (!template) {
    return res
      .status(404)
      .json({ detail: "Template not found. Load it first via GET." });
  }

  const allowed = [
    "company_name",
    "company_address",
    "company_phone",
    "company_fax",
    "company_email",
    "company_website",
    "client_name",
    "client_address",
    "jobsite_name",
    "jobsite_address",
    "contractor_name",
    "architect_name",
    "drawn_by",
    "checked_by",
    "project_manager",
    "important_notes",
    "material_notes",
    "finish_schedule",
    "awmac_member",
    "awi_member",
    "compliance_note",
    "approval_stamp_text",
    "approval_name",
    "approval_date",
  ];
  for (const field of allowed) {
    if (req.body && req.body[field] !== undefined && req.body[field] !== null) {
      template[field] = req.body[field];
    }
  }
  template.updated_at = nowIso();
  res.json({ status: "ok", template: templateToDict(template) });
});

export default router;
