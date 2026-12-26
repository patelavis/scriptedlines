// ─────────────────────────────────────────────────────────────
// bomCalc.js
// Real-time millwork BOM, sheet goods, edgeband, and hardware
// estimator referencing materials strictly by string CODE.
// ─────────────────────────────────────────────────────────────

const SHEET_AREA_M2 = 1.22 * 2.44; // 4x8 ft standard sheet (~2.9768 m²)
const WASTE_FACTOR = 1.15;

export function calculateDrawingBom(products = []) {
  const active = products.filter((p) => p && p.include_in_bom !== false);

  const productRows = active.map((p) => ({
    id: p.id,
    instance_code: p.instance_code,
    product_code: p.product_code || "",
    product_name: p.label || p.product_name || p.name || "Product",
    quantity: 1,
    width: Number(p.width) || 0,
    height: Number(p.height) || 0,
    depth: Number(p.depth) || 0,
    doors: Number(p.doors) || 0,
    drawers: Number(p.drawers) || 0,
    shelves: Number(p.shelves) || 0,
    exterior_finish: p.exterior_finish || p.exterior_material || "PL-1",
    interior_finish: p.interior_finish || p.interior_material || "W-MEL",
    notes: p.bom_notes || p.notes_on_drawing || "",
  }));

  const hwMap = new Map();
  const addHw = (code, description, qty, unit = "each") => {
    if (!qty || qty <= 0) return;
    const prev = hwMap.get(code);
    if (prev) {
      prev.quantity += qty;
    } else {
      hwMap.set(code, { code, description, quantity: qty, unit });
    }
  };

  const sheetMap = new Map();
  const addSheetArea = (materialCode, description, thicknessMm, coreType, areaM2) => {
    if (!areaM2 || areaM2 <= 0) return;
    const key = `${materialCode}::${thicknessMm}`;
    const prev = sheetMap.get(key);
    if (prev) {
      prev.area_m2 += areaM2;
    } else {
      sheetMap.set(key, {
        material_code: materialCode,
        description,
        thickness_mm: thicknessMm,
        sheet_size: "4x8",
        core_type: coreType,
        area_m2: areaM2,
      });
    }
  };

  const edgeMap = new Map();
  const addEdge = (code, description, thicknessMm, lengthMm, colour) => {
    if (!lengthMm || lengthMm <= 0) return;
    const prev = edgeMap.get(code);
    if (prev) {
      prev.total_length_mm += lengthMm;
    } else {
      edgeMap.set(code, {
        code,
        description,
        thickness_mm: thicknessMm,
        total_length_mm: lengthMm,
        colour: colour || "",
      });
    }
  };

  for (const p of active) {
    const w = (Number(p.width) || 0) / 1000;
    const h = (Number(p.height) || 0) / 1000;
    const d = (Number(p.depth) || 0) / 1000;
    const doors = Number(p.doors) || 0;
    const drawers = Number(p.drawers) || 0;
    const shelves = Number(p.shelves) || 0;
    const isCounter = p.svg_type === "countertop";

    const extCode = (p.exterior_material || p.exterior_finish || "PL-1").trim() || "PL-1";
    const intCode = (p.interior_material || p.interior_finish || "C-1").trim() || "C-1";
    const edgeCode = (p.edge_banding || `EB-${extCode}`).trim();

    if (isCounter) {
      addSheetArea(extCode, "Plastic Laminate Countertop Skin", 1, "PLAM", w * d * 1.05);
      addSheetArea(intCode, "Countertop Core Substrate (19mm)", 19, "MDF/PB", w * d * 1.05);
      addEdge(edgeCode, "PVC Edge Band 2mm (Counter)", 2, Math.round((w * 1000) + 2 * (d * 1000)), extCode);
      continue;
    }

    // Carcass sides + bottom + top/stretchers + shelves (rough millwork estimate)
    const sideArea = 2 * h * d;
    const horizArea = (2 + shelves) * w * d;
    const backArea = w * h;
    addSheetArea(intCode, "Carcass Interior Sheet (19mm)", 19, "PB/MDF", sideArea + horizArea);
    addSheetArea("BACK-6", "Cabinet Back Panel (6mm)", 6, "MDF/HDF", backArea);

    // Doors & drawer fronts
    const frontArea = doors > 0 || drawers > 0 ? w * h : 0;
    if (frontArea > 0) {
      addSheetArea(extCode, "Exposed Exterior Finish Sheet", 19, "PLAM/MDF", frontArea);
    }

    // Exposed edgebanding perimeter (front edges of carcass + door/drawer perimeters)
    const carcassFrontMm = Math.round(((2 * h) + (2 + shelves) * w) * 1000);
    const doorPerimMm = doors > 0 ? Math.round((doors * 2 * ((w / doors) + h)) * 1000) : 0;
    const drawerPerimMm = drawers > 0 ? Math.round((drawers * 2 * (w + (h / drawers))) * 1000) : 0;
    addEdge(edgeCode, "PVC Edge Band 1mm (Exposed)", 1, carcassFrontMm + doorPerimMm + drawerPerimMm, extCode);

    // Hardware counts
    if (doors > 0) {
      const hingesPerDoor = h > 1.5 ? 4 : h > 0.9 ? 3 : 2;
      addHw(p.hinge_code || "HW-HNG-SC110", "Soft-Close Euro Hinge 110°", doors * hingesPerDoor, "each");
      addHw(p.pull_code || "HW-PULL-128", "Bar Pull 128mm CC", doors, "each");
    }
    if (drawers > 0) {
      addHw(p.drawer_slide_code || "HW-SLD-UM500", "Undermount Full-Ext Drawer Slide", drawers, "pair");
      addHw(p.pull_code || "HW-PULL-128", "Bar Pull 128mm CC", drawers, "each");
    }
    if (shelves > 0) {
      addHw(p.shelf_pin_code || "HW-PIN-5MM", "5mm Locking Shelf Pin", shelves * 4, "each");
    }
  }

  const sheetGoods = [...sheetMap.values()].map((s) => ({
    material_code: s.material_code,
    description: s.description,
    thickness_mm: s.thickness_mm,
    sheet_size: s.sheet_size,
    core_type: s.core_type,
    quantity_sheets: Math.max(1, Math.ceil((s.area_m2 * WASTE_FACTOR) / SHEET_AREA_M2)),
    area_m2: Math.round(s.area_m2 * 100) / 100,
  }));

  const hardware = [...hwMap.values()];
  const edgeband = [...edgeMap.values()];

  return { products: productRows, sheetGoods, edgeband, hardware };
}

export function bomToCsv(bom, drawingNumber = "DRAWING") {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Section", "Code", "Description", "Qty / Length", "Unit", "Dimensions / Notes"].map(esc).join(","),
  ];

  for (const p of bom.products) {
    lines.push([
      "Product",
      p.instance_code,
      p.product_name,
      p.quantity,
      "unit",
      `${p.width}x${p.height}x${p.depth} mm | ${p.doors}D/${p.drawers}DR/${p.shelves}SH | Ext:${p.exterior_finish}`,
    ].map(esc).join(","));
  }
  for (const s of bom.sheetGoods) {
    lines.push([
      "Sheet Goods",
      s.material_code,
      s.description,
      s.quantity_sheets,
      `sheet (${s.sheet_size})`,
      `${s.thickness_mm}mm (${s.area_m2} m² net)`,
    ].map(esc).join(","));
  }
  for (const e of bom.edgeband) {
    lines.push([
      "Edge Banding",
      e.code,
      e.description,
      (e.total_length_mm / 1000).toFixed(2),
      "m",
      `${e.thickness_mm}mm`,
    ].map(esc).join(","));
  }
  for (const h of bom.hardware) {
    lines.push([
      "Hardware",
      h.code,
      h.description,
      h.quantity,
      h.unit,
      "",
    ].map(esc).join(","));
  }

  return { filename: `${drawingNumber}_BOM.csv`, content: lines.join("\n") };
}
