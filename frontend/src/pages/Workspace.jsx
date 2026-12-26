// ─────────────────────────────────────────────────────────────
// Workspace.jsx
// Main drawing workspace — top bar, left product/tool library,
// interactive PaperSpace canvas, and live right inspector panels
// (Info, Products, BOM, Hardware, Notes, Title Block).
// ─────────────────────────────────────────────────────────────

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { paperSizes, paperSizeOptions } from "../data/paperSizes";
import PaperSpace from "../components/PaperSpace";
import CADToolbar from "../components/CADToolbar";
import LeftPanel from "../components/LeftPanel";
import { API_BASE, apiFetch, clearSession, getUser } from "../api/client.js";
import { useResizableSidebar } from "../shared/useResizableSidebar.js";
import {
  DEFAULT_CANVAS_STATE,
  parseDrawingCanvasData,
  serializeDrawingCanvasData,
} from "../utils/drawingScale.js";
import { calculateDrawingBom, bomToCsv } from "../utils/bomCalc.js";
import "../App.css";
import "./Workspace.css";

const LEFT_MIN = 12;
const LEFT_MAX = 24;
const RIGHT_MIN = 16;
const RIGHT_MAX = 30;

const SCALE_OPTIONS = ["1:5", "1:10", "1:15", "1:20", "1:25", "1:30", "1:50", "1:100"];

const RIGHT_TABS = [
  { id: "info", label: "Info" },
  { id: "products", label: "Products" },
  { id: "bom", label: "BOM" },
  { id: "hardware", label: "Hardware" },
  { id: "notes", label: "Notes" },
  { id: "titleblock", label: "Title Block" },
];

function downloadText(content, filename, mime = "text/csv;charset=utf-8") {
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

function Workspace() {
  const navigate = useNavigate();
  const { drawingId } = useParams();
  const currentUser = getUser();

  const [drawing, setDrawing] = useState(null);
  const [project, setProject] = useState(null);
  const [template, setTemplate] = useState({});
  const [paper, setPaper] = useState(paperSizes.Arch_D);
  const [products, setProducts] = useState([]);
  const [canvasState, setCanvasState] = useState(DEFAULT_CANVAS_STATE);

  // Undo / Redo history for canvasState (shapes, grid, notes, viewMode, pages)
  const [pastStates, setPastStates] = useState([]);
  const [futureStates, setFutureStates] = useState([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [backendStatus, setBackendStatus] = useState("connecting...");
  const [activeTool, setActiveTool] = useState("select");
  const [leftTab, setLeftTab] = useState("products");
  const [rightTab, setRightTab] = useState("info");
  const [selectedItem, setSelectedItem] = useState(null); // { kind: "product"|"shape", id }
  const [pendingProduct, setPendingProduct] = useState(null);

  const [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null); // { text, tone }

  const containerRef = useRef(null);
  const leftPanel = useResizableSidebar({ containerRef, initial: 17, min: LEFT_MIN, max: LEFT_MAX, invert: false });
  const rightPanel = useResizableSidebar({ containerRef, initial: 21, min: RIGHT_MIN, max: RIGHT_MAX, invert: true });
  const centerWidth = 100 - leftPanel.pct - rightPanel.pct;

  const rightTabBarRef = useRef(null);
  const [rightCanScrollLeft, setRightCanScrollLeft] = useState(false);
  const [rightCanScrollRight, setRightCanScrollRight] = useState(false);

  const zoomFitRef = useRef(null);
  const canvasActionsRef = useRef({});

  const isReadOnly =
    currentUser?.role === "viewer" ||
    drawing?.status === "issued" ||
    (currentUser?.role === "scriptedlines_admin" &&
      project?.company_id &&
      currentUser?.company_id !== project.company_id);

  const toastTimerRef = useRef(null);
  const showToast = useCallback((text, tone = "info") => {
    setToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const checkRightTabOverflow = useCallback(() => {
    const bar = rightTabBarRef.current;
    if (!bar) return;
    setRightCanScrollLeft(bar.scrollLeft > 0);
    setRightCanScrollRight(bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const t = setTimeout(checkRightTabOverflow, 100);
    window.addEventListener("resize", checkRightTabOverflow);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", checkRightTabOverflow);
    };
  }, [rightPanel.pct, checkRightTabOverflow]);

  // Load drawing, products, project, and title block template
  useEffect(() => {
    let cancelled = false;
    async function loadDrawing() {
      setLoading(true);
      setLoadError("");
      try {
        const res = await apiFetch(`/drawings/${drawingId}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.drawing) {
          setLoadError(data.detail || "Drawing not found.");
          setLoading(false);
          return;
        }
        const d = data.drawing;
        setDrawing(d);
        setPaper(paperSizes[d.paper_size || "Arch_D"] || paperSizes.Arch_D);
        const rawProducts = Array.isArray(d.products) ? d.products : [];
        const seenProdIds = new Set();
        setProducts(rawProducts.filter((p) => {
          if (!p || seenProdIds.has(p.id)) return false;
          seenProdIds.add(p.id);
          return true;
        }));
        setCanvasState(parseDrawingCanvasData(d.svg_data));
        setPastStates([]);
        setFutureStates([]);
        setUnsaved(false);

        try {
          const pRes = await apiFetch(`/projects/${d.project_id}`);
          const pData = await pRes.json();
          if (!cancelled && pRes.ok) {
            setProject(pData.project);
            try {
              const tRes = await apiFetch(`/templates/project/${d.project_id}`);
              const tData = await tRes.json();
              if (!cancelled && tRes.ok) setTemplate(tData.template || {});
            } catch {
              /* template optional */
            }
          }
        } catch {
          if (!cancelled) setProject(null);
        }
      } catch {
        if (!cancelled) setLoadError("Could not connect to server.");
      }
      if (!cancelled) setLoading(false);
    }
    loadDrawing();
    return () => { cancelled = true; };
  }, [drawingId]);

  useEffect(() => {
    fetch(`${API_BASE}/health`)
      .then((r) => r.json())
      .then((d) => setBackendStatus(d.status === "ok" ? "connected" : "disconnected"))
      .catch(() => setBackendStatus("disconnected"));
  }, []);

  // Live BOM calculated from placed products
  const liveBom = useMemo(() => calculateDrawingBom(products), [products]);

  // Canvas state updater with Undo/Redo support
  const updateCanvasState = useCallback(
    (updater, recordHistory = true) => {
      setCanvasState((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (recordHistory) {
          setPastStates((h) => [...h.slice(-24), prev]);
          setFutureStates([]);
        }
        return next;
      });
      setUnsaved(true);
    },
    []
  );

  const handleUndo = useCallback(() => {
    setPastStates((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      setFutureStates((f) => [canvasState, ...f.slice(0, 24)]);
      setCanvasState(previous);
      setUnsaved(true);
      return prevPast.slice(0, -1);
    });
  }, [canvasState]);

  const handleRedo = useCallback(() => {
    setFutureStates((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[0];
      setPastStates((p) => [...p.slice(-24), canvasState]);
      setCanvasState(next);
      setUnsaved(true);
      return prevFuture.slice(1);
    });
  }, [canvasState]);

  // Persist canvasState (shapes, grid, notes, viewMode, productPages)
  const saveCanvasToServer = useCallback(
    async (stateOverride) => {
      if (!drawing || isReadOnly) return;
      setSaving(true);
      try {
        const payload = serializeDrawingCanvasData(stateOverride || canvasState);
        const res = await apiFetch(`/drawings/${drawing.id}`, {
          method: "PUT",
          body: JSON.stringify({ svg_data: payload }),
        });
        if (res.ok) {
          setUnsaved(false);
          setDrawing((prev) => (prev ? { ...prev, svg_data: payload } : prev));
          showToast("Drawing saved", "success");
        } else {
          const data = await res.json().catch(() => ({}));
          showToast(data.detail || "Save failed", "error");
        }
      } catch {
        showToast("Could not connect to server", "error");
      }
      setSaving(false);
    },
    [drawing, isReadOnly, canvasState, showToast]
  );

  // Add Product to Drawing API + Canvas
  const handleAddProduct = useCallback(
    async (payload) => {
      if (!drawing) return { error: "Drawing not loaded." };
      const { page = 1, ...apiBody } = payload;
      const res = await apiFetch(`/drawings/${drawing.id}/products`, {
        method: "POST",
        body: JSON.stringify(apiBody),
      });
      const data = await res.json();
      if (!res.ok || !data.product) {
        return { error: data.detail || "Failed to place product." };
      }
      const added = data.product;
      setProducts((prev) => (prev.some((x) => x.id === added.id) ? prev : [...prev, added]));
      setSelectedItem({ kind: "product", id: added.id });
      setRightTab("products");

      // Track page assignment inside svg_data metadata and save silently
      const nextCanvas = {
        ...canvasState,
        productPages: { ...(canvasState.productPages || {}), [added.id]: page },
      };
      setCanvasState(nextCanvas);
      apiFetch(`/drawings/${drawing.id}`, {
        method: "PUT",
        body: JSON.stringify({ svg_data: serializeDrawingCanvasData(nextCanvas) }),
      }).catch(() => {});

      showToast(`Placed ${added.instance_code}`, "success");
      return { product: added };
    },
    [drawing, canvasState, showToast]
  );

  // Optimistic local update while dragging/resizing
  const handleUpdateProductLocal = useCallback((productId, patch) => {
    setProducts((prev) =>
      prev.map((p) => (p.id === productId ? { ...p, ...patch } : p))
    );
  }, []);

  // Commit product update to backend
  const handleCommitProductUpdate = useCallback(
    async (productId, patch) => {
      if (!drawing || isReadOnly) return;
      handleUpdateProductLocal(productId, patch);
      try {
        const res = await apiFetch(`/drawings/${drawing.id}/products/${productId}`, {
          method: "PUT",
          body: JSON.stringify(patch),
        });
        const data = await res.json();
        if (res.ok && data.product) {
          setProducts((prev) =>
            prev.map((p) => (p.id === productId ? data.product : p))
          );
        } else {
          showToast(data.detail || "Could not update product", "error");
        }
      } catch {
        showToast("Could not connect to server", "error");
      }
    },
    [drawing, isReadOnly, handleUpdateProductLocal, showToast]
  );

  // Delete product
  const handleDeleteProduct = useCallback(
    async (productId) => {
      if (!drawing || isReadOnly) return;
      const target = products.find((p) => p.id === productId);
      try {
        const res = await apiFetch(`/drawings/${drawing.id}/products/${productId}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          showToast(data.detail || "Could not delete product", "error");
          return;
        }
        setProducts((prev) => prev.filter((p) => p.id !== productId));
        if (selectedItem?.kind === "product" && selectedItem?.id === productId) {
          setSelectedItem(null);
        }
        showToast(`Removed ${target?.instance_code || "product"}`, "info");
      } catch {
        showToast("Could not connect to server", "error");
      }
    },
    [drawing, isReadOnly, products, selectedItem, showToast]
  );

  // Duplicate product
  const handleDuplicateProduct = useCallback(
    async (productId) => {
      const src = products.find((p) => p.id === productId);
      if (!src) return;
      const page = canvasState.productPages?.[productId] || 1;
      await handleAddProduct({
        product_id: src.product_id,
        x: (Number(src.x) || 40) + 20,
        y: (Number(src.y) || 40) + 12,
        rotation: src.rotation || 0,
        width: src.width,
        height: src.height,
        depth: src.depth,
        doors: src.doors,
        drawers: src.drawers,
        shelves: src.shelves,
        hinge_side: src.hinge_side,
        label: src.label,
        exterior_finish: src.exterior_finish,
        interior_finish: src.interior_finish,
        core_code: src.core_code,
        compliance_leed: src.compliance_leed,
        compliance_fsc: src.compliance_fsc,
        compliance_fr: src.compliance_fr,
        compliance_carb_p2: src.compliance_carb_p2,
        edge_banding: src.edge_banding,
        notes_on_drawing: src.notes_on_drawing,
        page,
      });
    },
    [products, canvasState.productPages, handleAddProduct]
  );

  // Drawing metadata update (Scale, Paper Size)
  const handleUpdateDrawingMeta = useCallback(
    async (patch) => {
      if (!drawing || isReadOnly) return;
      setDrawing((prev) => (prev ? { ...prev, ...patch } : prev));
      if (patch.paper_size && paperSizes[patch.paper_size]) {
        setPaper(paperSizes[patch.paper_size]);
      }
      try {
        const res = await apiFetch(`/drawings/${drawing.id}`, {
          method: "PUT",
          body: JSON.stringify(patch),
        });
        if (res.ok) showToast("Drawing settings updated", "success");
        else showToast("Could not update settings", "error");
      } catch {
        showToast("Could not connect to server", "error");
      }
    },
    [drawing, isReadOnly, showToast]
  );

  // Sync live BOM to server API
  const handleSyncBomToServer = useCallback(async () => {
    if (!drawing || isReadOnly) return;
    try {
      await apiFetch(`/bom/${drawing.id}/clear`, { method: "DELETE" });
      for (const p of liveBom.products) {
        await apiFetch(`/bom/${drawing.id}/products`, { method: "POST", body: JSON.stringify(p) });
      }
      for (const s of liveBom.sheetGoods) {
        await apiFetch(`/bom/${drawing.id}/sheetgoods`, { method: "POST", body: JSON.stringify(s) });
      }
      for (const e of liveBom.edgeband) {
        await apiFetch(`/bom/${drawing.id}/edgeband`, { method: "POST", body: JSON.stringify(e) });
      }
      for (const h of liveBom.hardware) {
        await apiFetch(`/bom/${drawing.id}/hardware`, { method: "POST", body: JSON.stringify(h) });
      }
      showToast("BOM synced to server", "success");
    } catch {
      showToast("Failed to sync BOM", "error");
    }
  }, [drawing, isReadOnly, liveBom, showToast]);

  const handleToolbarAction = useCallback((actionId) => {
    if (actionId === "insert_product") {
      setLeftTab("products");
      return;
    }
    if (actionId === "rotate") canvasActionsRef.current?.rotateSelected?.();
    if (actionId === "mirror") canvasActionsRef.current?.mirrorSelected?.();
  }, []);

  function signOut() {
    clearSession(true);
    navigate("/login");
  }

  if (loading) {
    return (
      <div className="app-container ws-loading">
        <span className="ws-loading-text">Loading drawing...</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="app-container ws-error">
        <span className="ws-error-text">{loadError}</span>
        <button onClick={() => navigate("/projects")} className="ws-error-btn">
          ← Back to Projects
        </button>
      </div>
    );
  }

  const selectedProduct =
    selectedItem?.kind === "product"
      ? products.find((p) => p.id === selectedItem.id) || null
      : null;

  return (
    <div className="app-container">
      {/* ══ TOP BAR ══════════════════════════════════════════ */}
      <div className="ws-topbar">
        <div className="ws-topbar-left">
          <div className="ws-logo-mark">
            <span className="ws-logo-mark-text">SL</span>
          </div>
          <div className="ws-logo-words">
            <span className="ws-logo-main">ScriptedLines</span>
            <span className="ws-logo-sub">DESIGN STUDIO</span>
          </div>

          <div className="ws-topbar-divider" />

          <button onClick={() => navigate("/projects")} className="ws-ghost-btn">
            ← Projects
          </button>

          <div className="ws-topbar-divider" />

          {drawing && (
            <div className="ws-drawing-identity">
              <span className="ws-drawing-number">{drawing.drawing_number}</span>
              <span className="ws-identity-sep">—</span>
              <span className="ws-drawing-title">{drawing.title}</span>
              <span className="ws-identity-sep">·</span>
              <span className="ws-drawing-rev">Rev {drawing.revision || "00"}</span>
              {isReadOnly && <span className="ws-readonly-pill">Read-Only</span>}
              {unsaved && !isReadOnly && <span className="ws-unsaved-pill">Unsaved</span>}
            </div>
          )}
        </div>

        <div className="ws-topbar-right">
          {toast && (
            <span className={`ws-toast ws-toast--${toast.tone}`}>{toast.text}</span>
          )}
          <div className="ws-status-group">
            <div className={`ws-status-dot ws-status-dot--${backendStatus === "connected" ? "connected" : "disconnected"}`} />
            <span className={`ws-status-text ws-status-text--${backendStatus === "connected" ? "connected" : "disconnected"}`}>
              {backendStatus}
            </span>
          </div>
          {drawing && (
            <button
              type="button"
              className="ws-ghost-btn"
              title="Open this drawing in CADCraft Studio (AutoCAD-like + AI)"
              onClick={() => navigate(`/cadcraft/${drawing.project_id}?drawingId=${drawing.id}`)}
            >
              CADCraft
            </button>
          )}
          <div className="ws-topbar-divider--sm" />
          <button onClick={signOut} className="ws-ghost-btn">Sign Out</button>
        </div>
      </div>

      {/* ══ MAIN LAYOUT ══════════════════════════════════════ */}
      <div className="main-layout" ref={containerRef}>
        <div className="left-panel" style={{ width: `${leftPanel.pct}%` }}>
          <LeftPanel
            leftWidth={leftPanel.pct}
            activeTab={leftTab}
            onTabChange={setLeftTab}
            onQuickAddProduct={setPendingProduct}
            onActivateTool={setActiveTool}
            isReadOnly={isReadOnly}
          />
        </div>

        <div className="panel-divider" onMouseDown={leftPanel.onDividerDown} title="Drag to resize" />

        <div className="center-panel" style={{ width: `calc(${centerWidth}% - 11px)` }}>
          <CADToolbar
            activeTool={activeTool}
            onToolChange={setActiveTool}
            onZoomFit={() => zoomFitRef.current?.()}
            showGrid={canvasState.showGrid}
            onToggleGrid={() => updateCanvasState((p) => ({ ...p, showGrid: !p.showGrid }), false)}
            snapEnabled={canvasState.snapEnabled}
            onToggleSnap={() => updateCanvasState((p) => ({ ...p, snapEnabled: !p.snapEnabled }), false)}
            onAction={handleToolbarAction}
          />
          <PaperSpace
            paper={paper}
            drawing={drawing}
            project={project}
            template={template}
            products={products}
            canvasState={canvasState}
            onCanvasStateChange={updateCanvasState}
            selectedItem={selectedItem}
            onSelectItem={(item) => {
              setSelectedItem(item);
              if (item?.kind === "product") setRightTab("products");
            }}
            activeTool={activeTool}
            onToolChange={setActiveTool}
            pendingProduct={pendingProduct}
            onClearPendingProduct={() => setPendingProduct(null)}
            onAddProduct={handleAddProduct}
            onUpdateProductLocal={handleUpdateProductLocal}
            onCommitProductUpdate={handleCommitProductUpdate}
            onDeleteProduct={handleDeleteProduct}
            onDuplicateProduct={handleDuplicateProduct}
            onSave={() => saveCanvasToServer()}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canUndo={pastStates.length > 0}
            canRedo={futureStates.length > 0}
            saving={saving}
            unsaved={unsaved}
            isReadOnly={isReadOnly}
            registerZoomFit={(fn) => { zoomFitRef.current = fn; }}
            registerActions={(fns) => { canvasActionsRef.current = fns; }}
            onStatusMessage={showToast}
          />
        </div>

        <div className="panel-divider" onMouseDown={rightPanel.onDividerDown} title="Drag to resize" />

        <div className="right-panel" style={{ width: `${rightPanel.pct}%` }}>
          <div className="tab-bar-wrapper">
            <button
              className="tab-scroll-btn"
              onClick={() => rightTabBarRef.current?.scrollBy({ left: -80, behavior: "smooth" })}
              style={{ opacity: rightCanScrollLeft ? 1 : 0.25, pointerEvents: rightCanScrollLeft ? "auto" : "none" }}
            >‹</button>
            <div className="tab-bar" ref={rightTabBarRef} onScroll={checkRightTabOverflow}>
              {RIGHT_TABS.map((t) => (
                <button
                  key={t.id}
                  className={`tab${rightTab === t.id ? " active" : ""}`}
                  onClick={() => setRightTab(t.id)}
                >
                  {t.label}
                  {t.id === "products" && products.length > 0 && (
                    <span className="ws-tab-count">{products.length}</span>
                  )}
                </button>
              ))}
            </div>
            <button
              className="tab-scroll-btn"
              onClick={() => rightTabBarRef.current?.scrollBy({ left: 80, behavior: "smooth" })}
              style={{ opacity: rightCanScrollRight ? 1 : 0.25, pointerEvents: rightCanScrollRight ? "auto" : "none" }}
            >›</button>
          </div>

          <div className="ws-tabbar-strip" />

          <div className="tab-content">
            {rightTab === "info" && (
              <RightPanelInfo
                drawing={drawing}
                paper={paper}
                project={project}
                productCount={products.length}
                isReadOnly={isReadOnly}
                onUpdateDrawingMeta={handleUpdateDrawingMeta}
              />
            )}
            {rightTab === "products" && (
              <RightPanelProducts
                products={products}
                selectedProduct={selectedProduct}
                isReadOnly={isReadOnly}
                onSelect={(id) => setSelectedItem({ kind: "product", id })}
                onUpdate={handleCommitProductUpdate}
                onDuplicate={handleDuplicateProduct}
                onDelete={handleDeleteProduct}
                onToast={showToast}
              />
            )}
            {rightTab === "bom" && (
              <RightPanelBOM
                bom={liveBom}
                drawingNumber={drawing?.drawing_number || "D0000"}
                isReadOnly={isReadOnly}
                onSync={handleSyncBomToServer}
              />
            )}
            {rightTab === "hardware" && <RightPanelHardware hardware={liveBom.hardware} />}
            {rightTab === "notes" && (
              <RightPanelNotes
                notes={canvasState.notes || ""}
                isReadOnly={isReadOnly}
                saving={saving}
                onChange={(val) => updateCanvasState((prev) => ({ ...prev, notes: val }), false)}
                onSave={() => saveCanvasToServer()}
              />
            )}
            {rightTab === "titleblock" && (
              <RightPanelTitleBlock
                drawing={drawing}
                project={project}
                template={template}
                isReadOnly={isReadOnly}
                onTemplateChange={setTemplate}
                onToast={showToast}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── RIGHT PANEL — INFO ──────────────────────────────────────
function RightPanelInfo({ drawing, paper, project, productCount, isReadOnly, onUpdateDrawingMeta }) {
  if (!drawing) return <PanelEmpty label="No drawing loaded" />;
  const rows = [
    ["Drawing #", drawing.drawing_number],
    ["Title", drawing.title],
    ["Revision", `Rev ${drawing.revision || "00"}`],
    ["Status", drawing.status?.replace(/_/g, " ")],
    ["Placed Products", `${productCount}`],
    ["Level", drawing.level || "—"],
    ["Location", drawing.location || "—"],
    ["Arch Ref", drawing.arch_ref || "—"],
    ["MW#", drawing.mw_number || "—"],
    ["Project", project?.project_name || "—"],
  ];
  return (
    <div className="ws-info-list">
      <div className="ws-info-row">
        <div className="ws-info-row-label">Paper Size</div>
        <select
          className="ws-tb-input ws-info-select"
          value={drawing.paper_size || "Arch_D"}
          disabled={isReadOnly}
          onChange={(e) => onUpdateDrawingMeta({ paper_size: e.target.value })}
        >
          {paperSizeOptions.map((opt) => (
            <option key={opt.id} value={opt.id}>{opt.label}</option>
          ))}
        </select>
      </div>
      <div className="ws-info-row">
        <div className="ws-info-row-label">Scale</div>
        <select
          className="ws-tb-input ws-info-select"
          value={drawing.scale || "1:20"}
          disabled={isReadOnly}
          onChange={(e) => onUpdateDrawingMeta({ scale: e.target.value })}
        >
          {SCALE_OPTIONS.map((sc) => (
            <option key={sc} value={sc}>{sc}</option>
          ))}
        </select>
      </div>
      {rows.map(([label, value]) => (
        <div key={label} className="ws-info-row">
          <div className="ws-info-row-label">{label}</div>
          <div className="ws-info-row-value">{value}</div>
        </div>
      ))}
      <div className="ws-info-row">
        <div className="ws-info-row-label">Sheet Dimensions</div>
        <div className="ws-info-row-value">{paper?.widthMm} × {paper?.heightMm} mm</div>
      </div>
    </div>
  );
}

// ─── RIGHT PANEL — PRODUCTS & INSPECTOR ──────────────────────
function RightPanelProducts({ products, selectedProduct, isReadOnly, onSelect, onUpdate, onDuplicate, onDelete, onToast }) {
  if (products.length === 0) {
    return (
      <PanelEmpty
        label="No Products Placed"
        sub="Drag a preset from the Products panel on the left, or click + to place one on paper."
      />
    );
  }

  return (
    <div className="ws-rp-stack">
      <div className="ws-tb-section">Placed Items ({products.length})</div>
      <div className="ws-placed-list">
        {products.map((p) => {
          const active = selectedProduct?.id === p.id;
          return (
            <button
              key={p.id}
              type="button"
              className={`ws-placed-row${active ? " active" : ""}`}
              onClick={() => onSelect(p.id)}
            >
              <div className="ws-placed-row-top">
                <span className="ws-placed-code">{p.instance_code}</span>
                <span className="ws-placed-dims">{Math.round(p.width)}×{Math.round(p.height)}×{Math.round(p.depth)}</span>
              </div>
              <div className="ws-placed-name">{p.label || p.product_name || p.name}</div>
              {(p.compliance_leed || p.compliance_fsc || p.compliance_fr) && (
                <div className="ws-comp-badge-row">
                  {p.compliance_leed && <span className="ws-comp-badge ws-comp-badge--leed">LEED</span>}
                  {p.compliance_fsc && <span className="ws-comp-badge ws-comp-badge--fsc">FSC</span>}
                  {p.compliance_fr && <span className="ws-comp-badge ws-comp-badge--fr">FR</span>}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {selectedProduct && (
        <ProductInspector
          product={selectedProduct}
          isReadOnly={isReadOnly}
          onUpdate={onUpdate}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          onToast={onToast}
        />
      )}
    </div>
  );
}

function ProductInspector({ product, isReadOnly, onUpdate, onDuplicate, onDelete, onToast }) {
  const [cores, setCores] = useState([]);
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetCode, setPresetCode] = useState("");
  const [presetCategory, setPresetCategory] = useState("Custom Presets");
  const [presetSaving, setPresetSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch("/cores");
        const data = await res.json();
        if (active && res.ok && Array.isArray(data.cores)) setCores(data.cores);
      } catch {
        /* optional */
      }
    })();
    return () => { active = false; };
  }, []);

  async function handleSavePreset(e) {
    e.preventDefault();
    const name = presetName.trim() || `${product.label || product.product_name || "Custom Cabinet"}`;
    setPresetSaving(true);
    try {
      const res = await apiFetch("/products", {
        method: "POST",
        body: JSON.stringify({
          name,
          code: presetCode.trim() || undefined,
          category: presetCategory.trim() || "Custom Presets",
          subcategory: product.compliance_fr ? "Fire-Rated (FR)" : product.compliance_leed ? "LEED" : product.compliance_fsc ? "FSC" : "Saved by Team",
          svg_type: product.svg_type || "base_door",
          default_width: Number(product.width) || 900,
          default_height: Number(product.height) || 870,
          default_depth: Number(product.depth) || 600,
          default_doors: Number(product.doors) || 0,
          default_drawers: Number(product.drawers) || 0,
          default_shelves: Number(product.shelves) || 0,
          default_hinge_side: product.hinge_side || "",
          default_core_code: product.core_code || "",
          default_laminate_code: product.exterior_finish || "",
          compliance_leed: Boolean(product.compliance_leed),
          compliance_fsc: Boolean(product.compliance_fsc),
          compliance_fr: Boolean(product.compliance_fr),
          compliance_carb_p2: Boolean(product.compliance_carb_p2),
          description: product.notes_on_drawing || "Saved from Paper Space inspector",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (onToast) onToast(data.detail || "Could not save preset", "error");
      } else {
        setPresetOpen(false);
        setPresetName("");
        setPresetCode("");
        window.dispatchEvent(new CustomEvent("sl:products-updated"));
        if (onToast) onToast(`Saved preset ${data.product.code}`, "success");
      }
    } catch {
      if (onToast) onToast("Network error saving preset", "error");
    }
    setPresetSaving(false);
  }

  const numField = (key, label, min = 0) => (
    <div>
      <span className="ws-tb-label">{label}</span>
      <input
        type="number"
        min={min}
        className="ws-tb-input"
        disabled={isReadOnly}
        value={product[key] ?? 0}
        onChange={(e) => onUpdate(product.id, { [key]: Number(e.target.value) })}
      />
    </div>
  );

  return (
    <div className="ws-inspector">
      <div className="ws-tb-section">Inspector — {product.instance_code}</div>

      <span className="ws-tb-label">Label / Tag</span>
      <input
        type="text"
        className="ws-tb-input"
        disabled={isReadOnly}
        value={product.label || ""}
        onChange={(e) => onUpdate(product.id, { label: e.target.value })}
      />

      <div className="ws-grid-3">
        {numField("width", "W (mm)", 50)}
        {numField("height", "H (mm)", 16)}
        {numField("depth", "D (mm)", 50)}
      </div>

      <div className="ws-grid-3">
        {numField("doors", "Doors", 0)}
        {numField("drawers", "Drawers", 0)}
        {numField("shelves", "Shelves", 0)}
      </div>

      <div className="ws-grid-3">
        {numField("x", "X (mm)")}
        {numField("y", "Y (mm)")}
        {numField("rotation", "Rot°")}
      </div>

      <div className="ws-grid-2">
        <div>
          <span className="ws-tb-label">Exterior Code</span>
          <input
            type="text"
            className="ws-tb-input"
            disabled={isReadOnly}
            value={product.exterior_finish || ""}
            onChange={(e) => onUpdate(product.id, { exterior_finish: e.target.value })}
          />
        </div>
        <div>
          <span className="ws-tb-label">Core Substrate</span>
          <select
            className="ws-tb-input"
            disabled={isReadOnly}
            value={product.core_code || ""}
            onChange={(e) => {
              const code = e.target.value;
              const core = cores.find((c) => c.code === code);
              const patch = { core_code: code };
              if (core) {
                patch.compliance_leed = Boolean(core.leed);
                patch.compliance_fsc = Boolean(core.fsc);
                patch.compliance_fr = Boolean(core.fr_rated);
                patch.compliance_carb_p2 = Boolean(core.carb_p2);
              }
              onUpdate(product.id, patch);
            }}
          >
            <option value="">(Default)</option>
            {cores.map((c) => (
              <option key={c.code} value={c.code}>{c.code}</option>
            ))}
          </select>
        </div>
      </div>

      <span className="ws-tb-label">Compliance Standards</span>
      <div className="ws-check-row ws-check-row--wrap">
        <label>
          <input
            type="checkbox"
            disabled={isReadOnly}
            checked={Boolean(product.compliance_leed)}
            onChange={(e) => onUpdate(product.id, { compliance_leed: e.target.checked })}
          /> LEED
        </label>
        <label>
          <input
            type="checkbox"
            disabled={isReadOnly}
            checked={Boolean(product.compliance_fsc)}
            onChange={(e) => onUpdate(product.id, { compliance_fsc: e.target.checked })}
          /> FSC
        </label>
        <label>
          <input
            type="checkbox"
            disabled={isReadOnly}
            checked={Boolean(product.compliance_fr)}
            onChange={(e) => onUpdate(product.id, { compliance_fr: e.target.checked })}
          /> FR
        </label>
        <label>
          <input
            type="checkbox"
            disabled={isReadOnly}
            checked={Boolean(product.compliance_carb_p2)}
            onChange={(e) => onUpdate(product.id, { compliance_carb_p2: e.target.checked })}
          /> CARB
        </label>
      </div>

      <span className="ws-tb-label">Hinge Side</span>
      <select
        className="ws-tb-input"
        disabled={isReadOnly}
        value={product.hinge_side || "L"}
        onChange={(e) => onUpdate(product.id, { hinge_side: e.target.value })}
      >
        <option value="L">Left (L)</option>
        <option value="R">Right (R)</option>
      </select>

      <div className="ws-check-row">
        <label>
          <input
            type="checkbox"
            disabled={isReadOnly}
            checked={product.show_product_code !== false}
            onChange={(e) => onUpdate(product.id, { show_product_code: e.target.checked })}
          /> Code
        </label>
        <label>
          <input
            type="checkbox"
            disabled={isReadOnly}
            checked={product.show_label !== false}
            onChange={(e) => onUpdate(product.id, { show_label: e.target.checked })}
          /> Label
        </label>
        <label>
          <input
            type="checkbox"
            disabled={isReadOnly}
            checked={product.show_dimensions !== false}
            onChange={(e) => onUpdate(product.id, { show_dimensions: e.target.checked })}
          /> Dims
        </label>
      </div>

      <span className="ws-tb-label">Notes on Drawing</span>
      <textarea
        className="ws-tb-input ws-tb-textarea"
        disabled={isReadOnly}
        value={product.notes_on_drawing || ""}
        onChange={(e) => onUpdate(product.id, { notes_on_drawing: e.target.value })}
      />

      {!isReadOnly && (
        <>
          <div className="ws-inspector-actions">
            <button type="button" className="ws-btn-secondary" onClick={() => onDuplicate(product.id)}>
              Duplicate
            </button>
            <button type="button" className="ws-btn-danger" onClick={() => onDelete(product.id)}>
              Delete
            </button>
          </div>
          <button
            type="button"
            className="ws-tb-save-btn ws-save-preset-trigger"
            onClick={() => {
              setPresetName(product.label || product.product_name || "Custom Cabinet");
              setPresetCode("");
              setPresetOpen((v) => !v);
            }}
          >
            {presetOpen ? "Close Preset Form" : "Save as Custom Preset"}
          </button>
          {presetOpen && (
            <form className="ws-preset-form" onSubmit={handleSavePreset}>
              <span className="ws-tb-label">Preset Name</span>
              <input
                type="text"
                required
                className="ws-tb-input"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="e.g., FR Corridor Base 800"
              />
              <div className="ws-grid-2">
                <div>
                  <span className="ws-tb-label">Code (auto if blank)</span>
                  <input
                    type="text"
                    className="ws-tb-input"
                    value={presetCode}
                    onChange={(e) => setPresetCode(e.target.value)}
                    placeholder="CUST-001"
                  />
                </div>
                <div>
                  <span className="ws-tb-label">Category</span>
                  <input
                    type="text"
                    className="ws-tb-input"
                    value={presetCategory}
                    onChange={(e) => setPresetCategory(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" className="ws-tb-save-btn" disabled={presetSaving}>
                {presetSaving ? "Saving…" : "Save Preset to Library"}
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}

// ─── RIGHT PANEL — BOM ───────────────────────────────────────
function RightPanelBOM({ bom, drawingNumber, isReadOnly, onSync }) {
  if (bom.products.length === 0) {
    return <PanelEmpty label="Bill of Materials" sub="Place products onto paper space to generate the live BOM." />;
  }

  return (
    <div className="ws-rp-stack">
      <div className="ws-bom-actions">
        {!isReadOnly && (
          <button type="button" className="ws-tb-save-btn ws-bom-btn" onClick={onSync}>
            Sync BOM to Server
          </button>
        )}
        <button
          type="button"
          className="ws-btn-secondary ws-bom-btn"
          onClick={() => {
            const { filename, content } = bomToCsv(bom, drawingNumber);
            downloadText(content, filename);
          }}
        >
          Export CSV
        </button>
      </div>

      <div className="ws-tb-section">Products ({bom.products.length})</div>
      {bom.products.map((p) => (
        <div key={p.id} className="ws-bom-row">
          <div className="ws-bom-row-top">
            <span className="ws-placed-code">{p.instance_code}</span>
            <span>{p.width}×{p.height}×{p.depth}</span>
          </div>
          <div className="ws-bom-sub">{p.product_name} · Ext: {p.exterior_finish}</div>
        </div>
      ))}

      <div className="ws-tb-section">Sheet Goods (Est. 4×8)</div>
      {bom.sheetGoods.map((s) => (
        <div key={`${s.material_code}-${s.thickness_mm}`} className="ws-bom-row">
          <div className="ws-bom-row-top">
            <span className="ws-placed-code">{s.material_code}</span>
            <span>{s.quantity_sheets} sheets</span>
          </div>
          <div className="ws-bom-sub">{s.description} · {s.thickness_mm}mm ({s.area_m2} m²)</div>
        </div>
      ))}

      <div className="ws-tb-section">Edge Banding</div>
      {bom.edgeband.map((e) => (
        <div key={e.code} className="ws-bom-row">
          <div className="ws-bom-row-top">
            <span className="ws-placed-code">{e.code}</span>
            <span>{(e.total_length_mm / 1000).toFixed(1)} m</span>
          </div>
          <div className="ws-bom-sub">{e.description} · {e.thickness_mm}mm</div>
        </div>
      ))}
    </div>
  );
}

// ─── RIGHT PANEL — HARDWARE ──────────────────────────────────
function RightPanelHardware({ hardware }) {
  if (!hardware || hardware.length === 0) {
    return <PanelEmpty label="Hardware Schedule" sub="Add cabinets with doors, drawers, or shelves to calculate hardware." />;
  }
  return (
    <div className="ws-rp-stack">
      <div className="ws-tb-section">Hardware Summary ({hardware.length})</div>
      {hardware.map((h) => (
        <div key={h.code} className="ws-bom-row">
          <div className="ws-bom-row-top">
            <span className="ws-placed-code">{h.code}</span>
            <span>{h.quantity} {h.unit}</span>
          </div>
          <div className="ws-bom-sub">{h.description}</div>
        </div>
      ))}
    </div>
  );
}

// ─── RIGHT PANEL — NOTES ─────────────────────────────────────
function RightPanelNotes({ notes, isReadOnly, saving, onChange, onSave }) {
  return (
    <div className="ws-rp-stack">
      <div className="ws-tb-section">Drawing Notes</div>
      <textarea
        className="ws-tb-input ws-notes-area"
        disabled={isReadOnly}
        value={notes}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Add fabrication notes, site verification items, or client clarifications..."
      />
      {!isReadOnly && (
        <button type="button" className="ws-tb-save-btn" disabled={saving} onClick={onSave}>
          {saving ? "Saving..." : "Save Notes"}
        </button>
      )}
    </div>
  );
}

// ─── RIGHT PANEL — TITLE BLOCK ───────────────────────────────
function RightPanelTitleBlock({ drawing, project, template, isReadOnly, onTemplateChange, onToast }) {
  const [saving, setSaving] = useState(false);

  async function saveTemplate() {
    if (!project?.id || isReadOnly) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/templates/project/${project.id}`, {
        method: "PUT",
        body: JSON.stringify(template || {}),
      });
      if (onToast) onToast(res.ok ? "Title block template saved" : "Error saving template", res.ok ? "success" : "error");
    } catch {
      if (onToast) onToast("Error saving template", "error");
    }
    setSaving(false);
  }

  function update(field, value) {
    onTemplateChange((t) => ({ ...(t || {}), [field]: value }));
  }

  return (
    <div>
      <div className="ws-tb-section">From Drawing</div>
      {[
        ["Project", project?.project_name || ""],
        ["Drawing #", drawing?.drawing_number || ""],
        ["Title", drawing?.title || ""],
        ["Revision", `Rev ${drawing?.revision || "00"}`],
        ["Scale", drawing?.scale || "1:20"],
        ["Level", drawing?.level || ""],
        ["Arch Ref", drawing?.arch_ref || ""],
      ].map(([lbl, val]) => (
        <div key={lbl}>
          <span className="ws-tb-label">{lbl}</span>
          <input className="ws-tb-input ws-tb-input--readonly" readOnly value={val} />
        </div>
      ))}

      <div className="ws-tb-section">Company</div>
      {[
        ["Company Name", "company_name"],
        ["Address", "company_address"],
        ["Phone", "company_phone"],
        ["Email", "company_email"],
      ].map(([lbl, key]) => (
        <div key={key}>
          <span className="ws-tb-label">{lbl}</span>
          <input className="ws-tb-input" disabled={isReadOnly} value={template?.[key] || ""} onChange={(e) => update(key, e.target.value)} />
        </div>
      ))}

      <div className="ws-tb-section">Project Team</div>
      {[
        ["Client Name", "client_name"],
        ["Contractor", "contractor_name"],
        ["Architect", "architect_name"],
        ["Drawn By", "drawn_by"],
        ["Checked By", "checked_by"],
      ].map(([lbl, key]) => (
        <div key={key}>
          <span className="ws-tb-label">{lbl}</span>
          <input className="ws-tb-input" disabled={isReadOnly} value={template?.[key] || ""} onChange={(e) => update(key, e.target.value)} />
        </div>
      ))}

      {!isReadOnly && (
        <button onClick={saveTemplate} disabled={saving} className="ws-tb-save-btn">
          {saving ? "Saving..." : "Save Template"}
        </button>
      )}
    </div>
  );
}

function PanelEmpty({ label, sub }) {
  return (
    <div className="ws-panel-empty">
      <div className="ws-panel-empty-icon">⬡</div>
      <div className="ws-panel-empty-label">{label}</div>
      {sub && <div className="ws-panel-empty-sub">{sub}</div>}
    </div>
  );
}

export default Workspace;