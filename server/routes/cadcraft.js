import { Router } from "express";
import { store, nowIso } from "../store.js";
import { requireAuth, checkSameCompany, checkNotViewer } from "../auth.js";
import { getGeminiClient } from "../gemini.js";

const router = Router();

function makeDefaultLayers() {
  return [
    { name: "0", color: "#e5e7eb", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1 },
    { name: "WALLS", color: "#60a5fa", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 2.2 },
    { name: "MILLWORK", color: "#34d399", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1.4 },
    { name: "DIMENSIONS", color: "#fbbf24", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 0.9 },
    { name: "ANNOTATIONS", color: "#c084fc", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1 },
    { name: "HIDDEN", color: "#94a3b8", visible: true, frozen: false, locked: false, linetype: "dashed", lineweight: 0.8 },
  ];
}

function makeDefaultDoc(projectId, drawingId = null) {
  return {
    key: `${projectId}:${drawingId || "main"}`,
    project_id: projectId,
    drawing_id: drawingId || null,
    name: drawingId ? `Drawing-${drawingId}.dxf` : `Project-${projectId}.dxf`,
    units: "mm",
    active_layer: "0",
    layers: makeDefaultLayers(),
    entities: [],
    updated_at: nowIso(),
  };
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
  if (!checkNotViewer(user, "edit CADCraft drawings", res)) return null;
  return project;
}

// Convert a ScriptedLines drawing (products + canvas shapes) into CADCraft entities
function buildEntitiesFromDrawing(drawing) {
  const scaleMatch = String(drawing.scale || "1:20").match(/1\s*:\s*([0-9.]+)/);
  const ratio = scaleMatch ? Number(scaleMatch[1]) || 20 : 20;
  const entities = [];
  let seq = 1;
  const batch = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const nextId = () => `sl_${drawing.id}_${batch}_${seq++}`;

  const products = store.drawingProducts.filter(
    (p) => p.drawing_id === drawing.id && p.is_active
  );

  for (const p of products) {
    const lib = store.libraryProducts.find((lp) => lp.id === p.product_id);
    const x = Math.round((Number(p.x) || 40) * ratio);
    const y = Math.round((Number(p.y) || 40) * ratio);
    const w = Number(p.width) || lib?.default_width || 600;
    const h = Number(p.height) || lib?.default_height || 870;
    // Flip Y so CAD coordinates feel natural (Y up)
    const yBot = 6000 - y - h;

    const tags = [
      (p.compliance_leed ?? lib?.compliance_leed) ? "LEED" : null,
      (p.compliance_fsc ?? lib?.compliance_fsc) ? "FSC" : null,
      (p.compliance_fr ?? lib?.compliance_fr) ? "FR" : null,
      (p.compliance_carb_p2 ?? lib?.compliance_carb_p2) ? "CARB-P2" : null,
    ].filter(Boolean);
    const coreCode = p.core_code || lib?.default_core_code || "";

    entities.push({
      id: nextId(),
      type: "rect",
      layer: "MILLWORK",
      color: "BYLAYER",
      linetype: "BYLAYER",
      x: x,
      y: yBot,
      width: w,
      height: h,
      meta: `${p.instance_code} · ${p.label || lib?.name || "Cabinet"}${coreCode ? ` · ${coreCode}` : ""}${tags.length ? ` [${tags.join("·")}]` : ""}`,
      productMeta: {
        product_id: p.product_id,
        drawing_product_id: p.id,
        code: lib?.code || "",
        name: p.label || lib?.name || "Cabinet",
        svg_type: lib?.svg_type || "base_door",
        width: w,
        height: h,
        depth: Number(p.depth) || lib?.default_depth || 600,
        doors: Number(p.doors) || 0,
        drawers: Number(p.drawers) || 0,
        shelves: Number(p.shelves) || 0,
        hinge_side: p.hinge_side || "",
        core_code: coreCode,
        laminate_code: p.exterior_finish || lib?.default_laminate_code || "",
        compliance_leed: Boolean(p.compliance_leed ?? lib?.compliance_leed),
        compliance_fsc: Boolean(p.compliance_fsc ?? lib?.compliance_fsc),
        compliance_fr: Boolean(p.compliance_fr ?? lib?.compliance_fr),
        compliance_carb_p2: Boolean(p.compliance_carb_p2 ?? lib?.compliance_carb_p2),
      },
    });

    // Draw doors / drawers inside cabinet elevation
    const doors = Number(p.doors) || 0;
    const drawers = Number(p.drawers) || 0;
    const toeKick = lib?.svg_type === "upper_door" || lib?.svg_type === "countertop" ? 0 : Math.min(100, h * 0.12);
    const bodyY = yBot + toeKick;
    const bodyH = h - toeKick;

    if (toeKick > 0) {
      entities.push({
        id: nextId(),
        type: "line",
        layer: "MILLWORK",
        color: "BYLAYER",
        linetype: "BYLAYER",
        x1: x,
        y1: bodyY,
        x2: x + w,
        y2: bodyY,
      });
    }

    if (drawers > 0 && doors === 0) {
      const dh = bodyH / drawers;
      for (let i = 1; i < drawers; i++) {
        entities.push({
          id: nextId(),
          type: "line",
          layer: "MILLWORK",
          color: "BYLAYER",
          linetype: "BYLAYER",
          x1: x + 20,
          y1: bodyY + i * dh,
          x2: x + w - 20,
          y2: bodyY + i * dh,
        });
      }
    } else if (doors > 0) {
      const dw = w / doors;
      for (let i = 1; i < doors; i++) {
        entities.push({
          id: nextId(),
          type: "line",
          layer: "MILLWORK",
          color: "BYLAYER",
          linetype: "BYLAYER",
          x1: x + i * dw,
          y1: bodyY,
          x2: x + i * dw,
          y2: bodyY + bodyH,
        });
      }
      // Swing indicator lines
      for (let i = 0; i < doors; i++) {
        const dx = x + i * dw;
        const hingeRight = doors === 1 ? p.hinge_side === "R" : i % 2 === 1;
        entities.push({
          id: nextId(),
          type: "line",
          layer: "HIDDEN",
          color: "BYLAYER",
          linetype: "dashed",
          x1: hingeRight ? dx + dw : dx,
          y1: bodyY,
          x2: hingeRight ? dx : dx + dw,
          y2: bodyY + bodyH / 2,
        });
        entities.push({
          id: nextId(),
          type: "line",
          layer: "HIDDEN",
          color: "BYLAYER",
          linetype: "dashed",
          x1: hingeRight ? dx : dx + dw,
          y1: bodyY + bodyH / 2,
          x2: hingeRight ? dx + dw : dx,
          y2: bodyY + bodyH,
        });
      }
    }

    entities.push({
      id: nextId(),
      type: "text",
      layer: "ANNOTATIONS",
      color: "BYLAYER",
      linetype: "BYLAYER",
      x: x + w / 2,
      y: yBot + bodyH / 2 + (tags.length ? 45 : 0),
      text: `${p.instance_code} (${Math.round(w)}x${Math.round(h)})`,
      size: 65,
      align: "center",
    });

    if (tags.length > 0 || coreCode) {
      const badgeParts = [];
      if (tags.length > 0) badgeParts.push(`[${tags.join("·")}]`);
      if (coreCode) badgeParts.push(coreCode);
      entities.push({
        id: nextId(),
        type: "text",
        layer: "ANNOTATIONS",
        color: tags.includes("FR") ? "#f87171" : tags.includes("LEED") ? "#34d399" : "#60a5fa",
        linetype: "BYLAYER",
        x: x + w / 2,
        y: yBot + bodyH / 2 - 45,
        text: badgeParts.join(" "),
        size: 46,
        align: "center",
      });
    }

    entities.push({
      id: nextId(),
      type: "dim",
      layer: "DIMENSIONS",
      color: "BYLAYER",
      linetype: "BYLAYER",
      x1: x,
      y1: yBot - 140,
      x2: x + w,
      y2: yBot - 140,
      offset: 0,
      text: `${Math.round(w)} mm`,
    });
  }

  // Import any CAD shapes saved in drawing.svg_data
  if (drawing.svg_data) {
    try {
      const parsed = typeof drawing.svg_data === "string" ? JSON.parse(drawing.svg_data) : drawing.svg_data;
      const shapes = Array.isArray(parsed?.shapes) ? parsed.shapes : [];
      for (const s of shapes) {
        const x1 = Math.round((Number(s.x1) || 0) * ratio);
        const y1 = Math.round(6000 - (Number(s.y1) || 0) * ratio);
        const x2 = Math.round((Number(s.x2) || 0) * ratio);
        const y2 = Math.round(6000 - (Number(s.y2) || 0) * ratio);

        if (s.type === "line" || s.type === "wall") {
          entities.push({
            id: nextId(),
            type: "line",
            layer: s.type === "wall" ? "WALLS" : "0",
            color: "BYLAYER",
            linetype: "BYLAYER",
            x1,
            y1,
            x2,
            y2,
          });
        } else if (s.type === "rectangle") {
          entities.push({
            id: nextId(),
            type: "rect",
            layer: "0",
            color: "BYLAYER",
            linetype: "BYLAYER",
            x: Math.min(x1, x2),
            y: Math.min(y1, y2),
            width: Math.abs(x2 - x1),
            height: Math.abs(y2 - y1),
          });
        } else if (s.type === "circle") {
          entities.push({
            id: nextId(),
            type: "circle",
            layer: "0",
            color: "BYLAYER",
            linetype: "BYLAYER",
            cx: x1,
            cy: y1,
            r: Math.max(10, Math.round(Math.hypot(x2 - x1, y2 - y1))),
          });
        } else if (s.type === "text" && s.text) {
          entities.push({
            id: nextId(),
            type: "text",
            layer: "ANNOTATIONS",
            color: "BYLAYER",
            linetype: "BYLAYER",
            x: x1,
            y: y1,
            text: s.text,
            size: 80,
          });
        } else if (s.type === "dim_linear") {
          entities.push({
            id: nextId(),
            type: "dim",
            layer: "DIMENSIONS",
            color: "BYLAYER",
            linetype: "BYLAYER",
            x1,
            y1,
            x2,
            y2,
            offset: 0,
            text: `${Math.round(Math.hypot(x2 - x1, y2 - y1))} mm`,
          });
        }
      }
    } catch {
      /* ignore malformed svg_data */
    }
  }

  return entities;
}

router.get("/cadcraft/:projectId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForRead(projectId, req.user, res);
  if (!project) return;

  const drawingId = req.query.drawingId ? Number(req.query.drawingId) : null;
  const key = `${projectId}:${drawingId || "main"}`;
  let doc = store.cadcraftDocs.find((d) => d.key === key);

  if (!doc) {
    doc = makeDefaultDoc(projectId, drawingId);
    if (drawingId) {
      const drawing = store.drawings.find((d) => d.id === drawingId && d.project_id === projectId);
      if (drawing) {
        doc.name = `${drawing.drawing_number}-${drawing.title.replace(/\s+/g, "_")}.dxf`;
        doc.entities = buildEntitiesFromDrawing(drawing);
      }
    }
    store.cadcraftDocs.push(doc);
  }

  res.json({ status: "ok", doc });
});

router.put("/cadcraft/:projectId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!loadProjectForWrite(projectId, req.user, res)) return;

  const body = req.body || {};
  const drawingId = body.drawing_id ? Number(body.drawing_id) : null;
  const key = `${projectId}:${drawingId || "main"}`;
  let doc = store.cadcraftDocs.find((d) => d.key === key);
  if (!doc) {
    doc = makeDefaultDoc(projectId, drawingId);
    store.cadcraftDocs.push(doc);
  }

  if (typeof body.name === "string" && body.name.trim()) doc.name = body.name.trim().slice(0, 120);
  if (typeof body.units === "string") doc.units = body.units;
  if (typeof body.active_layer === "string") doc.active_layer = body.active_layer;
  if (Array.isArray(body.layers)) doc.layers = body.layers;
  if (Array.isArray(body.entities)) doc.entities = body.entities;
  doc.updated_at = nowIso();

  res.json({ status: "ok", doc });
});

router.get("/cadcraft/:projectId/import-drawing/:drawingId", requireAuth, (req, res) => {
  const projectId = Number(req.params.projectId);
  const drawingId = Number(req.params.drawingId);
  if (!loadProjectForRead(projectId, req.user, res)) return;

  const drawing = store.drawings.find((d) => d.id === drawingId && d.project_id === projectId);
  if (!drawing) return res.status(404).json({ detail: "Drawing not found in this project" });

  const entities = buildEntitiesFromDrawing(drawing);
  res.json({
    status: "ok",
    drawing_number: drawing.drawing_number,
    title: drawing.title,
    entities,
  });
});

// Strict structured JSON schema for AI CAD operations
const AI_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    explanation: {
      type: "string",
      description: "Brief plain-English summary of what CAD changes were made or answered.",
    },
    commands: {
      type: "array",
      items: { type: "string" },
      description: "AutoCAD/CADCraft-style CLI commands echoed to the command history (e.g., 'LINE 0,0 4000,0', 'RECTANGLE 0,0 900,870').",
    },
    operations: {
      type: "array",
      description: "Executable CAD operations applied directly to the canvas.",
      items: {
        type: "object",
        properties: {
          op: {
            type: "string",
            enum: ["add_entity", "delete_entity", "move_entity", "rotate_entity", "scale_entity", "add_layer", "set_active_layer", "clear_all", "zoom_extents"],
          },
          entity: {
            type: "object",
            description: "Entity definition for add_entity.",
            properties: {
              type: { type: "string", enum: ["line", "rect", "circle", "arc", "polyline", "ellipse", "text", "dim", "point", "hatch"] },
              layer: { type: "string" },
              color: { type: "string" },
              linetype: { type: "string" },
              x1: { type: "number" },
              y1: { type: "number" },
              x2: { type: "number" },
              y2: { type: "number" },
              x: { type: "number" },
              y: { type: "number" },
              width: { type: "number" },
              height: { type: "number" },
              cx: { type: "number" },
              cy: { type: "number" },
              r: { type: "number" },
              rx: { type: "number" },
              ry: { type: "number" },
              startAngle: { type: "number" },
              endAngle: { type: "number" },
              text: { type: "string" },
              size: { type: "number" },
              points: {
                type: "array",
                items: {
                  type: "object",
                  properties: { x: { type: "number" }, y: { type: "number" } },
                  required: ["x", "y"],
                },
              },
              closed: { type: "boolean" },
            },
          },
          targetId: { type: "string", description: "Entity ID for delete_entity / move_entity / rotate_entity / scale_entity." },
          dx: { type: "number" },
          dy: { type: "number" },
          angleDeg: { type: "number" },
          factor: { type: "number" },
          layerName: { type: "string" },
          layerColor: { type: "string" },
          linetype: { type: "string" },
        },
        required: ["op"],
      },
    },
  },
  required: ["explanation", "commands", "operations"],
};

router.post("/cadcraft/:projectId/ai", requireAuth, async (req, res) => {
  const projectId = Number(req.params.projectId);
  if (!loadProjectForRead(projectId, req.user, res)) return;

  const { prompt, entities = [], layers = [], activeLayer = "0", selectedIds = [], units = "mm" } = req.body || {};
  if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
    return res.status(400).json({ detail: "Please enter a CAD instruction or question." });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      detail: "AI drafting is not configured yet. Please add your GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  const systemInstruction = `You are CADCraft AI, an expert AutoCAD & architectural millwork co-drafter inside a 2D vector CAD studio.
Coordinate system: Cartesian 2D, X right, Y UP, default units ${units}.
Available layers (use uppercase where helpful): ${layers.map((l) => `${l.name} (${l.color})`).join(", ") || "0, WALLS, MILLWORK, DIMENSIONS, ANNOTATIONS, HIDDEN"}.
Active layer: ${activeLayer}.
You can perform the EXACT same drawing & modify actions as the user by returning structured JSON operations:
- add_entity:
  - line: { type:"line", layer, x1, y1, x2, y2 }
  - rect: { type:"rect", layer, x, y, width, height }  (x,y is bottom-left corner)
  - circle: { type:"circle", layer, cx, cy, r }
  - arc: { type:"arc", layer, cx, cy, r, startAngle, endAngle } (degrees CCW)
  - ellipse: { type:"ellipse", layer, cx, cy, rx, ry }
  - polyline: { type:"polyline", layer, points:[{x,y},...], closed:boolean }
  - text: { type:"text", layer:"ANNOTATIONS", x, y, text, size } (good readable size in mm is 60-140)
  - dim: { type:"dim", layer:"DIMENSIONS", x1, y1, x2, y2, text } (linear dimension between two points)
  - point: { type:"point", layer, x, y }
  - hatch: { type:"hatch", layer, x, y, width, height } (rectangular cross-hatch fill)
- move_entity: { op:"move_entity", targetId, dx, dy }
- rotate_entity: { op:"rotate_entity", targetId, angleDeg }
- scale_entity: { op:"scale_entity", targetId, factor }
- delete_entity: { op:"delete_entity", targetId }
- add_layer: { op:"add_layer", layerName, layerColor (hex), linetype ("continuous"|"dashed"|"center"|"hidden") }
- set_active_layer: { op:"set_active_layer", layerName }
- clear_all: { op:"clear_all" }
- zoom_extents: { op:"zoom_extents" }

Rules:
- Draw accurate architectural/millwork geometry at realistic scale in ${units} (e.g., base cabinet 870mm tall x 600mm deep, doors 450-900mm wide, kitchen counters 600-650mm deep, room walls 100-150mm thick).
- Always place dimensions on layer "DIMENSIONS" and labels on "ANNOTATIONS".
- Whenever drawing new geometry, end with { "op": "zoom_extents" } so the user immediately sees the full result.
- Keep "commands" concise like AutoCAD command line echoes (e.g. "RECTANGLE 0,0 900,870").
- If modifying/moving/deleting/rotating, use the actual IDs from the provided entity summary (prioritizing selectedIds if user says "selected").
- Respond strictly with valid JSON matching the schema.`;

  const compactEntities = entities.slice(0, 120).map((e) => ({
    id: e.id,
    type: e.type,
    layer: e.layer,
    x1: e.x1,
    y1: e.y1,
    x2: e.x2,
    y2: e.y2,
    x: e.x,
    y: e.y,
    width: e.width,
    height: e.height,
    cx: e.cx,
    cy: e.cy,
    r: e.r,
    text: e.text,
  }));

  const userPayload = `USER REQUEST: ${prompt.trim()}
SELECTED IDS: ${JSON.stringify(selectedIds)}
CURRENT ENTITY COUNT: ${entities.length}
CURRENT ENTITIES (up to 120): ${JSON.stringify(compactEntities)}`;

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: systemInstruction,
      input: userPayload,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: AI_RESPONSE_SCHEMA,
      },
      generation_config: {
        thinking_level: "low",
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.status(502).json({ detail: "AI returned an empty response. Please try again." });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return res.status(502).json({ detail: "AI response could not be parsed as CAD commands." });
    }

    res.json({
      status: "ok",
      explanation: parsed.explanation || "Executed CAD commands.",
      commands: Array.isArray(parsed.commands) ? parsed.commands : [],
      operations: Array.isArray(parsed.operations) ? parsed.operations : [],
    });
  } catch (err) {
    const status = err?.status || err?.statusCode || 500;
    const msg = String(err?.message || "AI request failed");
    if (status === 403 || status === 400 && /api.?key/i.test(msg)) {
      return res.status(403).json({
        detail: "Invalid or unauthorized Gemini API key. Please check Settings > Secrets.",
      });
    }
    if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      return res.status(429).json({
        detail: "AI quota limit reached. Please check your Gemini API key plan in Settings > Secrets.",
      });
    }
    console.error("[CADCraft AI error]", err);
    res.status(502).json({ detail: `AI drafting error: ${msg}` });
  }
});

// ── Live upstream GitHub main-branch tracker (storytold/cadcraft) ──
let upstreamCache = { data: null, fetchedAt: 0 };
const UPSTREAM_CACHE_MS = 10 * 60 * 1000;

router.get("/cadcraft/upstream/status", requireAuth, async (_req, res) => {
  const configuredWebUrl = process.env.CADCRAFT_WEB_URL || "https://cadcraft.org/";
  const now = Date.now();
  if (upstreamCache.data && now - upstreamCache.fetchedAt < UPSTREAM_CACHE_MS) {
    return res.json({ status: "ok", ...upstreamCache.data, configuredWebUrl, cached: true });
  }

  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "ScriptedLines-CADCraft-Sync",
  };

  let latestCommit = null;
  let latestRelease = null;
  let syncError = null;

  try {
    const [cRes, rRes] = await Promise.all([
      fetch("https://api.github.com/repos/storytold/cadcraft/commits/main", { headers }),
      fetch("https://api.github.com/repos/storytold/cadcraft/releases/latest", { headers }),
    ]);

    if (cRes.ok) {
      const c = await cRes.json();
      latestCommit = {
        sha: String(c.sha || "").slice(0, 7),
        fullSha: c.sha,
        message: String(c.commit?.message || "").split("\n")[0],
        author: c.commit?.author?.name || c.author?.login || "unknown",
        date: c.commit?.author?.date || null,
        url: c.html_url || "https://github.com/storytold/cadcraft/commits/main",
      };
    } else {
      syncError = `GitHub returned ${cRes.status}`;
    }

    if (rRes.ok) {
      const r = await rRes.json();
      latestRelease = {
        tag: r.tag_name,
        name: r.name || r.tag_name,
        published_at: r.published_at,
        url: r.html_url,
      };
    }
  } catch (err) {
    syncError = String(err?.message || "Could not reach GitHub API");
  }

  const data = {
    upstreamRepo: "https://github.com/storytold/cadcraft",
    branch: "main",
    latestCommit,
    latestRelease,
    syncError,
    checkedAt: nowIso(),
  };
  upstreamCache = { data, fetchedAt: now };

  res.json({ status: "ok", ...data, configuredWebUrl, cached: false });
});

// ── Proactive AI Suggestions on minor drawing changes ─────────
const SUGGEST_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          reason: { type: "string" },
          severity: { type: "string", enum: ["info", "warning", "compliance"] },
          category: { type: "string", enum: ["geometry", "dimensioning", "ergonomics", "compliance", "layers"] },
          fixLabel: { type: "string" },
          operations: AI_RESPONSE_SCHEMA.properties.operations,
        },
        required: ["title", "reason", "severity", "category", "fixLabel", "operations"],
      },
    },
  },
  required: ["summary", "suggestions"],
};

router.post("/cadcraft/:projectId/ai-suggest", requireAuth, async (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = loadProjectForRead(projectId, req.user, res);
  if (!project) return;

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      detail: "AI suggestions are not configured yet. Please add your GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  const { entities = [], layers = [], lastChange = "Drawing updated", units = "mm" } = req.body || {};
  const pipe = store.pipelines.find((p) => p.project_id === projectId);
  const activeStandards = pipe
    ? Object.entries(pipe.requirements?.standards || {})
        .filter(([, v]) => v)
        .map(([k]) => k.toUpperCase())
    : [
        project.compliance_leed && "LEED",
        project.compliance_fsc && "FSC",
        project.compliance_fr && "FR",
      ].filter(Boolean);

  const compactEntities = entities.slice(0, 100).map((e) => ({
    id: e.id,
    type: e.type,
    layer: e.layer,
    x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
    x: e.x, y: e.y, width: e.width, height: e.height,
    cx: e.cx, cy: e.cy, r: e.r, text: e.text,
  }));

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: `You are CADCraft Proactive Advisor inside an architectural millwork CAD studio.
Analyze the user's latest minor change and current drawing to suggest 1-3 concise, high-value improvements covering:
- Missing linear dimensions, clearances, or ergonomics (e.g., standard counter height 870-915mm, toe-kick 100mm, ADA knee clearance)
- Layer organization (DIMENSIONS, ANNOTATIONS, WALLS, MILLWORK, HIDDEN)
- Active project compliance standards: ${activeStandards.join(", ") || "AWI"}
For each suggestion, provide executable CAD operations[] matching our schema so the user can apply the fix in ONE click. Keep suggestions sharp and non-repetitive. Respond strictly in JSON.`,
      input: `LAST CHANGE: ${lastChange}\nUNITS: ${units}\nLAYERS: ${layers.map((l) => l.name).join(", ")}\nENTITY COUNT: ${entities.length}\nENTITIES: ${JSON.stringify(compactEntities)}`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: SUGGEST_SCHEMA,
      },
      generation_config: { thinking_level: "low" },
    });

    const parsed = JSON.parse(interaction.output_text || "{}");
    res.json({
      status: "ok",
      summary: parsed.summary || "",
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 4) : [],
    });
  } catch (err) {
    const status = err?.status || err?.statusCode || 500;
    const msg = String(err?.message || "AI suggestion error");
    if (status === 403 || (status === 400 && /api.?key/i.test(msg))) {
      return res.status(403).json({ detail: "Invalid or unauthorized Gemini API key. Check Settings > Secrets." });
    }
    if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      return res.status(429).json({ detail: "AI quota reached. Check your Gemini API key plan in Settings > Secrets." });
    }
    res.status(502).json({ detail: `AI suggestion error: ${msg}` });
  }
});

export default router;
