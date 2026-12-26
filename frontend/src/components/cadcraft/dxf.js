// ─────────────────────────────────────────────────────────────
// cadcraft/dxf.js
// Zero-dependency ASCII DXF importer/exporter (R12/R2000 compatible)
// + SVG & Printable HTML sheet exporters for CADCraft Studio.
// ─────────────────────────────────────────────────────────────

import { getDrawingExtents, getEntityColor, getEntityLinetype, makeId } from "./geometry.js";

const ACI_BY_HEX = {
  "#f87171": 1,
  "#fbbf24": 2,
  "#34d399": 3,
  "#22d3ee": 4,
  "#60a5fa": 5,
  "#c084fc": 6,
  "#ffffff": 7,
  "#e5e7eb": 7,
  "#94a3b8": 8,
  "#fb923c": 30,
};

const HEX_BY_ACI = {
  1: "#f87171",
  2: "#fbbf24",
  3: "#34d399",
  4: "#22d3ee",
  5: "#60a5fa",
  6: "#c084fc",
  7: "#e5e7eb",
  8: "#94a3b8",
  9: "#cbd5e1",
  30: "#fb923c",
};

export function exportToDxf(entities, layers, docName = "drawing.dxf") {
  const out = [];
  const p = (code, val) => { out.push(String(code), String(val)); };

  // HEADER
  p(0, "SECTION");
  p(2, "HEADER");
  p(9, "$INSUNITS");
  p(70, 4); // millimeters
  p(0, "ENDSEC");

  // TABLES (LAYER)
  p(0, "SECTION");
  p(2, "TABLES");
  p(0, "TABLE");
  p(2, "LAYER");
  p(70, layers.length);
  for (const l of layers) {
    p(0, "LAYER");
    p(2, l.name);
    p(70, l.frozen ? 1 : 0);
    p(62, l.visible === false ? -Math.abs(ACI_BY_HEX[l.color] || 7) : (ACI_BY_HEX[l.color] || 7));
    p(6, (l.linetype || "CONTINUOUS").toUpperCase());
  }
  p(0, "ENDTAB");
  p(0, "ENDSEC");

  // ENTITIES
  p(0, "SECTION");
  p(2, "ENTITIES");
  for (const e of entities) {
    const layer = e.layer || "0";
    if (e.type === "line" || e.type === "dim") {
      p(0, "LINE");
      p(8, layer);
      p(10, e.x1); p(20, e.y1); p(30, 0);
      p(11, e.x2); p(21, e.y2); p(31, 0);
      if (e.type === "dim") {
        p(0, "TEXT");
        p(8, layer);
        p(10, (e.x1 + e.x2) / 2);
        p(20, (e.y1 + e.y2) / 2 + 40);
        p(30, 0);
        p(40, 70);
        p(1, e.text || `${Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1))} mm`);
      }
    } else if (e.type === "rect" || e.type === "hatch") {
      p(0, "LWPOLYLINE");
      p(8, layer);
      p(90, 4);
      p(70, 1); // closed
      p(10, e.x); p(20, e.y);
      p(10, e.x + e.width); p(20, e.y);
      p(10, e.x + e.width); p(20, e.y + e.height);
      p(10, e.x); p(20, e.y + e.height);
    } else if (e.type === "polyline" && e.points?.length) {
      p(0, "LWPOLYLINE");
      p(8, layer);
      p(90, e.points.length);
      p(70, e.closed ? 1 : 0);
      for (const pt of e.points) {
        p(10, pt.x); p(20, pt.y);
      }
    } else if (e.type === "circle") {
      p(0, "CIRCLE");
      p(8, layer);
      p(10, e.cx); p(20, e.cy); p(30, 0);
      p(40, e.r);
    } else if (e.type === "arc") {
      p(0, "ARC");
      p(8, layer);
      p(10, e.cx); p(20, e.cy); p(30, 0);
      p(40, e.r);
      p(50, e.startAngle || 0);
      p(51, e.endAngle ?? 180);
    } else if (e.type === "ellipse") {
      p(0, "ELLIPSE");
      p(8, layer);
      p(10, e.cx); p(20, e.cy); p(30, 0);
      p(11, e.rx); p(21, 0); p(31, 0);
      p(40, e.ry / Math.max(e.rx, 1));
      p(41, 0);
      p(42, Math.PI * 2);
    } else if (e.type === "text") {
      p(0, "TEXT");
      p(8, layer);
      p(10, e.x); p(20, e.y); p(30, 0);
      p(40, e.size || 80);
      p(1, e.text || "");
    } else if (e.type === "point") {
      p(0, "POINT");
      p(8, layer);
      p(10, e.x); p(20, e.y); p(30, 0);
    }
  }
  p(0, "ENDSEC");
  p(0, "EOF");

  return { filename: docName.endsWith(".dxf") ? docName : `${docName}.dxf`, content: out.join("\r\n") };
}

export function importFromDxf(dxfText) {
  const lines = String(dxfText || "").split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    pairs.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  }

  const layers = [];
  const entities = [];
  let section = "";
  let i = 0;

  while (i < pairs.length) {
    const [code, val] = pairs[i];
    if (code === 0 && val === "SECTION") {
      const next = pairs[i + 1];
      if (next && next[0] === 2) section = next[1].toUpperCase();
      i += 2;
      continue;
    }
    if (code === 0 && val === "ENDSEC") {
      section = "";
      i++;
      continue;
    }

    if (section === "TABLES" && code === 0 && val === "LAYER") {
      const layer = { name: "0", color: "#e5e7eb", visible: true, frozen: false, locked: false, linetype: "continuous", lineweight: 1 };
      i++;
      while (i < pairs.length && pairs[i][0] !== 0) {
        const [c, v] = pairs[i];
        if (c === 2) layer.name = v;
        if (c === 62) {
          const aci = Number(v);
          layer.visible = aci >= 0;
          layer.color = HEX_BY_ACI[Math.abs(aci)] || "#e5e7eb";
        }
        if (c === 6) layer.linetype = v.toLowerCase();
        if (c === 70) layer.frozen = (Number(v) & 1) === 1;
        i++;
      }
      if (layer.name && !layers.some((l) => l.name === layer.name)) layers.push(layer);
      continue;
    }

    if (section === "ENTITIES" && code === 0) {
      const entType = val.toUpperCase();
      const props = {};
      const polyPts = [];
      let curX = null;
      i++;
      while (i < pairs.length && pairs[i][0] !== 0) {
        const [c, v] = pairs[i];
        if (entType === "LWPOLYLINE" && c === 10) curX = Number(v);
        else if (entType === "LWPOLYLINE" && c === 20 && curX !== null) {
          polyPts.push({ x: curX, y: Number(v) });
          curX = null;
        } else {
          props[c] = v;
        }
        i++;
      }

      const layer = props[8] || "0";
      if (entType === "LINE") {
        entities.push({
          id: makeId("dxf"),
          type: "line",
          layer,
          color: "BYLAYER",
          linetype: "BYLAYER",
          x1: Number(props[10]) || 0,
          y1: Number(props[20]) || 0,
          x2: Number(props[11]) || 0,
          y2: Number(props[21]) || 0,
        });
      } else if (entType === "CIRCLE") {
        entities.push({
          id: makeId("dxf"),
          type: "circle",
          layer,
          color: "BYLAYER",
          linetype: "BYLAYER",
          cx: Number(props[10]) || 0,
          cy: Number(props[20]) || 0,
          r: Math.max(1, Number(props[40]) || 50),
        });
      } else if (entType === "ARC") {
        entities.push({
          id: makeId("dxf"),
          type: "arc",
          layer,
          color: "BYLAYER",
          linetype: "BYLAYER",
          cx: Number(props[10]) || 0,
          cy: Number(props[20]) || 0,
          r: Math.max(1, Number(props[40]) || 50),
          startAngle: Number(props[50]) || 0,
          endAngle: Number(props[51]) || 180,
        });
      } else if (entType === "LWPOLYLINE" && polyPts.length >= 2) {
        entities.push({
          id: makeId("dxf"),
          type: "polyline",
          layer,
          color: "BYLAYER",
          linetype: "BYLAYER",
          points: polyPts,
          closed: (Number(props[70]) & 1) === 1,
        });
      } else if (entType === "TEXT" || entType === "MTEXT") {
        entities.push({
          id: makeId("dxf"),
          type: "text",
          layer,
          color: "BYLAYER",
          linetype: "BYLAYER",
          x: Number(props[10]) || 0,
          y: Number(props[20]) || 0,
          size: Number(props[40]) || 80,
          text: props[1] || "",
        });
      } else if (entType === "POINT") {
        entities.push({
          id: makeId("dxf"),
          type: "point",
          layer,
          color: "BYLAYER",
          linetype: "BYLAYER",
          x: Number(props[10]) || 0,
          y: Number(props[20]) || 0,
        });
      }
      continue;
    }

    i++;
  }

  return { layers, entities };
}

export function exportToSvg(entities, layers, lightBg = true) {
  const ext = getDrawingExtents(entities);
  const pad = Math.max(200, Math.max(ext.maxX - ext.minX, ext.maxY - ext.minY) * 0.08);
  const vx = ext.minX - pad;
  const vy = -(ext.maxY + pad);
  const vw = Math.max(400, ext.maxX - ext.minX + pad * 2);
  const vh = Math.max(400, ext.maxY - ext.minY + pad * 2);
  const visible = new Set(layers.filter((l) => l.visible !== false && !l.frozen).map((l) => l.name));
  const strokeFor = (e) => {
    const c = getEntityColor(e, layers);
    return lightBg && (c === "#ffffff" || c === "#e5e7eb") ? "#0f172a" : c;
  };
  const dashFor = (e) => {
    const lt = getEntityLinetype(e, layers);
    if (lt === "dashed" || lt === "hidden") return ' stroke-dasharray="40 24"';
    if (lt === "center") return ' stroke-dasharray="60 18 12 18"';
    return "";
  };

  const body = [];
  for (const e of entities) {
    if (!visible.has(e.layer)) continue;
    const c = strokeFor(e);
    const sw = Math.max(4, (e.lineweight || 1.2) * (vw / 1000));
    const d = dashFor(e);
    if (e.type === "line" || e.type === "dim") {
      body.push(`<line x1="${e.x1}" y1="${-e.y1}" x2="${e.x2}" y2="${-e.y2}" stroke="${c}" stroke-width="${sw}"${d} />`);
      if (e.type === "dim") {
        const mx = (e.x1 + e.x2) / 2;
        const my = -(e.y1 + e.y2) / 2 - 25;
        const lbl = e.text || `${Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1))} mm`;
        body.push(`<text x="${mx}" y="${my}" fill="${c}" font-family="monospace" font-size="${Math.max(40, vw / 60)}" text-anchor="middle">${lbl.replace(/</g, "&lt;")}</text>`);
      }
    } else if (e.type === "rect" || e.type === "hatch") {
      body.push(`<rect x="${e.x}" y="${-(e.y + e.height)}" width="${e.width}" height="${e.height}" fill="${e.type === "hatch" ? "rgba(100,116,139,0.22)" : "none"}" stroke="${c}" stroke-width="${sw}"${d} />`);
    } else if (e.type === "circle") {
      body.push(`<circle cx="${e.cx}" cy="${-e.cy}" r="${e.r}" fill="none" stroke="${c}" stroke-width="${sw}"${d} />`);
    } else if (e.type === "ellipse") {
      body.push(`<ellipse cx="${e.cx}" cy="${-e.cy}" rx="${e.rx}" ry="${e.ry}" fill="none" stroke="${c}" stroke-width="${sw}"${d} />`);
    } else if (e.type === "polyline" && e.points?.length) {
      const pts = e.points.map((p) => `${p.x},${-p.y}`).join(" ");
      body.push(`<${e.closed ? "polygon" : "polyline"} points="${pts}" fill="none" stroke="${c}" stroke-width="${sw}"${d} />`);
    } else if (e.type === "text") {
      body.push(`<text x="${e.x}" y="${-e.y}" fill="${c}" font-family="monospace" font-size="${e.size || 80}" text-anchor="${e.align === "center" ? "middle" : "start"}">${String(e.text || "").replace(/</g, "&lt;")}</text>`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="100%" height="100%" style="background:${lightBg ? "#ffffff" : "#0b0f14"}">${body.join("")}</svg>`;
}

export function triggerDownload(content, filename, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
