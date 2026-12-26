// ─────────────────────────────────────────────────────────────
// PaperSpace.jsx
// Interactive CAD Paper Space canvas with real-scale millwork
// placement, drag/resize/rotate, CAD shapes, linear dimensions,
// text notes, drafting grid/snap, multi-page support, undo/redo,
// live title block, and vector SVG / printable HTML export.
// ─────────────────────────────────────────────────────────────

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { apiFetch } from "../api/client.js";
import ProductGraphic from "./ProductGraphic.jsx";
import {
  getProductPaperBounds,
  paperToRealMm,
  realToPaperMm,
  round1,
  snapValue,
} from "../utils/drawingScale.js";

function clientToSvgPoint(svgEl, clientX, clientY) {
  if (!svgEl) return { x: 0, y: 0 };
  const ctm = svgEl.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  const pt = svgEl.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const transformed = pt.matrixTransform(ctm.inverse());
  return { x: transformed.x, y: transformed.y };
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildPrintableHtml(svgMarkup, paper, title) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #ffffff; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .sheet { width: ${paper.widthMm}mm; height: ${paper.heightMm}mm; }
    .sheet svg { width: 100%; height: 100%; display: block; }
    @page { size: ${paper.widthMm}mm ${paper.heightMm}mm; margin: 0; }
    @media print { body { min-height: auto; } }
  </style>
</head>
<body>
  <div class="sheet">${svgMarkup}</div>
</body>
</html>`;
}

const DEFAULT_FORM = {
  label: "",
  width: 600,
  height: 870,
  depth: 600,
  doors: 1,
  drawers: 0,
  shelves: 1,
  exterior_finish: "PL-1",
  interior_finish: "C-1",
  notes_on_drawing: "",
};

function PaperSpace({
  paper,
  drawing,
  project,
  template,
  products,
  canvasState,
  onCanvasStateChange,
  selectedItem,
  onSelectItem,
  activeTool,
  onToolChange,
  pendingProduct,
  onClearPendingProduct,
  onAddProduct,
  onUpdateProductLocal,
  onCommitProductUpdate,
  onDeleteProduct,
  onDuplicateProduct,
  onSave,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  saving,
  unsaved,
  isReadOnly,
  registerZoomFit,
  registerActions,
  onStatusMessage,
}) {
  const scrollRef = useRef(null);
  const paperRef = useRef(null);
  const GAP = 56;

  const [zoom, setZoom] = useState(1);
  const [baseSize, setBaseSize] = useState({ width: 800, height: 533 });
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, left: 0, top: 0 });
  const [contextMenu, setContextMenu] = useState(null);
  const [dragOverCanvas, setDragOverCanvas] = useState(false);

  // Add Product modal state
  const [droppedProduct, setDroppedProduct] = useState(null);
  const [dropCoords, setDropCoords] = useState({ x: 60, y: 60 });
  const [dropForm, setDropForm] = useState(DEFAULT_FORM);
  const [dropError, setDropError] = useState("");
  const [dropSubmitting, setDropSubmitting] = useState(false);

  // Text annotation modal state
  const [textModal, setTextModal] = useState(null); // { x, y, value }

  // Dragging product / shape / resizing / drawing preview
  const interactionRef = useRef(null);
  const [draftShape, setDraftShape] = useState(null);
  const [cursorPaper, setCursorPaper] = useState({ x: 0, y: 0 });

  // Multi-page state (derived from drawing.page_count + locally added pages)
  const [extraPageCount, setExtraPageCount] = useState(0);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [savingPage, setSavingPage] = useState(false);
  const totalPages = Math.max(1, (Number(drawing?.page_count) || 1) + extraPageCount);
  const pages = useMemo(
    () => Array.from({ length: totalPages }, (_, i) => ({ id: i + 1, label: `Page ${i + 1}` })),
    [totalPages]
  );
  const safePageIndex = Math.min(currentPageIndex, pages.length - 1);
  const currentPageNum = safePageIndex + 1;

  // Commit modal state
  const [commitModal, setCommitModal] = useState(null);
  const [commitLoading, setCommitLoading] = useState(false);
  const [commitError, setCommitError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  const scaleStr = drawing?.scale || "1:20";
  const viewMode = canvasState.viewMode || "elevation";
  const showGrid = Boolean(canvasState.showGrid);
  const snapEnabled = Boolean(canvasState.snapEnabled);
  const gridStep = Number(canvasState.gridSizeMm) || 5;

  const pageProducts = useMemo(
    () =>
      products.filter((p) => (canvasState.productPages?.[p.id] || 1) === currentPageNum),
    [products, canvasState.productPages, currentPageNum]
  );

  const pageShapes = useMemo(
    () => (canvasState.shapes || []).filter((s) => (s.page || 1) === currentPageNum),
    [canvasState.shapes, currentPageNum]
  );

  // Open modal when LeftPanel sends a click-to-add product
  useEffect(() => {
    if (!pendingProduct) return;
    openAddModal(pendingProduct, null);
    if (onClearPendingProduct) onClearPendingProduct();
  }, [pendingProduct]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (registerZoomFit) registerZoomFit(() => setZoom(1));
  }, [registerZoomFit]);

  // Compute responsive base paper size
  useEffect(() => {
    function calculateBaseSize() {
      const frame = scrollRef.current;
      if (!frame) return;
      const frameWidth = frame.clientWidth;
      const frameHeight = frame.clientHeight;
      setFrameSize({ width: frameWidth, height: frameHeight });

      const ratio = paper.widthMm / paper.heightMm;
      const availableWidth = Math.max(frameWidth - GAP * 2, 160);
      const availableHeight = Math.max(frameHeight - GAP * 2, 120);

      let width = availableWidth * 0.94;
      let height = width / ratio;
      if (height > availableHeight * 0.94) {
        height = availableHeight * 0.94;
        width = height * ratio;
      }
      setBaseSize({ width, height });
    }

    calculateBaseSize();
    const frame = scrollRef.current;
    let observer;
    if (frame && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(calculateBaseSize);
      observer.observe(frame);
    }
    window.addEventListener("resize", calculateBaseSize);
    return () => {
      window.removeEventListener("resize", calculateBaseSize);
      if (observer) observer.disconnect();
    };
  }, [paper]);

  // Ctrl+Wheel zoom centered on cursor
  useEffect(() => {
    const frame = scrollRef.current;
    if (!frame) return;
    function handleWheel(event) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = frame.getBoundingClientRect();
      const mouseX = event.clientX - rect.left;
      const mouseY = event.clientY - rect.top;
      const scrollLeft = frame.scrollLeft;
      const scrollTop = frame.scrollTop;

      setZoom((currentZoom) => {
        const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
        const newZoom = Math.min(Math.max(currentZoom * factor, 0.5), 16);
        requestAnimationFrame(() => {
          const ratio = newZoom / currentZoom;
          frame.scrollLeft = (scrollLeft + mouseX) * ratio - mouseX;
          frame.scrollTop = (scrollTop + mouseY) * ratio - mouseY;
        });
        return newZoom;
      });
    }
    frame.addEventListener("wheel", handleWheel, { passive: false });
    return () => frame.removeEventListener("wheel", handleWheel);
  }, []);

  // Close context menu on outside click
  useEffect(() => {
    function closeMenu() {
      setContextMenu(null);
    }
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  // Smart snap helper against grid and neighboring products
  const applySmartSnap = useCallback(
    (x, y, w, h, excludeId) => {
      let nx = snapValue(x, gridStep, snapEnabled);
      let ny = snapValue(y, gridStep, snapEnabled);
      if (!snapEnabled) return { x: round1(nx), y: round1(ny) };

      const threshold = 4;
      for (const other of pageProducts) {
        if (other.id === excludeId) continue;
        const ob = getProductPaperBounds(other, viewMode, scaleStr);
        const ox = Number(other.x) || 0;
        const oy = Number(other.y) || 0;

        // Horizontal edge snapping (butt cabinets together seamlessly)
        if (Math.abs(nx - (ox + ob.widthMm)) < threshold) nx = ox + ob.widthMm;
        else if (Math.abs(nx + w - ox) < threshold) nx = ox - w;
        else if (Math.abs(nx - ox) < threshold) nx = ox;

        // Vertical edge alignment
        if (Math.abs(ny - oy) < threshold) ny = oy;
        else if (Math.abs(ny + h - (oy + ob.heightMm)) < threshold) ny = oy + ob.heightMm - h;
        else if (Math.abs(ny - (oy + ob.heightMm)) < threshold) ny = oy + ob.heightMm;
      }

      // Clamp comfortably inside sheet margins
      nx = Math.max(12, Math.min(nx, paper.widthMm - Math.max(w, 10) - 12));
      ny = Math.max(12, Math.min(ny, paper.heightMm - Math.max(h, 10) - 12));
      return { x: round1(nx), y: round1(ny) };
    },
    [gridStep, snapEnabled, pageProducts, viewMode, scaleStr, paper]
  );

  // Open Add Product modal with smart non-overlapping placement
  function openAddModal(item, dropPoint) {
    if (isReadOnly) {
      if (onStatusMessage) onStatusMessage("This drawing is read-only.", "warn");
      return;
    }
    const defaultW = Number(item.defaultWidth || item.default_width) || 600;
    const defaultH = Number(item.defaultHeight || item.default_height) || 870;
    const defaultD = Number(item.defaultDepth || item.default_depth) || 600;

    let spawnX = 60;
    let spawnY = paper.heightMm * 0.42;
    if (dropPoint) {
      const wMm = realToPaperMm(defaultW, scaleStr);
      const hMm = realToPaperMm(viewMode === "plan" ? defaultD : defaultH, scaleStr);
      spawnX = Math.max(16, Math.min(dropPoint.x - wMm / 2, paper.widthMm - wMm - 16));
      spawnY = Math.max(16, Math.min(dropPoint.y - hMm / 2, paper.heightMm - hMm - 16));
    } else if (pageProducts.length > 0) {
      // Place neatly beside the rightmost existing product
      let maxRight = 40;
      let refY = paper.heightMm * 0.42;
      for (const p of pageProducts) {
        const b = getProductPaperBounds(p, viewMode, scaleStr);
        const r = (Number(p.x) || 0) + b.widthMm;
        if (r > maxRight) {
          maxRight = r;
          refY = Number(p.y) || refY;
        }
      }
      spawnX = maxRight + 2;
      spawnY = refY;
      if (spawnX + realToPaperMm(defaultW, scaleStr) > paper.widthMm - 40) {
        spawnX = 60;
        spawnY = Math.min(paper.heightMm - 110, refY + 70);
      }
    }

    const snapped = applySmartSnap(spawnX, spawnY, realToPaperMm(defaultW, scaleStr), realToPaperMm(defaultH, scaleStr), null);
    setDropCoords(snapped);
    setDropForm({
      label: item.name || "Cabinet",
      width: defaultW,
      height: defaultH,
      depth: defaultD,
      doors: Number(item.defaultDoors ?? item.default_doors) || 0,
      drawers: Number(item.defaultDrawers ?? item.default_drawers) || 0,
      shelves: Number(item.defaultShelves ?? item.default_shelves) || 0,
      exterior_finish: item.default_laminate_code || "PL-1",
      interior_finish: "C-1",
      core_code: item.default_core_code || "MDF-19-STD",
      compliance_leed: Boolean(item.compliance_leed),
      compliance_fsc: Boolean(item.compliance_fsc),
      compliance_fr: Boolean(item.compliance_fr),
      compliance_carb_p2: item.compliance_carb_p2 !== undefined ? Boolean(item.compliance_carb_p2) : true,
      notes_on_drawing: "",
    });
    setDropError("");
    setDroppedProduct(item);
  }

  async function submitAddProduct(e) {
    if (e) e.preventDefault();
    if (!droppedProduct) return;

    const width = Number(dropForm.width);
    const height = Number(dropForm.height);
    const depth = Number(dropForm.depth);
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0 || !Number.isFinite(depth) || depth <= 0) {
      setDropError("Width, height, and depth must be positive numbers (in mm).");
      return;
    }

    setDropSubmitting(true);
    setDropError("");
    try {
      const payload = {
        product_id: droppedProduct.id,
        x: dropCoords.x,
        y: dropCoords.y,
        rotation: 0,
        width,
        height,
        depth,
        doors: Math.max(0, Math.round(Number(dropForm.doors) || 0)),
        drawers: Math.max(0, Math.round(Number(dropForm.drawers) || 0)),
        shelves: Math.max(0, Math.round(Number(dropForm.shelves) || 0)),
        label: (dropForm.label || droppedProduct.name || "").trim(),
        exterior_finish: (dropForm.exterior_finish || "").trim(),
        interior_finish: (dropForm.interior_finish || "").trim(),
        core_code: (dropForm.core_code || "").trim(),
        compliance_leed: Boolean(dropForm.compliance_leed),
        compliance_fsc: Boolean(dropForm.compliance_fsc),
        compliance_fr: Boolean(dropForm.compliance_fr),
        compliance_carb_p2: Boolean(dropForm.compliance_carb_p2),
        notes_on_drawing: (dropForm.notes_on_drawing || "").trim(),
        page: currentPageNum,
      };
      const result = await onAddProduct(payload);
      if (result?.error) {
        setDropError(result.error);
        setDropSubmitting(false);
        return;
      }
      setDroppedProduct(null);
      if (onToolChange) onToolChange("select");
    } catch {
      setDropError("Could not add product. Please try again.");
    }
    setDropSubmitting(false);
  }

  // Rotate / Mirror selected item
  const rotateSelected = useCallback(() => {
    if (!selectedItem || isReadOnly) return;
    if (selectedItem.kind === "product") {
      const p = products.find((item) => item.id === selectedItem.id);
      if (!p) return;
      const nextRot = ((Number(p.rotation) || 0) + 90) % 360;
      onCommitProductUpdate(p.id, { rotation: nextRot });
    }
  }, [selectedItem, isReadOnly, products, onCommitProductUpdate]);

  const mirrorSelected = useCallback(() => {
    if (!selectedItem || isReadOnly) return;
    if (selectedItem.kind === "product") {
      const p = products.find((item) => item.id === selectedItem.id);
      if (!p) return;
      const nextHinge = p.hinge_side === "R" ? "L" : "R";
      onCommitProductUpdate(p.id, { hinge_side: nextHinge });
      if (onStatusMessage) onStatusMessage(`Flipped hinge side to ${nextHinge === "R" ? "Right" : "Left"}`, "info");
    }
  }, [selectedItem, isReadOnly, products, onCommitProductUpdate, onStatusMessage]);

  const deleteSelected = useCallback(() => {
    if (!selectedItem || isReadOnly) return;
    if (selectedItem.kind === "product") {
      onDeleteProduct(selectedItem.id);
    } else if (selectedItem.kind === "shape") {
      onCanvasStateChange((prev) => ({
        ...prev,
        shapes: prev.shapes.filter((s) => s.id !== selectedItem.id),
      }));
      onSelectItem(null);
    }
  }, [selectedItem, isReadOnly, onDeleteProduct, onCanvasStateChange, onSelectItem]);

  // Expose Rotate / Mirror / Export actions to CADToolbar
  useEffect(() => {
    if (!registerActions) return;
    registerActions({
      rotateSelected,
      mirrorSelected,
      deleteSelected,
      exportSvg,
      exportPrintable,
    });
  });

  // Global mouse move & up for panning, moving products, resizing, drawing shapes
  useEffect(() => {
    function onMouseMove(e) {
      if (isPanning) {
        const frame = scrollRef.current;
        if (!frame) return;
        frame.scrollLeft = panStartRef.current.left - (e.clientX - panStartRef.current.x);
        frame.scrollTop = panStartRef.current.top - (e.clientY - panStartRef.current.y);
        return;
      }

      const pt = clientToSvgPoint(paperRef.current, e.clientX, e.clientY);
      setCursorPaper({ x: round1(pt.x), y: round1(pt.y) });

      const act = interactionRef.current;
      if (!act) return;

      if (act.mode === "move_product") {
        const dx = pt.x - act.startPt.x;
        const dy = pt.y - act.startPt.y;
        const rawX = act.origX + dx;
        const rawY = act.origY + dy;
        const snapped = applySmartSnap(rawX, rawY, act.widthMm, act.heightMm, act.id);
        act.lastX = snapped.x;
        act.lastY = snapped.y;
        onUpdateProductLocal(act.id, { x: snapped.x, y: snapped.y });
      } else if (act.mode === "resize_product") {
        const dx = pt.x - act.startPt.x;
        const dy = pt.y - act.startPt.y;
        const newPaperW = Math.max(8, act.origPaperW + dx);
        const newPaperH = Math.max(6, act.origPaperH + dy);
        const snappedW = snapEnabled ? snapValue(paperToRealMm(newPaperW, scaleStr), 25, true) : Math.round(paperToRealMm(newPaperW, scaleStr));
        const snappedH = snapEnabled ? snapValue(paperToRealMm(newPaperH, scaleStr), 25, true) : Math.round(paperToRealMm(newPaperH, scaleStr));
        const patch = {};
        if (viewMode === "plan") {
          patch.width = Math.max(150, snappedW);
          patch.depth = Math.max(150, snappedH);
        } else if (viewMode === "section") {
          patch.depth = Math.max(150, snappedW);
          patch.height = Math.max(38, snappedH);
        } else {
          patch.width = Math.max(150, snappedW);
          patch.height = Math.max(38, snappedH);
        }
        act.lastPatch = patch;
        onUpdateProductLocal(act.id, patch);
      } else if (act.mode === "move_shape") {
        const dx = pt.x - act.startPt.x;
        const dy = pt.y - act.startPt.y;
        const sdx = snapValue(dx, gridStep, snapEnabled);
        const sdy = snapValue(dy, gridStep, snapEnabled);
        act.lastShape = {
          ...act.origShape,
          x1: round1(act.origShape.x1 + sdx),
          y1: round1(act.origShape.y1 + sdy),
          x2: act.origShape.x2 !== undefined ? round1(act.origShape.x2 + sdx) : undefined,
          y2: act.origShape.y2 !== undefined ? round1(act.origShape.y2 + sdy) : undefined,
        };
        setDraftShape(act.lastShape);
      } else if (act.mode === "draw_shape") {
        const sx = snapValue(pt.x, gridStep, snapEnabled);
        const sy = snapValue(pt.y, gridStep, snapEnabled);
        const nextShape = { ...act.draft, x2: round1(sx), y2: round1(sy) };
        act.draft = nextShape;
        setDraftShape(nextShape);
      }
    }

    function onMouseUp() {
      if (isPanning) setIsPanning(false);
      const act = interactionRef.current;
      if (!act) return;
      interactionRef.current = null;

      if (act.mode === "move_product") {
        if (act.lastX !== undefined && (act.lastX !== act.origX || act.lastY !== act.origY)) {
          onCommitProductUpdate(act.id, { x: act.lastX, y: act.lastY });
        }
      } else if (act.mode === "resize_product") {
        if (act.lastPatch) {
          onCommitProductUpdate(act.id, act.lastPatch);
        }
      } else if (act.mode === "move_shape") {
        if (act.lastShape) {
          onCanvasStateChange((prev) => ({
            ...prev,
            shapes: prev.shapes.map((s) => (s.id === act.lastShape.id ? act.lastShape : s)),
          }));
        }
        setDraftShape(null);
      } else if (act.mode === "draw_shape") {
        const s = act.draft;
        const dist = Math.hypot((s.x2 || 0) - s.x1, (s.y2 || 0) - s.y1);
        if (dist >= 2) {
          onCanvasStateChange((prev) => ({
            ...prev,
            shapes: [...prev.shapes, s],
          }));
          onSelectItem({ kind: "shape", id: s.id });
          if (onToolChange) onToolChange("select");
        }
        setDraftShape(null);
      }
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [
    isPanning,
    applySmartSnap,
    onUpdateProductLocal,
    onCommitProductUpdate,
    onCanvasStateChange,
    onSelectItem,
    onToolChange,
    gridStep,
    snapEnabled,
    scaleStr,
    viewMode,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e) {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (droppedProduct || textModal || commitModal) {
        if (e.key === "Escape") {
          setDroppedProduct(null);
          setTextModal(null);
          setCommitModal(null);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (onSave && !isReadOnly) onSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        if (canUndo && onUndo) onUndo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z")
      ) {
        e.preventDefault();
        if (canRedo && onRedo) onRedo();
      } else if (e.key === "Escape") {
        onSelectItem(null);
        if (onToolChange) onToolChange("select");
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedItem && !isReadOnly) {
        e.preventDefault();
        deleteSelected();
      } else if (e.key.toLowerCase() === "r" && selectedItem?.kind === "product" && !isReadOnly) {
        e.preventDefault();
        rotateSelected();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    droppedProduct,
    textModal,
    commitModal,
    selectedItem,
    isReadOnly,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onSave,
    onSelectItem,
    onToolChange,
    deleteSelected,
    rotateSelected,
  ]);

  // Mouse down on canvas background / pan / draw
  function handleScrollMouseDown(event) {
    if (event.button !== 0) return;
    if (activeTool === "pan") {
      const frame = scrollRef.current;
      if (!frame) return;
      setIsPanning(true);
      panStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        left: frame.scrollLeft,
        top: frame.scrollTop,
      };
      event.preventDefault();
    }
  }

  function handleSvgMouseDown(event) {
    if (event.button !== 0 || activeTool === "pan") return;
    const pt = clientToSvgPoint(paperRef.current, event.clientX, event.clientY);
    const sx = round1(snapValue(pt.x, gridStep, snapEnabled));
    const sy = round1(snapValue(pt.y, gridStep, snapEnabled));

    if (activeTool === "select") {
      onSelectItem(null);
      return;
    }

    if (isReadOnly) {
      if (onStatusMessage) onStatusMessage("Drawing is read-only.", "warn");
      return;
    }

    if (activeTool === "text") {
      setTextModal({ x: sx, y: sy, value: "" });
      return;
    }

    const drawTools = new Set(["line", "rectangle", "circle", "wall", "dim_linear"]);
    if (drawTools.has(activeTool)) {
      event.stopPropagation();
      const draft = {
        id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: activeTool,
        page: currentPageNum,
        x1: sx,
        y1: sy,
        x2: sx,
        y2: sy,
        stroke: activeTool === "wall" ? "#1e293b" : activeTool === "dim_linear" ? "#2563eb" : "#334155",
      };
      interactionRef.current = { mode: "draw_shape", draft };
      setDraftShape(draft);
    }
  }

  function handleProductMouseDown(e, product) {
    if (activeTool === "pan") return;
    if (e.button !== 0) {
      if (e.button === 2) onSelectItem({ kind: "product", id: product.id });
      return;
    }
    e.stopPropagation();
    onSelectItem({ kind: "product", id: product.id });
    if (activeTool !== "select" || isReadOnly) return;

    const pt = clientToSvgPoint(paperRef.current, e.clientX, e.clientY);
    const bounds = getProductPaperBounds(product, viewMode, scaleStr);
    interactionRef.current = {
      mode: "move_product",
      id: product.id,
      startPt: pt,
      origX: Number(product.x) || 0,
      origY: Number(product.y) || 0,
      widthMm: bounds.widthMm,
      heightMm: bounds.heightMm,
    };
  }

  function handleProductResizeStart(e, product) {
    if (isReadOnly) return;
    const pt = clientToSvgPoint(paperRef.current, e.clientX, e.clientY);
    const bounds = getProductPaperBounds(product, viewMode, scaleStr);
    interactionRef.current = {
      mode: "resize_product",
      id: product.id,
      startPt: pt,
      origPaperW: bounds.widthMm,
      origPaperH: bounds.heightMm,
    };
  }

  function handleShapeMouseDown(e, shape) {
    if (activeTool !== "select" || e.button !== 0) return;
    e.stopPropagation();
    onSelectItem({ kind: "shape", id: shape.id });
    if (isReadOnly) return;
    const pt = clientToSvgPoint(paperRef.current, e.clientX, e.clientY);
    interactionRef.current = {
      mode: "move_shape",
      startPt: pt,
      origShape: { ...shape },
    };
  }

  function submitTextAnnotation(e) {
    if (e) e.preventDefault();
    if (!textModal || !textModal.value.trim()) {
      setTextModal(null);
      return;
    }
    const shape = {
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: "text",
      page: currentPageNum,
      x1: textModal.x,
      y1: textModal.y,
      text: textModal.value.trim(),
      stroke: "#0f172a",
    };
    onCanvasStateChange((prev) => ({
      ...prev,
      shapes: [...prev.shapes, shape],
    }));
    onSelectItem({ kind: "shape", id: shape.id });
    setTextModal(null);
    if (onToolChange) onToolChange("select");
  }

  // Drag & Drop from LeftPanel
  function handleDragOver(e) {
    e.preventDefault();
    if (!dragOverCanvas) setDragOverCanvas(true);
  }
  function handleDragLeave() {
    setDragOverCanvas(false);
  }
  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setDragOverCanvas(false);
    const raw = e.dataTransfer.getData("application/json");
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const pt = clientToSvgPoint(paperRef.current, e.clientX, e.clientY);
      openAddModal(parsed, pt);
    } catch {
      // Ignore malformed drop payload
    }
  }

  function handleContextMenu(event) {
    event.preventDefault();
    setContextMenu({ x: event.clientX, y: event.clientY });
  }

  // Pages navigation
  function goToPrevPage() {
    if (currentPageIndex <= 0) return;
    setCurrentPageIndex((i) => i - 1);
    onSelectItem(null);
    setZoom(1);
  }
  function goToNextPage() {
    if (currentPageIndex >= pages.length - 1) return;
    setCurrentPageIndex((i) => i + 1);
    onSelectItem(null);
    setZoom(1);
  }
  async function addPage() {
    setContextMenu(null);
    if (isReadOnly) return;
    const newCount = pages.length + 1;
    setExtraPageCount((c) => c + 1);
    setCurrentPageIndex(newCount - 1);
    onSelectItem(null);
    setZoom(1);
    if (drawing?.id) {
      setSavingPage(true);
      try {
        await apiFetch(`/drawings/${drawing.id}`, {
          method: "PUT",
          body: JSON.stringify({ page_count: newCount }),
        });
        if (onStatusMessage) onStatusMessage(`Added Page ${newCount}`, "info");
      } catch {
        if (onStatusMessage) onStatusMessage("Failed to save page count", "warn");
      }
      setSavingPage(false);
    }
  }

  // Export SVG / Printable HTML
  function getCleanSvgMarkup() {
    const el = paperRef.current;
    if (!el) return "";
    const clone = el.cloneNode(true);
    clone.removeAttribute("class");
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", `${paper.widthMm}mm`);
    clone.setAttribute("height", `${paper.heightMm}mm`);
    return clone.outerHTML;
  }

  function exportSvg() {
    setContextMenu(null);
    const markup = getCleanSvgMarkup();
    if (!markup) return;
    const filename = `${drawing?.drawing_number || "drawing"}_P${currentPageNum}.svg`;
    downloadBlob(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }), filename);
    if (onStatusMessage) onStatusMessage(`Exported ${filename}`, "info");
  }

  function exportPrintable() {
    setContextMenu(null);
    const markup = getCleanSvgMarkup();
    if (!markup) return;
    const title = `${drawing?.drawing_number || "ScriptedLines"} — ${drawing?.title || "Sheet"}`;
    const html = buildPrintableHtml(markup, paper, title);
    const filename = `${drawing?.drawing_number || "drawing"}_P${currentPageNum}_print.html`;
    downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), filename);
    if (onStatusMessage) onStatusMessage(`Downloaded printable sheet (${filename})`, "info");
  }

  // Revision workflow
  async function executeCommit() {
    if (!drawing?.id) return;
    setCommitLoading(true);
    setCommitError("");
    try {
      const res = await apiFetch(`/drawings/${drawing.id}/commit`, {
        method: "POST",
        body: JSON.stringify({ description: "Issued for Review" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCommitError(data.detail || "Commit failed.");
        setCommitLoading(false);
        return;
      }
      setCommitModal(null);
      window.location.href = "/projects";
    } catch {
      setCommitError("Could not connect to server.");
      setCommitLoading(false);
    }
  }

  async function executeSubmit() {
    if (!drawing?.id) return;
    setActionLoading(true);
    try {
      await apiFetch(`/drawings/${drawing.id}/submit`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      window.location.href = "/projects";
    } catch {
      /* silent */
    }
    setActionLoading(false);
  }

  async function executeFinalCommit() {
    if (!drawing?.id) return;
    setCommitLoading(true);
    setCommitError("");
    try {
      const res = await apiFetch(`/drawings/${drawing.id}/final-commit`, {
        method: "POST",
        body: JSON.stringify({ description: "Final Release" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCommitError(data.detail || "Final commit failed.");
        setCommitLoading(false);
        return;
      }
      setCommitModal(null);
      window.location.href = "/projects";
    } catch {
      setCommitError("Could not connect to server.");
      setCommitLoading(false);
    }
  }

  function renderShape(rawShape, isPreview = false) {
    const s = draftShape && draftShape.id === rawShape.id && !isPreview ? draftShape : rawShape;
    const isSel = selectedItem?.kind === "shape" && selectedItem?.id === s.id;
    const stroke = isSel ? "#2563eb" : s.stroke || "#334155";
    const common = {
      onMouseDown: isPreview ? undefined : (e) => handleShapeMouseDown(e, s),
      style: { cursor: activeTool === "select" && !isReadOnly ? "move" : "inherit" },
    };

    if (s.type === "text") {
      return (
        <g key={s.id} {...common}>
          <text
            x={s.x1}
            y={s.y1}
            fontSize={4}
            fontWeight="600"
            fill={stroke}
            style={{ userSelect: "none" }}
          >
            {s.text}
          </text>
          {isSel && (
            <rect
              x={s.x1 - 1.5}
              y={s.y1 - 4.5}
              width={Math.max(12, s.text.length * 2.4 + 3)}
              height={6}
              fill="none"
              stroke="#2563eb"
              strokeWidth="0.4"
              strokeDasharray="1.4 1"
            />
          )}
        </g>
      );
    }

    if (s.type === "line") {
      return (
        <g key={s.id} {...common}>
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke="transparent" strokeWidth={3.5} />
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={stroke} strokeWidth={isSel ? 0.8 : 0.45} />
        </g>
      );
    }

    if (s.type === "wall") {
      return (
        <g key={s.id} {...common}>
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke="#94a3b8" strokeWidth={5} strokeLinecap="square" />
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={stroke} strokeWidth={isSel ? 0.8 : 0.45} strokeDasharray="3 1.5" />
        </g>
      );
    }

    if (s.type === "rectangle") {
      const rx = Math.min(s.x1, s.x2);
      const ry = Math.min(s.y1, s.y2);
      const rw = Math.abs(s.x2 - s.x1);
      const rh = Math.abs(s.y2 - s.y1);
      return (
        <rect
          key={s.id}
          x={rx}
          y={ry}
          width={rw}
          height={rh}
          fill="rgba(226,232,240,0.22)"
          stroke={stroke}
          strokeWidth={isSel ? 0.8 : 0.45}
          {...common}
        />
      );
    }

    if (s.type === "circle") {
      const r = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      return (
        <circle
          key={s.id}
          cx={s.x1}
          cy={s.y1}
          r={r}
          fill="rgba(226,232,240,0.2)"
          stroke={stroke}
          strokeWidth={isSel ? 0.8 : 0.45}
          {...common}
        />
      );
    }

    if (s.type === "dim_linear") {
      const distPaper = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      const realLen = Math.round(paperToRealMm(distPaper, scaleStr));
      const mx = (s.x1 + s.x2) / 2;
      const my = (s.y1 + s.y2) / 2;
      return (
        <g key={s.id} {...common}>
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke="transparent" strokeWidth={4} />
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={stroke} strokeWidth={0.4} />
          <line x1={s.x1 - 1.5} y1={s.y1 + 1.5} x2={s.x1 + 1.5} y2={s.y1 - 1.5} stroke={stroke} strokeWidth={0.55} />
          <line x1={s.x2 - 1.5} y1={s.y2 + 1.5} x2={s.x2 + 1.5} y2={s.y2 - 1.5} stroke={stroke} strokeWidth={0.55} />
          <rect x={mx - 10} y={my - 4.2} width={20} height={4.4} rx={0.6} fill="rgba(255,255,255,0.92)" />
          <text
            x={mx}
            y={my - 1.2}
            textAnchor="middle"
            fontSize={2.8}
            fontWeight="600"
            fill={stroke}
            style={{ userSelect: "none" }}
          >
            {realLen} mm
          </text>
        </g>
      );
    }

    return null;
  }

  const status = drawing?.status || "draft";
  const canCommit = !isReadOnly && ["draft", "review", "approved"].includes(status);
  const canSubmit = !isReadOnly && status === "submittal_pending";
  const canFinalRelease = !isReadOnly && ["submitted", "approved"].includes(status);
  const isIssued = status === "issued";

  const paperWidth = baseSize.width * zoom;
  const paperHeight = baseSize.height * zoom;
  const stageWidth = Math.max(paperWidth + GAP * 2, frameSize.width);
  const stageHeight = Math.max(paperHeight + GAP * 2, frameSize.height);

  function getCursor() {
    if (activeTool === "pan") return isPanning ? "grabbing" : "grab";
    if (["line", "rectangle", "circle", "wall", "dim_linear", "text"].includes(activeTool)) return "crosshair";
    return "default";
  }

  const marginX = paper.widthMm * 0.015;
  const marginY = paper.heightMm * 0.015;
  const tbW = Math.min(200, paper.widthMm * 0.24);
  const tbH = 38;
  const tbX = paper.widthMm - marginX - tbW;
  const tbY = paper.heightMm - marginY - tbH;

  return (
    <div className="ps-root">
      {/* ── CANVAS SCROLL AREA ───────────────────────────────── */}
      <div
        className="paper-scroll-area ps-scroll"
        ref={scrollRef}
        onMouseDown={handleScrollMouseDown}
        style={{
          cursor: getCursor(),
          overflow: zoom > 1 ? "auto" : "hidden",
        }}
      >
        <div
          className="paper-stage"
          style={{
            width: `${stageWidth}px`,
            height: `${stageHeight}px`,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <div
            className={`paper-size-layer${dragOverCanvas ? " ps-drop-highlight" : ""}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onContextMenu={handleContextMenu}
            style={{ width: `${paperWidth}px`, height: `${paperHeight}px` }}
          >
            <svg
              ref={paperRef}
              viewBox={`0 0 ${paper.widthMm} ${paper.heightMm}`}
              className="paper-svg"
              onMouseDown={handleSvgMouseDown}
            >
              <defs>
                <pattern
                  id="ps-grid-minor"
                  width={gridStep * 2}
                  height={gridStep * 2}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M ${gridStep * 2} 0 L 0 0 0 ${gridStep * 2}`}
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth="0.2"
                  />
                </pattern>
                <pattern
                  id="ps-grid-major"
                  width={gridStep * 10}
                  height={gridStep * 10}
                  patternUnits="userSpaceOnUse"
                >
                  <rect width={gridStep * 10} height={gridStep * 10} fill="url(#ps-grid-minor)" />
                  <path
                    d={`M ${gridStep * 10} 0 L 0 0 0 ${gridStep * 10}`}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth="0.32"
                  />
                </pattern>
              </defs>

              {/* Paper background */}
              <rect x="0" y="0" width={paper.widthMm} height={paper.heightMm} fill="#ffffff" />

              {/* Drafting grid */}
              {showGrid && (
                <rect
                  x={marginX}
                  y={marginY}
                  width={paper.widthMm - marginX * 2}
                  height={paper.heightMm - marginY * 2}
                  fill="url(#ps-grid-major)"
                  style={{ pointerEvents: "none" }}
                />
              )}

              {/* Outer border frame */}
              <rect
                x={marginX}
                y={marginY}
                width={paper.widthMm - marginX * 2}
                height={paper.heightMm - marginY * 2}
                fill="none"
                stroke="#1e293b"
                strokeWidth="0.65"
                style={{ pointerEvents: "none" }}
              />

              {/* Subtle empty-sheet guide */}
              {pageProducts.length === 0 && pageShapes.length === 0 && !draftShape && (
                <g style={{ pointerEvents: "none" }}>
                  <text
                    x={paper.widthMm / 2}
                    y={paper.heightMm / 2 - 4}
                    textAnchor="middle"
                    fontSize={9}
                    fill="#cbd5e1"
                    fontWeight="600"
                  >
                    Drag a product here or click + in the Products panel
                  </text>
                  <text
                    x={paper.widthMm / 2}
                    y={paper.heightMm / 2 + 7}
                    textAnchor="middle"
                    fontSize={5.5}
                    fill="#94a3b8"
                  >
                    Scale {scaleStr} · {viewMode.toUpperCase()} view · {paper.label}
                  </text>
                </g>
              )}

              {/* Architectural CAD shapes underneath products */}
              {pageShapes
                .filter((s) => s.type === "wall")
                .map((s) => renderShape(s))}

              {/* Placed Millwork Products */}
              {pageProducts.map((p) => (
                <ProductGraphic
                  key={p.id}
                  product={p}
                  viewMode={viewMode}
                  scaleStr={scaleStr}
                  isSelected={selectedItem?.kind === "product" && selectedItem?.id === p.id}
                  isReadOnly={isReadOnly}
                  onMouseDown={(e) => handleProductMouseDown(e, p)}
                  onResizeStart={handleProductResizeStart}
                />
              ))}

              {/* Foreground CAD annotations & dimensions */}
              {pageShapes
                .filter((s) => s.type !== "wall")
                .map((s) => renderShape(s))}

              {/* Active drawing preview */}
              {draftShape && !pageShapes.some((s) => s.id === draftShape.id) && renderShape(draftShape, true)}

              {/* Live Architectural Title Block (bottom-right corner) */}
              <g style={{ pointerEvents: "none" }}>
                <rect x={tbX} y={tbY} width={tbW} height={tbH} fill="#ffffff" stroke="#1e293b" strokeWidth="0.6" />
                <line x1={tbX} y1={tbY + 11} x2={tbX + tbW} y2={tbY + 11} stroke="#475569" strokeWidth="0.3" />
                <line x1={tbX} y1={tbY + 25} x2={tbX + tbW} y2={tbY + 25} stroke="#475569" strokeWidth="0.3" />
                <line x1={tbX + tbW * 0.56} y1={tbY + 25} x2={tbX + tbW * 0.56} y2={tbY + tbH} stroke="#475569" strokeWidth="0.3" />

                <text x={tbX + 4} y={tbY + 7.2} fontSize={4.2} fontWeight="700" fill="#0f172a">
                  {template?.company_name || "ScriptedLines Design Studio"}
                </text>
                <text x={tbX + tbW - 4} y={tbY + 7.2} textAnchor="end" fontSize={3.2} fill="#64748b">
                  {viewMode.toUpperCase()}
                </text>

                <text x={tbX + 4} y={tbY + 16} fontSize={2.6} fill="#64748b">
                  {project?.project_name || "Project"}
                </text>
                <text x={tbX + 4} y={tbY + 22} fontSize={4.2} fontWeight="700" fill="#0f172a">
                  {drawing?.title || "Untitled Drawing"}
                </text>

                <text x={tbX + 4} y={tbY + 30.2} fontSize={2.5} fill="#64748b">
                  SCALE {scaleStr} · PAGE {currentPageNum}/{pages.length}
                </text>
                <text x={tbX + 4} y={tbY + 35.2} fontSize={2.5} fill="#64748b">
                  DRAWN BY: {template?.drawn_by || project?.drawn_by || "—"}
                </text>

                <text x={tbX + tbW - 4} y={tbY + 31.8} textAnchor="end" fontSize={5.4} fontWeight="700" fill="#1d4ed8">
                  {drawing?.drawing_number || "D0000"}
                </text>
                <text x={tbX + tbW - 4} y={tbY + 36} textAnchor="end" fontSize={2.8} fill="#475569">
                  REV {drawing?.revision || "00"}
                </text>
              </g>
            </svg>
          </div>
        </div>
      </div>

      {/* ── BOTTOM STATUS & ACTION BAR ───────────────────────── */}
      <div className="ps-bottom-bar">
        {/* Zoom controls */}
        <div className="ps-bar-group">
          <button
            className="ps-nav-btn"
            onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))}
            disabled={zoom <= 0.5}
            title="Zoom out"
          >−</button>
          <span
            className="ps-zoom-label"
            onClick={() => setZoom(1)}
            title="Click to reset zoom to Fit"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            className="ps-nav-btn"
            onClick={() => setZoom((z) => Math.min(16, z * 1.25))}
            disabled={zoom >= 16}
            title="Zoom in"
          >+</button>
        </div>

        <div className="ps-bar-sep" />

        {/* View switcher */}
        <div className="ps-view-switch" role="group" aria-label="Projection view">
          {["elevation", "plan", "section"].map((v) => (
            <button
              key={v}
              type="button"
              className={`ps-view-btn${viewMode === v ? " active" : ""}`}
              onClick={() => onCanvasStateChange((prev) => ({ ...prev, viewMode: v }))}
              title={`Switch to ${v} view`}
            >
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>

        <div className="ps-bar-sep" />

        {/* Page controls */}
        <div className="ps-bar-group">
          <button className="ps-nav-btn" onClick={goToPrevPage} disabled={currentPageIndex <= 0} title="Previous page">‹</button>
          <div className="ps-page-pill">
            <span className="ps-page-muted">Page</span>
            <span className="ps-page-current">{currentPageNum}</span>
            <span className="ps-page-muted">of</span>
            <span className="ps-page-total">{pages.length}</span>
          </div>
          <button className="ps-nav-btn" onClick={goToNextPage} disabled={currentPageIndex >= pages.length - 1} title="Next page">›</button>
          <button className="ps-nav-btn ps-nav-btn--wide" onClick={addPage} disabled={isReadOnly || savingPage} title="Add new page">
            {savingPage ? "Saving…" : "+ Page"}
          </button>
        </div>

        <div className="ps-coord-readout">
          <span>{Math.round(paperToRealMm(cursorPaper.x, scaleStr))} , {Math.round(paperToRealMm(cursorPaper.y, scaleStr))} mm</span>
          <span className="ps-coord-muted">· {pageProducts.length} items</span>
        </div>

        <div className="ps-bar-spacer" />

        {/* Actions */}
        <div className="ps-bar-group">
          <BBtn title="Undo (Ctrl+Z)" disabled={!canUndo || isReadOnly} onClick={onUndo}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
            </svg>
          </BBtn>
          <BBtn title="Redo (Ctrl+Y)" disabled={!canRedo || isReadOnly} onClick={onRedo}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M21 7v6h-6" /><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" />
            </svg>
          </BBtn>

          <div className="ps-bar-sep" />

          <BBtn
            title="Save drawing layout & notes (Ctrl+S)"
            disabled={isReadOnly || saving}
            label={saving ? "Saving…" : unsaved ? "Save *" : "Save"}
            className={unsaved ? "ps-btn--accent" : ""}
            onClick={onSave}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
              <polyline points="17 21 17 13 7 13 7 21" />
              <polyline points="7 3 7 8 15 8" />
            </svg>
          </BBtn>

          <BBtn title="Export SVG sheet" label="SVG" onClick={exportSvg}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </BBtn>

          <BBtn title="Download printable sheet (HTML/PDF)" label="Print" onClick={exportPrintable}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <polyline points="6 9 6 2 18 2 18 9" />
              <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
              <rect x="6" y="14" width="12" height="8" />
            </svg>
          </BBtn>

          <div className="ps-bar-sep" />

          <BBtn
            title={
              isIssued ? "Drawing is Final Release — cannot commit" :
                !canCommit ? `Cannot commit from status: ${status}` :
                  "Commit revision — locks this revision"
            }
            disabled={!canCommit || isIssued}
            label="Commit Rev"
            className="ps-btn--warn"
            onClick={() => { setCommitModal("commit"); setCommitError(""); }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </BBtn>

          {canSubmit && (
            <BBtn
              title="Submit to client for review"
              disabled={actionLoading}
              label={actionLoading ? "Submitting…" : "Submit"}
              className="ps-btn--accent"
              onClick={executeSubmit}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </BBtn>
          )}

          {canFinalRelease && !isIssued && (
            <BBtn
              title="Final Release — locks drawing permanently"
              label="Final Release"
              className="ps-btn--success"
              onClick={() => { setCommitModal("final"); setCommitError(""); }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </BBtn>
          )}
        </div>
      </div>

      {/* ── CONTEXT MENU ─────────────────────────────────────── */}
      {contextMenu && (
        <div
          className="canvas-context-menu"
          style={{ left: Math.min(contextMenu.x, window.innerWidth - 190), top: Math.min(contextMenu.y, window.innerHeight - 260) }}
          onClick={(e) => e.stopPropagation()}
        >
          {selectedItem?.kind === "product" && !isReadOnly && (
            <div className="context-section">
              <button className="context-item" onClick={() => { onDuplicateProduct(selectedItem.id); setContextMenu(null); }}>
                Duplicate Product
              </button>
              <button className="context-item" onClick={() => { rotateSelected(); setContextMenu(null); }}>
                Rotate 90° (R)
              </button>
              <button className="context-item" onClick={() => { mirrorSelected(); setContextMenu(null); }}>
                Flip Hinge Side
              </button>
              <button className="context-item ps-context-danger" onClick={() => { deleteSelected(); setContextMenu(null); }}>
                Delete Product
              </button>
              <div className="context-divider" />
            </div>
          )}
          {selectedItem?.kind === "shape" && !isReadOnly && (
            <div className="context-section">
              <button className="context-item ps-context-danger" onClick={() => { deleteSelected(); setContextMenu(null); }}>
                Delete Annotation
              </button>
              <div className="context-divider" />
            </div>
          )}
          <div className="context-section">
            <button className="context-item" onClick={() => { onCanvasStateChange((p) => ({ ...p, showGrid: !p.showGrid })); setContextMenu(null); }}>
              {showGrid ? "Hide Drafting Grid" : "Show Drafting Grid"}
            </button>
            <button className="context-item" onClick={() => { onCanvasStateChange((p) => ({ ...p, snapEnabled: !p.snapEnabled })); setContextMenu(null); }}>
              {snapEnabled ? "Disable Snap" : "Enable Snap"}
            </button>
            <button className="context-item" onClick={() => { setZoom(1); setContextMenu(null); }}>
              Zoom to Fit
            </button>
            {!isReadOnly && (
              <button className="context-item" onClick={addPage}>
                + Add Page
              </button>
            )}
            <div className="context-divider" />
            <button className="context-item" onClick={exportSvg}>Export SVG</button>
            <button className="context-item" onClick={exportPrintable}>Download Printable Sheet</button>
          </div>
        </div>
      )}

      {/* ── ADD PRODUCT MODAL ────────────────────────────────── */}
      {droppedProduct && (
        <div className="drop-form-overlay" onClick={() => !dropSubmitting && setDroppedProduct(null)}>
          <form className="drop-form ps-drop-form" onSubmit={submitAddProduct} onClick={(e) => e.stopPropagation()}>
            <h3>Place Product on Page {currentPageNum}</h3>
            <p>
              <strong>{droppedProduct.name}</strong> ({droppedProduct.code}) · Scale {scaleStr}
            </p>

            <label>Label / Tag</label>
            <input
              type="text"
              value={dropForm.label}
              onChange={(e) => setDropForm((f) => ({ ...f, label: e.target.value }))}
              placeholder={droppedProduct.name}
            />

            <div className="ps-form-grid-3">
              <div>
                <label>Width (mm)</label>
                <input
                  type="number"
                  min="50"
                  step="1"
                  required
                  value={dropForm.width}
                  onChange={(e) => setDropForm((f) => ({ ...f, width: e.target.value }))}
                />
              </div>
              <div>
                <label>Height (mm)</label>
                <input
                  type="number"
                  min="16"
                  step="1"
                  required
                  value={dropForm.height}
                  onChange={(e) => setDropForm((f) => ({ ...f, height: e.target.value }))}
                />
              </div>
              <div>
                <label>Depth (mm)</label>
                <input
                  type="number"
                  min="50"
                  step="1"
                  required
                  value={dropForm.depth}
                  onChange={(e) => setDropForm((f) => ({ ...f, depth: e.target.value }))}
                />
              </div>
            </div>

            <div className="ps-form-grid-3">
              <div>
                <label>Doors</label>
                <input
                  type="number"
                  min="0"
                  max="12"
                  value={dropForm.doors}
                  onChange={(e) => setDropForm((f) => ({ ...f, doors: e.target.value }))}
                />
              </div>
              <div>
                <label>Drawers</label>
                <input
                  type="number"
                  min="0"
                  max="12"
                  value={dropForm.drawers}
                  onChange={(e) => setDropForm((f) => ({ ...f, drawers: e.target.value }))}
                />
              </div>
              <div>
                <label>Shelves</label>
                <input
                  type="number"
                  min="0"
                  max="12"
                  value={dropForm.shelves}
                  onChange={(e) => setDropForm((f) => ({ ...f, shelves: e.target.value }))}
                />
              </div>
            </div>

            <div className="ps-form-grid-2">
              <div>
                <label>Exterior Finish Code</label>
                <input
                  type="text"
                  value={dropForm.exterior_finish}
                  onChange={(e) => setDropForm((f) => ({ ...f, exterior_finish: e.target.value }))}
                  placeholder="PL-1"
                />
              </div>
              <div>
                <label>Core Substrate Code</label>
                <input
                  type="text"
                  value={dropForm.core_code || ""}
                  onChange={(e) => setDropForm((f) => ({ ...f, core_code: e.target.value }))}
                  placeholder="MDF-19-FR"
                />
              </div>
            </div>

            <div className="ws-check-row" style={{ marginTop: 6 }}>
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(dropForm.compliance_leed)}
                  onChange={(e) => setDropForm((f) => ({ ...f, compliance_leed: e.target.checked }))}
                /> LEED
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(dropForm.compliance_fsc)}
                  onChange={(e) => setDropForm((f) => ({ ...f, compliance_fsc: e.target.checked }))}
                /> FSC
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(dropForm.compliance_fr)}
                  onChange={(e) => setDropForm((f) => ({ ...f, compliance_fr: e.target.checked }))}
                /> FR
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(dropForm.compliance_carb_p2)}
                  onChange={(e) => setDropForm((f) => ({ ...f, compliance_carb_p2: e.target.checked }))}
                /> CARB P2
              </label>
            </div>

            <label>Notes on Drawing</label>
            <input
              type="text"
              value={dropForm.notes_on_drawing}
              onChange={(e) => setDropForm((f) => ({ ...f, notes_on_drawing: e.target.value }))}
              placeholder="Optional callout note"
            />

            {dropError && <div className="ps-form-error">{dropError}</div>}

            <div className="drop-form-actions">
              <button type="button" onClick={() => setDroppedProduct(null)} disabled={dropSubmitting}>
                Cancel
              </button>
              <button type="submit" disabled={dropSubmitting}>
                {dropSubmitting ? "Placing…" : "Add to Paper"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── TEXT ANNOTATION MODAL ────────────────────────────── */}
      {textModal && (
        <div className="drop-form-overlay" onClick={() => setTextModal(null)}>
          <form className="drop-form" onSubmit={submitTextAnnotation} onClick={(e) => e.stopPropagation()}>
            <h3>Add Text Note</h3>
            <p>Click "Place Text" to add a callout directly on Page {currentPageNum}.</p>
            <label>Text</label>
            <input
              type="text"
              autoFocus
              value={textModal.value}
              onChange={(e) => setTextModal((m) => ({ ...m, value: e.target.value }))}
              placeholder="e.g., PL-1 Countertop with 4&quot; Backsplash"
            />
            <div className="drop-form-actions">
              <button type="button" onClick={() => setTextModal(null)}>Cancel</button>
              <button type="submit">Place Text</button>
            </div>
          </form>
        </div>
      )}

      {/* ── COMMIT / FINAL RELEASE MODAL ─────────────────────── */}
      {commitModal && (
        <div className="drop-form-overlay">
          <div className={`ps-commit-modal ps-commit-modal--${commitModal}`}>
            <div className="ps-commit-title">
              {commitModal === "final" ? "Final Release" : "Commit Revision"}
            </div>
            <div className={`ps-commit-body ps-commit-body--${commitModal}`}>
              {commitModal === "final"
                ? "This will permanently lock this drawing as the final production release. This action cannot be undone."
                : `Once you commit Rev ${drawing?.revision || "00"}, you will not be able to edit this revision. The drawing status will change to Submittal Pending.`}
            </div>
            {commitError && <div className="ps-form-error">{commitError}</div>}
            <div className="drop-form-actions">
              <button type="button" onClick={() => { setCommitModal(null); setCommitError(""); }} disabled={commitLoading}>
                Cancel
              </button>
              <button
                type="button"
                className={commitModal === "final" ? "ps-confirm-final" : "ps-confirm-commit"}
                onClick={commitModal === "final" ? executeFinalCommit : executeCommit}
                disabled={commitLoading}
              >
                {commitLoading ? "Processing…" : commitModal === "final" ? "Final Release" : "Commit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BBtn({ children, title, disabled, label, className = "", onClick }) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`ps-bbtn ${className}`}
    >
      {children}
      {label && <span>{label}</span>}
    </button>
  );
}

export default PaperSpace;