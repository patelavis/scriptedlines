// ─────────────────────────────────────────────────────────────
// cadcraft/CadCanvas.jsx
// High-DPI HTML5 Canvas 2D vector CAD engine (Model & Layout1)
// Pan/zoom, adaptive grid, OSNAP, ORTHO, window/crossing select,
// hot grips with Space mode cycling (Stretch/Move/Rotate/Scale/Mirror),
// and live rubber-band drawing previews.
// ─────────────────────────────────────────────────────────────

import { useCallback, useEffect, useRef } from "react";
import {
  applyGripStretch,
  getDrawingExtents,
  getEntityBounds,
  getEntityColor,
  getEntityGrips,
  getEntityLinetype,
  getEntityLineweight,
  getSnapPoints,
  hitTestEntity,
  makeId,
  mirrorEntityHorizontal,
  moveEntity,
  rotateEntity,
  scaleEntity,
} from "./geometry.js";
import { GRIP_MODES } from "./commands.js";

function applyLineDash(ctx, linetype) {
  if (linetype === "dashed" || linetype === "hidden") ctx.setLineDash([8, 5]);
  else if (linetype === "center") ctx.setLineDash([14, 4, 3, 4]);
  else ctx.setLineDash([]);
}

function chooseGridStep(scale) {
  // Aim for minor grid lines roughly 28–75px apart
  const raw = 45 / Math.max(scale, 0.0001);
  const exp = Math.pow(10, Math.floor(Math.log10(raw)));
  const mant = raw / exp;
  if (mant < 2) return exp;
  if (mant < 5) return 2 * exp;
  return 5 * exp;
}

function rectContainsRect(outer, inner) {
  return (
    inner.minX >= outer.minX &&
    inner.maxX <= outer.maxX &&
    inner.minY >= outer.minY &&
    inner.maxY <= outer.maxY
  );
}

function rectsOverlap(a, b) {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

function constrainOrtho(anchor, pt) {
  const dx = Math.abs(pt.x - anchor.x);
  const dy = Math.abs(pt.y - anchor.y);
  return dx >= dy ? { x: pt.x, y: anchor.y } : { x: anchor.x, y: pt.y };
}

function formatUnit(val, units) {
  if (units === "in") return `${(val / 25.4).toFixed(2)}"`;
  if (units === "m") return `${(val / 1000).toFixed(2)} m`;
  return `${Math.round(val)}`;
}

export default function CadCanvas({
  entities,
  layers,
  activeLayer,
  activeTool,
  selectedIds,
  setSelectedIds,
  gridEnabled,
  snapEnabled,
  orthoEnabled,
  osnapEnabled,
  spaceMode, // "model" | "layout"
  units = "mm",
  projectName = "ScriptedLines Project",
  docName = "Drawing.dxf",
  isReadOnly = false,
  zoomExtentsTrigger = 0,
  gripMode,
  onGripModeChange,
  onCommitEntities,
  onAddEntity,
  onRequestText,
  onCursorMove,
  onStatusMessage,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);

  // Camera state (world coordinate at viewport center, pixels per world unit)
  const viewRef = useRef({ cx: 1600, cy: 1000, scale: 0.22 });
  const sizeRef = useRef({ w: 900, h: 600 });

  // Latest props mirror so imperative canvas draw/events never go stale
  const stateRef = useRef({
    entities,
    layers,
    activeLayer,
    activeTool,
    selectedIds,
    gridEnabled,
    snapEnabled,
    orthoEnabled,
    osnapEnabled,
    spaceMode,
    units,
    projectName,
    docName,
    isReadOnly,
    gripMode,
  });

  useEffect(() => {
    stateRef.current = {
      entities,
      layers,
      activeLayer,
      activeTool,
      selectedIds,
      gridEnabled,
      snapEnabled,
      orthoEnabled,
      osnapEnabled,
      spaceMode,
      units,
      projectName,
      docName,
      isReadOnly,
      gripMode,
    };
  }, [
    entities,
    layers,
    activeLayer,
    activeTool,
    selectedIds,
    gridEnabled,
    snapEnabled,
    orthoEnabled,
    osnapEnabled,
    spaceMode,
    units,
    projectName,
    docName,
    isReadOnly,
    gripMode,
  ]);

  // Interactive gesture refs
  const cursorScreenRef = useRef({ x: 0, y: 0, inside: false });
  const cursorWorldRef = useRef({ x: 0, y: 0 });
  const activeSnapRef = useRef(null);
  const panRef = useRef(null); // { startX, startY, cx, cy }
  const spaceHeldRef = useRef(false);
  const draftRef = useRef(null); // multi-step draw/move/copy state
  const boxSelectRef = useRef(null); // { startWorld, curWorld }
  const hotGripRef = useRef(null); // { entityId, gripKey, originX, originY, baseEntity, previewEntity, dragging }
  const rafRef = useRef(0);

  const worldToScreen = useCallback((wx, wy) => {
    const v = viewRef.current;
    const s = sizeRef.current;
    return {
      x: s.w / 2 + (wx - v.cx) * v.scale,
      y: s.h / 2 - (wy - v.cy) * v.scale,
    };
  }, []);

  const screenToWorld = useCallback((sx, sy) => {
    const v = viewRef.current;
    const s = sizeRef.current;
    return {
      x: v.cx + (sx - s.w / 2) / v.scale,
      y: v.cy - (sy - s.h / 2) / v.scale,
    };
  }, []);

  const resolvePoint = useCallback((sx, sy, anchor = null) => {
    const st = stateRef.current;
    let w = screenToWorld(sx, sy);
    let snapHit = null;

    if (st.osnapEnabled) {
      const visibleSet = new Set(st.layers.filter((l) => l.visible !== false && !l.frozen).map((l) => l.name));
      const snapPts = getSnapPoints(st.entities, visibleSet);
      const tolWorld = 12 / Math.max(viewRef.current.scale, 0.0001);
      let bestDist = tolWorld;
      for (const p of snapPts) {
        const d = Math.hypot(p.x - w.x, p.y - w.y);
        if (d < bestDist) {
          bestDist = d;
          snapHit = p;
        }
      }
      if (snapHit) w = { x: snapHit.x, y: snapHit.y };
    }

    if (!snapHit && st.snapEnabled) {
      const step = st.units === "in" ? 25.4 : 50;
      w = {
        x: Math.round(w.x / step) * step,
        y: Math.round(w.y / step) * step,
      };
    }

    if (st.orthoEnabled && anchor && !snapHit) {
      w = constrainOrtho(anchor, w);
    }

    return { world: w, snap: snapHit };
  }, [screenToWorld]);

  const drawEntity = useCallback((ctx, e, layersList, isSelected, isLayout, overrideColor = null) => {
    const rawColor = overrideColor || getEntityColor(e, layersList);
    const stroke = isSelected
      ? "#38bdf8"
      : isLayout && (rawColor === "#ffffff" || rawColor === "#e5e7eb")
      ? "#0f172a"
      : rawColor;

    const linetype = getEntityLinetype(e, layersList);
    const baseLw = getEntityLineweight(e, layersList);
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.fillStyle = stroke;
    ctx.lineWidth = isSelected ? Math.max(1.8, baseLw + 0.8) : Math.max(0.9, baseLw);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    applyLineDash(ctx, linetype);

    const sc = viewRef.current.scale;

    if (e.type === "line") {
      const a = worldToScreen(e.x1, e.y1);
      const b = worldToScreen(e.x2, e.y2);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else if (e.type === "dim") {
      const a = worldToScreen(e.x1, e.y1);
      const b = worldToScreen(e.x2, e.y2);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Extension ticks (45° architectural ticks)
      ctx.setLineDash([]);
      const tick = 7;
      for (const pt of [a, b]) {
        ctx.beginPath();
        ctx.moveTo(pt.x - Math.cos(ang + Math.PI / 4) * tick, pt.y - Math.sin(ang + Math.PI / 4) * tick);
        ctx.lineTo(pt.x + Math.cos(ang + Math.PI / 4) * tick, pt.y + Math.sin(ang + Math.PI / 4) * tick);
        ctx.stroke();
      }
      // Small perpendicular extension lines
      const nx = -Math.sin(ang) * 9;
      const ny = Math.cos(ang) * 9;
      ctx.globalAlpha = 0.7;
      for (const pt of [a, b]) {
        ctx.beginPath();
        ctx.moveTo(pt.x - nx, pt.y - ny);
        ctx.lineTo(pt.x + nx, pt.y + ny);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Label
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dist = Math.hypot(e.x2 - e.x1, e.y2 - e.y1);
      const label = e.text || `${formatUnit(dist, stateRef.current.units)} ${stateRef.current.units === "in" ? "" : stateRef.current.units}`.trim();
      ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = isLayout ? "rgba(255,255,255,0.9)" : "rgba(11,15,20,0.9)";
      ctx.fillRect(mx - tw / 2 - 4, my - 18, tw + 8, 15);
      ctx.fillStyle = stroke;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, mx, my - 10);
    } else if (e.type === "rect" || e.type === "hatch") {
      const p1 = worldToScreen(e.x, e.y + e.height);
      const p2 = worldToScreen(e.x + e.width, e.y);
      const rx = Math.min(p1.x, p2.x);
      const ry = Math.min(p1.y, p2.y);
      const rw = Math.abs(p2.x - p1.x);
      const rh = Math.abs(p2.y - p1.y);

      if (e.type === "hatch" && rw > 2 && rh > 2) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1;
        const step = 10;
        for (let d = -rh; d < rw + rh; d += step) {
          ctx.beginPath();
          ctx.moveTo(rx + d, ry);
          ctx.lineTo(rx + d - rh, ry + rh);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.strokeRect(rx, ry, rw, rh);
    } else if (e.type === "circle") {
      const c = worldToScreen(e.cx, e.cy);
      const r = Math.max(1, e.r * sc);
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (e.type === "arc") {
      const c = worldToScreen(e.cx, e.cy);
      const r = Math.max(1, e.r * sc);
      // World Y-up CCW degrees -> Canvas Y-down CW radians
      const sRad = -((e.startAngle || 0) * Math.PI) / 180;
      const eRad = -((e.endAngle ?? 180) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, sRad, eRad, true);
      ctx.stroke();
    } else if (e.type === "ellipse") {
      const c = worldToScreen(e.cx, e.cy);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, Math.max(1, e.rx * sc), Math.max(1, e.ry * sc), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (e.type === "polyline" && e.points?.length) {
      ctx.beginPath();
      const first = worldToScreen(e.points[0].x, e.points[0].y);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < e.points.length; i++) {
        const pt = worldToScreen(e.points[i].x, e.points[i].y);
        ctx.lineTo(pt.x, pt.y);
      }
      if (e.closed) ctx.closePath();
      ctx.stroke();
    } else if (e.type === "text") {
      const p = worldToScreen(e.x, e.y);
      const pxSize = Math.max(9, Math.min(72, (e.size || 80) * sc));
      ctx.setLineDash([]);
      ctx.font = `600 ${pxSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = e.align === "center" ? "center" : "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(e.text || "", p.x, p.y);
    } else if (e.type === "point") {
      const p = worldToScreen(e.x, e.y);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(p.x - 5, p.y); ctx.lineTo(p.x + 5, p.y);
      ctx.moveTo(p.x, p.y - 5); ctx.lineTo(p.x, p.y + 5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }, [worldToScreen]);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { w, h } = sizeRef.current;
    const st = stateRef.current;
    const isLayout = st.spaceMode === "layout";
    const v = viewRef.current;

    ctx.save();
    // Background (CADCraft Online slate charcoal)
    ctx.fillStyle = isLayout ? "#262f3a" : "#212830";
    ctx.fillRect(0, 0, w, h);

    // Layout1 white sheet background
    if (isLayout) {
      const pad = 28;
      const sw = Math.max(200, w - pad * 2);
      const sh = Math.max(160, h - pad * 2);
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 18;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(pad, pad, sw, sh);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(pad + 10, pad + 10, sw - 20, sh - 20);
      ctx.lineWidth = 0.7;
      ctx.strokeRect(pad + 14, pad + 14, sw - 28, sh - 28);

      // Architectural title block (bottom-right)
      const tbW = Math.min(280, sw * 0.42);
      const tbH = 56;
      const tx = pad + sw - 14 - tbW;
      const ty = pad + sh - 14 - tbH;
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(tx, ty, tbW, tbH);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1;
      ctx.strokeRect(tx, ty, tbW, tbH);
      ctx.beginPath();
      ctx.moveTo(tx, ty + 28);
      ctx.lineTo(tx + tbW, ty + 28);
      ctx.moveTo(tx + tbW * 0.62, ty + 28);
      ctx.lineTo(tx + tbW * 0.62, ty + tbH);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.fillText(String(st.projectName).slice(0, 32), tx + 8, ty + 18);
      ctx.font = "500 10px ui-monospace, monospace";
      ctx.fillStyle = "#334155";
      ctx.fillText(String(st.docName).slice(0, 24), tx + 8, ty + 45);
      ctx.fillText(`UNITS: ${st.units.toUpperCase()}`, tx + tbW * 0.62 + 8, ty + 45);
    }

    // Adaptive drafting grid (Model Space)
    if (!isLayout && st.gridEnabled) {
      const step = chooseGridStep(v.scale);
      const majorStep = step * 5;
      const tl = screenToWorld(0, 0);
      const br = screenToWorld(w, h);
      const startX = Math.floor(tl.x / step) * step;
      const endX = Math.ceil(br.x / step) * step;
      const startY = Math.floor(br.y / step) * step;
      const endY = Math.ceil(tl.y / step) * step;

      const maxLines = 180;
      const xCount = (endX - startX) / step;
      const yCount = (endY - startY) / step;
      if (xCount <= maxLines && yCount <= maxLines) {
        ctx.lineWidth = 1;
        // Minor grid
        ctx.strokeStyle = "rgba(203, 213, 225, 0.055)";
        ctx.beginPath();
        for (let x = startX; x <= endX; x += step) {
          if (Math.abs(Math.round(x / majorStep) * majorStep - x) < 0.01) continue;
          const sx = worldToScreen(x, 0).x;
          ctx.moveTo(sx, 0); ctx.lineTo(sx, h);
        }
        for (let y = startY; y <= endY; y += step) {
          if (Math.abs(Math.round(y / majorStep) * majorStep - y) < 0.01) continue;
          const sy = worldToScreen(0, y).y;
          ctx.moveTo(0, sy); ctx.lineTo(w, sy);
        }
        ctx.stroke();

        // Major grid
        ctx.strokeStyle = "rgba(203, 213, 225, 0.135)";
        ctx.beginPath();
        for (let x = startX; x <= endX; x += step) {
          if (Math.abs(Math.round(x / majorStep) * majorStep - x) >= 0.01) continue;
          const sx = worldToScreen(x, 0).x;
          ctx.moveTo(sx, 0); ctx.lineTo(sx, h);
        }
        for (let y = startY; y <= endY; y += step) {
          if (Math.abs(Math.round(y / majorStep) * majorStep - y) >= 0.01) continue;
          const sy = worldToScreen(0, y).y;
          ctx.moveTo(0, sy); ctx.lineTo(w, sy);
        }
        ctx.stroke();
      }
    }

    // World origin X/Y axes (Model Space)
    if (!isLayout) {
      const o = worldToScreen(0, 0);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(248, 113, 113, 0.35)"; // Subtle X axis
      ctx.beginPath();
      ctx.moveTo(Math.max(0, o.x - 160), o.y);
      ctx.lineTo(Math.min(w, o.x + 240), o.y);
      ctx.stroke();

      ctx.strokeStyle = "rgba(52, 211, 153, 0.35)"; // Subtle Y axis
      ctx.beginPath();
      ctx.moveTo(o.x, Math.max(0, o.y - 240));
      ctx.lineTo(o.x, Math.min(h, o.y + 160));
      ctx.stroke();

      ctx.fillStyle = "rgba(203, 213, 225, 0.42)";
      ctx.font = "500 10px ui-monospace, monospace";
      ctx.fillText("0,0", o.x + 5, o.y + 12);
    }

    // Draw visible entities
    const visibleLayerSet = new Set(
      st.layers.filter((l) => l.visible !== false && !l.frozen).map((l) => l.name)
    );
    const selectedSet = new Set(st.selectedIds);
    const hot = hotGripRef.current;

    for (const e of st.entities) {
      if (!visibleLayerSet.has(e.layer)) continue;
      if (hot && hot.dragging && hot.entityId === e.id && hot.previewEntity) {
        drawEntity(ctx, e, st.layers, false, isLayout, "rgba(148,163,184,0.35)");
        drawEntity(ctx, hot.previewEntity, st.layers, true, isLayout, "#fb923c");
      } else {
        drawEntity(ctx, e, st.layers, selectedSet.has(e.id), isLayout);
      }
    }

    // Draft preview while drawing or moving/copying
    const draft = draftRef.current;
    const curW = cursorWorldRef.current;
    if (draft) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      if (draft.tool === "line" && draft.points.length === 1) {
        drawEntity(
          ctx,
          { type: "line", x1: draft.points[0].x, y1: draft.points[0].y, x2: curW.x, y2: curW.y, layer: st.activeLayer },
          st.layers,
          false,
          isLayout,
          "#38bdf8"
        );
      } else if (draft.tool === "dim" && draft.points.length === 1) {
        drawEntity(
          ctx,
          { type: "dim", x1: draft.points[0].x, y1: draft.points[0].y, x2: curW.x, y2: curW.y, layer: "DIMENSIONS" },
          st.layers,
          false,
          isLayout,
          "#fbbf24"
        );
      } else if ((draft.tool === "rect" || draft.tool === "hatch") && draft.points.length === 1) {
        const p0 = draft.points[0];
        drawEntity(
          ctx,
          {
            type: draft.tool,
            x: Math.min(p0.x, curW.x),
            y: Math.min(p0.y, curW.y),
            width: Math.abs(curW.x - p0.x),
            height: Math.abs(curW.y - p0.y),
            layer: st.activeLayer,
          },
          st.layers,
          false,
          isLayout,
          "#38bdf8"
        );
      } else if (draft.tool === "circle" && draft.points.length === 1) {
        const p0 = draft.points[0];
        const r = Math.hypot(curW.x - p0.x, curW.y - p0.y);
        drawEntity(
          ctx,
          { type: "circle", cx: p0.x, cy: p0.y, r, layer: st.activeLayer },
          st.layers,
          false,
          isLayout,
          "#38bdf8"
        );
      } else if (draft.tool === "ellipse" && draft.points.length === 1) {
        const p0 = draft.points[0];
        drawEntity(
          ctx,
          {
            type: "ellipse",
            cx: p0.x,
            cy: p0.y,
            rx: Math.max(5, Math.abs(curW.x - p0.x)),
            ry: Math.max(5, Math.abs(curW.y - p0.y)),
            layer: st.activeLayer,
          },
          st.layers,
          false,
          isLayout,
          "#38bdf8"
        );
      } else if (draft.tool === "arc" && draft.points.length >= 1) {
        const c = draft.points[0];
        const r = draft.points.length >= 2
          ? Math.hypot(draft.points[1].x - c.x, draft.points[1].y - c.y)
          : Math.hypot(curW.x - c.x, curW.y - c.y);
        const sa = draft.points.length >= 2
          ? (Math.atan2(draft.points[1].y - c.y, draft.points[1].x - c.x) * 180) / Math.PI
          : 0;
        const ea = (Math.atan2(curW.y - c.y, curW.x - c.x) * 180) / Math.PI;
        drawEntity(
          ctx,
          { type: "arc", cx: c.x, cy: c.y, r, startAngle: sa, endAngle: ea, layer: st.activeLayer },
          st.layers,
          false,
          isLayout,
          "#38bdf8"
        );
      } else if (draft.tool === "polyline" && draft.points.length >= 1) {
        drawEntity(
          ctx,
          { type: "polyline", points: [...draft.points, curW], closed: false, layer: st.activeLayer },
          st.layers,
          false,
          isLayout,
          "#38bdf8"
        );
      } else if ((draft.tool === "move" || draft.tool === "copy") && draft.points.length === 1) {
        const dx = curW.x - draft.points[0].x;
        const dy = curW.y - draft.points[0].y;
        for (const e of st.entities) {
          if (selectedSet.has(e.id)) {
            drawEntity(ctx, moveEntity(e, dx, dy), st.layers, false, isLayout, "#34d399");
          }
        }
      }
      ctx.restore();
    }

    // Window / Crossing Selection Box
    const box = boxSelectRef.current;
    if (box) {
      const a = worldToScreen(box.startWorld.x, box.startWorld.y);
      const b = worldToScreen(box.curWorld.x, box.curWorld.y);
      const isCrossing = box.curWorld.x < box.startWorld.x;
      ctx.save();
      ctx.fillStyle = isCrossing ? "rgba(52, 211, 153, 0.12)" : "rgba(56, 189, 248, 0.12)";
      ctx.strokeStyle = isCrossing ? "#34d399" : "#38bdf8";
      ctx.lineWidth = 1;
      if (isCrossing) ctx.setLineDash([5, 4]);
      const rx = Math.min(a.x, b.x);
      const ry = Math.min(a.y, b.y);
      const rw = Math.abs(b.x - a.x);
      const rh = Math.abs(b.y - a.y);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // Hot Grips on selected entities (Model Space, single or few entities selected)
    if (!isReadOnly && st.selectedIds.length > 0 && st.selectedIds.length <= 12) {
      for (const e of st.entities) {
        if (!selectedSet.has(e.id) || !visibleLayerSet.has(e.layer)) continue;
        const grips = getEntityGrips(e);
        for (const g of grips) {
          const sp = worldToScreen(g.x, g.y);
          const isHot = hot && hot.entityId === e.id && hot.gripKey === g.key;
          const sz = isHot ? 10 : 8;
          ctx.fillStyle = isHot ? "#ef4444" : "#3b82f6";
          ctx.strokeStyle = isHot ? "#fef2f2" : "#0b0f14";
          ctx.lineWidth = 1.4;
          ctx.fillRect(sp.x - sz / 2, sp.y - sz / 2, sz, sz);
          ctx.strokeRect(sp.x - sz / 2, sp.y - sz / 2, sz, sz);
        }
      }
    }

    // OSNAP marker glyph
    const snap = activeSnapRef.current;
    if (snap && cursorScreenRef.current.inside) {
      const sp = worldToScreen(snap.x, snap.y);
      ctx.save();
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 1.8;
      if (snap.kind === "END") {
        ctx.strokeRect(sp.x - 6, sp.y - 6, 12, 12);
      } else if (snap.kind === "MID") {
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 7);
        ctx.lineTo(sp.x + 7, sp.y + 6);
        ctx.lineTo(sp.x - 7, sp.y + 6);
        ctx.closePath();
        ctx.stroke();
      } else if (snap.kind === "CEN") {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 6.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 7);
        ctx.lineTo(sp.x + 7, sp.y);
        ctx.lineTo(sp.x, sp.y + 7);
        ctx.lineTo(sp.x - 7, sp.y);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.fillStyle = "#22d3ee";
      ctx.font = "700 9px ui-monospace, monospace";
      ctx.fillText(snap.kind, sp.x + 9, sp.y - 6);
      ctx.restore();
    }

    // Crosshair HUD (Model Space)
    if (!isLayout && cursorScreenRef.current.inside && st.activeTool !== "pan") {
      const sx = cursorScreenRef.current.x;
      const sy = cursorScreenRef.current.y;
      ctx.save();
      ctx.strokeStyle = "rgba(226, 232, 240, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx - 22, sy); ctx.lineTo(sx - 5, sy);
      ctx.moveTo(sx + 5, sy); ctx.lineTo(sx + 22, sy);
      ctx.moveTo(sx, sy - 22); ctx.lineTo(sx, sy - 5);
      ctx.moveTo(sx, sy + 5); ctx.lineTo(sx, sy + 22);
      ctx.stroke();
      if (st.activeTool === "select") {
        ctx.strokeStyle = "rgba(226, 232, 240, 0.55)";
        ctx.strokeRect(sx - 4, sy - 4, 8, 8);
      }
      ctx.restore();
    }

    ctx.restore();
  }, [drawEntity, isReadOnly, screenToWorld, worldToScreen]);

  const scheduleRender = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(renderFrame);
  }, [renderFrame]);

  const zoomToExtents = useCallback(() => {
    const ext = getDrawingExtents(stateRef.current.entities);
    const { w, h } = sizeRef.current;
    const ew = Math.max(400, ext.maxX - ext.minX);
    const eh = Math.max(300, ext.maxY - ext.minY);
    const padFactor = stateRef.current.spaceMode === "layout" ? 0.72 : 0.82;
    const scale = Math.min((w * padFactor) / ew, (h * padFactor) / eh);
    viewRef.current = {
      cx: (ext.minX + ext.maxX) / 2,
      cy: (ext.minY + ext.maxY) / 2,
      scale: Math.max(0.02, Math.min(8, scale)),
    };
    scheduleRender();
  }, [scheduleRender]);

  // Fit drawing whenever parent increments zoomExtentsTrigger
  useEffect(() => {
    zoomToExtents();
  }, [zoomExtentsTrigger, spaceMode, zoomToExtents]);

  // Re-render whenever React state props change
  useEffect(() => {
    scheduleRender();
  }, [
    entities,
    layers,
    selectedIds,
    gridEnabled,
    snapEnabled,
    orthoEnabled,
    osnapEnabled,
    spaceMode,
    activeTool,
    gripMode,
    scheduleRender,
  ]);

  // Cancel drafts when tool changes
  useEffect(() => {
    draftRef.current = null;
    if (activeTool !== "select") hotGripRef.current = null;
    scheduleRender();
  }, [activeTool, scheduleRender]);

  // High-DPI ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(100, Math.floor(rect.width));
      const h = Math.max(100, Math.floor(rect.height));
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { w, h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scheduleRender();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => {
      ro.disconnect();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [scheduleRender]);

  const finishPolyline = useCallback((closed = false) => {
    const d = draftRef.current;
    if (!d || d.tool !== "polyline" || d.points.length < 2) {
      draftRef.current = null;
      return;
    }
    onAddEntity({
      type: "polyline",
      layer: stateRef.current.activeLayer,
      color: "BYLAYER",
      linetype: "BYLAYER",
      points: d.points,
      closed,
    });
    draftRef.current = null;
    onStatusMessage?.(`Polyline created (${d.points.length} vertices)`);
    scheduleRender();
  }, [onAddEntity, onStatusMessage, scheduleRender]);

  // Keyboard shortcuts specific to canvas (Escape cancels draft, Enter finishes polyline, Space cycles hot grip mode)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        if (hotGripRef.current) {
          e.preventDefault();
          const idx = GRIP_MODES.indexOf(stateRef.current.gripMode);
          const next = GRIP_MODES[(idx + 1) % GRIP_MODES.length];
          onGripModeChange?.(next);
          onStatusMessage?.(`Hot Grip mode → ${next}`);
          scheduleRender();
        } else {
          spaceHeldRef.current = true;
        }
      } else if (e.key === "Escape") {
        draftRef.current = null;
        hotGripRef.current = null;
        boxSelectRef.current = null;
        scheduleRender();
      } else if (e.key === "Enter" && draftRef.current?.tool === "polyline") {
        e.preventDefault();
        finishPolyline(false);
      }
    };
    const onKeyUp = (e) => {
      if (e.code === "Space") spaceHeldRef.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [finishPolyline, onGripModeChange, onStatusMessage, scheduleRender]);

  // Event helpers
  const getLocalPos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleMouseDown = (e) => {
    const pos = getLocalPos(e);
    const st = stateRef.current;

    // Right click finishes polyline or cancels draft
    if (e.button === 2) {
      if (draftRef.current?.tool === "polyline") finishPolyline(false);
      else draftRef.current = null;
      scheduleRender();
      return;
    }

    // Middle click, Space+drag, or Pan tool
    if (e.button === 1 || spaceHeldRef.current || st.activeTool === "pan") {
      panRef.current = {
        startX: pos.x,
        startY: pos.y,
        cx: viewRef.current.cx,
        cy: viewRef.current.cy,
      };
      return;
    }

    const anchor = draftRef.current?.points?.at(-1) || null;
    const { world, snap } = resolvePoint(pos.x, pos.y, anchor);
    activeSnapRef.current = snap;
    cursorWorldRef.current = world;

    // Check hot grip hit first in select mode
    if (st.activeTool === "select" && !st.isReadOnly) {
      const selectedSet = new Set(st.selectedIds);
      const visibleSet = new Set(st.layers.filter((l) => l.visible !== false && !l.frozen).map((l) => l.name));
      for (const ent of st.entities) {
        if (!selectedSet.has(ent.id) || !visibleSet.has(ent.layer)) continue;
        const layerObj = st.layers.find((l) => l.name === ent.layer);
        if (layerObj?.locked) continue;
        const grips = getEntityGrips(ent);
        for (const g of grips) {
          const gp = worldToScreen(g.x, g.y);
          if (Math.abs(gp.x - pos.x) <= 7 && Math.abs(gp.y - pos.y) <= 7) {
            hotGripRef.current = {
              entityId: ent.id,
              gripKey: g.key,
              originX: g.x,
              originY: g.y,
              baseEntity: ent,
              previewEntity: ent,
              dragging: true,
            };
            onStatusMessage?.(`Grip active (${st.gripMode}) — drag to edit, press Space to cycle mode`);
            scheduleRender();
            return;
          }
        }
      }
    }

    // Select mode (hit test or box select)
    if (st.activeTool === "select") {
      const visibleSet = new Set(st.layers.filter((l) => l.visible !== false && !l.frozen).map((l) => l.name));
      const tolWorld = 9 / Math.max(viewRef.current.scale, 0.0001);
      let hit = null;
      for (let i = st.entities.length - 1; i >= 0; i--) {
        const ent = st.entities[i];
        if (!visibleSet.has(ent.layer)) continue;
        if (hitTestEntity(ent, world.x, world.y, tolWorld)) {
          hit = ent;
          break;
        }
      }
      if (hit) {
        hotGripRef.current = null;
        if (e.shiftKey) {
          const exists = st.selectedIds.includes(hit.id);
          setSelectedIds(exists ? st.selectedIds.filter((id) => id !== hit.id) : [...st.selectedIds, hit.id]);
        } else {
          setSelectedIds([hit.id]);
        }
      } else {
        hotGripRef.current = null;
        boxSelectRef.current = { startWorld: world, curWorld: world, shift: e.shiftKey };
      }
      scheduleRender();
      return;
    }

    if (st.isReadOnly) {
      onStatusMessage?.("Read-only mode: cannot modify entities.");
      return;
    }

    // Move / Copy interactive two-click flow
    if (st.activeTool === "move" || st.activeTool === "copy") {
      if (!st.selectedIds.length) {
        onStatusMessage?.("Select one or more entities first, then click base point.");
        return;
      }
      if (!draftRef.current) {
        draftRef.current = { tool: st.activeTool, points: [world] };
        onStatusMessage?.(`Specify destination point for ${st.activeTool.toUpperCase()}...`);
      } else {
        const base = draftRef.current.points[0];
        const dx = world.x - base.x;
        const dy = world.y - base.y;
        const selSet = new Set(st.selectedIds);
        if (st.activeTool === "move") {
          const next = st.entities.map((ent) => (selSet.has(ent.id) ? moveEntity(ent, dx, dy) : ent));
          onCommitEntities(next, `Moved ${selSet.size} entity(s)`);
        } else {
          const copies = st.entities
            .filter((ent) => selSet.has(ent.id))
            .map((ent) => ({ ...moveEntity(ent, dx, dy), id: makeId("cp") }));
          onCommitEntities([...st.entities, ...copies], `Copied ${copies.length} entity(s)`);
        }
        draftRef.current = null;
      }
      scheduleRender();
      return;
    }

    // Single-click creation tools
    if (st.activeTool === "point") {
      onAddEntity({ type: "point", layer: st.activeLayer, color: "BYLAYER", linetype: "BYLAYER", x: world.x, y: world.y });
      return;
    }
    if (st.activeTool === "text") {
      onRequestText?.(world);
      return;
    }

    // Multi-click drawing tools
    if (st.activeTool === "polyline") {
      if (!draftRef.current) draftRef.current = { tool: "polyline", points: [world] };
      else draftRef.current.points.push(world);
      onStatusMessage?.(`Polyline vertex ${draftRef.current.points.length} — Enter or double-click to finish`);
      scheduleRender();
      return;
    }

    if (st.activeTool === "arc") {
      if (!draftRef.current) {
        draftRef.current = { tool: "arc", points: [world] };
        onStatusMessage?.("Arc: click start point (defines radius & start angle)");
      } else if (draftRef.current.points.length === 1) {
        draftRef.current.points.push(world);
        onStatusMessage?.("Arc: click end angle point");
      } else {
        const [c, pStart] = draftRef.current.points;
        const r = Math.max(10, Math.hypot(pStart.x - c.x, pStart.y - c.y));
        const startAngle = (Math.atan2(pStart.y - c.y, pStart.x - c.x) * 180) / Math.PI;
        const endAngle = (Math.atan2(world.y - c.y, world.x - c.x) * 180) / Math.PI;
        onAddEntity({ type: "arc", layer: st.activeLayer, color: "BYLAYER", linetype: "BYLAYER", cx: c.x, cy: c.y, r, startAngle, endAngle });
        draftRef.current = null;
      }
      scheduleRender();
      return;
    }

    // Two-click drawing tools: line, dim, rect, hatch, circle, ellipse
    if (!draftRef.current) {
      draftRef.current = { tool: st.activeTool, points: [world] };
      onStatusMessage?.(`${st.activeTool.toUpperCase()}: click second point`);
    } else {
      const p0 = draftRef.current.points[0];
      if (st.activeTool === "line") {
        if (Math.hypot(world.x - p0.x, world.y - p0.y) > 1) {
          onAddEntity({ type: "line", layer: st.activeLayer, color: "BYLAYER", linetype: "BYLAYER", x1: p0.x, y1: p0.y, x2: world.x, y2: world.y });
        }
      } else if (st.activeTool === "dim") {
        const dist = Math.hypot(world.x - p0.x, world.y - p0.y);
        if (dist > 1) {
          onAddEntity({
            type: "dim",
            layer: "DIMENSIONS",
            color: "BYLAYER",
            linetype: "BYLAYER",
            x1: p0.x,
            y1: p0.y,
            x2: world.x,
            y2: world.y,
            text: `${formatUnit(dist, st.units)}${st.units === "in" ? "" : ` ${st.units}`}`,
          });
        }
      } else if (st.activeTool === "rect" || st.activeTool === "hatch") {
        const w = Math.abs(world.x - p0.x);
        const h = Math.abs(world.y - p0.y);
        if (w > 2 && h > 2) {
          onAddEntity({
            type: st.activeTool,
            layer: st.activeLayer,
            color: "BYLAYER",
            linetype: "BYLAYER",
            x: Math.min(p0.x, world.x),
            y: Math.min(p0.y, world.y),
            width: w,
            height: h,
          });
        }
      } else if (st.activeTool === "circle") {
        const r = Math.hypot(world.x - p0.x, world.y - p0.y);
        if (r > 2) {
          onAddEntity({ type: "circle", layer: st.activeLayer, color: "BYLAYER", linetype: "BYLAYER", cx: p0.x, cy: p0.y, r });
        }
      } else if (st.activeTool === "ellipse") {
        const rx = Math.abs(world.x - p0.x);
        const ry = Math.abs(world.y - p0.y);
        if (rx > 2 && ry > 2) {
          onAddEntity({ type: "ellipse", layer: st.activeLayer, color: "BYLAYER", linetype: "BYLAYER", cx: p0.x, cy: p0.y, rx, ry });
        }
      }
      draftRef.current = null;
    }
    scheduleRender();
  };

  const handleMouseMove = (e) => {
    const pos = getLocalPos(e);
    cursorScreenRef.current = { x: pos.x, y: pos.y, inside: true };

    if (panRef.current) {
      const dx = (pos.x - panRef.current.startX) / viewRef.current.scale;
      const dy = (pos.y - panRef.current.startY) / viewRef.current.scale;
      viewRef.current.cx = panRef.current.cx - dx;
      viewRef.current.cy = panRef.current.cy + dy;
      scheduleRender();
      return;
    }

    const anchor = draftRef.current?.points?.at(-1) || null;
    const { world, snap } = resolvePoint(pos.x, pos.y, anchor);
    activeSnapRef.current = snap;
    cursorWorldRef.current = world;
    onCursorMove?.(world);

    if (hotGripRef.current?.dragging) {
      const hot = hotGripRef.current;
      const mode = stateRef.current.gripMode;
      let nextEnt = hot.baseEntity;
      if (mode === "STRETCH") {
        nextEnt = applyGripStretch(hot.baseEntity, hot.gripKey, world.x, world.y);
      } else if (mode === "MOVE") {
        nextEnt = moveEntity(hot.baseEntity, world.x - hot.originX, world.y - hot.originY);
      } else if (mode === "ROTATE") {
        const ang = (Math.atan2(world.y - hot.originY, world.x - hot.originX) * 180) / Math.PI;
        nextEnt = rotateEntity(hot.baseEntity, hot.originX, hot.originY, ang);
      } else if (mode === "SCALE") {
        const dist = Math.hypot(world.x - hot.originX, world.y - hot.originY);
        const factor = Math.max(0.1, Math.min(8, dist / 300));
        nextEnt = scaleEntity(hot.baseEntity, hot.originX, hot.originY, factor);
      } else if (mode === "MIRROR") {
        nextEnt = mirrorEntityHorizontal(hot.baseEntity, world.x);
      }
      hot.previewEntity = nextEnt;
      scheduleRender();
      return;
    }

    if (boxSelectRef.current) {
      boxSelectRef.current.curWorld = world;
    }

    scheduleRender();
  };

  const handleMouseUp = () => {
    panRef.current = null;

    if (hotGripRef.current?.dragging) {
      const hot = hotGripRef.current;
      hot.dragging = false;
      if (hot.previewEntity && hot.previewEntity !== hot.baseEntity) {
        const next = stateRef.current.entities.map((ent) =>
          ent.id === hot.entityId ? hot.previewEntity : ent
        );
        onCommitEntities(next, `Hot Grip ${stateRef.current.gripMode.toLowerCase()} applied`);
      }
      hotGripRef.current = null;
      scheduleRender();
      return;
    }

    if (boxSelectRef.current) {
      const { startWorld, curWorld, shift } = boxSelectRef.current;
      boxSelectRef.current = null;
      const dist = Math.hypot(curWorld.x - startWorld.x, curWorld.y - startWorld.y) * viewRef.current.scale;
      if (dist > 4) {
        const isCrossing = curWorld.x < startWorld.x;
        const box = {
          minX: Math.min(startWorld.x, curWorld.x),
          minY: Math.min(startWorld.y, curWorld.y),
          maxX: Math.max(startWorld.x, curWorld.x),
          maxY: Math.max(startWorld.y, curWorld.y),
        };
        const visibleSet = new Set(stateRef.current.layers.filter((l) => l.visible !== false && !l.frozen).map((l) => l.name));
        const matched = stateRef.current.entities
          .filter((ent) => {
            if (!visibleSet.has(ent.layer)) return false;
            const b = getEntityBounds(ent);
            return isCrossing ? rectsOverlap(box, b) : rectContainsRect(box, b);
          })
          .map((ent) => ent.id);
        setSelectedIds(shift ? Array.from(new Set([...stateRef.current.selectedIds, ...matched])) : matched);
        onStatusMessage?.(`${isCrossing ? "Crossing" : "Window"} selected ${matched.length} entity(s)`);
      } else if (!shift) {
        setSelectedIds([]);
      }
      scheduleRender();
    }
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const pos = getLocalPos(e);
    const before = screenToWorld(pos.x, pos.y);
    const zoomFactor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    viewRef.current.scale = Math.max(0.015, Math.min(18, viewRef.current.scale * zoomFactor));
    const after = screenToWorld(pos.x, pos.y);
    viewRef.current.cx += before.x - after.x;
    viewRef.current.cy += before.y - after.y;
    scheduleRender();
  };

  const handleDoubleClick = () => {
    if (draftRef.current?.tool === "polyline") {
      finishPolyline(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`cc-canvas-wrap ${activeTool === "pan" ? "is-pan" : ""}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className="cc-canvas"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          cursorScreenRef.current.inside = false;
          panRef.current = null;
          scheduleRender();
        }}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
      />
    </div>
  );
}
