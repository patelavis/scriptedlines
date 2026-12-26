// ─────────────────────────────────────────────────────────────
// cadcraft/commands.js
// AutoCAD / CADCraft command-line alias dictionary & parser.
// Supports absolute (x,y), relative (@dx,dy), polar (@d<a).
// ─────────────────────────────────────────────────────────────

export const COMMAND_ALIASES = {
  l: "line",
  line: "line",
  pl: "polyline",
  pline: "polyline",
  polyline: "polyline",
  rec: "rect",
  rect: "rect",
  rectangle: "rect",
  c: "circle",
  circle: "circle",
  a: "arc",
  arc: "arc",
  el: "ellipse",
  ellipse: "ellipse",
  t: "text",
  mt: "text",
  mtext: "text",
  text: "text",
  d: "dim",
  dim: "dim",
  dimlinear: "dim",
  po: "point",
  point: "point",
  h: "hatch",
  hatch: "hatch",
  m: "move",
  move: "move",
  co: "copy",
  cp: "copy",
  copy: "copy",
  ro: "rotate",
  rotate: "rotate",
  sc: "scale",
  scale: "scale",
  mi: "mirror",
  mirror: "mirror",
  o: "offset",
  offset: "offset",
  e: "erase",
  del: "erase",
  delete: "erase",
  erase: "erase",
  ar: "array",
  array: "array",
  select: "select",
  esc: "select",
  p: "pan",
  pan: "pan",
  z: "zoom_extents",
  ze: "zoom_extents",
  zoom: "zoom_extents",
  g: "grid",
  grid: "grid",
  ortho: "ortho",
  osnap: "osnap",
  snap: "snap",
  la: "layer",
  layer: "layer",
  u: "undo",
  undo: "undo",
  redo: "redo",
  clear: "clear",
};

export const COMMAND_HELP = [
  "LINE (L) x1,y1 x2,y2",
  "RECT (REC) x,y w,h",
  "CIRCLE (C) cx,cy r",
  "ARC (A) cx,cy r start end",
  "TEXT (T) x,y \"Label\"",
  "DIM (D) x1,y1 x2,y2",
  "MOVE (M) dx,dy · COPY (CO) dx,dy",
  "ROTATE (RO) deg · SCALE (SC) factor · MIRROR (MI)",
  "OFFSET (O) dist · ARRAY (AR) count dx dy",
  "ERASE (E) · ZE (Zoom Extents) · UNDO (U) · REDO",
  "Coords: absolute x,y | relative @dx,dy | polar @dist<deg",
];

/**
 * Parse a single coordinate token (x,y | @dx,dy | @dist<angle)
 * relative to optional lastPoint.
 */
export function parseCoord(token, lastPoint = { x: 0, y: 0 }) {
  if (!token) return null;
  const s = token.trim();
  if (s.startsWith("@")) {
    const body = s.slice(1);
    if (body.includes("<")) {
      const [distStr, angStr] = body.split("<");
      const dist = Number(distStr);
      const ang = Number(angStr);
      if (!Number.isFinite(dist) || !Number.isFinite(ang)) return null;
      const rad = (ang * Math.PI) / 180;
      return {
        x: lastPoint.x + Math.cos(rad) * dist,
        y: lastPoint.y + Math.sin(rad) * dist,
      };
    }
    const [dxStr, dyStr] = body.split(",");
    const dx = Number(dxStr);
    const dy = Number(dyStr);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    return { x: lastPoint.x + dx, y: lastPoint.y + dy };
  }
  if (!s.includes(",")) return null;
  const [xStr, yStr] = s.split(",");
  const x = Number(xStr);
  const y = Number(yStr);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

/**
 * Split CLI input preserving double-quoted strings.
 */
export function tokenizeCommand(raw) {
  const tokens = [];
  const regex = /"([^"]*)"|(\S+)/g;
  let match;
  while ((match = regex.exec(raw)) !== null) {
    tokens.push(match[1] !== undefined ? match[1] : match[2]);
  }
  return tokens;
}

export const ACI_PALETTE = [
  "#ffffff",
  "#f87171", // Red
  "#fbbf24", // Yellow
  "#34d399", // Green
  "#22d3ee", // Cyan
  "#60a5fa", // Blue
  "#c084fc", // Magenta
  "#94a3b8", // Gray
  "#fb923c", // Orange
  "#e5e7eb", // Light
];

export const GRIP_MODES = ["STRETCH", "MOVE", "ROTATE", "SCALE", "MIRROR"];
