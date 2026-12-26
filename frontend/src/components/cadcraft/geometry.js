// ─────────────────────────────────────────────────────────────
// cadcraft/geometry.js
// Fast 2D CAD math: bounds, hit testing, OSNAP points,
// hot grips, transforms (stretch/move/rotate/scale/mirror),
// and engineering measurements.
// ─────────────────────────────────────────────────────────────

export function makeId(prefix = "ent") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function getEntityColor(entity, layers) {
  if (entity.color && entity.color !== "BYLAYER") return entity.color;
  const layer = layers.find((l) => l.name === entity.layer);
  return layer?.color || "#e5e7eb";
}

export function getEntityLinetype(entity, layers) {
  if (entity.linetype && entity.linetype !== "BYLAYER") return entity.linetype;
  const layer = layers.find((l) => l.name === entity.layer);
  return layer?.linetype || "continuous";
}

export function getEntityLineweight(entity, layers) {
  const layer = layers.find((l) => l.name === entity.layer);
  return entity.lineweight || layer?.lineweight || 1.2;
}

export function getEntityBounds(e) {
  switch (e.type) {
    case "line":
    case "dim":
      return {
        minX: Math.min(e.x1, e.x2),
        minY: Math.min(e.y1, e.y2),
        maxX: Math.max(e.x1, e.x2),
        maxY: Math.max(e.y1, e.y2),
      };
    case "rect":
    case "hatch":
      return {
        minX: Math.min(e.x, e.x + e.width),
        minY: Math.min(e.y, e.y + e.height),
        maxX: Math.max(e.x, e.x + e.width),
        maxY: Math.max(e.y, e.y + e.height),
      };
    case "circle":
    case "arc":
      return {
        minX: e.cx - e.r,
        minY: e.cy - e.r,
        maxX: e.cx + e.r,
        maxY: e.cy + e.r,
      };
    case "ellipse":
      return {
        minX: e.cx - e.rx,
        minY: e.cy - e.ry,
        maxX: e.cx + e.rx,
        maxY: e.cy + e.ry,
      };
    case "polyline": {
      if (!e.points?.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of e.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      return { minX, minY, maxX, maxY };
    }
    case "text": {
      const s = e.size || 80;
      const w = (e.text?.length || 4) * s * 0.6;
      const x0 = e.align === "center" ? e.x - w / 2 : e.x;
      return { minX: x0, minY: e.y - s * 0.2, maxX: x0 + w, maxY: e.y + s * 1.1 };
    }
    case "point":
      return { minX: e.x - 10, minY: e.y - 10, maxX: e.x + 10, maxY: e.y + 10 };
    default:
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
}

export function getDrawingExtents(entities) {
  if (!entities.length) return { minX: -200, minY: -200, maxX: 4200, maxY: 2800 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const e of entities) {
    const b = getEntityBounds(e);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!Number.isFinite(minX)) return { minX: -200, minY: -200, maxX: 4200, maxY: 2800 };
  return { minX, minY, maxX, maxY };
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTestEntity(e, wx, wy, tol) {
  switch (e.type) {
    case "line":
    case "dim":
      return distToSegment(wx, wy, e.x1, e.y1, e.x2, e.y2) <= tol;
    case "rect":
    case "hatch": {
      const b = getEntityBounds(e);
      if (e.type === "hatch") {
        return wx >= b.minX - tol && wx <= b.maxX + tol && wy >= b.minY - tol && wy <= b.maxY + tol;
      }
      return (
        distToSegment(wx, wy, b.minX, b.minY, b.maxX, b.minY) <= tol ||
        distToSegment(wx, wy, b.maxX, b.minY, b.maxX, b.maxY) <= tol ||
        distToSegment(wx, wy, b.maxX, b.maxY, b.minX, b.maxY) <= tol ||
        distToSegment(wx, wy, b.minX, b.maxY, b.minX, b.minY) <= tol
      );
    }
    case "circle":
      return Math.abs(Math.hypot(wx - e.cx, wy - e.cy) - e.r) <= tol;
    case "arc": {
      const d = Math.hypot(wx - e.cx, wy - e.cy);
      if (Math.abs(d - e.r) > tol) return false;
      let deg = (Math.atan2(wy - e.cy, wx - e.cx) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const start = ((e.startAngle || 0) % 360 + 360) % 360;
      const end = ((e.endAngle ?? 180) % 360 + 360) % 360;
      if (start <= end) return deg >= start - 4 && deg <= end + 4;
      return deg >= start - 4 || deg <= end + 4;
    }
    case "ellipse": {
      const nx = (wx - e.cx) / Math.max(e.rx, 1);
      const ny = (wy - e.cy) / Math.max(e.ry, 1);
      const val = Math.hypot(nx, ny);
      return Math.abs(val - 1) <= tol / Math.max(Math.min(e.rx, e.ry), 1);
    }
    case "polyline": {
      const pts = e.points || [];
      for (let i = 0; i < pts.length - 1; i++) {
        if (distToSegment(wx, wy, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= tol) return true;
      }
      if (e.closed && pts.length > 2) {
        if (distToSegment(wx, wy, pts[pts.length - 1].x, pts[pts.length - 1].y, pts[0].x, pts[0].y) <= tol) return true;
      }
      return false;
    }
    case "text": {
      const b = getEntityBounds(e);
      return wx >= b.minX - tol && wx <= b.maxX + tol && wy >= b.minY - tol && wy <= b.maxY + tol;
    }
    case "point":
      return Math.hypot(wx - e.x, wy - e.y) <= tol * 1.4;
    default:
      return false;
  }
}

export function getEntityGrips(e) {
  switch (e.type) {
    case "line":
    case "dim":
      return [
        { key: "p1", x: e.x1, y: e.y1 },
        { key: "mid", x: (e.x1 + e.x2) / 2, y: (e.y1 + e.y2) / 2 },
        { key: "p2", x: e.x2, y: e.y2 },
      ];
    case "rect":
    case "hatch":
      return [
        { key: "bl", x: e.x, y: e.y },
        { key: "br", x: e.x + e.width, y: e.y },
        { key: "tr", x: e.x + e.width, y: e.y + e.height },
        { key: "tl", x: e.x, y: e.y + e.height },
        { key: "c", x: e.x + e.width / 2, y: e.y + e.height / 2 },
      ];
    case "circle":
      return [
        { key: "c", x: e.cx, y: e.cy },
        { key: "r0", x: e.cx + e.r, y: e.cy },
        { key: "r90", x: e.cx, y: e.cy + e.r },
        { key: "r180", x: e.cx - e.r, y: e.cy },
        { key: "r270", x: e.cx, y: e.cy - e.r },
      ];
    case "ellipse":
      return [
        { key: "c", x: e.cx, y: e.cy },
        { key: "rx", x: e.cx + e.rx, y: e.cy },
        { key: "ry", x: e.cx, y: e.cy + e.ry },
      ];
    case "arc": {
      const sRad = ((e.startAngle || 0) * Math.PI) / 180;
      const eRad = ((e.endAngle ?? 180) * Math.PI) / 180;
      return [
        { key: "c", x: e.cx, y: e.cy },
        { key: "s", x: e.cx + Math.cos(sRad) * e.r, y: e.cy + Math.sin(sRad) * e.r },
        { key: "e", x: e.cx + Math.cos(eRad) * e.r, y: e.cy + Math.sin(eRad) * e.r },
      ];
    }
    case "polyline":
      return (e.points || []).map((p, i) => ({ key: `v${i}`, x: p.x, y: p.y }));
    case "text":
    case "point":
      return [{ key: "p", x: e.x, y: e.y }];
    default:
      return [];
  }
}

export function getSnapPoints(entities, visibleLayerSet) {
  const pts = [];
  for (const e of entities) {
    if (!visibleLayerSet.has(e.layer)) continue;
    switch (e.type) {
      case "line":
      case "dim":
        pts.push({ x: e.x1, y: e.y1, kind: "END" });
        pts.push({ x: e.x2, y: e.y2, kind: "END" });
        pts.push({ x: (e.x1 + e.x2) / 2, y: (e.y1 + e.y2) / 2, kind: "MID" });
        break;
      case "rect":
      case "hatch":
        pts.push({ x: e.x, y: e.y, kind: "END" });
        pts.push({ x: e.x + e.width, y: e.y, kind: "END" });
        pts.push({ x: e.x + e.width, y: e.y + e.height, kind: "END" });
        pts.push({ x: e.x, y: e.y + e.height, kind: "END" });
        pts.push({ x: e.x + e.width / 2, y: e.y + e.height / 2, kind: "CEN" });
        break;
      case "circle":
      case "arc":
        pts.push({ x: e.cx, y: e.cy, kind: "CEN" });
        pts.push({ x: e.cx + e.r, y: e.cy, kind: "QUAD" });
        pts.push({ x: e.cx - e.r, y: e.cy, kind: "QUAD" });
        pts.push({ x: e.cx, y: e.cy + e.r, kind: "QUAD" });
        pts.push({ x: e.cx, y: e.cy - e.r, kind: "QUAD" });
        break;
      case "polyline":
        for (const p of e.points || []) pts.push({ x: p.x, y: p.y, kind: "END" });
        break;
      case "point":
      case "text":
        pts.push({ x: e.x, y: e.y, kind: "END" });
        break;
      default:
        break;
    }
  }
  return pts;
}

export function moveEntity(e, dx, dy) {
  switch (e.type) {
    case "line":
    case "dim":
      return { ...e, x1: e.x1 + dx, y1: e.y1 + dy, x2: e.x2 + dx, y2: e.y2 + dy };
    case "rect":
    case "hatch":
    case "text":
    case "point":
      return { ...e, x: e.x + dx, y: e.y + dy };
    case "circle":
    case "arc":
    case "ellipse":
      return { ...e, cx: e.cx + dx, cy: e.cy + dy };
    case "polyline":
      return { ...e, points: (e.points || []).map((p) => ({ x: p.x + dx, y: p.y + dy })) };
    default:
      return e;
  }
}

function rotatePoint(px, py, ox, oy, rad) {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = px - ox;
  const dy = py - oy;
  return { x: ox + dx * c - dy * s, y: oy + dx * s + dy * c };
}

export function rotateEntity(e, ox, oy, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  switch (e.type) {
    case "line":
    case "dim": {
      const a = rotatePoint(e.x1, e.y1, ox, oy, rad);
      const b = rotatePoint(e.x2, e.y2, ox, oy, rad);
      return { ...e, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
    case "rect": {
      const pts = [
        rotatePoint(e.x, e.y, ox, oy, rad),
        rotatePoint(e.x + e.width, e.y, ox, oy, rad),
        rotatePoint(e.x + e.width, e.y + e.height, ox, oy, rad),
        rotatePoint(e.x, e.y + e.height, ox, oy, rad),
      ];
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      if (Math.abs(angleDeg % 90) < 0.1) {
        return { ...e, x: minX, y: minY, width: maxX - minX, height: maxY - minY };
      }
      return { ...e, type: "polyline", points: pts, closed: true };
    }
    case "circle":
    case "ellipse": {
      const c = rotatePoint(e.cx, e.cy, ox, oy, rad);
      return { ...e, cx: c.x, cy: c.y };
    }
    case "arc": {
      const c = rotatePoint(e.cx, e.cy, ox, oy, rad);
      return {
        ...e,
        cx: c.x,
        cy: c.y,
        startAngle: (e.startAngle || 0) + angleDeg,
        endAngle: (e.endAngle ?? 180) + angleDeg,
      };
    }
    case "polyline":
      return { ...e, points: (e.points || []).map((p) => rotatePoint(p.x, p.y, ox, oy, rad)) };
    case "text":
    case "point": {
      const p = rotatePoint(e.x, e.y, ox, oy, rad);
      return { ...e, x: p.x, y: p.y };
    }
    default:
      return e;
  }
}

export function scaleEntity(e, ox, oy, factor) {
  if (!Number.isFinite(factor) || factor <= 0.01) return e;
  const sp = (x, y) => ({ x: ox + (x - ox) * factor, y: oy + (y - oy) * factor });
  switch (e.type) {
    case "line":
    case "dim": {
      const a = sp(e.x1, e.y1);
      const b = sp(e.x2, e.y2);
      return { ...e, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
    case "rect":
    case "hatch": {
      const p = sp(e.x, e.y);
      return { ...e, x: p.x, y: p.y, width: e.width * factor, height: e.height * factor };
    }
    case "circle":
    case "arc": {
      const c = sp(e.cx, e.cy);
      return { ...e, cx: c.x, cy: c.y, r: e.r * factor };
    }
    case "ellipse": {
      const c = sp(e.cx, e.cy);
      return { ...e, cx: c.x, cy: c.y, rx: e.rx * factor, ry: e.ry * factor };
    }
    case "polyline":
      return { ...e, points: (e.points || []).map((p) => sp(p.x, p.y)) };
    case "text": {
      const p = sp(e.x, e.y);
      return { ...e, x: p.x, y: p.y, size: Math.max(10, (e.size || 80) * factor) };
    }
    case "point": {
      const p = sp(e.x, e.y);
      return { ...e, x: p.x, y: p.y };
    }
    default:
      return e;
  }
}

export function mirrorEntityHorizontal(e, ox) {
  const mx = (x) => 2 * ox - x;
  switch (e.type) {
    case "line":
    case "dim":
      return { ...e, x1: mx(e.x1), x2: mx(e.x2) };
    case "rect":
    case "hatch":
      return { ...e, x: mx(e.x + e.width) };
    case "circle":
    case "ellipse":
      return { ...e, cx: mx(e.cx) };
    case "arc":
      return { ...e, cx: mx(e.cx), startAngle: 180 - (e.endAngle ?? 180), endAngle: 180 - (e.startAngle || 0) };
    case "polyline":
      return { ...e, points: (e.points || []).map((p) => ({ x: mx(p.x), y: p.y })) };
    case "text":
    case "point":
      return { ...e, x: mx(e.x) };
    default:
      return e;
  }
}

export function applyGripStretch(e, gripKey, wx, wy) {
  switch (e.type) {
    case "line":
    case "dim":
      if (gripKey === "p1") return { ...e, x1: wx, y1: wy };
      if (gripKey === "p2") return { ...e, x2: wx, y2: wy };
      if (gripKey === "mid") {
        const mx = (e.x1 + e.x2) / 2;
        const my = (e.y1 + e.y2) / 2;
        return moveEntity(e, wx - mx, wy - my);
      }
      return e;
    case "rect":
    case "hatch": {
      if (gripKey === "c") return moveEntity(e, wx - (e.x + e.width / 2), wy - (e.y + e.height / 2));
      const x1 = e.x;
      const y1 = e.y;
      const x2 = e.x + e.width;
      const y2 = e.y + e.height;
      let nx1 = x1, ny1 = y1, nx2 = x2, ny2 = y2;
      if (gripKey === "bl") { nx1 = wx; ny1 = wy; }
      if (gripKey === "br") { nx2 = wx; ny1 = wy; }
      if (gripKey === "tr") { nx2 = wx; ny2 = wy; }
      if (gripKey === "tl") { nx1 = wx; ny2 = wy; }
      return {
        ...e,
        x: Math.min(nx1, nx2),
        y: Math.min(ny1, ny2),
        width: Math.max(10, Math.abs(nx2 - nx1)),
        height: Math.max(10, Math.abs(ny2 - ny1)),
      };
    }
    case "circle":
      if (gripKey === "c") return { ...e, cx: wx, cy: wy };
      return { ...e, r: Math.max(5, Math.hypot(wx - e.cx, wy - e.cy)) };
    case "ellipse":
      if (gripKey === "c") return { ...e, cx: wx, cy: wy };
      if (gripKey === "rx") return { ...e, rx: Math.max(5, Math.abs(wx - e.cx)) };
      if (gripKey === "ry") return { ...e, ry: Math.max(5, Math.abs(wy - e.cy)) };
      return e;
    case "arc":
      if (gripKey === "c") return { ...e, cx: wx, cy: wy };
      if (gripKey === "s") {
        const deg = (Math.atan2(wy - e.cy, wx - e.cx) * 180) / Math.PI;
        return { ...e, r: Math.max(5, Math.hypot(wx - e.cx, wy - e.cy)), startAngle: deg };
      }
      if (gripKey === "e") {
        const deg = (Math.atan2(wy - e.cy, wx - e.cx) * 180) / Math.PI;
        return { ...e, r: Math.max(5, Math.hypot(wx - e.cx, wy - e.cy)), endAngle: deg };
      }
      return e;
    case "polyline": {
      if (gripKey.startsWith("v")) {
        const idx = Number(gripKey.slice(1));
        return {
          ...e,
          points: e.points.map((p, i) => (i === idx ? { x: wx, y: wy } : p)),
        };
      }
      return e;
    }
    case "text":
    case "point":
      return { ...e, x: wx, y: wy };
    default:
      return e;
  }
}

export function getEntityMetrics(e) {
  switch (e.type) {
    case "line":
    case "dim":
      return { length: Math.hypot(e.x2 - e.x1, e.y2 - e.y1) };
    case "rect":
    case "hatch":
      return {
        perimeter: 2 * (Math.abs(e.width) + Math.abs(e.height)),
        area: Math.abs(e.width * e.height),
      };
    case "circle":
      return {
        perimeter: 2 * Math.PI * e.r,
        area: Math.PI * e.r * e.r,
      };
    case "ellipse":
      return {
        area: Math.PI * e.rx * e.ry,
      };
    case "polyline": {
      const pts = e.points || [];
      let len = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        len += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      }
      if (e.closed && pts.length > 2) {
        len += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
      }
      return { length: len };
    }
    default:
      return {};
  }
}

export function buildCabinetEntities(spec, originX, originY, instanceLabel = "") {
  const w = Math.max(50, Number(spec.width) || 900);
  const h = Math.max(16, Number(spec.height) || 870);
  const d = Math.max(50, Number(spec.depth) || 600);
  const doors = Math.max(0, Math.round(Number(spec.doors) || 0));
  const drawers = Math.max(0, Math.round(Number(spec.drawers) || 0));
  const shelves = Math.max(0, Math.round(Number(spec.shelves) || 0));
  const svgType = spec.svg_type || "base_door";
  const coreCode = spec.core_code || "";
  const label = spec.label || spec.name || "Cabinet";
  const code = instanceLabel || spec.code || "CAB";

  const tags = [
    spec.compliance_leed ? "LEED" : null,
    spec.compliance_fsc ? "FSC" : null,
    spec.compliance_fr ? "FR" : null,
    spec.compliance_carb_p2 ? "CARB-P2" : null,
  ].filter(Boolean);

  const entities = [];
  const nextId = () => makeId("cab");

  entities.push({
    id: nextId(),
    type: "rect",
    layer: "MILLWORK",
    color: "BYLAYER",
    linetype: "BYLAYER",
    x: originX,
    y: originY,
    width: w,
    height: h,
    meta: `${code} · ${label}${coreCode ? ` · ${coreCode}` : ""}${tags.length ? ` [${tags.join("·")}]` : ""}`,
    productMeta: {
      product_id: spec.product_id || null,
      code: spec.code || "",
      name: label,
      svg_type: svgType,
      width: w,
      height: h,
      depth: d,
      doors,
      drawers,
      shelves,
      hinge_side: spec.hinge_side || "",
      core_code: coreCode,
      laminate_code: spec.exterior_finish || "",
      compliance_leed: Boolean(spec.compliance_leed),
      compliance_fsc: Boolean(spec.compliance_fsc),
      compliance_fr: Boolean(spec.compliance_fr),
      compliance_carb_p2: Boolean(spec.compliance_carb_p2),
    },
  });

  const toeKick = svgType === "upper_door" || svgType === "countertop" ? 0 : Math.min(100, h * 0.12);
  const bodyY = originY + toeKick;
  const bodyH = h - toeKick;

  if (toeKick > 0) {
    entities.push({
      id: nextId(),
      type: "line",
      layer: "MILLWORK",
      color: "BYLAYER",
      linetype: "BYLAYER",
      x1: originX,
      y1: bodyY,
      x2: originX + w,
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
        x1: originX + 20,
        y1: bodyY + i * dh,
        x2: originX + w - 20,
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
        x1: originX + i * dw,
        y1: bodyY,
        x2: originX + i * dw,
        y2: bodyY + bodyH,
      });
    }
    for (let i = 0; i < doors; i++) {
      const dx = originX + i * dw;
      const hingeRight = doors === 1 ? spec.hinge_side === "R" : i % 2 === 1;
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
    x: originX + w / 2,
    y: bodyY + bodyH / 2 + (tags.length ? 45 : 0),
    text: `${code} (${Math.round(w)}x${Math.round(h)})`,
    size: Math.min(65, Math.max(32, w * 0.06)),
    align: "center",
  });

  if (tags.length > 0 || coreCode) {
    const parts = [];
    if (tags.length > 0) parts.push(`[${tags.join("·")}]`);
    if (coreCode) parts.push(coreCode);
    entities.push({
      id: nextId(),
      type: "text",
      layer: "ANNOTATIONS",
      color: tags.includes("FR") ? "#f87171" : tags.includes("LEED") ? "#34d399" : "#60a5fa",
      linetype: "BYLAYER",
      x: originX + w / 2,
      y: bodyY + bodyH / 2 - 45,
      text: parts.join(" "),
      size: Math.min(46, Math.max(26, w * 0.045)),
      align: "center",
    });
  }

  entities.push({
    id: nextId(),
    type: "dim",
    layer: "DIMENSIONS",
    color: "BYLAYER",
    linetype: "BYLAYER",
    x1: originX,
    y1: originY - 140,
    x2: originX + w,
    y2: originY - 140,
    offset: 0,
    text: `${Math.round(w)} mm`,
  });

  return entities;
}
