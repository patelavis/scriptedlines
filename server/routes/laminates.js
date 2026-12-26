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

function variantToDict(variant) {
  const laminate = store.laminateById.get(variant.laminate_id);
  const sizes = [
    ["4x8", variant.size_4x8],
    ["5x8", variant.size_5x8],
    ["4x10", variant.size_4x10],
    ["4x12", variant.size_4x12],
    ["5x12", variant.size_5x12],
    ["5x10", variant.size_5x10],
  ]
    .filter(([, flag]) => flag)
    .map(([label]) => label);

  return {
    variant_id: variant.id,
    laminate_id: laminate.id,
    finish_code: laminate.finish_code,
    finish_name: laminate.finish_name,
    manufacturer: laminate.manufacturer,
    collection: laminate.collection,
    variant: laminate.variant,
    texture_code: variant.texture_code,
    texture_name: variant.texture_name,
    grade_code: variant.grade_code,
    thickness_in: variant.thickness_in,
    thickness_mm: variant.thickness_mm,
    sizes,
    notes: variant.notes,
  };
}

router.get("/laminates/manufacturers", requireAuth, (_req, res) => {
  const set = new Set(
    store.laminates.filter((l) => l.is_active).map((l) => l.manufacturer)
  );
  res.json({ status: "ok", manufacturers: [...set].sort() });
});

router.get("/laminates/search", requireAuth, (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const manufacturer = String(req.query.manufacturer || "").trim();
  const rawLimit = Number(req.query.limit) || 100;
  const limit = Math.min(Math.max(rawLimit, 1), 500);

  let results = store.laminateVariants.filter((v) => {
    if (!v.is_active) return false;
    const lam = store.laminateById.get(v.laminate_id);
    if (!lam || !lam.is_active) return false;
    if (manufacturer && lam.manufacturer !== manufacturer) return false;
    if (q) {
      return (
        lam.finish_code.toLowerCase().includes(q) ||
        lam.finish_name.toLowerCase().includes(q)
      );
    }
    return true;
  });

  results.sort((a, b) => {
    const la = store.laminateById.get(a.laminate_id);
    const lb = store.laminateById.get(b.laminate_id);
    return (
      la.finish_name.localeCompare(lb.finish_name) ||
      a.grade_code.localeCompare(b.grade_code)
    );
  });

  res.json({
    status: "ok",
    results: results.slice(0, limit).map(variantToDict),
  });
});

router.get("/projects/:projectId/laminates", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!loadOwnedProject(projectId, req.user, res)) return;

  const rows = store.projectLaminates
    .filter((r) => r.project_id === projectId)
    .sort((a, b) => a.id - b.id);

  res.json({
    status: "ok",
    laminates: rows
      .map((row) => {
        const variant = store.laminateVariants.find(
          (v) => v.id === row.variant_id
        );
        if (!variant) return null;
        return {
          id: row.id,
          project_code: row.project_code,
          added_by: row.added_by,
          created_at: row.created_at || null,
          ...variantToDict(variant),
        };
      })
      .filter(Boolean),
  });
});

router.post("/projects/:projectId/laminates", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!loadOwnedProject(projectId, req.user, res)) return;
  if (!checkNotViewer(req.user, "add laminates", res)) return;

  const variantId = Number(req.body?.variant_id);
  const projectCode = String(req.body?.project_code || "").trim();
  if (!projectCode) {
    return res.status(400).json({ detail: "Project code is required" });
  }

  const variant = store.laminateVariants.find((v) => v.id === variantId);
  if (!variant) {
    return res.status(404).json({ detail: "Laminate variant not found" });
  }

  if (
    store.projectLaminates.some(
      (r) => r.project_id === projectId && r.variant_id === variantId
    )
  ) {
    return res
      .status(400)
      .json({ detail: "This laminate is already added to the project" });
  }

  if (
    store.projectLaminates.some(
      (r) => r.project_id === projectId && r.project_code === projectCode
    )
  ) {
    return res
      .status(400)
      .json({ detail: `Code '${projectCode}' is already used in this project` });
  }

  const row = {
    id: getNextId("projectLaminates"),
    project_id: projectId,
    laminate_id: variant.laminate_id,
    variant_id: variant.id,
    project_code: projectCode,
    added_by: req.user.id,
    created_at: nowIso(),
  };
  store.projectLaminates.push(row);

  res.json({
    status: "ok",
    laminate: {
      id: row.id,
      project_code: row.project_code,
      added_by: row.added_by,
      created_at: row.created_at,
      ...variantToDict(variant),
    },
  });
});

router.delete(
  "/projects/:projectId/laminates/:rowId",
  requireAuth,
  (req, res) => {
    const projectId = Number(req.params.projectId);
    const rowId = Number(req.params.rowId);
    if (!loadOwnedProject(projectId, req.user, res)) return;
    if (!checkNotViewer(req.user, "remove laminates", res)) return;

    const idx = store.projectLaminates.findIndex(
      (r) => r.id === rowId && r.project_id === projectId
    );
    if (idx === -1) {
      return res.status(404).json({ detail: "Project laminate not found" });
    }
    store.projectLaminates.splice(idx, 1);
    res.json({
      status: "ok",
      message: `Removed laminate ${rowId} from project`,
    });
  }
);

export default router;
