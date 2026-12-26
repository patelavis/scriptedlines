import { Router } from "express";
import { store, getNextId, nowIso } from "../store.js";
import { requireAuth, checkSameCompany, checkNotViewer } from "../auth.js";

const router = Router();
const DRAWING_NUMBER_RE = /^D[0-9]{4}$/;
const VALID_PAPER_SIZES = new Set([
  "Arch_D",
  "Arch_C",
  "Arch_E",
  "ANSI_B",
  "ANSI_A",
  "A1",
  "A3",
]);
const VALID_STATUSES = new Set([
  "draft",
  "review",
  "approved",
  "submittal_pending",
  "submitted",
  "issued",
]);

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
          "ScriptedLines admins have read-only access and can't create or edit drawings for a project outside their own company.",
      });
      return null;
    }
    res.status(404).json({ detail: "Not found" });
    return null;
  }
  return project;
}

function loadOwnedDrawing(drawingId, user, res) {
  const drawing = store.drawings.find((d) => d.id === drawingId);
  if (!drawing) {
    res.status(404).json({ detail: "Drawing not found" });
    return null;
  }
  if (!loadOwnedProject(drawing.project_id, user, res)) return null;
  return drawing;
}

function loadProjectForRead(projectId, user, res) {
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) {
    res.status(404).json({ detail: "Project not found" });
    return null;
  }
  if (user.role !== "scriptedlines_admin") {
    if (!checkSameCompany(project.company_id, user, res)) return null;
  }
  return project;
}

function loadDrawingForRead(drawingId, user, res) {
  const drawing = store.drawings.find((d) => d.id === drawingId);
  if (!drawing) {
    res.status(404).json({ detail: "Drawing not found" });
    return null;
  }
  if (!loadProjectForRead(drawing.project_id, user, res)) return null;
  return drawing;
}

function nextRevisionNumber(current) {
  const n = Number.parseInt(current, 10);
  if (Number.isNaN(n)) return "01";
  return String(n + 1).padStart(2, "0");
}

function pdfStoragePath(projectNumber, level, drawingNumber, revision) {
  const levelDir = (level || "general").trim().replace(/\//g, "-").replace(/ /g, "_");
  const filename = `${drawingNumber}-RV${revision}.pdf`;
  return `${projectNumber}/${levelDir}/${drawingNumber}/${filename}`;
}

function revisionToDict(r) {
  return {
    id: r.id,
    drawing_id: r.drawing_id,
    revision_number: r.revision_number,
    date: r.date || null,
    initials: r.initials || null,
    description: r.description || "",
    is_locked: Boolean(r.is_locked),
    pdf_path: r.pdf_path || null,
    committed_at: r.committed_at || null,
    committed_by: r.committed_by || null,
    created_at: r.created_at || null,
  };
}

function drawingToDict(d, includeRelations = false) {
  const result = {
    id: d.id,
    project_id: d.project_id,
    created_by: d.created_by,
    drawing_number: d.drawing_number,
    mw_number: d.mw_number,
    title: d.title,
    revision: d.revision,
    level: d.level,
    location: d.location,
    arch_ref: d.arch_ref,
    item_description: d.item_description,
    scale: d.scale,
    paper_size: d.paper_size || null,
    page_number: d.page_number,
    total_pages: d.total_pages,
    page_count: d.page_count || 1,
    status: d.status || null,
    for_client_review: Boolean(d.for_client_review),
    for_production: Boolean(d.for_production),
    qty: d.qty ?? 1,
    bom_generated_at: d.bom_generated_at || null,
    created_at: d.created_at || null,
    updated_at: d.updated_at || null,
  };
  if (includeRelations) {
    result.svg_data = d.svg_data ?? null;
    result.revisions = store.revisions
      .filter((r) => r.drawing_id === d.id)
      .sort((a, b) => a.revision_number.localeCompare(b.revision_number))
      .map(revisionToDict);
    result.products = store.drawingProducts
      .filter((p) => p.drawing_id === d.id && p.is_active)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
      .map((p) => {
        const lib = store.libraryProducts.find((lp) => lp.id === p.product_id);
        return {
          ...p,
          name: p.label || lib?.name || "Product",
          product_name: lib?.name || "Product",
          product_code: lib?.code || "",
          svg_type: lib?.svg_type || "base_door",
          category: lib?.category || "",
          subcategory: lib?.subcategory || "",
        };
      });
  }
  return result;
}

function updateTotalPages(projectId) {
  const drawings = store.drawings
    .filter((d) => d.project_id === projectId)
    .sort((a, b) => a.id - b.id);
  const total = drawings.length;
  drawings.forEach((d, idx) => {
    d.page_number = idx + 1;
    d.total_pages = total;
  });
}

function removeDrawingCascade(drawingId) {
  store.drawings = store.drawings.filter((d) => d.id !== drawingId);
  store.revisions = store.revisions.filter((r) => r.drawing_id !== drawingId);
  store.drawingProducts = store.drawingProducts.filter(
    (p) => p.drawing_id !== drawingId
  );
  store.bomProducts = store.bomProducts.filter((b) => b.drawing_id !== drawingId);
  store.bomHardware = store.bomHardware.filter((b) => b.drawing_id !== drawingId);
  store.bomSheetGoods = store.bomSheetGoods.filter(
    (b) => b.drawing_id !== drawingId
  );
  store.bomEdgeBand = store.bomEdgeBand.filter((b) => b.drawing_id !== drawingId);
  store.bomParts = store.bomParts.filter((b) => b.drawing_id !== drawingId);
}

router.post("/drawings", requireAuth, (req, res) => {
  const data = req.body || {};
  const projectId = Number(data.project_id);
  const project = loadOwnedProject(projectId, req.user, res);
  if (!project) return;
  if (!checkNotViewer(req.user, "create drawings", res)) return;

  const drawingNumber = String(data.drawing_number || "").toUpperCase();
  if (!DRAWING_NUMBER_RE.test(drawingNumber)) {
    return res
      .status(400)
      .json({ detail: "Drawing number must be D + 4 digits (e.g. D9501)" });
  }

  const existingDrawing = store.drawings.find(
    (d) => d.project_id === projectId && d.drawing_number === drawingNumber
  );
  if (existingDrawing) {
    const hasCommits = store.revisions.some(
      (r) => r.drawing_id === existingDrawing.id && r.is_locked
    );
    if (hasCommits) {
      return res.status(400).json({
        detail: `Drawing ${drawingNumber} has committed revisions and cannot be replaced. Use + Rev to add a new revision.`,
      });
    }
    removeDrawingCascade(existingDrawing.id);
  }

  const mwTrimmed = (data.mw_number || "").trim();
  if (mwTrimmed) {
    const existingMw = store.drawings.find(
      (d) => d.project_id === projectId && d.mw_number === mwTrimmed
    );
    if (existingMw) {
      const hasCommits = store.revisions.some(
        (r) => r.drawing_id === existingMw.id && r.is_locked
      );
      if (hasCommits) {
        return res.status(400).json({
          detail: `MW# ${data.mw_number} is already used by drawing ${existingMw.drawing_number} which has committed revisions. Cannot replace.`,
        });
      }
      removeDrawingCascade(existingMw.id);
    }
  }

  const paperSize = data.paper_size || "Arch_D";
  if (!VALID_PAPER_SIZES.has(paperSize)) {
    return res
      .status(400)
      .json({ detail: `Invalid paper_size: ${paperSize}` });
  }

  const existingCount = store.drawings.filter(
    (d) => d.project_id === projectId
  ).length;
  const pageNumber = existingCount + 1;
  const ts = nowIso();

  const drawing = {
    id: getNextId("drawings"),
    project_id: projectId,
    created_by: req.user.id,
    drawing_number: drawingNumber,
    mw_number: data.mw_number || "",
    title: data.title || "",
    revision: "00",
    level: data.level || "",
    location: data.location || "",
    arch_ref: data.arch_ref || "",
    item_description: data.item_description || "",
    scale: data.scale || "1:20",
    paper_size: paperSize,
    page_number: pageNumber,
    total_pages: pageNumber,
    page_count: Number(data.page_count) || 1,
    svg_data: null,
    status: "draft",
    for_client_review: false,
    for_production: false,
    qty: 1,
    bom_generated_at: null,
    created_at: ts,
    updated_at: null,
  };
  store.drawings.push(drawing);

  store.revisions.push({
    id: getNextId("revisions"),
    drawing_id: drawing.id,
    revision_number: "00",
    date: null,
    initials: null,
    description: "Initial",
    is_locked: false,
    pdf_path: null,
    committed_at: null,
    committed_by: null,
    created_at: ts,
  });

  updateTotalPages(projectId);
  res.json({ status: "ok", drawing: drawingToDict(drawing) });
});

router.get("/drawings/project/:projectId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!loadProjectForRead(projectId, req.user, res)) return;
  const drawings = store.drawings
    .filter((d) => d.project_id === projectId)
    .sort((a, b) => a.page_number - b.page_number);
  res.json({ status: "ok", drawings: drawings.map((d) => drawingToDict(d)) });
});

router.get("/drawings/:id", requireAuth, (req, res) => {
  const drawing = loadDrawingForRead(Number(req.params.id), req.user, res);
  if (!drawing) return;
  res.json({ status: "ok", drawing: drawingToDict(drawing, true) });
});

router.put("/drawings/:id", requireAuth, (req, res) => {
  const drawing = loadOwnedDrawing(Number(req.params.id), req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "edit drawings", res)) return;

  const updates = req.body || {};
  if (updates.paper_size !== undefined && updates.paper_size !== null) {
    if (!VALID_PAPER_SIZES.has(updates.paper_size)) {
      return res.status(400).json({ detail: "Invalid paper_size" });
    }
    drawing.paper_size = updates.paper_size;
  }
  if (updates.status !== undefined && updates.status !== null) {
    if (!VALID_STATUSES.has(updates.status)) {
      return res.status(400).json({ detail: "Invalid status" });
    }
    drawing.status = updates.status;
  }

  const fields = [
    "drawing_number",
    "title",
    "revision",
    "level",
    "location",
    "arch_ref",
    "item_description",
    "scale",
    "svg_data",
    "for_client_review",
    "for_production",
    "qty",
    "page_count",
  ];
  for (const field of fields) {
    if (updates[field] !== undefined && updates[field] !== null) {
      drawing[field] = updates[field];
    }
  }
  drawing.updated_at = nowIso();
  res.json({ status: "ok", drawing: drawingToDict(drawing) });
});

router.delete("/drawings/:id", requireAuth, (req, res) => {
  const drawingId = Number(req.params.id);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "delete drawings", res)) return;

  const projectId = drawing.project_id;
  removeDrawingCascade(drawingId);
  updateTotalPages(projectId);
  res.json({ status: "ok", message: `Drawing ${drawingId} deleted` });
});

router.post("/drawings/:id/commit", requireAuth, (req, res) => {
  const drawingId = Number(req.params.id);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "commit drawing revisions", res)) return;

  const currentRev = store.revisions.find(
    (r) =>
      r.drawing_id === drawingId &&
      !r.is_locked &&
      r.revision_number === drawing.revision
  );
  if (!currentRev) {
    return res
      .status(400)
      .json({ detail: "No unlocked revision found to commit" });
  }

  const project = store.projects.find((p) => p.id === drawing.project_id);
  const relPath = pdfStoragePath(
    project ? project.project_number : "0",
    drawing.level || "general",
    drawing.drawing_number,
    drawing.revision
  );

  const now = nowIso();
  currentRev.is_locked = true;
  currentRev.pdf_path = relPath;
  currentRev.committed_at = now;
  currentRev.committed_by = req.user.id;
  currentRev.description = (req.body && req.body.description) || currentRev.description;
  currentRev.date = now.slice(0, 10);

  const nextRev = nextRevisionNumber(drawing.revision);
  drawing.revision = nextRev;
  drawing.status = "submittal_pending";
  drawing.updated_at = now;

  store.revisions.push({
    id: getNextId("revisions"),
    drawing_id: drawingId,
    revision_number: nextRev,
    date: null,
    initials: null,
    description: "",
    is_locked: false,
    pdf_path: null,
    committed_at: null,
    committed_by: null,
    created_at: now,
  });

  res.json({
    status: "ok",
    message: `Revision ${currentRev.revision_number} committed. Drawing is now Rev ${nextRev}.`,
    committed_rev: revisionToDict(currentRev),
    drawing: drawingToDict(drawing, true),
  });
});

router.post("/drawings/:id/submit", requireAuth, (req, res) => {
  const drawing = loadOwnedDrawing(Number(req.params.id), req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "submit drawings to a client", res)) return;

  if (drawing.status !== "submittal_pending") {
    return res.status(400).json({
      detail: `Drawing must be in submittal_pending status to submit. Current: ${drawing.status}`,
    });
  }

  drawing.status = "submitted";
  drawing.updated_at = nowIso();
  res.json({ status: "ok", drawing: drawingToDict(drawing) });
});

router.post("/drawings/:id/final-commit", requireAuth, (req, res) => {
  const drawingId = Number(req.params.id);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "finalize drawings", res)) return;

  if (drawing.status !== "submitted" && drawing.status !== "approved") {
    return res.status(400).json({
      detail: `Drawing must be submitted or approved to final commit. Current: ${drawing.status}`,
    });
  }

  const now = nowIso();
  const currentRev = store.revisions.find(
    (r) =>
      r.drawing_id === drawingId &&
      r.revision_number === drawing.revision &&
      !r.is_locked
  );
  if (currentRev) {
    const project = store.projects.find((p) => p.id === drawing.project_id);
    currentRev.is_locked = true;
    currentRev.pdf_path = pdfStoragePath(
      project ? project.project_number : "0",
      drawing.level || "general",
      drawing.drawing_number,
      drawing.revision
    );
    currentRev.committed_at = now;
    currentRev.committed_by = req.user.id;
    currentRev.description = (req.body && req.body.description) || "Final Release";
    currentRev.date = now.slice(0, 10);
  }

  drawing.status = "issued";
  drawing.for_production = true;
  drawing.updated_at = now;

  res.json({
    status: "ok",
    message: `Drawing ${drawing.drawing_number} Rev ${drawing.revision} is now Final Release.`,
    drawing: drawingToDict(drawing, true),
  });
});

export default router;
