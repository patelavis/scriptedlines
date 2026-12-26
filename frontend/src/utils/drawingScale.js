// ─────────────────────────────────────────────────────────────
// drawingScale.js
// Scale conversion & canvas metadata serialization for PaperSpace
// ─────────────────────────────────────────────────────────────

export function parseScaleRatio(scaleStr) {
  if (!scaleStr || typeof scaleStr !== "string") return 20;
  const match = scaleStr.match(/1\s*:\s*([0-9.]+)/);
  if (!match) return 20;
  const ratio = Number(match[1]);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 20;
}

export function realToPaperMm(realMm, scaleStr) {
  return (Number(realMm) || 0) / parseScaleRatio(scaleStr);
}

export function paperToRealMm(paperMm, scaleStr) {
  return (Number(paperMm) || 0) * parseScaleRatio(scaleStr);
}

/**
 * Returns the rendered width & height of a product in paper mm
 * depending on active projection view (elevation | plan | section).
 */
export function getProductPaperBounds(product, viewMode, scaleStr) {
  const wReal = Number(product.width) || 600;
  const hReal = Number(product.height) || 870;
  const dReal = Number(product.depth) || 600;

  if (viewMode === "plan") {
    return {
      widthMm: realToPaperMm(wReal, scaleStr),
      heightMm: realToPaperMm(dReal, scaleStr),
      realW: wReal,
      realH: dReal,
      labelW: "W",
      labelH: "D",
    };
  }
  if (viewMode === "section") {
    return {
      widthMm: realToPaperMm(dReal, scaleStr),
      heightMm: realToPaperMm(hReal, scaleStr),
      realW: dReal,
      realH: hReal,
      labelW: "D",
      labelH: "H",
    };
  }
  return {
    widthMm: realToPaperMm(wReal, scaleStr),
    heightMm: realToPaperMm(hReal, scaleStr),
    realW: wReal,
    realH: hReal,
    labelW: "W",
    labelH: "H",
  };
}

export function snapValue(val, step, enabled) {
  if (!enabled || !step) return val;
  return Math.round(val / step) * step;
}

export const DEFAULT_CANVAS_STATE = {
  version: 1,
  viewMode: "elevation",
  showGrid: true,
  snapEnabled: true,
  gridSizeMm: 5, // paper mm
  notes: "",
  shapes: [],
  productPages: {}, // { [productId]: pageNumber }
};

export function parseDrawingCanvasData(svgData) {
  if (!svgData) return { ...DEFAULT_CANVAS_STATE };
  if (typeof svgData === "object") {
    return { ...DEFAULT_CANVAS_STATE, ...svgData };
  }
  try {
    const parsed = JSON.parse(svgData);
    if (parsed && typeof parsed === "object") {
      return {
        ...DEFAULT_CANVAS_STATE,
        ...parsed,
        shapes: Array.isArray(parsed.shapes) ? parsed.shapes : [],
        productPages:
          parsed.productPages && typeof parsed.productPages === "object"
            ? parsed.productPages
            : {},
      };
    }
  } catch {
    // Legacy or raw SVG text ignored safely
  }
  return { ...DEFAULT_CANVAS_STATE };
}

export function serializeDrawingCanvasData(state) {
  return JSON.stringify({
    version: 1,
    viewMode: state.viewMode || "elevation",
    showGrid: Boolean(state.showGrid),
    snapEnabled: Boolean(state.snapEnabled),
    gridSizeMm: Number(state.gridSizeMm) || 5,
    notes: state.notes || "",
    shapes: Array.isArray(state.shapes) ? state.shapes : [],
    productPages: state.productPages || {},
  });
}

export function round1(n) {
  return Math.round(Number(n || 0) * 10) / 10;
}
