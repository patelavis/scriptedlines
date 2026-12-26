import { Router } from "express";
import { store, getNextId, nowIso } from "../store.js";
import { requireAuth, checkNotViewer } from "../auth.js";

const router = Router();

function loadOwnedProject(projectId, user, res) {
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) {
    res.status(404).json({ detail: "Project not found" });
    return null;
  }
  if (project.company_id !== user.company_id) {
    if (user.role === "scriptedlines_admin") {
      res.status(403).json({
        detail:
          "ScriptedLines admins have read-only access and can't edit project setup for a project outside their own company.",
      });
      return null;
    }
    res.status(404).json({ detail: "Not found" });
    return null;
  }
  return project;
}

function coreToDict(core) {
  const sizes = [
    ["4x8", core.size_4x8],
    ["5x8", core.size_5x8],
    ["4x10", core.size_4x10],
    ["4x12", core.size_4x12],
    ["5x12", core.size_5x12],
    ["5x10", core.size_5x10],
    ["5x5", core.size_5x5],
  ]
    .filter(([, flag]) => flag)
    .map(([label]) => label);

  return {
    core_id: core.id,
    code: core.code,
    description: core.description,
    substrate_type: core.substrate_type,
    sizes,
    thickness_mm: core.thickness_mm,
    core_color: core.core_color,
    grain: core.grain,
    fr_rated: Boolean(core.fr_rated),
    leed: Boolean(core.leed),
    fsc: Boolean(core.fsc),
    exterior_grade: Boolean(core.exterior_grade),
    carb_p2: Boolean(core.carb_p2),
  };
}

router.get("/cores/substrate-types", requireAuth, (_req, res) => {
  const set = new Set(
    store.libraryCores.filter((c) => c.is_active).map((c) => c.substrate_type)
  );
  res.json({ status: "ok", substrate_types: [...set].sort() });
});

router.get("/cores/search", requireAuth, (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const substrateType = String(req.query.substrate_type || "").trim();
  const rawLimit = Number(req.query.limit) || 100;
  const limit = Math.min(Math.max(rawLimit, 1), 500);

  let results = store.libraryCores.filter((c) => {
    if (!c.is_active) return false;
    if (substrateType && c.substrate_type !== substrateType) return false;
    if (q) {
      return (
        c.code.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  results.sort(
    (a, b) =>
      a.substrate_type.localeCompare(b.substrate_type) ||
      a.code.localeCompare(b.code)
  );

  res.json({
    status: "ok",
    results: results.slice(0, limit).map(coreToDict),
  });
});

router.get("/projects/:projectId/cores", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!loadOwnedProject(projectId, req.user, res)) return;

  const rows = store.projectCores
    .filter((r) => r.project_id === projectId)
    .sort((a, b) => a.id - b.id);

  res.json({
    status: "ok",
    cores: rows
      .map((row) => {
        const core = store.libraryCores.find((c) => c.id === row.core_id);
        if (!core) return null;
        return {
          id: row.id,
          project_code: row.project_code,
          added_by: row.added_by,
          created_at: row.created_at || null,
          ...coreToDict(core),
        };
      })
      .filter(Boolean),
  });
});

router.post("/projects/:projectId/cores", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!loadOwnedProject(projectId, req.user, res)) return;
  if (!checkNotViewer(req.user, "add cores", res)) return;

  const coreId = Number(req.body?.core_id);
  const projectCode = String(req.body?.project_code || "").trim();
  if (!projectCode) {
    return res.status(400).json({ detail: "Project code is required" });
  }

  const core = store.libraryCores.find((c) => c.id === coreId);
  if (!core) return res.status(404).json({ detail: "Core not found" });

  if (
    store.projectCores.some(
      (r) => r.project_id === projectId && r.core_id === coreId
    )
  ) {
    return res
      .status(400)
      .json({ detail: "This core is already added to the project" });
  }

  if (
    store.projectCores.some(
      (r) => r.project_id === projectId && r.project_code === projectCode
    )
  ) {
    return res
      .status(400)
      .json({ detail: `Code '${projectCode}' is already used in this project` });
  }

  const row = {
    id: getNextId("projectCores"),
    project_id: projectId,
    core_id: core.id,
    project_code: projectCode,
    added_by: req.user.id,
    created_at: nowIso(),
  };
  store.projectCores.push(row);

  res.json({
    status: "ok",
    core: {
      id: row.id,
      project_code: row.project_code,
      added_by: row.added_by,
      created_at: row.created_at,
      ...coreToDict(core),
    },
  });
});

router.delete("/projects/:projectId/cores/:rowId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const rowId = Number(req.params.rowId);
  if (!loadOwnedProject(projectId, req.user, res)) return;
  if (!checkNotViewer(req.user, "remove cores", res)) return;

  const idx = store.projectCores.findIndex(
    (r) => r.id === rowId && r.project_id === projectId
  );
  if (idx === -1) {
    return res.status(404).json({ detail: "Project core not found" });
  }
  store.projectCores.splice(idx, 1);
  res.json({ status: "ok", message: `Removed core ${rowId} from project` });
});

export default router;
