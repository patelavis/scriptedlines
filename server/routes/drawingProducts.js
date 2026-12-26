import { Router } from "express";
import { store, getNextId, nowIso } from "../store.js";
import { requireAuth, checkSameCompany, checkNotViewer } from "../auth.js";

const router = Router();

function loadOwnedDrawing(drawingId, user, res) {
  const drawing = store.drawings.find((d) => d.id === drawingId);
  if (!drawing) {
    res.status(404).json({ detail: "Drawing not found" });
    return null;
  }
  const project = store.projects.find((p) => p.id === drawing.project_id);
  if (!project) {
    res.status(404).json({ detail: "Drawing not found" });
    return null;
  }
  if (!checkSameCompany(project.company_id, user, res)) return null;
  return drawing;
}

function enrichProduct(dp) {
  const lib = store.libraryProducts.find((p) => p.id === dp.product_id);
  return {
    ...dp,
    name: dp.label || lib?.name || "Product",
    product_name: lib?.name || "Product",
    product_code: lib?.code || "",
    svg_type: lib?.svg_type || "base_door",
    category: lib?.category || "",
    subcategory: lib?.subcategory || "",
    core_code: dp.core_code ?? lib?.default_core_code ?? "",
    compliance_leed: Boolean(dp.compliance_leed ?? lib?.compliance_leed),
    compliance_fsc: Boolean(dp.compliance_fsc ?? lib?.compliance_fsc),
    compliance_fr: Boolean(dp.compliance_fr ?? lib?.compliance_fr),
    compliance_carb_p2: Boolean(dp.compliance_carb_p2 ?? lib?.compliance_carb_p2),
    is_custom: Boolean(lib?.is_custom),
  };
}

function generateInstanceCode(drawingId, productCode) {
  const prefix = `${productCode}-`;
  const existing = store.drawingProducts.filter(
    (p) => p.drawing_id === drawingId && p.instance_code.startsWith(prefix)
  );
  let maxNum = 0;
  for (const item of existing) {
    const suffix = item.instance_code.slice(prefix.length);
    const n = Number.parseInt(suffix, 10);
    if (!Number.isNaN(n) && n > maxNum) maxNum = n;
  }
  return `${productCode}-${String(maxNum + 1).padStart(2, "0")}`;
}

function toPositiveNumber(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n;
}

function toNonNegInt(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n);
}

router.post("/drawings/:id/products", requireAuth, (req, res) => {
  const drawingId = Number(req.params.id);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "add products to drawings", res)) return;
  if (drawing.status === "issued") {
    return res.status(400).json({ detail: "Drawing is Final Release and locked." });
  }

  const data = req.body || {};
  const libraryProduct = store.libraryProducts.find(
    (p) => p.id === Number(data.product_id)
  );
  if (!libraryProduct) {
    return res.status(404).json({ detail: "Product not found in library" });
  }

  const dp = {
    id: getNextId("drawingProducts"),
    drawing_id: drawingId,
    product_id: libraryProduct.id,
    instance_code: generateInstanceCode(drawingId, libraryProduct.code),
    x: Number.isFinite(Number(data.x)) ? Number(data.x) : 40,
    y: Number.isFinite(Number(data.y)) ? Number(data.y) : 40,
    rotation: Number.isFinite(Number(data.rotation)) ? Number(data.rotation) : 0,
    width: toPositiveNumber(data.width, libraryProduct.default_width),
    height: toPositiveNumber(data.height, libraryProduct.default_height),
    depth: toPositiveNumber(data.depth, libraryProduct.default_depth),
    doors: toNonNegInt(data.doors, libraryProduct.default_doors ?? 0),
    drawers: toNonNegInt(data.drawers, libraryProduct.default_drawers ?? 0),
    shelves: toNonNegInt(data.shelves, libraryProduct.default_shelves ?? 0),
    hinge_side: data.hinge_side || "",
    door_type: data.door_type || "",
    exterior_material: data.exterior_material || "",
    interior_material: data.interior_material || "",
    back_material: data.back_material || "",
    subtop_material: data.subtop_material || "",
    edge_banding: data.edge_banding || "",
    hinge_code: data.hinge_code || "",
    drawer_slide_code: data.drawer_slide_code || "",
    pull_code: data.pull_code || "",
    shelf_pin_code: data.shelf_pin_code || "",
    exterior_finish: data.exterior_finish || libraryProduct.default_laminate_code || "",
    interior_finish: data.interior_finish || "",
    core_code: data.core_code || libraryProduct.default_core_code || "",
    compliance_leed: data.compliance_leed !== undefined ? Boolean(data.compliance_leed) : Boolean(libraryProduct.compliance_leed),
    compliance_fsc: data.compliance_fsc !== undefined ? Boolean(data.compliance_fsc) : Boolean(libraryProduct.compliance_fsc),
    compliance_fr: data.compliance_fr !== undefined ? Boolean(data.compliance_fr) : Boolean(libraryProduct.compliance_fr),
    compliance_carb_p2: data.compliance_carb_p2 !== undefined ? Boolean(data.compliance_carb_p2) : Boolean(libraryProduct.compliance_carb_p2),
    label: data.label || libraryProduct.name,
    show_label: data.show_label ?? true,
    show_dimensions: data.show_dimensions ?? true,
    show_product_code: data.show_product_code ?? true,
    notes_on_drawing: data.notes_on_drawing || "",
    internal_notes: data.internal_notes || "",
    production_notes: data.production_notes || "",
    client_notes: data.client_notes || "",
    bom_description: data.bom_description || "",
    bom_category: data.bom_category || "",
    include_in_bom: data.include_in_bom ?? true,
    bom_notes: data.bom_notes || "",
    sort_order: Number.isFinite(Number(data.sort_order)) ? Number(data.sort_order) : store.drawingProducts.filter((p) => p.drawing_id === drawingId && p.is_active).length,
    is_active: true,
    created_at: nowIso(),
  };
  store.drawingProducts.push(dp);
  drawing.updated_at = nowIso();
  res.json({ status: "ok", product: enrichProduct(dp) });
});

router.get("/drawings/:id/products", requireAuth, (req, res) => {
  const drawingId = Number(req.params.id);
  if (!loadOwnedDrawing(drawingId, req.user, res)) return;
  const products = store.drawingProducts
    .filter((p) => p.drawing_id === drawingId && p.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
    .map(enrichProduct);
  res.json({ status: "ok", products });
});

router.put("/drawings/:id/products/:pid", requireAuth, (req, res) => {
  const drawingId = Number(req.params.id);
  const pid = Number(req.params.pid);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "edit products on drawings", res)) return;
  if (drawing.status === "issued") {
    return res.status(400).json({ detail: "Drawing is Final Release and locked." });
  }
  const dp = store.drawingProducts.find(
    (p) => p.id === pid && p.drawing_id === drawingId && p.is_active
  );
  if (!dp) {
    return res.status(404).json({ detail: "Product not found on drawing" });
  }
  const updates = req.body || {};
  const numericPositive = new Set(["width", "height", "depth"]);
  const numericAny = new Set(["x", "y", "rotation", "sort_order"]);
  const numericInt = new Set(["doors", "drawers", "shelves"]);
  const boolFields = new Set([
    "compliance_leed",
    "compliance_fsc",
    "compliance_fr",
    "compliance_carb_p2",
    "show_label",
    "show_dimensions",
    "show_product_code",
    "include_in_bom",
  ]);

  for (const [k, v] of Object.entries(updates)) {
    if (k === "id" || k === "drawing_id" || k === "product_id" || k === "instance_code" || v === undefined || v === null) continue;
    if (!(k in dp)) continue;
    if (numericPositive.has(k)) {
      dp[k] = toPositiveNumber(v, dp[k]);
    } else if (numericAny.has(k)) {
      const n = Number(v);
      if (Number.isFinite(n)) dp[k] = n;
    } else if (numericInt.has(k)) {
      dp[k] = toNonNegInt(v, dp[k]);
    } else if (boolFields.has(k)) {
      dp[k] = Boolean(v);
    } else {
      dp[k] = v;
    }
  }
  drawing.updated_at = nowIso();
  res.json({ status: "ok", product: enrichProduct(dp) });
});

router.delete("/drawings/:id/products/:pid", requireAuth, (req, res) => {
  const drawingId = Number(req.params.id);
  const pid = Number(req.params.pid);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "remove products from drawings", res)) return;
  if (drawing.status === "issued") {
    return res.status(400).json({ detail: "Drawing is Final Release and locked." });
  }
  const dp = store.drawingProducts.find(
    (p) => p.id === pid && p.drawing_id === drawingId && p.is_active
  );
  if (!dp) {
    return res.status(404).json({ detail: "Product not found on drawing" });
  }
  dp.is_active = false;
  drawing.updated_at = nowIso();
  res.json({ status: "ok", message: `Product ${pid} removed from drawing` });
});

export default router;
