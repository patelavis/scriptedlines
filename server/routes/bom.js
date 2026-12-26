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

function stampBom(drawing) {
  drawing.bom_generated_at = nowIso();
}

router.get("/bom/:drawingId", requireAuth, (req, res) => {
  const drawingId = Number(req.params.drawingId);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;

  const byOrder = (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0);
  res.json({
    status: "ok",
    drawing_id: drawingId,
    bom_generated_at: drawing.bom_generated_at || null,
    products: store.bomProducts
      .filter((b) => b.drawing_id === drawingId)
      .sort(byOrder),
    hardware: store.bomHardware
      .filter((b) => b.drawing_id === drawingId)
      .sort(byOrder),
    sheetgoods: store.bomSheetGoods
      .filter((b) => b.drawing_id === drawingId)
      .sort(byOrder),
    edgeband: store.bomEdgeBand
      .filter((b) => b.drawing_id === drawingId)
      .sort(byOrder),
    parts: store.bomParts
      .filter((b) => b.drawing_id === drawingId)
      .sort(byOrder),
  });
});

router.post("/bom/:drawingId/products", requireAuth, (req, res) => {
  const drawingId = Number(req.params.drawingId);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "modify drawing BOM", res)) return;
  const d = req.body || {};
  const item = {
    id: getNextId("bomProducts"),
    drawing_id: drawingId,
    instance_code: d.instance_code,
    product_code: d.product_code,
    product_name: d.product_name,
    quantity: d.quantity ?? 1,
    width: d.width,
    height: d.height,
    depth: d.depth,
    doors: d.doors ?? 0,
    drawers: d.drawers ?? 0,
    shelves: d.shelves ?? 0,
    exterior_finish: d.exterior_finish || "",
    interior_finish: d.interior_finish || "",
    notes: d.notes || "",
    sort_order: d.sort_order ?? 0,
  };
  store.bomProducts.push(item);
  stampBom(drawing);
  res.json({ status: "ok", id: item.id });
});

router.post("/bom/:drawingId/hardware", requireAuth, (req, res) => {
  const drawingId = Number(req.params.drawingId);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "modify drawing BOM", res)) return;
  const d = req.body || {};
  const existing = store.bomHardware.find(
    (b) => b.drawing_id === drawingId && b.code === d.code
  );
  if (existing) {
    existing.quantity += d.quantity ?? 0;
    stampBom(drawing);
    return res.json({ status: "ok", id: existing.id, aggregated: true });
  }
  const item = {
    id: getNextId("bomHardware"),
    drawing_id: drawingId,
    code: d.code,
    description: d.description,
    quantity: d.quantity ?? 0,
    unit: d.unit || "each",
    notes: d.notes || "",
    sort_order: d.sort_order ?? 0,
  };
  store.bomHardware.push(item);
  stampBom(drawing);
  res.json({ status: "ok", id: item.id });
});

router.post("/bom/:drawingId/sheetgoods", requireAuth, (req, res) => {
  const drawingId = Number(req.params.drawingId);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "modify drawing BOM", res)) return;
  const d = req.body || {};
  const existing = store.bomSheetGoods.find(
    (b) =>
      b.drawing_id === drawingId &&
      b.material_code === d.material_code &&
      b.thickness_mm === d.thickness_mm
  );
  if (existing) {
    existing.quantity_sheets += d.quantity_sheets ?? 0;
    stampBom(drawing);
    return res.json({ status: "ok", id: existing.id, aggregated: true });
  }
  const item = {
    id: getNextId("bomSheetGoods"),
    drawing_id: drawingId,
    material_code: d.material_code,
    description: d.description,
    thickness_mm: d.thickness_mm,
    sheet_size: d.sheet_size || "4x8",
    quantity_sheets: d.quantity_sheets ?? 0,
    core_type: d.core_type || "",
    notes: d.notes || "",
    sort_order: d.sort_order ?? 0,
  };
  store.bomSheetGoods.push(item);
  stampBom(drawing);
  res.json({ status: "ok", id: item.id });
});

router.post("/bom/:drawingId/edgeband", requireAuth, (req, res) => {
  const drawingId = Number(req.params.drawingId);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "modify drawing BOM", res)) return;
  const d = req.body || {};
  const existing = store.bomEdgeBand.find(
    (b) => b.drawing_id === drawingId && b.code === d.code
  );
  if (existing) {
    existing.total_length_mm += d.total_length_mm ?? 0;
    stampBom(drawing);
    return res.json({ status: "ok", id: existing.id, aggregated: true });
  }
  const item = {
    id: getNextId("bomEdgeBand"),
    drawing_id: drawingId,
    code: d.code,
    description: d.description,
    thickness_mm: d.thickness_mm,
    total_length_mm: d.total_length_mm ?? 0,
    colour: d.colour || "",
    notes: d.notes || "",
    sort_order: d.sort_order ?? 0,
  };
  store.bomEdgeBand.push(item);
  stampBom(drawing);
  res.json({ status: "ok", id: item.id });
});

router.post("/bom/:drawingId/parts", requireAuth, (req, res) => {
  const drawingId = Number(req.params.drawingId);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "modify drawing BOM", res)) return;
  const d = req.body || {};
  const item = {
    id: getNextId("bomParts"),
    drawing_id: drawingId,
    drawing_product_id: d.drawing_product_id,
    part_number: d.part_number,
    description: d.description,
    material_code: d.material_code,
    thickness_mm: d.thickness_mm,
    width_mm: d.width_mm,
    length_mm: d.length_mm,
    quantity: d.quantity ?? 1,
    grain_direction: d.grain_direction || "none",
    notes: d.notes || "",
    sort_order: d.sort_order ?? 0,
  };
  store.bomParts.push(item);
  stampBom(drawing);
  res.json({ status: "ok", id: item.id });
});

router.delete("/bom/:drawingId/clear", requireAuth, (req, res) => {
  const drawingId = Number(req.params.drawingId);
  const drawing = loadOwnedDrawing(drawingId, req.user, res);
  if (!drawing) return;
  if (!checkNotViewer(req.user, "clear drawing BOM", res)) return;

  store.bomProducts = store.bomProducts.filter((b) => b.drawing_id !== drawingId);
  store.bomHardware = store.bomHardware.filter((b) => b.drawing_id !== drawingId);
  store.bomSheetGoods = store.bomSheetGoods.filter(
    (b) => b.drawing_id !== drawingId
  );
  store.bomEdgeBand = store.bomEdgeBand.filter((b) => b.drawing_id !== drawingId);
  store.bomParts = store.bomParts.filter((b) => b.drawing_id !== drawingId);
  drawing.bom_generated_at = null;
  res.json({ status: "ok", message: `BOM cleared for drawing ${drawingId}` });
});

export default router;
