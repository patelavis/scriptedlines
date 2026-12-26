// ─────────────────────────────────────────────────────────────
// cadcraft/CadCraftStudio.jsx
// Fast, web-enabled AutoCAD-like drafting studio inspired by
// storytold/cadcraft's command-driven workflow, complete with:
//   - Ribbon toolbar (Home / Draw / Modify / View / I/O & AI)
//   - Command line bar with aliases, history, relative/polar coords
//   - Hot grips (Space cycles Stretch -> Move -> Rotate -> Scale -> Mirror)
//   - Layers Manager, Properties Inspector & Entity List
//   - Model / Layout1 (Paper Space) toggle
//   - Real ASCII DXF Import/Export, SVG Export & Print Sheet
//   - ScriptedLines Drawing Importer
//   - Gemini AI Co-Drafter (issues identical structured CAD ops!)
// ─────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../../api/client.js";
import CadCanvas from "./CadCanvas.jsx";
import UpstreamCadView from "./UpstreamCadView.jsx";
import CadProductsPanel from "./CadProductsPanel.jsx";
import { CadIcon } from "./CadIcons.jsx";
import {
  ACI_PALETTE,
  COMMAND_ALIASES,
  COMMAND_HELP,
  GRIP_MODES,
  parseCoord,
  tokenizeCommand,
} from "./commands.js";
import {
  buildCabinetEntities,
  getEntityMetrics,
  makeId,
  mirrorEntityHorizontal,
  moveEntity,
  rotateEntity,
  scaleEntity,
} from "./geometry.js";
import {
  exportToDxf,
  exportToSvg,
  importFromDxf,
  triggerDownload,
} from "./dxf.js";
import "./CadCraftStudio.css";

const QUICK_AI_PROMPTS = [
  "4000×3000 kitchen plan with cabinets & dims",
  "2400 mm reception counter elevation",
  "Add linear dims to selected",
  "Mirror selected horizontally",
];

function dedupeEntityIds(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.map((ent) => {
    if (!ent || typeof ent !== "object") return ent;
    const rawId = ent.id;
    if (rawId && !seen.has(rawId)) {
      seen.add(rawId);
      return ent;
    }
    const next = makeId(ent.type || "ent");
    seen.add(next);
    return { ...ent, id: next };
  });
}

function applyLayerFallback(layers) {
  if (Array.isArray(layers) && layers.length > 0) return layers;
  return [
    { name: "0", color: "#e5e7eb", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1 },
    { name: "WALLS", color: "#60a5fa", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 2.2 },
    { name: "MILLWORK", color: "#34d399", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1.4 },
    { name: "DIMENSIONS", color: "#fbbf24", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 0.9 },
    { name: "ANNOTATIONS", color: "#c084fc", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1 },
    { name: "HIDDEN", color: "#94a3b8", visible: true, frozen: false, locked: false, linetype: "dashed", lineweight: 0.8 },
  ];
}

function defaultEntityLabel(e) {
  switch (e.type) {
    case "line": return `Line (${Math.round(e.x1)},${Math.round(e.y1)} → ${Math.round(e.x2)},${Math.round(e.y2)})`;
    case "dim": return `Dim ${e.text || Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1))}`;
    case "rect": return `Rect ${Math.round(e.width)}×${Math.round(e.height)}`;
    case "hatch": return `Hatch ${Math.round(e.width)}×${Math.round(e.height)}`;
    case "circle": return `Circle r=${Math.round(e.r)}`;
    case "arc": return `Arc r=${Math.round(e.r)}`;
    case "ellipse": return `Ellipse ${Math.round(e.rx)}×${Math.round(e.ry)}`;
    case "polyline": return `Polyline (${e.points?.length || 0} pts)`;
    case "text": return `Text "${String(e.text || "").slice(0, 18)}"`;
    case "point": return `Point (${Math.round(e.x)},${Math.round(e.y)})`;
    default: return e.type;
  }
}

export default function CadCraftStudio({
  project,
  initialDrawingId = null,
  initialPrompt = "",
  isReadOnly = false,
  fullscreen = false,
  onOpenFullscreen = null,
  onOpenPipeline = null,
  onBack = null,
}) {
  const projectId = project?.id;
  const [engineMode, setEngineMode] = useState("builtin"); // "builtin" | "upstream"

  // Document state
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [docName, setDocName] = useState(`Project-${projectId || "1"}.dxf`);
  const [units, setUnits] = useState("mm");
  const [layers, setLayers] = useState(() => applyLayerFallback([]));
  const [activeLayer, setActiveLayer] = useState("0");
  const [entities, setEntities] = useState([]);
  const [drawingId, setDrawingId] = useState(initialDrawingId ? Number(initialDrawingId) : null);
  const [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);

  // Undo / Redo snapshots
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);

  // Tooling & viewport state
  const [activeTool, setActiveTool] = useState("select");
  const [selectedIds, setSelectedIds] = useState([]);
  const [gridEnabled, setGridEnabled] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(false);
  const [orthoEnabled, setOrthoEnabled] = useState(false);
  const [osnapEnabled, setOsnapEnabled] = useState(true);
  const [spaceMode, setSpaceMode] = useState("model"); // "model" | "layout"
  const [gripMode, setGripMode] = useState(GRIP_MODES[0]);
  const [zoomExtentsTrigger, setZoomExtentsTrigger] = useState(1);

  // Panels & CADCraft Online chrome state
  const [leftOpen, setLeftOpen] = useState(true);
  const [leftTab, setLeftTab] = useState("drafting"); // "drafting" | "products"
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState("layers"); // "layers" | "ai" | "entities"
  const [propsScope, setPropsScope] = useState("all"); // "all" | "geom"
  const [showLayerList, setShowLayerList] = useState(true);
  const [openMenu, setOpenMenu] = useState(null);
  const [openToolGroups, setOpenToolGroups] = useState({
    draw: true,
    hatch: true,
    block: true,
    modify: true,
    text: true,
    dimension: true,
  });
  const [editingDocName, setEditingDocName] = useState(false);
  const [newLayerName, setNewLayerName] = useState("");
  const menuBarRef = useRef(null);

  // Import from ScriptedLines Drawing
  const [projectDrawings, setProjectDrawings] = useState([]);
  const [importDrawingId, setImportDrawingId] = useState("");

  // Command Line
  const [cmdInput, setCmdInput] = useState("");
  const [cmdHistory, setCmdHistory] = useState([]);
  const [cmdHistIdx, setCmdHistIdx] = useState(-1);
  const [cmdLogOpen, setCmdLogOpen] = useState(false);
  const [cmdLog, setCmdLog] = useState([
    { type: "sys", text: "CADCraft Studio ready. Type a command (L, REC, C, T, D, M, RO, SC, MI, ZE, U) or open AI Co-Drafter." },
  ]);
  const lastPointRef = useRef({ x: 0, y: 0 });
  const cursorLabelRef = useRef(null);
  const fileInputRef = useRef(null);
  const cmdInputRef = useRef(null);

  // Inline Text Placement Modal (avoids window.prompt)
  const [textModal, setTextModal] = useState(null); // { x, y, text, size }

  // AI Co-Drafter & Proactive Suggestions state
  const [aiInput, setAiInput] = useState(initialPrompt || "");
  const [aiBusy, setAiBusy] = useState(false);
  const [autoSuggest, setAutoSuggest] = useState(false);
  const [suggestBusy, setSuggestBusy] = useState(false);
  const [suggestSummary, setSuggestSummary] = useState("");
  const [suggestError, setSuggestError] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [versionSaving, setVersionSaving] = useState(false);
  const suggestTimerRef = useRef(null);
  const [aiMessages, setAiMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      text: "Describe what to draw or modify in plain English. I execute the exact same CAD commands you can run manually — and every AI edit can be undone in one click.",
      commands: [],
    },
  ]);

  const logMsg = useCallback((text, type = "info") => {
    setCmdLog((prev) => [...prev.slice(-120), { type, text }]);
  }, []);

  // Load CADCraft document & project drawings list
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadError("");
      try {
        const qs = initialDrawingId ? `?drawingId=${Number(initialDrawingId)}` : "";
        const [docRes, drwRes] = await Promise.all([
          apiFetch(`/cadcraft/${projectId}${qs}`),
          apiFetch(`/drawings/project/${projectId}`).catch(() => null),
        ]);
        if (!active) return;
        const docJson = await docRes.json().catch(() => ({}));
        if (!docRes.ok) {
          setLoadError(docJson.detail || "Could not load CADCraft document.");
          setLoading(false);
          return;
        }
        const doc = docJson.doc;
        setDocName(doc.name || `Project-${projectId}.dxf`);
        setUnits(doc.units || "mm");
        setLayers(applyLayerFallback(doc.layers));
        setActiveLayer(doc.active_layer || "0");
        setEntities(dedupeEntityIds(doc.entities));
        setDrawingId(doc.drawing_id || null);
        setSelectedIds([]);
        setPast([]);
        setFuture([]);
        setUnsaved(false);
        setZoomExtentsTrigger((n) => n + 1);

        if (drwRes && drwRes.ok) {
          const drwJson = await drwRes.json().catch(() => ({}));
          setProjectDrawings(Array.isArray(drwJson.drawings) ? drwJson.drawings : []);
        }
        logMsg(`Opened ${doc.name} (${(doc.entities || []).length} entities)`, "sys");
      } catch {
        if (active) setLoadError("Could not connect to server.");
      }
      if (active) setLoading(false);
    };
    load();
    return () => { active = false; };
  }, [projectId, initialDrawingId, logMsg]);

  // History helper
  const pushSnapshot = useCallback((currEntities, currLayers) => {
    setPast((p) => [...p.slice(-49), { entities: currEntities, layers: currLayers }]);
    setFuture([]);
  }, []);

  const commitEntities = useCallback(
    (nextEntities, message = null) => {
      pushSnapshot(entities, layers);
      setEntities(dedupeEntityIds(nextEntities));
      setUnsaved(true);
      if (message) logMsg(message, "ok");
    },
    [entities, layers, logMsg, pushSnapshot]
  );

  const addEntity = useCallback(
    (rawEntity) => {
      const entity = {
        id: rawEntity.id || makeId(rawEntity.type || "ent"),
        color: "BYLAYER",
        linetype: "BYLAYER",
        ...rawEntity,
        layer: rawEntity.layer || activeLayer,
      };
      pushSnapshot(entities, layers);
      setEntities((prev) => [...prev, entity]);
      setSelectedIds([entity.id]);
      setUnsaved(true);
      return entity;
    },
    [activeLayer, entities, layers, pushSnapshot]
  );

  const handleUndo = useCallback(() => {
    if (!past.length) {
      logMsg("Nothing to undo.", "warn");
      return;
    }
    const prevSnap = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [{ entities, layers }, ...f.slice(0, 49)]);
    setEntities(prevSnap.entities);
    setLayers(prevSnap.layers);
    setSelectedIds([]);
    setUnsaved(true);
    logMsg("Undo.", "sys");
  }, [entities, layers, logMsg, past]);

  const handleRedo = useCallback(() => {
    if (!future.length) {
      logMsg("Nothing to redo.", "warn");
      return;
    }
    const nextSnap = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-49), { entities, layers }]);
    setEntities(nextSnap.entities);
    setLayers(nextSnap.layers);
    setSelectedIds([]);
    setUnsaved(true);
    logMsg("Redo.", "sys");
  }, [entities, future, layers, logMsg]);

  const handleSave = useCallback(async () => {
    if (isReadOnly || !projectId) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/cadcraft/${projectId}`, {
        method: "PUT",
        body: JSON.stringify({
          drawing_id: drawingId,
          name: docName,
          units,
          active_layer: activeLayer,
          layers,
          entities,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        logMsg(json.detail || "Save failed.", "err");
      } else {
        setUnsaved(false);
        logMsg(`Saved ${docName} (${entities.length} entities).`, "ok");
      }
    } catch {
      logMsg("Network error while saving.", "err");
    }
    setSaving(false);
  }, [activeLayer, docName, drawingId, entities, isReadOnly, layers, logMsg, projectId, units]);

  const handleDeleteSelected = useCallback(() => {
    if (isReadOnly || !selectedIds.length) return;
    const sel = new Set(selectedIds);
    const next = entities.filter((e) => !sel.has(e.id));
    commitEntities(next, `Erased ${sel.size} entity(s).`);
    setSelectedIds([]);
  }, [commitEntities, entities, isReadOnly, selectedIds]);

  const applyTransformToSelected = useCallback(
    (kind, param) => {
      if (isReadOnly) return logMsg("Read-only mode.", "warn");
      if (!selectedIds.length) return logMsg("Select entity(s) first.", "warn");
      const sel = new Set(selectedIds);

      // Compute centroid of selected entities
      let sumX = 0, sumY = 0, cnt = 0;
      for (const e of entities) {
        if (!sel.has(e.id)) continue;
        if (e.x !== undefined) { sumX += e.x + (e.width || 0) / 2; sumY += e.y + (e.height || 0) / 2; cnt++; }
        else if (e.cx !== undefined) { sumX += e.cx; sumY += e.cy; cnt++; }
        else if (e.x1 !== undefined) { sumX += (e.x1 + e.x2) / 2; sumY += (e.y1 + e.y2) / 2; cnt++; }
        else if (e.points?.length) { sumX += e.points[0].x; sumY += e.points[0].y; cnt++; }
      }
      const ox = cnt ? sumX / cnt : 0;
      const oy = cnt ? sumY / cnt : 0;

      if (kind === "rotate") {
        const deg = Number(param ?? 90);
        commitEntities(
          entities.map((e) => (sel.has(e.id) ? rotateEntity(e, ox, oy, deg) : e)),
          `Rotated ${sel.size} entity(s) by ${deg}°.`
        );
      } else if (kind === "scale") {
        const factor = Number(param ?? 1.25);
        commitEntities(
          entities.map((e) => (sel.has(e.id) ? scaleEntity(e, ox, oy, factor) : e)),
          `Scaled ${sel.size} entity(s) by ×${factor}.`
        );
      } else if (kind === "mirror") {
        commitEntities(
          entities.map((e) => (sel.has(e.id) ? mirrorEntityHorizontal(e, ox) : e)),
          `Mirrored ${sel.size} entity(s) horizontally.`
        );
      } else if (kind === "offset") {
        const dist = Number(param ?? 100);
        const clones = [];
        for (const e of entities) {
          if (!sel.has(e.id)) continue;
          if (e.type === "rect") {
            clones.push({
              ...e,
              id: makeId("off"),
              x: e.x - dist,
              y: e.y - dist,
              width: Math.max(10, e.width + dist * 2),
              height: Math.max(10, e.height + dist * 2),
            });
          } else if (e.type === "circle") {
            clones.push({ ...e, id: makeId("off"), r: Math.max(5, e.r + dist) });
          } else {
            clones.push({ ...moveEntity(e, dist, dist), id: makeId("off") });
          }
        }
        commitEntities([...entities, ...clones], `Offset ${clones.length} entity(s) by ${dist}.`);
      } else if (kind === "array") {
        const { count = 3, dx = 650, dy = 0 } = param || {};
        const clones = [];
        for (let i = 1; i < Math.min(20, Math.max(2, count)); i++) {
          for (const e of entities) {
            if (!sel.has(e.id)) continue;
            clones.push({ ...moveEntity(e, dx * i, dy * i), id: makeId("arr") });
          }
        }
        commitEntities([...entities, ...clones], `Arrayed ${count} copies (${dx}, ${dy}).`);
      }
    },
    [commitEntities, entities, isReadOnly, logMsg, selectedIds]
  );

  // Command Line execution
  const executeCommand = useCallback(
    (raw) => {
      const trimmed = String(raw || "").trim();
      if (!trimmed) return;
      setCmdHistory((h) => [trimmed, ...h.slice(0, 49)]);
      setCmdHistIdx(-1);
      logMsg(`> ${trimmed}`, "cmd");

      if (trimmed.toLowerCase() === "help" || trimmed === "?") {
        COMMAND_HELP.forEach((line) => logMsg(line, "sys"));
        setCmdLogOpen(true);
        return;
      }

      const tokens = tokenizeCommand(trimmed);
      const verbRaw = tokens[0].toLowerCase();
      const action = COMMAND_ALIASES[verbRaw];
      const args = tokens.slice(1);

      if (!action) {
        logMsg(`Unknown command "${tokens[0]}". Type HELP for list of aliases.`, "warn");
        return;
      }

      if (action === "zoom_extents") { setZoomExtentsTrigger((n) => n + 1); return logMsg("Zoomed to extents.", "sys"); }
      if (action === "grid") { setGridEnabled((v) => !v); return logMsg("Toggled GRID.", "sys"); }
      if (action === "ortho") { setOrthoEnabled((v) => !v); return logMsg("Toggled ORTHO.", "sys"); }
      if (action === "osnap") { setOsnapEnabled((v) => !v); return logMsg("Toggled OSNAP.", "sys"); }
      if (action === "snap") { setSnapEnabled((v) => !v); return logMsg("Toggled SNAP.", "sys"); }
      if (action === "undo") return handleUndo();
      if (action === "redo") return handleRedo();

      if (action === "layer") {
        if (!args.length) {
          setLeftOpen(true);
          return logMsg("Layers panel opened. Usage: LA <name>", "sys");
        }
        const name = args[0].toUpperCase();
        if (!layers.some((l) => l.name === name)) {
          setLayers((prev) => [...prev, { name, color: ACI_PALETTE[prev.length % ACI_PALETTE.length], visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1.2 }]);
          setUnsaved(true);
        }
        setActiveLayer(name);
        return logMsg(`Active layer → ${name}`, "ok");
      }

      // If no args provided for interactive tools, switch tool
      if (!args.length && ["select", "pan", "line", "polyline", "rect", "circle", "arc", "ellipse", "text", "dim", "point", "hatch", "move", "copy"].includes(action)) {
        setActiveTool(action);
        return logMsg(`Tool → ${action.toUpperCase()}`, "sys");
      }

      if (isReadOnly) return logMsg("Read-only mode: command blocked.", "warn");

      if (action === "erase") return handleDeleteSelected();
      if (action === "clear") return commitEntities([], "Cleared all entities.");

      if (action === "line") {
        const p1 = parseCoord(args[0], lastPointRef.current);
        const p2 = parseCoord(args[1], p1 || lastPointRef.current);
        if (!p1 || !p2) return logMsg("Usage: LINE x1,y1 x2,y2", "warn");
        lastPointRef.current = p2;
        addEntity({ type: "line", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
        return logMsg(`LINE ${p1.x},${p1.y} → ${p2.x},${p2.y}`, "ok");
      }

      if (action === "rect" || action === "hatch") {
        const p1 = parseCoord(args[0], lastPointRef.current);
        const size = parseCoord(args[1], { x: 0, y: 0 });
        if (!p1 || !size) return logMsg(`Usage: ${action.toUpperCase()} x,y width,height`, "warn");
        lastPointRef.current = { x: p1.x + size.x, y: p1.y + size.y };
        addEntity({ type: action, x: p1.x, y: p1.y, width: Math.abs(size.x), height: Math.abs(size.y) });
        return logMsg(`${action.toUpperCase()} ${size.x}×${size.y} at ${p1.x},${p1.y}`, "ok");
      }

      if (action === "circle") {
        const c = parseCoord(args[0], lastPointRef.current);
        const r = Number(args[1]);
        if (!c || !Number.isFinite(r) || r <= 0) return logMsg("Usage: CIRCLE cx,cy r", "warn");
        lastPointRef.current = c;
        addEntity({ type: "circle", cx: c.x, cy: c.y, r });
        return logMsg(`CIRCLE r=${r} at ${c.x},${c.y}`, "ok");
      }

      if (action === "arc") {
        const c = parseCoord(args[0], lastPointRef.current);
        const r = Number(args[1]);
        const sa = Number(args[2] ?? 0);
        const ea = Number(args[3] ?? 180);
        if (!c || !Number.isFinite(r)) return logMsg("Usage: ARC cx,cy r startDeg endDeg", "warn");
        addEntity({ type: "arc", cx: c.x, cy: c.y, r, startAngle: sa, endAngle: ea });
        return logMsg(`ARC r=${r} (${sa}°→${ea}°)`, "ok");
      }

      if (action === "text") {
        const p = parseCoord(args[0], lastPointRef.current);
        const txt = args.slice(1).join(" ");
        if (!p || !txt) return logMsg('Usage: TEXT x,y "Label"', "warn");
        addEntity({ type: "text", layer: "ANNOTATIONS", x: p.x, y: p.y, text: txt, size: 80 });
        return logMsg(`TEXT "${txt}"`, "ok");
      }

      if (action === "dim") {
        const p1 = parseCoord(args[0], lastPointRef.current);
        const p2 = parseCoord(args[1], p1 || lastPointRef.current);
        if (!p1 || !p2) return logMsg("Usage: DIM x1,y1 x2,y2", "warn");
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        addEntity({ type: "dim", layer: "DIMENSIONS", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, text: `${Math.round(dist)} ${units}` });
        return logMsg(`DIM ${Math.round(dist)} ${units}`, "ok");
      }

      if (action === "move" || action === "copy") {
        const delta = parseCoord(args[0], { x: 0, y: 0 });
        if (!delta) return logMsg(`Usage: ${action.toUpperCase()} dx,dy`, "warn");
        if (!selectedIds.length) return logMsg("Select entity(s) first.", "warn");
        const sel = new Set(selectedIds);
        if (action === "move") {
          commitEntities(entities.map((e) => (sel.has(e.id) ? moveEntity(e, delta.x, delta.y) : e)), `Moved ${sel.size} entity(s) by ${delta.x},${delta.y}`);
        } else {
          const copies = entities.filter((e) => sel.has(e.id)).map((e) => ({ ...moveEntity(e, delta.x, delta.y), id: makeId("cp") }));
          commitEntities([...entities, ...copies], `Copied ${copies.length} entity(s) by ${delta.x},${delta.y}`);
        }
        return;
      }

      if (action === "rotate") return applyTransformToSelected("rotate", args[0] ?? 90);
      if (action === "scale") return applyTransformToSelected("scale", args[0] ?? 1.25);
      if (action === "mirror") return applyTransformToSelected("mirror");
      if (action === "offset") return applyTransformToSelected("offset", args[0] ?? 100);
      if (action === "array") return applyTransformToSelected("array", { count: Number(args[0] ?? 3), dx: Number(args[1] ?? 650), dy: Number(args[2] ?? 0) });
    },
    [
      addEntity,
      applyTransformToSelected,
      commitEntities,
      entities,
      handleDeleteSelected,
      handleRedo,
      handleUndo,
      isReadOnly,
      layers,
      logMsg,
      selectedIds,
      units,
    ]
  );

  // Global keyboard shortcuts (Ctrl+S, Ctrl+Z, Ctrl+Y, Delete, F3 OSNAP, F8 ORTHO)
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inField) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !inField) {
        e.preventDefault();
        handleRedo();
      } else if (e.key === "F3") {
        e.preventDefault();
        setOsnapEnabled((v) => !v);
      } else if (e.key === "F8") {
        e.preventDefault();
        setOrthoEnabled((v) => !v);
      } else if ((e.key === "Delete" || e.key === "Backspace") && !inField) {
        if (selectedIds.length) {
          e.preventDefault();
          handleDeleteSelected();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleDeleteSelected, handleRedo, handleSave, handleUndo, selectedIds.length]);

  // Apply structured operations returned by Gemini AI
  const applyAiOperations = useCallback(
    (ops) => {
      if (!Array.isArray(ops) || !ops.length) return { count: 0 };
      let nextEntities = [...entities];
      let nextLayers = [...layers];
      let nextActiveLayer = activeLayer;
      let shouldZoom = false;
      let count = 0;

      for (const op of ops) {
        if (op.op === "add_entity" && op.entity?.type) {
          const e = op.entity;
          const layerName = e.layer || nextActiveLayer || "0";
          if (!nextLayers.some((l) => l.name === layerName)) {
            nextLayers.push({ name: layerName, color: ACI_PALETTE[nextLayers.length % ACI_PALETTE.length], visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1.2 });
          }
          nextEntities.push({
            id: makeId("ai"),
            color: "BYLAYER",
            linetype: "BYLAYER",
            ...e,
            layer: layerName,
          });
          count++;
        } else if (op.op === "delete_entity" && op.targetId) {
          const before = nextEntities.length;
          nextEntities = nextEntities.filter((e) => e.id !== op.targetId);
          if (nextEntities.length !== before) count++;
        } else if (op.op === "move_entity" && op.targetId) {
          nextEntities = nextEntities.map((e) =>
            e.id === op.targetId ? moveEntity(e, Number(op.dx) || 0, Number(op.dy) || 0) : e
          );
          count++;
        } else if (op.op === "rotate_entity" && op.targetId) {
          nextEntities = nextEntities.map((e) => {
            if (e.id !== op.targetId) return e;
            const ox = e.cx ?? e.x ?? e.x1 ?? 0;
            const oy = e.cy ?? e.y ?? e.y1 ?? 0;
            return rotateEntity(e, ox, oy, Number(op.angleDeg) || 0);
          });
          count++;
        } else if (op.op === "scale_entity" && op.targetId) {
          nextEntities = nextEntities.map((e) => {
            if (e.id !== op.targetId) return e;
            const ox = e.cx ?? e.x ?? e.x1 ?? 0;
            const oy = e.cy ?? e.y ?? e.y1 ?? 0;
            return scaleEntity(e, ox, oy, Number(op.factor) || 1);
          });
          count++;
        } else if (op.op === "add_layer" && op.layerName) {
          const lname = String(op.layerName).toUpperCase();
          if (!nextLayers.some((l) => l.name === lname)) {
            nextLayers.push({
              name: lname,
              color: op.layerColor || ACI_PALETTE[nextLayers.length % ACI_PALETTE.length],
              visible: true,
              frozen: false,
              locked: false,
              linetype: op.linetype || "continuous",
              lineweight: 1.2,
            });
            count++;
          }
        } else if (op.op === "set_active_layer" && op.layerName) {
          nextActiveLayer = String(op.layerName).toUpperCase();
        } else if (op.op === "clear_all") {
          nextEntities = [];
          count++;
        } else if (op.op === "zoom_extents") {
          shouldZoom = true;
        }
      }

      if (count > 0) {
        pushSnapshot(entities, layers);
        setEntities(nextEntities);
        setLayers(nextLayers);
        setActiveLayer(nextActiveLayer);
        setUnsaved(true);
      }
      if (shouldZoom) {
        setTimeout(() => setZoomExtentsTrigger((n) => n + 1), 60);
      }
      return { count };
    },
    [activeLayer, entities, layers, pushSnapshot]
  );

  const sendAiPrompt = useCallback(
    async (promptText) => {
      const clean = String(promptText || "").trim();
      if (!clean || aiBusy) return;
      if (isReadOnly) {
        setAiMessages((m) => [
          ...m,
          { id: makeId("msg"), role: "error", text: "Read-only mode: AI modifications are disabled for this role/project." },
        ]);
        return;
      }

      setAiMessages((m) => [...m, { id: makeId("msg"), role: "user", text: clean }]);
      setAiInput("");
      setAiBusy(true);
      setRightOpen(true);
      setRightTab("ai");

      try {
        const res = await apiFetch(`/cadcraft/${projectId}/ai`, {
          method: "POST",
          body: JSON.stringify({
            prompt: clean,
            entities,
            layers,
            activeLayer,
            selectedIds,
            units,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setAiMessages((m) => [
            ...m,
            { id: makeId("msg"), role: "error", text: data.detail || "AI drafting request failed." },
          ]);
          logMsg(data.detail || "AI drafting error.", "err");
        } else {
          const { count } = applyAiOperations(data.operations || []);
          const cmds = Array.isArray(data.commands) ? data.commands : [];
          cmds.forEach((c) => logMsg(`[AI] ${c}`, "ai"));
          setAiMessages((m) => [
            ...m,
            {
              id: makeId("msg"),
              role: "assistant",
              text: data.explanation || "Done.",
              commands: cmds,
              opCount: count,
            },
          ]);
        }
      } catch {
        setAiMessages((m) => [
          ...m,
          { id: makeId("msg"), role: "error", text: "Could not reach AI drafting service." },
        ]);
      }
      setAiBusy(false);
    },
    [activeLayer, aiBusy, applyAiOperations, entities, isReadOnly, layers, logMsg, projectId, selectedIds, units]
  );

  // DXF / SVG / Print handlers
  const handleExportDxf = () => {
    const { filename, content } = exportToDxf(entities, layers, docName);
    triggerDownload(content, filename, "application/dxf");
    logMsg(`Exported ${filename}`, "ok");
  };

  const handleImportDxfFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { layers: impLayers, entities: impEntities } = importFromDxf(String(reader.result || ""));
        const mergedLayers = [...layers];
        for (const l of impLayers) {
          if (!mergedLayers.some((x) => x.name === l.name)) mergedLayers.push(l);
        }
        pushSnapshot(entities, layers);
        setLayers(mergedLayers);
        setEntities((prev) => dedupeEntityIds([...prev, ...impEntities]));
        setUnsaved(true);
        setTimeout(() => setZoomExtentsTrigger((n) => n + 1), 60);
        logMsg(`Imported ${impEntities.length} entities from ${file.name}`, "ok");
      } catch {
        logMsg("Failed to parse DXF file.", "err");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleExportSvg = () => {
    const svg = exportToSvg(entities, layers, true);
    const fname = docName.replace(/\.dxf$/i, "") + ".svg";
    triggerDownload(svg, fname, "image/svg+xml;charset=utf-8");
    logMsg(`Exported ${fname}`, "ok");
  };

  const handlePrintSheet = () => {
    const svg = exportToSvg(entities, layers, true);
    const html = `<!doctype html><html><head><meta charset="utf-8"/><title>${docName}</title><style>body{margin:0;padding:24px;font-family:system-ui,sans-serif;background:#fff}header{display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:12px}svg{width:100%;height:78vh;border:1px solid #cbd5e1}@media print{body{padding:0}.no-print{display:none}}</style></head><body><header><strong>${project?.project_name || "ScriptedLines"} — ${docName}</strong><span>Units: ${units.toUpperCase()}</span></header>${svg}<p class="no-print" style="margin-top:12px;color:#475569;font-size:12px">Open this file and use Ctrl/Cmd+P to print or save as PDF.</p></body></html>`;
    const fname = docName.replace(/\.dxf$/i, "") + "-sheet.html";
    triggerDownload(html, fname, "text/html;charset=utf-8");
    logMsg(`Downloaded printable sheet ${fname}`, "ok");
  };

  const handleImportDrawing = async (targetDrwId) => {
    if (!targetDrwId || isReadOnly) return;
    try {
      const res = await apiFetch(`/cadcraft/${projectId}/import-drawing/${targetDrwId}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return logMsg(json.detail || "Import failed.", "err");
      const imported = Array.isArray(json.entities) ? json.entities : [];
      if (!imported.length) return logMsg("Selected drawing has no placed products or shapes yet.", "warn");
      commitEntities(dedupeEntityIds([...entities, ...imported]), `Imported ${imported.length} CAD entities from ${json.drawing_number}.`);
      setTimeout(() => setZoomExtentsTrigger((n) => n + 1), 60);
    } catch {
      logMsg("Failed to import drawing.", "err");
    }
    setImportDrawingId("");
  };

  // Layer operations
  const handleAddLayer = () => {
    const clean = newLayerName.trim().toUpperCase();
    if (!clean || layers.some((l) => l.name === clean)) return;
    setLayers((prev) => [
      ...prev,
      { name: clean, color: ACI_PALETTE[prev.length % ACI_PALETTE.length], visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1.2 },
    ]);
    setActiveLayer(clean);
    setNewLayerName("");
    setUnsaved(true);
  };

  const updateLayer = (name, patch) => {
    setLayers((prev) => prev.map((l) => (l.name === name ? { ...l, ...patch } : l)));
    setUnsaved(true);
  };

  const deleteLayer = (name) => {
    if (name === "0") return;
    setLayers((prev) => prev.filter((l) => l.name !== name));
    if (activeLayer === name) setActiveLayer("0");
    setUnsaved(true);
  };

  const selectedEntity = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    return entities.find((e) => e.id === selectedIds[0]) || null;
  }, [entities, selectedIds]);

  const updateSelectedEntity = (patch) => {
    if (!selectedEntity || isReadOnly) return;
    setEntities((prev) => prev.map((e) => (e.id === selectedEntity.id ? { ...e, ...patch } : e)));
    setUnsaved(true);
  };

  // Place cabinet/preset from CadProductsPanel neatly beside existing millwork
  const handlePlaceProductFromPanel = useCallback(
    (spec, instanceCode) => {
      let maxRight = 0;
      for (const e of entities) {
        if (e.type === "rect" || e.type === "hatch") {
          const r = (Number(e.x) || 0) + (Number(e.width) || 0);
          if (r > maxRight) maxRight = r;
        }
      }
      const originX = maxRight > 0 ? maxRight + 100 : 0;
      const originY = 0;
      const added = buildCabinetEntities(spec, originX, originY, instanceCode);
      commitEntities([...entities, ...added], `Added ${instanceCode} (${spec.width}×${spec.height} mm) to CAD.`);
      if (added[0]) setSelectedIds([added[0].id]);
      setTimeout(() => setZoomExtentsTrigger((n) => n + 1), 60);
    },
    [commitEntities, entities]
  );

  // Save selected entity (millwork rect or generic rect) as a reusable company preset
  const handleSaveSelectedAsPreset = async () => {
    if (!selectedEntity || isReadOnly) return;
    const pm = selectedEntity.productMeta || {};
    const w = Math.round(Number(selectedEntity.width || pm.width || 900));
    const h = Math.round(Number(selectedEntity.height || pm.height || 870));
    const d = Math.round(Number(pm.depth || 600));
    const name = pm.name || selectedEntity.meta || `CAD Preset ${w}×${h}`;
    try {
      const res = await apiFetch("/products", {
        method: "POST",
        body: JSON.stringify({
          name: String(name).slice(0, 80),
          category: "Custom Presets",
          subcategory: pm.compliance_fr ? "Fire-Rated (FR)" : pm.compliance_leed ? "LEED" : "Saved from CAD",
          svg_type: pm.svg_type || "base_door",
          default_width: w > 0 ? w : 900,
          default_height: h > 0 ? h : 870,
          default_depth: d > 0 ? d : 600,
          default_doors: pm.doors ?? 0,
          default_drawers: pm.drawers ?? 0,
          default_shelves: pm.shelves ?? 0,
          default_hinge_side: pm.hinge_side || "",
          default_core_code: pm.core_code || "MDF-19-STD",
          default_laminate_code: pm.laminate_code || "",
          compliance_leed: Boolean(pm.compliance_leed),
          compliance_fsc: Boolean(pm.compliance_fsc),
          compliance_fr: Boolean(pm.compliance_fr),
          compliance_carb_p2: pm.compliance_carb_p2 !== undefined ? Boolean(pm.compliance_carb_p2) : true,
          description: "Saved from CADCraft Studio selection",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.product) {
        window.dispatchEvent(new CustomEvent("sl:products-updated"));
        logMsg(`Saved selected entity as preset ${json.product.code} (${json.product.name}).`, "ok");
      } else {
        logMsg(json.detail || "Could not save preset.", "err");
      }
    } catch {
      logMsg("Network error saving preset.", "err");
    }
  };

  const metrics = selectedEntity ? getEntityMetrics(selectedEntity) : {};

  // Request proactive AI suggestions for current canvas + minor change
  const requestAiSuggestions = useCallback(
    async (lastChange = "Drawing updated") => {
      if (!projectId || suggestBusy) return;
      setSuggestBusy(true);
      setSuggestError("");
      try {
        const res = await apiFetch(`/cadcraft/${projectId}/ai-suggest`, {
          method: "POST",
          body: JSON.stringify({ entities, layers, lastChange, units }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setSuggestError(data.detail || "Could not fetch AI suggestions.");
        } else {
          setSuggestSummary(data.summary || "");
          setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        }
      } catch {
        setSuggestError("Could not reach AI suggestions service.");
      }
      setSuggestBusy(false);
    },
    [entities, layers, projectId, suggestBusy, units]
  );

  // Debounced Auto-Suggest on minor edits when enabled
  useEffect(() => {
    if (!autoSuggest || !unsaved || isReadOnly || loading || !entities.length) return;
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    suggestTimerRef.current = setTimeout(() => {
      requestAiSuggestions(`Minor edit (${entities.length} entities)`);
    }, 2600);
    return () => {
      if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    };
  }, [autoSuggest, entities.length, isReadOnly, loading, requestAiSuggestions, unsaved]);

  // Save a versioned snapshot straight into the project pipeline
  const handleSaveVersionSnapshot = async () => {
    if (isReadOnly || !projectId || versionSaving) return;
    setVersionSaving(true);
    try {
      // Save active doc first so snapshot reflects latest entities
      await apiFetch(`/cadcraft/${projectId}`, {
        method: "PUT",
        body: JSON.stringify({
          drawing_id: drawingId,
          name: docName,
          units,
          active_layer: activeLayer,
          layers,
          entities,
        }),
      });
      const res = await apiFetch(`/pipeline/${projectId}/versions`, {
        method: "POST",
        body: JSON.stringify({
          kind: "draft",
          summary: `Draft saved from CADCraft Studio (${entities.length} entities)`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setUnsaved(false);
        logMsg(`Saved pipeline version: ${json.version?.label}`, "ok");
      } else {
        logMsg(json.detail || "Could not save draft version.", "err");
      }
    } catch {
      logMsg("Network error saving version.", "err");
    }
    setVersionSaving(false);
  };

  // Receive DXF save message from upstream CADCraft ?host=parent iframe bridge
  const handleUpstreamSave = useCallback(
    (msg) => {
      try {
        const text =
          msg.bytes instanceof Uint8Array
            ? new TextDecoder().decode(msg.bytes)
            : typeof msg.text === "string"
            ? msg.text
            : "";
        if (!text) return;
        const { layers: impLayers, entities: impEntities } = importFromDxf(text);
        if (impEntities.length) {
          pushSnapshot(entities, layers);
          setLayers(impLayers.length ? impLayers : layers);
          setEntities(dedupeEntityIds(impEntities));
          setUnsaved(true);
          logMsg(`Synced ${impEntities.length} entities back from Upstream CADCraft.`, "ok");
        }
      } catch {
        logMsg("Could not parse DXF received from upstream frame.", "err");
      }
    },
    [entities, layers, logMsg, pushSnapshot]
  );

  // Close open menu bar dropdown on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;
    const onMouseDown = (e) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const toggleToolGroup = (key) => {
    setOpenToolGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openAiPanel = () => {
    setRightOpen(true);
    setRightTab("ai");
  };

  const openProductsPanel = () => {
    setLeftOpen(true);
    setLeftTab("products");
  };

  const activeLayerObj = layers.find((l) => l.name === activeLayer) || layers[0];

  const runMenuAction = (item) => {
    setOpenMenu(null);
    if (item.action === "open_dxf") {
      fileInputRef.current?.click();
      return;
    }
    if (item.action === "help") {
      setCmdLogOpen(true);
      executeCommand("HELP");
      return;
    }
    if (item.onClick) item.onClick();
  };

  const menus = [
    {
      id: "file",
      label: "File",
      items: [
        { label: "New / Clear Canvas", shortcut: "", disabled: isReadOnly || !entities.length, onClick: () => commitEntities([], "Cleared drawing canvas.") },
        { sep: true },
        { label: "Import DXF…", shortcut: "", disabled: isReadOnly, action: "open_dxf" },
        { label: "Export DXF", shortcut: "", onClick: handleExportDxf },
        { label: "Export SVG", shortcut: "", onClick: handleExportSvg },
        { label: "Print / PDF Sheet", shortcut: "Ctrl+P", onClick: handlePrintSheet },
        { sep: true },
        { label: "Save to Workspace", shortcut: "Ctrl+S", disabled: isReadOnly, onClick: handleSave },
        { label: "Save Version Snapshot…", shortcut: "", disabled: isReadOnly, onClick: handleSaveVersionSnapshot },
        ...(onBack ? [{ sep: true }, { label: "Back to Project", onClick: onBack }] : []),
      ],
    },
    {
      id: "edit",
      label: "Edit",
      items: [
        { label: "Undo", shortcut: "Ctrl+Z", disabled: !past.length, onClick: handleUndo },
        { label: "Redo", shortcut: "Ctrl+Y", disabled: !future.length, onClick: handleRedo },
        { sep: true },
        { label: "Erase Selected", shortcut: "Del", disabled: isReadOnly || !selectedIds.length, onClick: handleDeleteSelected },
        { label: "Select All", shortcut: "", onClick: () => setSelectedIds(entities.map((e) => e.id)) },
        { label: "Clear Selection", shortcut: "Esc", onClick: () => setSelectedIds([]) },
      ],
    },
    {
      id: "view",
      label: "View",
      items: [
        { label: "Zoom Extents", shortcut: "ZE", onClick: () => setZoomExtentsTrigger((n) => n + 1) },
        { sep: true },
        { label: "Model Space", checked: spaceMode === "model", onClick: () => setSpaceMode("model") },
        { label: "Layout1 (Paper Space)", checked: spaceMode === "layout", onClick: () => setSpaceMode("layout") },
        { sep: true },
        { label: "Grid Display", shortcut: "F7", checked: gridEnabled, onClick: () => setGridEnabled((v) => !v) },
        { label: "Snap Mode", shortcut: "F9", checked: snapEnabled, onClick: () => setSnapEnabled((v) => !v) },
        { label: "Ortho Mode", shortcut: "F8", checked: orthoEnabled, onClick: () => setOrthoEnabled((v) => !v) },
        { label: "Object Snap (OSNAP)", shortcut: "F3", checked: osnapEnabled, onClick: () => setOsnapEnabled((v) => !v) },
      ],
    },
    {
      id: "insert",
      label: "Insert",
      items: [
        { label: "Product / Compliance Preset…", onClick: openProductsPanel },
        { label: "Text Annotation…", disabled: isReadOnly, onClick: () => setActiveTool("text") },
        { label: "Cross-Hatch Rectangle", disabled: isReadOnly, onClick: () => setActiveTool("hatch") },
        { sep: true },
        { label: "Import DXF Geometry…", disabled: isReadOnly, action: "open_dxf" },
      ],
    },
    {
      id: "format",
      label: "Format",
      items: [
        { label: "Layers…", onClick: () => { setRightOpen(true); setRightTab("layers"); setShowLayerList(true); } },
        { label: "Layer Objects List…", onClick: () => { setRightOpen(true); setRightTab("entities"); } },
        { sep: true },
        { label: "Units: Millimeters (mm)", checked: units === "mm", disabled: isReadOnly, onClick: () => { setUnits("mm"); setUnsaved(true); } },
        { label: "Units: Inches (in)", checked: units === "in", disabled: isReadOnly, onClick: () => { setUnits("in"); setUnsaved(true); } },
        { label: "Units: Meters (m)", checked: units === "m", disabled: isReadOnly, onClick: () => { setUnits("m"); setUnsaved(true); } },
        { sep: true },
        { label: "Rename Drawing…", disabled: isReadOnly, onClick: () => setEditingDocName(true) },
        { label: "Save Selection as Preset", disabled: isReadOnly || !selectedEntity, onClick: handleSaveSelectedAsPreset },
      ],
    },
    {
      id: "tools",
      label: "Tools",
      items: [
        { label: "AI Co-Drafter", onClick: openAiPanel },
        { label: "Analyze with AI Suggestions", onClick: () => { openAiPanel(); requestAiSuggestions("Menu compliance & design review"); } },
        { sep: true },
        { label: "Built-in CADCraft Studio", checked: engineMode === "builtin", onClick: () => setEngineMode("builtin") },
        { label: "Upstream Live Web View", checked: engineMode === "upstream", onClick: () => setEngineMode("upstream") },
        { sep: true },
        { label: "Toggle Command History", checked: cmdLogOpen, onClick: () => setCmdLogOpen((v) => !v) },
      ],
    },
    {
      id: "draw",
      label: "Draw",
      items: [
        { label: "Line", shortcut: "L", disabled: isReadOnly, onClick: () => setActiveTool("line") },
        { label: "Polyline", shortcut: "PL", disabled: isReadOnly, onClick: () => setActiveTool("polyline") },
        { label: "Rectangle", shortcut: "REC", disabled: isReadOnly, onClick: () => setActiveTool("rect") },
        { label: "Circle", shortcut: "C", disabled: isReadOnly, onClick: () => setActiveTool("circle") },
        { label: "Arc", shortcut: "A", disabled: isReadOnly, onClick: () => setActiveTool("arc") },
        { label: "Ellipse", shortcut: "EL", disabled: isReadOnly, onClick: () => setActiveTool("ellipse") },
        { label: "Hatch", shortcut: "H", disabled: isReadOnly, onClick: () => setActiveTool("hatch") },
        { label: "Point", shortcut: "PO", disabled: isReadOnly, onClick: () => setActiveTool("point") },
        { label: "Single-Line Text", shortcut: "T", disabled: isReadOnly, onClick: () => setActiveTool("text") },
      ],
    },
    {
      id: "dimension",
      label: "Dimension",
      items: [
        { label: "Linear Dimension", shortcut: "D", disabled: isReadOnly, onClick: () => setActiveTool("dim") },
        { label: "Zoom Extents", shortcut: "ZE", onClick: () => setZoomExtentsTrigger((n) => n + 1) },
      ],
    },
    {
      id: "modify",
      label: "Modify",
      items: [
        { label: "Move", shortcut: "M", disabled: isReadOnly, onClick: () => setActiveTool("move") },
        { label: "Copy", shortcut: "CO", disabled: isReadOnly, onClick: () => setActiveTool("copy") },
        { label: "Rotate 90°", shortcut: "RO", disabled: isReadOnly || !selectedIds.length, onClick: () => applyTransformToSelected("rotate", 90) },
        { label: "Scale ×1.25", shortcut: "SC", disabled: isReadOnly || !selectedIds.length, onClick: () => applyTransformToSelected("scale", 1.25) },
        { label: "Mirror Horizontal", shortcut: "MI", disabled: isReadOnly || !selectedIds.length, onClick: () => applyTransformToSelected("mirror") },
        { label: "Offset 100", shortcut: "O", disabled: isReadOnly || !selectedIds.length, onClick: () => applyTransformToSelected("offset", 100) },
        { label: "Array ×3", shortcut: "AR", disabled: isReadOnly || !selectedIds.length, onClick: () => applyTransformToSelected("array", { count: 3, dx: 650, dy: 0 }) },
        { sep: true },
        { label: "Erase", shortcut: "E", disabled: isReadOnly || !selectedIds.length, onClick: handleDeleteSelected },
      ],
    },
    {
      id: "window",
      label: "Window",
      items: [
        { label: "Tool Sets Panel", checked: leftOpen, onClick: () => setLeftOpen((v) => !v) },
        { label: "Layers & Properties Panel", checked: rightOpen, onClick: () => setRightOpen((v) => !v) },
        { sep: true },
        ...(onOpenFullscreen && !fullscreen ? [{ label: "Open Fullscreen Editor", onClick: onOpenFullscreen }] : []),
        ...(onOpenPipeline ? [{ label: "Open Project Pipeline", onClick: onOpenPipeline }] : []),
      ],
    },
    {
      id: "help",
      label: "Help",
      items: [
        { label: "Command Reference (HELP)", action: "help" },
        { label: "Ask AI Co-Drafter", onClick: openAiPanel },
      ],
    },
  ];

  if (loading) {
    return <div className="cc-shell cc-loading">Loading CADCraft Studio...</div>;
  }
  if (loadError) {
    return (
      <div className="cc-shell cc-loading">
        <div className="cc-error-box">
          <div className="cc-error-title">CADCraft unavailable</div>
          <div className="cc-error-msg">{loadError}</div>
          {onBack && <button className="cc-btn" onClick={onBack}>← Back</button>}
        </div>
      </div>
    );
  }

  const paletteBtn = (id, iconName, title, onClickOverride = null, disabled = false) => (
    <button
      key={id}
      type="button"
      className={`cc-pal-btn${!onClickOverride && activeTool === id ? " is-active" : ""}`}
      title={title}
      disabled={disabled}
      onClick={() => (onClickOverride ? onClickOverride() : setActiveTool(id))}
    >
      <CadIcon name={iconName} size={22} />
    </button>
  );

  const qatBtn = (iconName, title, onClick, { active = false, disabled = false, label = null } = {}) => (
    <button
      type="button"
      className={`cc-qat-btn${active ? " is-active" : ""}`}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <CadIcon name={iconName} size={16} />
      {label && <span>{label}</span>}
    </button>
  );

  const propRow = (label, control) => (
    <div className="cc-prop-row">
      <span className="cc-prop-lbl">{label}</span>
      <div className="cc-prop-val">{control}</div>
    </div>
  );

  return (
    <div className={`cc-shell${fullscreen ? " is-fullscreen" : ""}`}>
      {/* Hidden DXF file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".dxf"
        style={{ display: "none" }}
        onChange={handleImportDxfFile}
      />

      {/* ══ TOP SAVE STATUS BANNER (CADCraft Online Style) ══ */}
      <div className="cc-top-banner">
        <div className="cc-banner-left">
          <CadIcon name="check" size={14} className="cc-banner-ico" />
          <span>
            {isReadOnly
              ? "Read-only preview: editing is disabled for this role or released revision"
              : unsaved
              ? "Unsaved changes — press Ctrl+S or Save to sync to workspace"
              : `Synced to workspace · ${project?.project_name || "Project"}`}
          </span>
        </div>
        <div className="cc-banner-right">
          <div className="cc-mode-switch" role="tablist" aria-label="CADCraft engine mode">
            <button
              type="button"
              className={`cc-mode-btn${engineMode === "builtin" ? " is-active" : ""}`}
              onClick={() => setEngineMode("builtin")}
            >
              Built-in Studio
            </button>
            <button
              type="button"
              className={`cc-mode-btn${engineMode === "upstream" ? " is-active" : ""}`}
              onClick={() => setEngineMode("upstream")}
              title="Live Web View of storytold/cadcraft (tracks main branch)"
            >
              Upstream Web
            </button>
          </div>
          {!isReadOnly && (
            <button
              type="button"
              className="cc-banner-btn"
              onClick={handleSaveVersionSnapshot}
              disabled={versionSaving}
              title="Save a versioned Draft snapshot into Project Pipeline"
            >
              {versionSaving ? "Snapshotting…" : "+ Version"}
            </button>
          )}
          {onOpenPipeline && (
            <button type="button" className="cc-banner-btn" onClick={onOpenPipeline}>
              Pipeline →
            </button>
          )}
          <button
            type="button"
            className="cc-banner-btn cc-banner-btn--save"
            onClick={handleSave}
            disabled={isReadOnly || saving}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {/* ══ QUICK ACCESS ICON TOOLBAR ═══════════════════════ */}
      <header className="cc-qat">
        <div className="cc-qat-group">
          {onBack && qatBtn("back", "Back to Project", onBack, { label: "Project" })}
          {qatBtn("newDoc", "New / Clear Canvas", () => commitEntities([], "Cleared drawing canvas."), { disabled: isReadOnly || !entities.length })}
          <button
            type="button"
            className="cc-qat-btn"
            title="Import DXF File"
            disabled={isReadOnly}
            onClick={() => fileInputRef.current?.click()}
          >
            <CadIcon name="open" size={16} />
          </button>
          {qatBtn("save", "Save to Workspace (Ctrl+S)", handleSave, { disabled: isReadOnly || saving })}
          <span className="cc-qat-sep" />
          {qatBtn("undo", "Undo (Ctrl+Z)", handleUndo, { disabled: !past.length })}
          {qatBtn("redo", "Redo (Ctrl+Y)", handleRedo, { disabled: !future.length })}
          <span className="cc-qat-sep" />
          {qatBtn("print", "Print / PDF Sheet", handlePrintSheet)}
          {qatBtn("exportDxf", "Export DXF", handleExportDxf)}
          {qatBtn("exportSvg", "Export SVG", handleExportSvg)}
          <span className="cc-qat-sep" />
          {qatBtn("select", "Select / Hot Grips", () => setActiveTool("select"), { active: activeTool === "select" })}
          {qatBtn("pan", "Pan Viewport", () => setActiveTool("pan"), { active: activeTool === "pan" })}
          {qatBtn("zoomExtents", "Zoom Extents (ZE)", () => setZoomExtentsTrigger((n) => n + 1))}
          <span className="cc-qat-sep" />
          {qatBtn("products", "Products & Compliance Presets", openProductsPanel, { active: leftOpen && leftTab === "products", label: "Products" })}
          {qatBtn("layers", "Layers Panel", () => { setRightOpen(true); setRightTab("layers"); }, { active: rightOpen && rightTab === "layers" })}
          {qatBtn("ai", "AI Co-Drafter & Suggestions", openAiPanel, { active: rightOpen && rightTab === "ai", label: "AI Drafter" })}
          {projectDrawings.length > 0 && !isReadOnly && (
            <select
              className="cc-import-select"
              value={importDrawingId}
              onChange={(e) => handleImportDrawing(e.target.value)}
              title="Import placed cabinets & walls from a ScriptedLines drawing"
            >
              <option value="">Import Drawing…</option>
              {projectDrawings.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.drawing_number} — {d.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="cc-qat-group">
          <button
            type="button"
            className="cc-qat-btn"
            title="Command Reference (HELP)"
            onClick={() => { setCmdLogOpen(true); executeCommand("HELP"); }}
          >
            <CadIcon name="help" size={16} />
          </button>
          {onOpenFullscreen && !fullscreen && qatBtn("fullscreen", "Open Fullscreen Editor", onOpenFullscreen)}
        </div>
      </header>

      {/* ══ CLASSIC MENU BAR WITH DROPDOWNS ═════════════════ */}
      <nav className="cc-menubar" ref={menuBarRef} aria-label="CADCraft menu bar">
        {menus.map((menu) => {
          const isOpen = openMenu === menu.id;
          return (
            <div key={menu.id} className="cc-menu-wrap">
              <button
                type="button"
                className={`cc-menu-trigger${isOpen ? " is-open" : ""}`}
                onClick={() => setOpenMenu(isOpen ? null : menu.id)}
                onMouseEnter={() => { if (openMenu) setOpenMenu(menu.id); }}
              >
                {menu.label}
              </button>
              {isOpen && (
                <div className="cc-menu-drop" role="menu">
                  {menu.items.map((item, idx) =>
                    item.sep ? (
                      <div key={`sep_${idx}`} className="cc-menu-sep" />
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        className="cc-menu-item"
                        disabled={item.disabled}
                        onClick={() => runMenuAction(item)}
                      >
                        <span className="cc-menu-check">
                          {item.checked ? <CadIcon name="check" size={12} /> : null}
                        </span>
                        <span className="cc-menu-lbl">{item.label}</span>
                        {item.shortcut && <span className="cc-menu-key">{item.shortcut}</span>}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* ══ DOCUMENT TAB STRIP ══════════════════════════════ */}
      <div className="cc-doctabs">
        <button
          type="button"
          className="cc-doctab-icon"
          title="Toggle Tool Sets panel"
          onClick={() => setLeftOpen((v) => !v)}
        >
          <CadIcon name="panelLeft" size={14} />
        </button>
        <button
          type="button"
          className="cc-doctab-icon"
          title="Import DXF"
          disabled={isReadOnly}
          onClick={() => fileInputRef.current?.click()}
        >
          <CadIcon name="plus" size={14} />
        </button>
        <div className="cc-doctab is-active" onDoubleClick={() => { if (!isReadOnly) setEditingDocName(true); }}>
          {editingDocName && !isReadOnly ? (
            <input
              autoFocus
              className="cc-doctab-input"
              value={docName}
              onChange={(e) => { setDocName(e.target.value); setUnsaved(true); }}
              onBlur={() => setEditingDocName(false)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") setEditingDocName(false); }}
            />
          ) : (
            <span className="cc-doctab-title" title="Double-click to rename drawing">
              {docName}{unsaved && !isReadOnly ? " *" : ""}
            </span>
          )}
          <span className="cc-doctab-units">{units}</span>
          {isReadOnly && <span className="cc-doctab-ro">Read-Only</span>}
        </div>
        <div className="cc-doctab-spacer" />
        <button
          type="button"
          className="cc-doctab-meta"
          onClick={openAiPanel}
          title="Open AI Co-Drafter & Proactive Suggestions"
        >
          <CadIcon name="ai" size={13} />
          <span>AI Co-Drafter</span>
        </button>
      </div>

      {/* ══ MAIN WORKSPACE ════════════════════════════════ */}
      <div className="cc-body">
        {/* Left Dock: Tool Sets (Drafting | Products) */}
        {leftOpen && (
          <aside className={`cc-panel cc-panel--left${leftTab === "products" ? " cc-panel--left-wide" : ""}`}>
            <div className="cc-dock-label-row">
              <span className="cc-dock-pill-title">Tool Sets</span>
              <button type="button" className="cc-mini-btn" onClick={() => setLeftOpen(false)} title="Collapse Tool Sets">
                <CadIcon name="close" size={13} />
              </button>
            </div>
            <div className="cc-left-tabs">
              <button
                type="button"
                className={`cc-ltab${leftTab === "drafting" ? " is-active" : ""}`}
                onClick={() => setLeftTab("drafting")}
              >
                Drafting
              </button>
              <button
                type="button"
                className={`cc-ltab${leftTab === "products" ? " is-active" : ""}`}
                onClick={() => setLeftTab("products")}
              >
                Products
              </button>
            </div>

            {leftTab === "products" ? (
              <CadProductsPanel
                projectDrawings={projectDrawings}
                activeDrawingId={drawingId}
                isReadOnly={isReadOnly}
                onPlaceProduct={handlePlaceProductFromPanel}
                onLog={logMsg}
              />
            ) : (
              <div className="cc-toolsets-scroll">
                {/* Draw */}
                <div className="cc-tgroup">
                  <button type="button" className="cc-tgroup-hdr" onClick={() => toggleToolGroup("draw")}>
                    <CadIcon name={openToolGroups.draw ? "chevronDown" : "chevronRight"} size={12} />
                    <span>Draw</span>
                  </button>
                  {openToolGroups.draw && (
                    <div className="cc-tgroup-grid cc-tgroup-grid--hero">
                      {paletteBtn("line", "line", "Line (L)", null, isReadOnly)}
                      {paletteBtn("polyline", "polyline", "Polyline (PL)", null, isReadOnly)}
                      {paletteBtn("circle", "circle", "Circle (C)", null, isReadOnly)}
                      {paletteBtn("arc", "arc", "Arc 3-Point (A)", null, isReadOnly)}
                      {paletteBtn("rect", "rect", "Rectangle (REC)", null, isReadOnly)}
                      {paletteBtn("ellipse", "ellipse", "Ellipse (EL)", null, isReadOnly)}
                      {paletteBtn("point", "point", "Point (PO)", null, isReadOnly)}
                      {paletteBtn("select", "select", "Select / Grips", null, false)}
                    </div>
                  )}
                </div>

                {/* Hatch */}
                <div className="cc-tgroup">
                  <button type="button" className="cc-tgroup-hdr" onClick={() => toggleToolGroup("hatch")}>
                    <CadIcon name={openToolGroups.hatch ? "chevronDown" : "chevronRight"} size={12} />
                    <span>Hatch</span>
                  </button>
                  {openToolGroups.hatch && (
                    <div className="cc-tgroup-grid">
                      {paletteBtn("hatch", "hatch", "Cross-Hatch Rectangle (H)", null, isReadOnly)}
                    </div>
                  )}
                </div>

                {/* Block / Millwork Presets */}
                <div className="cc-tgroup">
                  <button type="button" className="cc-tgroup-hdr" onClick={() => toggleToolGroup("block")}>
                    <CadIcon name={openToolGroups.block ? "chevronDown" : "chevronRight"} size={12} />
                    <span>Block &amp; Presets</span>
                  </button>
                  {openToolGroups.block && (
                    <div className="cc-tgroup-grid">
                      {paletteBtn("open_products", "products", "Place Product / Compliance Preset", openProductsPanel, false)}
                      {paletteBtn("save_preset", "block", "Save Selection as Custom Preset", handleSaveSelectedAsPreset, isReadOnly || !selectedEntity)}
                      <button
                        type="button"
                        className="cc-pal-btn"
                        title="Import DXF"
                        disabled={isReadOnly}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <CadIcon name="importDrawing" size={22} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Modify */}
                <div className="cc-tgroup">
                  <button type="button" className="cc-tgroup-hdr" onClick={() => toggleToolGroup("modify")}>
                    <CadIcon name={openToolGroups.modify ? "chevronDown" : "chevronRight"} size={12} />
                    <span>Modify</span>
                  </button>
                  {openToolGroups.modify && (
                    <div className="cc-tgroup-grid cc-tgroup-grid--dense">
                      {paletteBtn("move", "move", "Move (M)", null, isReadOnly)}
                      {paletteBtn("copy", "copy", "Copy (CO)", null, isReadOnly)}
                      {paletteBtn("rotate", "rotate", "Rotate +90° (RO)", () => applyTransformToSelected("rotate", 90), isReadOnly || !selectedIds.length)}
                      {paletteBtn("scale", "scale", "Scale ×1.25 (SC)", () => applyTransformToSelected("scale", 1.25), isReadOnly || !selectedIds.length)}
                      {paletteBtn("mirror", "mirror", "Mirror Horizontal (MI)", () => applyTransformToSelected("mirror"), isReadOnly || !selectedIds.length)}
                      {paletteBtn("offset", "offset", "Offset 100 (O)", () => applyTransformToSelected("offset", 100), isReadOnly || !selectedIds.length)}
                      {paletteBtn("array", "array", "Array ×3 (AR)", () => applyTransformToSelected("array", { count: 3, dx: 650, dy: 0 }), isReadOnly || !selectedIds.length)}
                      {paletteBtn("erase", "erase", "Erase Selected (E / Del)", handleDeleteSelected, isReadOnly || !selectedIds.length)}
                    </div>
                  )}
                </div>

                {/* Text */}
                <div className="cc-tgroup">
                  <button type="button" className="cc-tgroup-hdr" onClick={() => toggleToolGroup("text")}>
                    <CadIcon name={openToolGroups.text ? "chevronDown" : "chevronRight"} size={12} />
                    <span>Text</span>
                  </button>
                  {openToolGroups.text && (
                    <div className="cc-tgroup-grid">
                      {paletteBtn("text", "text", "Single-Line Text Annotation (T)", null, isReadOnly)}
                    </div>
                  )}
                </div>

                {/* Dimension */}
                <div className="cc-tgroup">
                  <button type="button" className="cc-tgroup-hdr" onClick={() => toggleToolGroup("dimension")}>
                    <CadIcon name={openToolGroups.dimension ? "chevronDown" : "chevronRight"} size={12} />
                    <span>Dimension</span>
                  </button>
                  {openToolGroups.dimension && (
                    <div className="cc-tgroup-grid">
                      {paletteBtn("dim", "dim", "Linear Dimension (D)", null, isReadOnly)}
                      {paletteBtn("ze", "zoomExtents", "Zoom Extents (ZE)", () => setZoomExtentsTrigger((n) => n + 1), false)}
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Center Canvas (Built-in CADCraft Online Viewport or Upstream Web View) */}
        <main className="cc-center">
          {engineMode === "upstream" ? (
            <UpstreamCadView
              docName={docName}
              onBuildDxf={() => exportToDxf(entities, layers, docName)}
              onBridgeSave={handleUpstreamSave}
              onLog={logMsg}
            />
          ) : (
            <>
              <CadCanvas
                entities={entities}
                layers={layers}
                activeLayer={activeLayer}
                activeTool={activeTool}
                selectedIds={selectedIds}
                setSelectedIds={setSelectedIds}
                gridEnabled={gridEnabled}
                snapEnabled={snapEnabled}
                orthoEnabled={orthoEnabled}
                osnapEnabled={osnapEnabled}
                spaceMode={spaceMode}
                units={units}
                projectName={project?.project_name || "ScriptedLines"}
                docName={docName}
                isReadOnly={isReadOnly}
                zoomExtentsTrigger={zoomExtentsTrigger}
                gripMode={gripMode}
                onGripModeChange={setGripMode}
                onCommitEntities={commitEntities}
                onAddEntity={addEntity}
                onRequestText={(world) => setTextModal({ x: world.x, y: world.y, text: "", size: 80 })}
                onCursorMove={(w) => {
                  if (cursorLabelRef.current) {
                    cursorLabelRef.current.textContent = `${Math.round(w.x)}, ${Math.round(w.y)} ${units}`;
                  }
                }}
                onStatusMessage={(msg) => logMsg(msg, "sys")}
              />

              {/* Viewport Top-Left In-Canvas Controls */}
              <div className="cc-vp-controls">
                <button type="button" onClick={() => setZoomExtentsTrigger((n) => n + 1)} title="Zoom Extents">
                  [Top]
                </button>
                <button type="button" onClick={() => setSpaceMode((m) => (m === "model" ? "layout" : "model"))} title="Switch Model / Layout1">
                  [{spaceMode === "model" ? "2D Wireframe" : "Layout1 Sheet"}]
                </button>
              </div>

              {/* ViewCube Compass Dial (Top-Right of Canvas) */}
              <div className="cc-viewcube" aria-label="Viewport navigation compass">
                <button
                  type="button"
                  className="cc-vc-home"
                  title="Zoom Extents"
                  onClick={() => setZoomExtentsTrigger((n) => n + 1)}
                >
                  <CadIcon name="home" size={14} />
                </button>
                <div className="cc-vc-ring">
                  <span className="cc-vc-card cc-vc-n">N</span>
                  <span className="cc-vc-card cc-vc-e">E</span>
                  <span className="cc-vc-card cc-vc-s">S</span>
                  <span className="cc-vc-card cc-vc-w">W</span>
                  <button
                    type="button"
                    className="cc-vc-cube"
                    onClick={() => setZoomExtentsTrigger((n) => n + 1)}
                    title="Reset Top View (Zoom Extents)"
                  >
                    TOP
                  </button>
                </div>
                <button
                  type="button"
                  className="cc-vc-wcs"
                  onClick={() => setGridEnabled((v) => !v)}
                  title="Toggle drafting grid"
                >
                  WCS
                </button>
              </div>

              {/* Bottom-Left WCS Origin Trihedron */}
              <div className="cc-ucs-icon" aria-hidden="true">
                <svg viewBox="0 0 64 64" width="54" height="54">
                  <text x="6" y="13" fill="#cbd5e1" fontSize="11" fontFamily="system-ui, sans-serif">Y</text>
                  <line x1="10" y1="18" x2="10" y2="54" stroke="#cbd5e1" strokeWidth="1.2" />
                  <line x1="10" y1="54" x2="46" y2="54" stroke="#cbd5e1" strokeWidth="1.2" />
                  <rect x="7" y="51" width="6" height="6" fill="none" stroke="#cbd5e1" strokeWidth="1.1" />
                  <text x="50" y="58" fill="#cbd5e1" fontSize="11" fontFamily="system-ui, sans-serif">X</text>
                </svg>
              </div>

              {/* Active Hot-Grip Mode Callout */}
              {selectedIds.length > 0 && !isReadOnly && (
                <div className="cc-hud-pill">
                  Grip Mode: <strong>{gripMode}</strong> · Press <kbd>Space</kbd> to cycle
                </div>
              )}

              {/* Floating Command Line Bar (Matches CADCraft Online) */}
              <div className="cc-floating-cli">
                {cmdLogOpen && (
                  <div className="cc-cmd-log">
                    {cmdLog.slice(-18).map((entry, idx) => (
                      <div key={idx} className={`cc-log-line cc-log--${entry.type}`}>
                        {entry.text}
                      </div>
                    ))}
                  </div>
                )}
                <div className="cc-cli-pill">
                  <span className="cc-cli-prompt">&gt;_</span>
                  <input
                    ref={cmdInputRef}
                    className="cc-cli-input"
                    placeholder="Type a command  (L, REC, C, D, M, ZE, HELP)"
                    value={cmdInput}
                    onChange={(e) => setCmdInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        executeCommand(cmdInput);
                        setCmdInput("");
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        const next = Math.min(cmdHistory.length - 1, cmdHistIdx + 1);
                        if (next >= 0 && cmdHistory[next]) {
                          setCmdHistIdx(next);
                          setCmdInput(cmdHistory[next]);
                        }
                      } else if (e.key === "ArrowDown") {
                        e.preventDefault();
                        const next = cmdHistIdx - 1;
                        setCmdHistIdx(next);
                        setCmdInput(next >= 0 ? cmdHistory[next] : "");
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="cc-cli-toggle"
                    onClick={() => setCmdLogOpen((v) => !v)}
                    title={cmdLogOpen ? "Hide command history" : "Show command history"}
                  >
                    <CadIcon name={cmdLogOpen ? "chevronDown" : "chevronUp"} size={14} />
                  </button>
                </div>
              </div>
            </>
          )}
        </main>

        {/* Right Split Dock: Layers / AI / Objects (Top) + Properties (Bottom) */}
        {rightOpen && (
          <aside className="cc-panel cc-panel--right">
            {/* ── Top Dock Card: Layers | AI Co-Drafter | Objects ── */}
            <section className="cc-dock-card cc-dock-card--top">
              <div className="cc-right-tabs">
                <button
                  type="button"
                  className={`cc-rtab${rightTab === "layers" ? " is-active" : ""}`}
                  onClick={() => setRightTab("layers")}
                >
                  Layers
                </button>
                <button
                  type="button"
                  className={`cc-rtab${rightTab === "ai" ? " is-active" : ""}`}
                  onClick={() => setRightTab("ai")}
                >
                  AI Co-Drafter
                </button>
                <button
                  type="button"
                  className={`cc-rtab${rightTab === "entities" ? " is-active" : ""}`}
                  onClick={() => setRightTab("entities")}
                >
                  Objects ({entities.length})
                </button>
              </div>

              {rightTab === "layers" && (
                <div className="cc-layers-card">
                  <div className="cc-layers-toolbar">
                    <span className="cc-card-title">Layers</span>
                    <div className="cc-layers-tools">
                      <button
                        type="button"
                        className="cc-icon-act"
                        disabled={isReadOnly || !activeLayerObj}
                        title={activeLayerObj?.visible !== false ? "Hide active layer" : "Show active layer"}
                        onClick={() => activeLayerObj && updateLayer(activeLayerObj.name, { visible: activeLayerObj.visible === false })}
                      >
                        <CadIcon name={activeLayerObj?.visible !== false ? "eye" : "eyeOff"} size={14} />
                      </button>
                      <button
                        type="button"
                        className="cc-icon-act"
                        disabled={isReadOnly || !activeLayerObj}
                        title={activeLayerObj?.locked ? "Unlock active layer" : "Lock active layer"}
                        onClick={() => activeLayerObj && updateLayer(activeLayerObj.name, { locked: !activeLayerObj.locked })}
                      >
                        <CadIcon name={activeLayerObj?.locked ? "lock" : "unlock"} size={14} />
                      </button>
                      <button
                        type="button"
                        className="cc-icon-act"
                        disabled={isReadOnly || !activeLayerObj || activeLayerObj.name === "0"}
                        title="Delete active layer"
                        onClick={() => activeLayerObj && deleteLayer(activeLayerObj.name)}
                      >
                        <CadIcon name="trash" size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Active layer selector */}
                  <div className="cc-active-layer-bar">
                    <span
                      className="cc-swatch-dot"
                      style={{ background: activeLayerObj?.color || "#e5e7eb" }}
                    />
                    <select
                      className="cc-layer-select"
                      value={activeLayer}
                      onChange={(e) => setActiveLayer(e.target.value)}
                      aria-label="Active layer"
                    >
                      {layers.map((l) => (
                        <option key={l.name} value={l.name}>{l.name}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    className="cc-layer-toggle-list"
                    onClick={() => setShowLayerList((v) => !v)}
                  >
                    <CadIcon name={showLayerList ? "chevronDown" : "chevronRight"} size={12} />
                    <span>{showLayerList ? "Hide Layer List" : "Show Layer List"} ({layers.length})</span>
                  </button>

                  {showLayerList && (
                    <div className="cc-layer-list">
                      {layers.map((l) => {
                        const isActive = activeLayer === l.name;
                        return (
                          <div
                            key={l.name}
                            className={`cc-layer-row${isActive ? " is-active" : ""}`}
                            onClick={() => setActiveLayer(l.name)}
                          >
                            <input
                              type="color"
                              className="cc-layer-color"
                              value={l.color || "#e5e7eb"}
                              disabled={isReadOnly}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => updateLayer(l.name, { color: e.target.value })}
                              title="Layer color"
                            />
                            <span className="cc-layer-name">{l.name}</span>
                            <button
                              type="button"
                              className={`cc-layer-flag${l.visible !== false ? " is-on" : ""}`}
                              onClick={(e) => { e.stopPropagation(); updateLayer(l.name, { visible: l.visible === false }); }}
                              title={l.visible !== false ? "Hide layer" : "Show layer"}
                            >
                              <CadIcon name={l.visible !== false ? "eye" : "eyeOff"} size={13} />
                            </button>
                            <button
                              type="button"
                              className={`cc-layer-flag${l.locked ? " is-warn" : ""}`}
                              onClick={(e) => { e.stopPropagation(); updateLayer(l.name, { locked: !l.locked }); }}
                              title={l.locked ? "Unlock layer" : "Lock layer"}
                            >
                              <CadIcon name={l.locked ? "lock" : "unlock"} size={13} />
                            </button>
                            {l.name !== "0" && !isReadOnly && (
                              <button
                                type="button"
                                className="cc-layer-del"
                                onClick={(e) => { e.stopPropagation(); deleteLayer(l.name); }}
                                title="Delete layer"
                              >
                                <CadIcon name="close" size={12} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {!isReadOnly && (
                    <div className="cc-layer-add">
                      <input
                        className="cc-input"
                        placeholder="New layer name…"
                        value={newLayerName}
                        onChange={(e) => setNewLayerName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleAddLayer()}
                      />
                      <button type="button" className="cc-btn" onClick={handleAddLayer} title="Add layer">
                        +
                      </button>
                    </div>
                  )}
                </div>
              )}

              {rightTab === "ai" && (
                <div className="cc-ai-panel">
                  <div className="cc-suggest-box">
                    <div className="cc-suggest-hdr">
                      <span>AI Suggestions</span>
                      <div className="cc-suggest-hdr-btns">
                        <label className="cc-auto-toggle" title="Auto-analyze minor edits">
                          <input
                            type="checkbox"
                            checked={autoSuggest}
                            onChange={(e) => setAutoSuggest(e.target.checked)}
                            disabled={isReadOnly}
                          />
                          Auto
                        </label>
                        <button
                          type="button"
                          className="cc-mini-action"
                          disabled={suggestBusy}
                          onClick={() => requestAiSuggestions("Manual design & compliance review")}
                        >
                          {suggestBusy ? "…" : "Analyze"}
                        </button>
                      </div>
                    </div>
                    {suggestError && <div className="cc-suggest-err">{suggestError}</div>}
                    {suggestSummary && !suggestError && (
                      <div className="cc-suggest-summary">{suggestSummary}</div>
                    )}
                    {suggestions.map((sg, i) => (
                      <div key={`${sg.title}_${i}`} className={`cc-sg-card cc-sg--${sg.severity}`}>
                        <div className="cc-sg-top">
                          <span className="cc-sg-cat">{sg.category}</span>
                          <strong>{sg.title}</strong>
                        </div>
                        <div className="cc-sg-reason">{sg.reason}</div>
                        <div className="cc-sg-actions">
                          <button
                            type="button"
                            className="cc-sg-apply"
                            disabled={isReadOnly || !sg.operations?.length}
                            onClick={() => {
                              const { count } = applyAiOperations(sg.operations || []);
                              logMsg(`Applied AI suggestion: ${sg.title} (${count} ops)`, "ai");
                              setSuggestions((prev) => prev.filter((_, idx) => idx !== i));
                            }}
                          >
                            {sg.fixLabel || "Apply Fix"}
                          </button>
                          <button
                            type="button"
                            className="cc-sg-dismiss"
                            onClick={() => setSuggestions((prev) => prev.filter((_, idx) => idx !== i))}
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cc-ai-chips">
                    {QUICK_AI_PROMPTS.map((q) => (
                      <button key={q} type="button" className="cc-chip" onClick={() => sendAiPrompt(q)} disabled={aiBusy || isReadOnly}>
                        {q}
                      </button>
                    ))}
                  </div>
                  <div className="cc-ai-feed">
                    {aiMessages.map((m) => (
                      <div key={m.id} className={`cc-ai-msg cc-ai-msg--${m.role}`}>
                        <div className="cc-ai-text">{m.text}</div>
                        {m.commands?.length > 0 && (
                          <div className="cc-ai-cmds">
                            {m.commands.map((c, idx) => (
                              <code key={idx}>{c}</code>
                            ))}
                          </div>
                        )}
                        {m.opCount > 0 && (
                          <button type="button" className="cc-undo-ai" onClick={handleUndo} disabled={!past.length}>
                            Undo AI change
                          </button>
                        )}
                      </div>
                    ))}
                    {aiBusy && <div className="cc-ai-msg cc-ai-msg--assistant">Drafting geometry…</div>}
                  </div>
                  <div className="cc-ai-compose">
                    <textarea
                      className="cc-ai-input"
                      rows={2}
                      placeholder={isReadOnly ? "Read-only mode" : "Tell AI what to draw or modify…"}
                      value={aiInput}
                      disabled={aiBusy || isReadOnly}
                      onChange={(e) => setAiInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          sendAiPrompt(aiInput);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="cc-btn cc-btn--primary"
                      disabled={aiBusy || isReadOnly || !aiInput.trim()}
                      onClick={() => sendAiPrompt(aiInput)}
                    >
                      {aiBusy ? "…" : "Run"}
                    </button>
                  </div>
                </div>
              )}

              {rightTab === "entities" && (
                <div className="cc-ent-list">
                  {!entities.length && <div className="cc-empty-side">No entities yet. Draw on canvas, type a command, or ask AI Co-Drafter.</div>}
                  {entities.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      className={`cc-ent-row${selectedIds.includes(e.id) ? " is-active" : ""}`}
                      onClick={() => setSelectedIds([e.id])}
                    >
                      <span className="cc-ent-layer">{e.layer}</span>
                      <span className="cc-ent-lbl">{defaultEntityLabel(e)}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* ── Bottom Dock Card: Properties Inspector ── */}
            <section className="cc-dock-card cc-dock-card--bottom">
              <div className="cc-props-hdr-bar">
                <span className="cc-card-title">Properties</span>
                <div className="cc-seg">
                  <button
                    type="button"
                    className={propsScope === "all" ? "is-active" : ""}
                    onClick={() => setPropsScope("all")}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={propsScope === "geom" ? "is-active" : ""}
                    onClick={() => setPropsScope("geom")}
                  >
                    Geom
                  </button>
                </div>
              </div>

              <div className="cc-props-selection">
                {selectedEntity
                  ? `${selectedEntity.type.toUpperCase()} (${selectedEntity.layer})`
                  : selectedIds.length > 1
                  ? `${selectedIds.length} objects selected`
                  : "No selection"}
              </div>

              <div className="cc-props-table">
                {!selectedEntity ? (
                  <>
                    {propRow("Color", <span className="cc-prop-static"><span className="cc-swatch-dot" style={{ background: activeLayerObj?.color || "#e5e7eb" }} /> ByLayer</span>)}
                    {propRow("Layer", <span className="cc-prop-static">{activeLayer}</span>)}
                    {propRow("Linetype", <span className="cc-prop-static">{activeLayerObj?.linetype || "ByLayer"}</span>)}
                    {propRow("Lineweight", <span className="cc-prop-static">{activeLayerObj?.lineweight ?? 1} px</span>)}
                    {propRow("Units", <span className="cc-prop-static">{units}</span>)}
                    {propRow("Space", <span className="cc-prop-static">{spaceMode === "model" ? "Model" : "Layout1"}</span>)}
                    {propRow("Entities", <span className="cc-prop-static">{entities.length}</span>)}
                  </>
                ) : (
                  <>
                    {propsScope === "all" && (
                      <>
                        {propRow(
                          "Color",
                          <select
                            className="cc-prop-input"
                            value={selectedEntity.color || "BYLAYER"}
                            disabled={isReadOnly}
                            onChange={(e) => updateSelectedEntity({ color: e.target.value })}
                          >
                            <option value="BYLAYER">ByLayer</option>
                            {ACI_PALETTE.map((hex) => <option key={hex} value={hex}>{hex}</option>)}
                          </select>
                        )}
                        {propRow(
                          "Layer",
                          <select
                            className="cc-prop-input"
                            value={selectedEntity.layer}
                            disabled={isReadOnly}
                            onChange={(e) => updateSelectedEntity({ layer: e.target.value })}
                          >
                            {layers.map((l) => <option key={l.name} value={l.name}>{l.name}</option>)}
                          </select>
                        )}
                        {propRow(
                          "Linetype",
                          <select
                            className="cc-prop-input"
                            value={selectedEntity.linetype || "BYLAYER"}
                            disabled={isReadOnly}
                            onChange={(e) => updateSelectedEntity({ linetype: e.target.value })}
                          >
                            <option value="BYLAYER">ByLayer</option>
                            <option value="continuous">Continuous</option>
                            <option value="dashed">Dashed</option>
                            <option value="center">Center</option>
                          </select>
                        )}
                      </>
                    )}
                    {["x1", "y1", "x2", "y2", "x", "y", "width", "height", "cx", "cy", "r", "rx", "ry", "size"].map(
                      (k) =>
                        selectedEntity[k] !== undefined && (
                          <div key={k} className="cc-prop-row">
                            <span className="cc-prop-lbl">{k}</span>
                            <div className="cc-prop-val">
                              <input
                                type="number"
                                className="cc-prop-input"
                                disabled={isReadOnly}
                                value={Math.round(selectedEntity[k] * 100) / 100}
                                onChange={(e) => updateSelectedEntity({ [k]: Number(e.target.value) })}
                              />
                            </div>
                          </div>
                        )
                    )}
                    {selectedEntity.text !== undefined &&
                      propRow(
                        "Text",
                        <input
                          className="cc-prop-input"
                          disabled={isReadOnly}
                          value={selectedEntity.text}
                          onChange={(e) => updateSelectedEntity({ text: e.target.value })}
                        />
                      )}
                    {(metrics.length !== undefined || metrics.perimeter !== undefined || metrics.area !== undefined) && (
                      <div className="cc-metrics">
                        {metrics.length !== undefined && <div>Length: <strong>{Math.round(metrics.length)} {units}</strong></div>}
                        {metrics.perimeter !== undefined && <div>Perimeter: <strong>{Math.round(metrics.perimeter)} {units}</strong></div>}
                        {metrics.area !== undefined && <div>Area: <strong>{Math.round(metrics.area).toLocaleString()} {units}²</strong></div>}
                      </div>
                    )}
                    {selectedEntity.meta && (
                      <div className="cc-meta-box">{selectedEntity.meta}</div>
                    )}
                    {!isReadOnly && (selectedEntity.type === "rect" || selectedEntity.productMeta) && (
                      <button
                        type="button"
                        className="cc-btn cc-btn--primary cc-preset-save-btn"
                        onClick={handleSaveSelectedAsPreset}
                      >
                        Save as Custom Preset
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>
          </aside>
        )}
      </div>

      {/* ══ BOTTOM STATUS BAR (CADCraft Online Style) ═══════ */}
      <footer className="cc-statusbar">
        <div className="cc-sb-left">
          <button type="button" className="cc-sb-icon" onClick={() => setLeftOpen((v) => !v)} title="Toggle Tool Sets">
            <CadIcon name="panelLeft" size={14} />
          </button>
          <button type="button" className="cc-sb-icon" onClick={() => setCmdLogOpen((v) => !v)} title="Toggle command history">
            <CadIcon name="list" size={14} />
          </button>
          <button
            type="button"
            className={`cc-space-tab${spaceMode === "model" ? " is-active" : ""}`}
            onClick={() => setSpaceMode("model")}
          >
            Model
          </button>
          <button
            type="button"
            className={`cc-space-tab${spaceMode === "layout" ? " is-active" : ""}`}
            onClick={() => setSpaceMode("layout")}
          >
            Layout1
          </button>
        </div>

        <div className="cc-sb-right">
          <span className="cc-coords" ref={cursorLabelRef}>0, 0 {units}</span>
          <select
            className="cc-unit-select"
            value={units}
            disabled={isReadOnly}
            onChange={(e) => { setUnits(e.target.value); setUnsaved(true); }}
            title="Drafting units"
          >
            <option value="mm">mm</option>
            <option value="in">in</option>
            <option value="m">m</option>
          </select>
          <span className="cc-qat-sep" />
          <button type="button" className={`cc-sb-tog${gridEnabled ? " is-on" : ""}`} onClick={() => setGridEnabled((v) => !v)} title="Grid Display (F7)">
            <CadIcon name="grid" size={14} />
          </button>
          <button type="button" className={`cc-sb-tog${snapEnabled ? " is-on" : ""}`} onClick={() => setSnapEnabled((v) => !v)} title="Snap Mode (F9)">
            <CadIcon name="snap" size={14} />
          </button>
          <button type="button" className={`cc-sb-tog${orthoEnabled ? " is-on" : ""}`} onClick={() => setOrthoEnabled((v) => !v)} title="Ortho Mode (F8)">
            <CadIcon name="ortho" size={14} />
          </button>
          <button type="button" className={`cc-sb-tog${osnapEnabled ? " is-on" : ""}`} onClick={() => setOsnapEnabled((v) => !v)} title="Object Snap / OSNAP (F3)">
            <CadIcon name="osnap" size={14} />
          </button>
          <button type="button" className={`cc-sb-tog${rightOpen ? " is-on" : ""}`} onClick={() => setRightOpen((v) => !v)} title="Toggle Right Dock (Layers & Properties)">
            <CadIcon name="panelRight" size={14} />
          </button>
        </div>
      </footer>

      {/* Inline Text Entry Modal */}
      {textModal && (
        <div className="cc-modal-backdrop" onClick={() => setTextModal(null)}>
          <div className="cc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cc-modal-title">Add Text Annotation</div>
            <label className="cc-prop-field">
              <span>Text</span>
              <input
                autoFocus
                className="cc-input"
                value={textModal.text}
                onChange={(e) => setTextModal({ ...textModal, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && textModal.text.trim()) {
                    addEntity({ type: "text", layer: "ANNOTATIONS", x: textModal.x, y: textModal.y, text: textModal.text.trim(), size: Number(textModal.size) || 80 });
                    setTextModal(null);
                  }
                }}
              />
            </label>
            <label className="cc-prop-field">
              <span>Height ({units})</span>
              <input
                type="number"
                className="cc-input"
                value={textModal.size}
                onChange={(e) => setTextModal({ ...textModal, size: Number(e.target.value) })}
              />
            </label>
            <div className="cc-modal-actions">
              <button type="button" className="cc-btn" onClick={() => setTextModal(null)}>Cancel</button>
              <button
                type="button"
                className="cc-btn cc-btn--primary"
                disabled={!textModal.text.trim()}
                onClick={() => {
                  addEntity({ type: "text", layer: "ANNOTATIONS", x: textModal.x, y: textModal.y, text: textModal.text.trim(), size: Number(textModal.size) || 80 });
                  setTextModal(null);
                }}
              >
                Place Text
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
