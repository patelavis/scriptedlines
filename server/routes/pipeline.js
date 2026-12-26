import crypto from "node:crypto";
import { Router } from "express";
import { store, nowIso } from "../store.js";
import { requireAuth, checkSameCompany, checkNotViewer } from "../auth.js";
import { getGeminiClient } from "../gemini.js";

const router = Router();

const PIPELINE_STAGES = [
  "requirements",
  "drafting",
  "compliance",
  "client_review",
  "revisions",
  "final_approved",
];

function makeId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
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

function loadProjectForWrite(projectId, user, res) {
  const project = store.projects.find((p) => p.id === projectId);
  if (!project) {
    res.status(404).json({ detail: "Project not found" });
    return null;
  }
  if (project.company_id !== user.company_id) {
    if (user.role === "scriptedlines_admin") {
      res.status(403).json({
        detail: "ScriptedLines admins have read-only access outside their own company.",
      });
      return null;
    }
    res.status(404).json({ detail: "Not found" });
    return null;
  }
  if (!checkNotViewer(user, "modify project pipeline", res)) return null;
  return project;
}

function getMainCadDoc(projectId) {
  return (
    store.cadcraftDocs.find((d) => d.project_id === projectId && !d.drawing_id) ||
    store.cadcraftDocs.find((d) => d.project_id === projectId) ||
    null
  );
}

function ensurePipeline(project) {
  let pipe = store.pipelines.find((p) => p.project_id === project.id);
  if (!pipe) {
    const createdAt = nowIso();
    pipe = {
      project_id: project.id,
      stage: "requirements",
      requirements: {
        summary: project.description || "",
        deliverables: [
          "Architectural plan & elevation CAD package",
          "Material & hardware submittal schedule",
          "Shop drawings with linear dimensions & callouts",
          "Compliance certification package",
        ],
        rooms: [],
        target_date: project.scheduled_completion_date || "",
        standards: {
          leed: Boolean(project.compliance_leed),
          fsc: Boolean(project.compliance_fsc),
          fr: Boolean(project.compliance_fr),
          carb_p2: true,
          exterior_grade: false,
        },
        updated_at: createdAt,
      },
      versions: [],
      checklist: [
        {
          id: makeId("chk"),
          standard: "LEED",
          title: "Low-emitting adhesives & VOC declaration",
          status: "pending",
          evidence_ref: "",
          notes: "Required for LEED v4.1 EQ Low-Emitting Materials credit.",
        },
        {
          id: makeId("chk"),
          standard: "FSC",
          title: "FSC Chain-of-Custody invoice / CoC certificate #",
          status: "pending",
          evidence_ref: "",
          notes: "Match core substrate codes against certified supplier certificate.",
        },
        {
          id: makeId("chk"),
          standard: "FR",
          title: "ASTM E84 / CAN-ULC S102 Class A Flame Spread report",
          status: "pending",
          evidence_ref: "",
          notes: "Required for corridors, lobbies, and public assembly millwork.",
        },
        {
          id: makeId("chk"),
          standard: "CARB_P2",
          title: "EPA TSCA Title VI / CARB Phase 2 panel compliance",
          status: "pending",
          evidence_ref: "",
          notes: "Composite wood core formaldehyde emission compliance.",
        },
        {
          id: makeId("chk"),
          standard: "CAD",
          title: "Title block, scale, and linear dimensions verified",
          status: "pending",
          evidence_ref: "",
          notes: "All shop drawing dimensions cross-checked prior to client issue.",
        },
      ],
      feedback: [],
      approvals: {
        draftsman_ready: null,
        internal_qa: null,
        compliance_verified: null,
        client_signoff: null,
        final_release: null,
      },
      locked: false,
      audit_log: [
        {
          id: makeId("aud"),
          at: createdAt,
          actor: "System",
          role: "system",
          action: "Pipeline initialized for project",
          detail: `Tracking standards: ${[
            project.compliance_leed && "LEED",
            project.compliance_fsc && "FSC",
            project.compliance_fr && "FR",
          ]
            .filter(Boolean)
            .join(", ") || "General AWI"}`,
        },
      ],
      updated_at: createdAt,
    };
    store.pipelines.push(pipe);
  }
  return pipe;
}

// Deterministic real compliance audit across cores, CAD entities, and checklist items
function evaluateCompliance(project, pipe) {
  const standards = pipe.requirements?.standards || {};
  const projectCoreLinks = store.projectCores.filter((pc) => pc.project_id === project.id);
  const resolvedCores = projectCoreLinks
    .map((pc) => store.libraryCores.find((c) => c.id === pc.core_id || c.code === pc.core_code))
    .filter(Boolean);
  const projectLamLinks = store.projectLaminates.filter((pl) => pl.project_id === project.id);
  const cadDoc = getMainCadDoc(project.id);
  const entities = cadDoc?.entities || [];

  const checks = [];

  const pushCheck = (code, label, required, status, detail, fixHint = "") => {
    checks.push({ code, label, required, status, detail, fixHint });
  };

  // Core substrate checks for each enabled standard
  const stdMeta = [
    { key: "leed", code: "LEED", field: "leed", label: "LEED v4.1 Low-Emitting Cores" },
    { key: "fsc", code: "FSC", field: "fsc", label: "FSC Chain-of-Custody Cores" },
    { key: "fr", code: "FR", field: "fr_rated", label: "Fire-Rated (Class A) Cores" },
    { key: "carb_p2", code: "CARB_P2", field: "carb_p2", label: "CARB P2 / TSCA Title VI Cores" },
    { key: "exterior_grade", code: "EXT", field: "exterior_grade", label: "Exterior-Grade Moisture Cores" },
  ];

  for (const s of stdMeta) {
    const req = Boolean(standards[s.key]);
    if (!req) {
      pushCheck(s.code, s.label, false, "not_required", "Standard not enabled in Requirements.");
      continue;
    }
    if (resolvedCores.length === 0) {
      pushCheck(
        s.code,
        s.label,
        true,
        "warn",
        `No core substrates assigned yet in Project Setup.`,
        `Open Project Setup → Core Substrates and assign a ${s.code}-compliant core.`
      );
      continue;
    }
    const failing = resolvedCores.filter((c) => !c[s.field]);
    if (failing.length === 0) {
      pushCheck(
        s.code,
        s.label,
        true,
        "pass",
        `All ${resolvedCores.length} selected core substrate(s) meet ${s.code}.`
      );
    } else {
      pushCheck(
        s.code,
        s.label,
        true,
        "fail",
        `${failing.length} non-compliant core(s): ${failing.map((c) => c.code).join(", ")}.`,
        `Replace non-compliant core(s) with ${s.code}-rated substrates in Project Setup.`
      );
    }
  }

  // Laminates selected check
  pushCheck(
    "MATERIALS",
    "Laminate / Finish Schedule",
    true,
    projectLamLinks.length > 0 ? "pass" : "warn",
    projectLamLinks.length > 0
      ? `${projectLamLinks.length} laminate finish(es) attached to project.`
      : "No laminates assigned yet.",
    "Assign Formica laminate finishes inside Project Setup."
  );

  // CADCraft shop drawing quality checks
  const hasGeometry = entities.some((e) => ["line", "rect", "polyline", "circle", "arc", "ellipse"].includes(e.type));
  const hasDims = entities.some((e) => e.type === "dim" || e.layer === "DIMENSIONS");
  const hasNotes = entities.some((e) => e.type === "text" || e.layer === "ANNOTATIONS");

  pushCheck(
    "CAD_GEOM",
    "CAD Geometry Present",
    true,
    hasGeometry ? "pass" : "warn",
    hasGeometry
      ? `${entities.length} entity(s) in active CADCraft sheet.`
      : "CADCraft sheet has no drafted geometry yet.",
    "Draw or import a ScriptedLines drawing in the CADCraft Studio tab."
  );
  pushCheck(
    "CAD_DIM",
    "Linear Dimensions Verified",
    true,
    hasDims ? "pass" : "warn",
    hasDims ? "Dimensions found on DIMENSIONS layer." : "Missing dimension lines on CAD sheet.",
    "Use DIM tool or AI Co-Drafter to add linear dimensions."
  );
  pushCheck(
    "CAD_NOTE",
    "Callouts & Annotations",
    false,
    hasNotes ? "pass" : "warn",
    hasNotes ? "Text annotations found." : "No text labels/callouts found yet.",
    "Add material/elevation tags on ANNOTATIONS layer."
  );

  // Checklist completion check for active standards
  const relevantChecklist = pipe.checklist.filter((item) => {
    if (item.standard === "CAD") return true;
    if (item.standard === "LEED") return Boolean(standards.leed);
    if (item.standard === "FSC") return Boolean(standards.fsc);
    if (item.standard === "FR") return Boolean(standards.fr);
    if (item.standard === "CARB_P2") return Boolean(standards.carb_p2);
    return true;
  });
  const verifiedItems = relevantChecklist.filter((i) => i.status === "verified").length;
  pushCheck(
    "CHECKLIST",
    "Evidence Checklist Sign-Off",
    true,
    relevantChecklist.length > 0 && verifiedItems === relevantChecklist.length
      ? "pass"
      : verifiedItems > 0
      ? "warn"
      : "fail",
    `${verifiedItems} of ${relevantChecklist.length} required compliance items verified.`,
    "Attach certificate/report references and mark items Verified."
  );

  const requiredChecks = checks.filter((c) => c.required);
  const scorePts = requiredChecks.reduce(
    (acc, c) => acc + (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0),
    0
  );
  const score = requiredChecks.length ? Math.round((scorePts / requiredChecks.length) * 100) : 100;
  const failCount = requiredChecks.filter((c) => c.status === "fail").length;

  return {
    score,
    ready: failCount === 0 && score >= 80,
    failCount,
    coresEvaluated: resolvedCores.length,
    laminatesEvaluated: projectLamLinks.length,
    checks,
  };
}

function summarizeEntity(e) {
  if (!e) return "";
  return JSON.stringify({
    type: e.type,
    layer: e.layer,
    x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
    x: e.x, y: e.y, width: e.width, height: e.height,
    cx: e.cx, cy: e.cy, r: e.r, text: e.text,
  });
}

function computeVersionDiff(vA, vB) {
  const entsA = Array.isArray(vA.snapshot?.entities) ? vA.snapshot.entities : [];
  const entsB = Array.isArray(vB.snapshot?.entities) ? vB.snapshot.entities : [];
  const mapA = new Map(entsA.map((e) => [e.id, e]));
  const mapB = new Map(entsB.map((e) => [e.id, e]));

  const added = [];
  const removed = [];
  const modified = [];

  for (const [id, eb] of mapB.entries()) {
    if (!mapA.has(id)) {
      added.push({ id, type: eb.type, layer: eb.layer, text: eb.text });
    } else if (summarizeEntity(mapA.get(id)) !== summarizeEntity(eb)) {
      modified.push({ id, type: eb.type, layer: eb.layer, before: mapA.get(id), after: eb });
    }
  }
  for (const [id, ea] of mapA.entries()) {
    if (!mapB.has(id)) {
      removed.push({ id, type: ea.type, layer: ea.layer, text: ea.text });
    }
  }

  const layersA = new Set((vA.snapshot?.layers || []).map((l) => l.name));
  const layersB = new Set((vB.snapshot?.layers || []).map((l) => l.name));
  const layersAdded = [...layersB].filter((n) => !layersA.has(n));
  const layersRemoved = [...layersA].filter((n) => !layersB.has(n));

  return {
    from: { id: vA.id, label: vA.label, entityCount: entsA.length, complianceScore: vA.compliance_score },
    to: { id: vB.id, label: vB.label, entityCount: entsB.length, complianceScore: vB.compliance_score },
    added,
    removed,
    modified,
    layersAdded,
    layersRemoved,
    complianceDelta: (vB.compliance_score || 0) - (vA.compliance_score || 0),
  };
}

function appendAudit(pipe, user, action, detail = "") {
  pipe.audit_log.unshift({
    id: makeId("aud"),
    at: nowIso(),
    actor: user?.full_name || user?.email || "User",
    role: user?.role || "user",
    action,
    detail,
  });
  pipe.updated_at = nowIso();
}

// ── GET /api/pipeline/:projectId ─────────────────────────────
router.get("/pipeline/:projectId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForRead(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const compliance = evaluateCompliance(project, pipe);
  const reviewPackages = store.reviewPackages
    .filter((rp) => rp.project_id === projectId)
    .map((rp) => ({
      id: rp.id,
      token: rp.token,
      version_label: rp.version_label,
      client_name: rp.client_name,
      client_email: rp.client_email,
      message: rp.message,
      status: rp.status,
      sent_by: rp.sent_by,
      sent_at: rp.sent_at,
      decided_at: rp.decided_at,
      decided_by: rp.decided_by,
      decision_note: rp.decision_note,
    }))
    .sort((a, b) => (a.sent_at < b.sent_at ? 1 : -1));

  res.json({
    status: "ok",
    stages: PIPELINE_STAGES,
    pipeline: pipe,
    compliance,
    reviewPackages,
    project: {
      id: project.id,
      project_name: project.project_name,
      client_name: project.client_name,
      client_email: project.client_email,
      standard: project.standard,
      project_grade: project.project_grade,
    },
  });
});

// ── PUT /api/pipeline/:projectId/requirements ────────────────
router.put("/pipeline/:projectId/requirements", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  if (pipe.locked) {
    return res.status(409).json({ detail: "Project is Final Released and locked. Create a new revision to edit." });
  }

  const body = req.body || {};
  const stds = body.standards || pipe.requirements.standards;
  pipe.requirements = {
    summary: typeof body.summary === "string" ? body.summary : pipe.requirements.summary,
    deliverables: Array.isArray(body.deliverables) ? body.deliverables.filter(Boolean) : pipe.requirements.deliverables,
    rooms: Array.isArray(body.rooms) ? body.rooms : pipe.requirements.rooms,
    target_date: typeof body.target_date === "string" ? body.target_date : pipe.requirements.target_date,
    standards: {
      leed: Boolean(stds.leed),
      fsc: Boolean(stds.fsc),
      fr: Boolean(stds.fr),
      carb_p2: Boolean(stds.carb_p2),
      exterior_grade: Boolean(stds.exterior_grade),
    },
    updated_at: nowIso(),
  };

  // Sync top-level project compliance flags so rest of ScriptedLines matches
  project.compliance_leed = pipe.requirements.standards.leed;
  project.compliance_fsc = pipe.requirements.standards.fsc;
  project.compliance_fr = pipe.requirements.standards.fr;
  if (pipe.stage === "requirements") pipe.stage = "drafting";

  appendAudit(pipe, req.user, "Requirements & compliance standards updated",
    Object.entries(pipe.requirements.standards)
      .filter(([, v]) => v)
      .map(([k]) => k.toUpperCase())
      .join(", ") || "None"
  );

  res.json({
    status: "ok",
    pipeline: pipe,
    compliance: evaluateCompliance(project, pipe),
  });
});

// ── POST /api/pipeline/:projectId/generate-requirements ──────
const REQ_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    deliverables: { type: "array", items: { type: "string" } },
    rooms: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          scope: { type: "string" },
          estimated_units: { type: "number" },
        },
        required: ["name", "scope"],
      },
    },
    checklist_items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          standard: { type: "string", enum: ["LEED", "FSC", "FR", "CARB_P2", "CAD"] },
          title: { type: "string" },
          notes: { type: "string" },
        },
        required: ["standard", "title"],
      },
    },
  },
  required: ["summary", "deliverables", "rooms", "checklist_items"],
};

router.post("/pipeline/:projectId/generate-requirements", requireAuth, async (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      detail: "AI requirements generator is not configured yet. Please add your GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  const pipe = ensurePipeline(project);
  const prompt = String(req.body?.prompt || project.description || project.project_name).trim();
  const activeStandards = Object.entries(pipe.requirements.standards)
    .filter(([, v]) => v)
    .map(([k]) => k.toUpperCase())
    .join(", ");

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: `You are a senior architectural millwork project manager & compliance engineer (AWI / NAAWS). Generate structured project requirements, room scopes, shop-drawing deliverables, and compliance checklist items for standards: ${activeStandards || "AWI standard"}. Respond strictly in JSON matching the schema.`,
      input: `PROJECT: ${project.project_name} (${project.project_grade || "Commercial"}, ${project.standard || "AWI"})\nCLIENT: ${project.client_name || "TBD"}\nBRIEF: ${prompt}`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: REQ_SCHEMA,
      },
      generation_config: { thinking_level: "low" },
    });

    const parsed = JSON.parse(interaction.output_text || "{}");
    pipe.requirements.summary = parsed.summary || pipe.requirements.summary;
    if (Array.isArray(parsed.deliverables) && parsed.deliverables.length) {
      pipe.requirements.deliverables = parsed.deliverables;
    }
    if (Array.isArray(parsed.rooms)) pipe.requirements.rooms = parsed.rooms;
    if (Array.isArray(parsed.checklist_items)) {
      for (const item of parsed.checklist_items) {
        if (!pipe.checklist.some((c) => c.title.toLowerCase() === item.title.toLowerCase())) {
          pipe.checklist.push({
            id: makeId("chk"),
            standard: item.standard,
            title: item.title,
            status: "pending",
            evidence_ref: "",
            notes: item.notes || "",
          });
        }
      }
    }
    pipe.requirements.updated_at = nowIso();
    appendAudit(pipe, req.user, "AI generated requirements & compliance checklist", prompt.slice(0, 80));

    res.json({
      status: "ok",
      pipeline: pipe,
      compliance: evaluateCompliance(project, pipe),
    });
  } catch (err) {
    const status = err?.status || err?.statusCode || 500;
    const msg = String(err?.message || "AI generation failed");
    if (status === 403 || (status === 400 && /api.?key/i.test(msg))) {
      return res.status(403).json({ detail: "Invalid or unauthorized Gemini API key. Check Settings > Secrets." });
    }
    if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      return res.status(429).json({ detail: "AI quota reached. Check your Gemini API key plan in Settings > Secrets." });
    }
    res.status(502).json({ detail: `AI requirements error: ${msg}` });
  }
});

// ── POST /api/pipeline/:projectId/versions ───────────────────
router.post("/pipeline/:projectId/versions", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const cadDoc = getMainCadDoc(projectId);
  const entities = cadDoc ? JSON.parse(JSON.stringify(cadDoc.entities || [])) : [];
  const layers = cadDoc ? JSON.parse(JSON.stringify(cadDoc.layers || [])) : [];
  const compliance = evaluateCompliance(project, pipe);

  const kind = req.body?.kind || "draft"; // draft | review | final
  const idx = pipe.versions.length + 1;
  const label =
    (typeof req.body?.label === "string" && req.body.label.trim()) ||
    (kind === "draft" ? `v0.${idx} Draft` : `Rev ${String(Math.max(0, idx - 1)).padStart(2, "0")}`);
  const summary = String(req.body?.summary || `Snapshot saved (${entities.length} entities)`).trim();

  const version = {
    id: makeId("ver"),
    label,
    kind,
    summary,
    author: req.user.full_name || req.user.email,
    author_role: req.user.role,
    created_at: nowIso(),
    compliance_score: compliance.score,
    entity_count: entities.length,
    snapshot: {
      name: cadDoc?.name || `Project-${projectId}.dxf`,
      units: cadDoc?.units || "mm",
      layers,
      entities,
    },
  };

  pipe.versions.push(version);
  appendAudit(pipe, req.user, `Saved version ${label}`, summary);

  res.status(201).json({
    status: "ok",
    version,
    pipeline: pipe,
    compliance,
  });
});

// ── GET /api/pipeline/:projectId/versions/:vA/diff/:vB ───────
router.get("/pipeline/:projectId/versions/:vA/diff/:vB", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForRead(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const vA = pipe.versions.find((v) => v.id === req.params.vA);
  const vB = pipe.versions.find((v) => v.id === req.params.vB);
  if (!vA || !vB) return res.status(404).json({ detail: "Version snapshot not found." });

  res.json({ status: "ok", diff: computeVersionDiff(vA, vB) });
});

// ── POST /api/pipeline/:projectId/versions/:versionId/restore ─
router.post("/pipeline/:projectId/versions/:versionId/restore", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  if (pipe.locked) return res.status(409).json({ detail: "Final Released project is locked." });

  const version = pipe.versions.find((v) => v.id === req.params.versionId);
  if (!version) return res.status(404).json({ detail: "Version not found." });

  const key = `${projectId}:main`;
  let doc = store.cadcraftDocs.find((d) => d.key === key);
  if (!doc) {
    doc = {
      key,
      project_id: projectId,
      drawing_id: null,
      name: version.snapshot.name,
      units: version.snapshot.units || "mm",
      active_layer: "0",
      layers: [],
      entities: [],
      updated_at: nowIso(),
    };
    store.cadcraftDocs.push(doc);
  }
  doc.layers = JSON.parse(JSON.stringify(version.snapshot.layers || []));
  doc.entities = JSON.parse(JSON.stringify(version.snapshot.entities || []));
  doc.updated_at = nowIso();

  appendAudit(pipe, req.user, `Restored CADCraft to ${version.label}`, `${doc.entities.length} entities restored`);
  res.json({ status: "ok", doc, pipeline: pipe, compliance: evaluateCompliance(project, pipe) });
});

// ── Compliance Checklist CRUD ────────────────────────────────
router.post("/pipeline/:projectId/compliance/checklist", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const title = String(req.body?.title || "").trim();
  if (!title) return res.status(400).json({ detail: "Checklist item title is required." });

  const item = {
    id: makeId("chk"),
    standard: String(req.body?.standard || "CAD").toUpperCase(),
    title,
    status: "pending",
    evidence_ref: String(req.body?.evidence_ref || "").trim(),
    notes: String(req.body?.notes || "").trim(),
  };
  pipe.checklist.push(item);
  appendAudit(pipe, req.user, `Added compliance item (${item.standard})`, title);
  res.status(201).json({ status: "ok", item, pipeline: pipe, compliance: evaluateCompliance(project, pipe) });
});

router.patch("/pipeline/:projectId/compliance/checklist/:itemId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const item = pipe.checklist.find((i) => i.id === req.params.itemId);
  if (!item) return res.status(404).json({ detail: "Checklist item not found." });

  if (["pending", "in_review", "verified", "waived"].includes(req.body?.status)) {
    item.status = req.body.status;
  }
  if (typeof req.body?.evidence_ref === "string") item.evidence_ref = req.body.evidence_ref.trim();
  if (typeof req.body?.notes === "string") item.notes = req.body.notes.trim();

  appendAudit(pipe, req.user, `Compliance item ${item.status}: ${item.title}`, item.evidence_ref);
  res.json({ status: "ok", item, pipeline: pipe, compliance: evaluateCompliance(project, pipe) });
});

// ── POST /api/pipeline/:projectId/send-to-client ─────────────
router.post("/pipeline/:projectId/send-to-client", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const cadDoc = getMainCadDoc(projectId);
  const compliance = evaluateCompliance(project, pipe);

  let version = pipe.versions.find((v) => v.id === req.body?.version_id);
  if (!version) {
    // Auto-create a frozen client-review snapshot if none specified
    const entities = cadDoc ? JSON.parse(JSON.stringify(cadDoc.entities || [])) : [];
    const layers = cadDoc ? JSON.parse(JSON.stringify(cadDoc.layers || [])) : [];
    const revNum = String(pipe.versions.filter((v) => v.kind === "review").length).padStart(2, "0");
    version = {
      id: makeId("ver"),
      label: `Rev ${revNum} — Client Review`,
      kind: "review",
      summary: String(req.body?.message || "Issued for client review & feedback.").trim(),
      author: req.user.full_name || req.user.email,
      author_role: req.user.role,
      created_at: nowIso(),
      compliance_score: compliance.score,
      entity_count: entities.length,
      snapshot: {
        name: cadDoc?.name || `Project-${projectId}.dxf`,
        units: cadDoc?.units || "mm",
        layers,
        entities,
      },
    };
    pipe.versions.push(version);
  }

  const token = crypto.randomBytes(18).toString("base64url");
  const pkg = {
    id: makeId("pkg"),
    token,
    project_id: projectId,
    company_id: project.company_id,
    project_name: project.project_name,
    version_id: version.id,
    version_label: version.label,
    client_name: String(req.body?.client_name || project.client_name || "Client").trim(),
    client_email: String(req.body?.client_email || project.client_email || "").trim(),
    message: String(req.body?.message || "Please review the attached drawing and compliance summary.").trim(),
    status: "awaiting_client",
    sent_by: req.user.full_name || req.user.email,
    sent_at: nowIso(),
    decided_at: null,
    decided_by: null,
    decision_note: "",
    snapshot: JSON.parse(JSON.stringify(version.snapshot)),
    compliance_snapshot: compliance,
    standards: { ...pipe.requirements.standards },
    requirements_summary: pipe.requirements.summary,
  };

  store.reviewPackages.push(pkg);
  pipe.stage = "client_review";
  appendAudit(pipe, req.user, `Sent ${version.label} to client`, `${pkg.client_name}${pkg.client_email ? ` <${pkg.client_email}>` : ""}`);

  res.status(201).json({
    status: "ok",
    shareUrl: `/client-review/${token}`,
    reviewPackage: {
      id: pkg.id,
      token: pkg.token,
      version_label: pkg.version_label,
      client_name: pkg.client_name,
      client_email: pkg.client_email,
      status: pkg.status,
      sent_at: pkg.sent_at,
    },
    pipeline: pipe,
    compliance,
  });
});

// ── Client Feedback CRUD (Internal) ──────────────────────────
router.post("/pipeline/:projectId/feedback", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const comment = String(req.body?.comment || "").trim();
  if (!comment) return res.status(400).json({ detail: "Feedback text is required." });

  const entry = {
    id: makeId("fb"),
    author: String(req.body?.author || project.client_name || req.user.full_name || "Client").trim(),
    source: req.body?.source || "internal",
    comment,
    priority: ["low", "normal", "high"].includes(req.body?.priority) ? req.body.priority : "normal",
    status: "open",
    resolution_note: "",
    version_label: req.body?.version_label || pipe.versions.at(-1)?.label || "Current Draft",
    created_at: nowIso(),
    resolved_at: null,
  };
  pipe.feedback.unshift(entry);
  if (pipe.stage === "client_review") pipe.stage = "revisions";
  appendAudit(pipe, req.user, "Feedback logged", comment.slice(0, 80));

  res.status(201).json({ status: "ok", feedback: entry, pipeline: pipe });
});

router.patch("/pipeline/:projectId/feedback/:feedbackId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const item = pipe.feedback.find((f) => f.id === req.params.feedbackId);
  if (!item) return res.status(404).json({ detail: "Feedback item not found." });

  if (["open", "in_progress", "resolved"].includes(req.body?.status)) {
    item.status = req.body.status;
    if (item.status === "resolved") item.resolved_at = nowIso();
  }
  if (typeof req.body?.resolution_note === "string") item.resolution_note = req.body.resolution_note.trim();

  appendAudit(pipe, req.user, `Feedback marked ${item.status}`, item.comment.slice(0, 60));
  res.json({ status: "ok", feedback: item, pipeline: pipe });
});

// ── Approvals & Final Release Gates ──────────────────────────
router.post("/pipeline/:projectId/approvals", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForWrite(projectId, req.user, res);
  if (!project) return;

  const pipe = ensurePipeline(project);
  const action = String(req.body?.action || "");
  const note = String(req.body?.note || "").trim();
  const stamp = {
    by: req.user.full_name || req.user.email,
    role: req.user.role,
    at: nowIso(),
    note,
  };
  const compliance = evaluateCompliance(project, pipe);

  if (action === "draftsman_ready") {
    pipe.approvals.draftsman_ready = stamp;
    pipe.stage = "compliance";
    appendAudit(pipe, req.user, "Draftsman marked drawings ready for QA & compliance", note);
  } else if (action === "approve_internal") {
    if (!["owner", "admin"].includes(req.user.role)) {
      return res.status(403).json({ detail: "Only Owner or Company Admin can perform Internal QA Approval." });
    }
    pipe.approvals.internal_qa = stamp;
    appendAudit(pipe, req.user, "Internal QA approved", note);
  } else if (action === "verify_compliance") {
    if (compliance.failCount > 0) {
      return res.status(400).json({
        detail: `Cannot verify compliance while ${compliance.failCount} required check(s) are failing.`,
      });
    }
    pipe.approvals.compliance_verified = { ...stamp, score: compliance.score };
    appendAudit(pipe, req.user, `Compliance verified (${compliance.score}%)`, note);
  } else if (action === "final_release") {
    if (!["owner", "admin"].includes(req.user.role)) {
      return res.status(403).json({ detail: "Only Owner or Company Admin can issue Final Release." });
    }
    if (!pipe.approvals.internal_qa) {
      return res.status(400).json({ detail: "Internal QA approval is required before Final Release." });
    }
    pipe.approvals.final_release = stamp;
    pipe.stage = "final_approved";
    pipe.locked = true;
    // Mark project drawings as issued
    for (const d of store.drawings) {
      if (d.project_id === projectId) {
        d.status = "issued";
        d.for_production = true;
      }
    }
    appendAudit(pipe, req.user, "FINAL RELEASE ISSUED & LOCKED", note || "Approved for production");
  } else if (action === "unlock_new_revision") {
    if (!["owner", "admin"].includes(req.user.role)) {
      return res.status(403).json({ detail: "Only Owner or Company Admin can unlock a released project." });
    }
    pipe.locked = false;
    pipe.stage = "revisions";
    pipe.approvals.final_release = null;
    pipe.approvals.client_signoff = null;
    for (const d of store.drawings) {
      if (d.project_id === projectId && d.status === "issued") d.status = "review";
    }
    appendAudit(pipe, req.user, "Unlocked project for new revision cycle", note);
  } else {
    return res.status(400).json({ detail: `Unknown approval action "${action}".` });
  }

  res.json({ status: "ok", pipeline: pipe, compliance });
});

// ── PUBLIC CLIENT REVIEW PORTAL (token-authenticated) ────────
router.get("/client-review/:token", (req, res) => {
  const pkg = store.reviewPackages.find((rp) => rp.token === req.params.token);
  if (!pkg) return res.status(404).json({ detail: "Review link not found or expired." });

  const pipe = store.pipelines.find((p) => p.project_id === pkg.project_id);
  const publicFeedback = (pipe?.feedback || []).map((f) => ({
    id: f.id,
    author: f.author,
    source: f.source,
    comment: f.comment,
    status: f.status,
    version_label: f.version_label,
    created_at: f.created_at,
  }));

  res.json({
    status: "ok",
    package: {
      id: pkg.id,
      project_name: pkg.project_name,
      version_label: pkg.version_label,
      client_name: pkg.client_name,
      message: pkg.message,
      status: pkg.status,
      sent_by: pkg.sent_by,
      sent_at: pkg.sent_at,
      decided_at: pkg.decided_at,
      decided_by: pkg.decided_by,
      decision_note: pkg.decision_note,
      standards: pkg.standards,
      requirements_summary: pkg.requirements_summary,
      compliance: pkg.compliance_snapshot,
      snapshot: pkg.snapshot,
    },
    feedback: publicFeedback,
  });
});

router.post("/client-review/:token/feedback", (req, res) => {
  const pkg = store.reviewPackages.find((rp) => rp.token === req.params.token);
  if (!pkg) return res.status(404).json({ detail: "Review link not found." });

  const comment = String(req.body?.comment || "").trim().slice(0, 1200);
  const author = String(req.body?.author || pkg.client_name || "Client").trim().slice(0, 80);
  if (!comment) return res.status(400).json({ detail: "Please enter a comment." });

  const project = store.projects.find((p) => p.id === pkg.project_id);
  const pipe = project ? ensurePipeline(project) : null;
  if (!pipe) return res.status(404).json({ detail: "Project not found." });

  const entry = {
    id: makeId("fb"),
    author,
    source: "client_portal",
    comment,
    priority: "normal",
    status: "open",
    resolution_note: "",
    version_label: pkg.version_label,
    created_at: nowIso(),
    resolved_at: null,
  };
  pipe.feedback.unshift(entry);
  pipe.stage = "revisions";
  appendAudit(pipe, { full_name: author, role: "client" }, `Client comment on ${pkg.version_label}`, comment.slice(0, 80));

  res.status(201).json({ status: "ok", feedback: entry });
});

router.post("/client-review/:token/decision", (req, res) => {
  const pkg = store.reviewPackages.find((rp) => rp.token === req.params.token);
  if (!pkg) return res.status(404).json({ detail: "Review link not found." });

  const decision = req.body?.decision;
  if (!["approved", "changes_requested"].includes(decision)) {
    return res.status(400).json({ detail: "Invalid decision." });
  }
  const signer = String(req.body?.signer_name || pkg.client_name || "Client").trim().slice(0, 100);
  const note = String(req.body?.note || "").trim().slice(0, 1000);

  const project = store.projects.find((p) => p.id === pkg.project_id);
  const pipe = project ? ensurePipeline(project) : null;
  if (!pipe) return res.status(404).json({ detail: "Project not found." });

  pkg.status = decision;
  pkg.decided_at = nowIso();
  pkg.decided_by = signer;
  pkg.decision_note = note;

  if (decision === "approved") {
    pipe.approvals.client_signoff = { by: signer, role: "client", at: pkg.decided_at, note };
    appendAudit(pipe, { full_name: signer, role: "client" }, `Client APPROVED ${pkg.version_label}`, note);
  } else {
    pipe.stage = "revisions";
    if (note) {
      pipe.feedback.unshift({
        id: makeId("fb"),
        author: signer,
        source: "client_portal",
        comment: note,
        priority: "high",
        status: "open",
        resolution_note: "",
        version_label: pkg.version_label,
        created_at: nowIso(),
        resolved_at: null,
      });
    }
    appendAudit(pipe, { full_name: signer, role: "client" }, `Client REQUESTED CHANGES on ${pkg.version_label}`, note);
  }

  res.json({ status: "ok", packageStatus: pkg.status });
});

export default router;
