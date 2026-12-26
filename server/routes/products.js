import { Router } from "express";
import { store, getNextId, nowIso } from "../store.js";
import { requireAuth, checkNotViewer } from "../auth.js";

const router = Router();

const ALLOWED_SVG_TYPES = new Set([
  "base_door",
  "base_drawer",
  "sink_base",
  "upper_door",
  "tall_door",
  "countertop",
]);

function formatProduct(p) {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    category: p.category,
    subcategory: p.subcategory,
    description: p.description || "",
    svg_type: p.svg_type || "base_door",
    default_width: p.default_width,
    default_height: p.default_height,
    default_depth: p.default_depth,
    default_doors: p.default_doors ?? 0,
    default_drawers: p.default_drawers ?? 0,
    default_shelves: p.default_shelves ?? 0,
    default_hinge_side: p.default_hinge_side || "",
    default_core_code: p.default_core_code || "",
    default_laminate_code: p.default_laminate_code || "",
    compliance_leed: Boolean(p.compliance_leed),
    compliance_fsc: Boolean(p.compliance_fsc),
    compliance_fr: Boolean(p.compliance_fr),
    compliance_carb_p2: Boolean(p.compliance_carb_p2),
    is_custom: Boolean(p.is_custom),
    company_id: p.company_id ?? null,
    created_by: p.created_by ?? null,
    created_at: p.created_at ?? null,
  };
}

function slug(s) {
  return String(s).toLowerCase().replace(/ /g, "_").replace(/&/g, "and");
}

function visibleToUser(p, user) {
  if (!p.is_active) return false;
  if (p.company_id === null || p.company_id === undefined) return true;
  if (user.role === "scriptedlines_admin") return true;
  return p.company_id === user.company_id;
}

function matchesComplianceFilter(p, compliance) {
  if (!compliance || compliance === "all") return true;
  const f = String(compliance).toLowerCase();
  if (f === "leed") return Boolean(p.compliance_leed);
  if (f === "fsc") return Boolean(p.compliance_fsc);
  if (f === "fr") return Boolean(p.compliance_fr);
  if (f === "carb_p2" || f === "carb") return Boolean(p.compliance_carb_p2);
  if (f === "custom") return Boolean(p.is_custom);
  return true;
}

function generateCustomCode(companyId) {
  const existing = store.libraryProducts.filter((p) => p.code && p.code.startsWith("CUST-"));
  let maxNum = 0;
  for (const item of existing) {
    const num = Number.parseInt(item.code.slice(5), 10);
    if (!Number.isNaN(num) && num > maxNum) maxNum = num;
  }
  const suffix = String(maxNum + 1).padStart(3, "0");
  return `CUST-${suffix}`;
}

function toPosNum(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : fallback;
}

function toNonNegInt(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
}

router.get("/products", requireAuth, (req, res) => {
  const compliance = req.query.compliance || "";
  const products = store.libraryProducts
    .filter((p) => visibleToUser(p, req.user) && matchesComplianceFilter(p, compliance))
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        a.subcategory.localeCompare(b.subcategory) ||
        (a.sort_order ?? 99) - (b.sort_order ?? 99) ||
        a.id - b.id
    );

  const grouped = new Map();
  for (const p of products) {
    if (!grouped.has(p.category)) grouped.set(p.category, new Map());
    const subMap = grouped.get(p.category);
    if (!subMap.has(p.subcategory)) subMap.set(p.subcategory, []);
    subMap.get(p.subcategory).push(formatProduct(p));
  }

  const categories = [...grouped.entries()].map(([category, subMap]) => ({
    id: slug(category),
    name: category,
    subcategories: [...subMap.entries()].map(([subcategory, items]) => ({
      id: slug(subcategory),
      name: subcategory,
      items,
    })),
  }));

  res.json({ status: "ok", categories, products: products.map(formatProduct) });
});

router.get("/products/:code", requireAuth, (req, res) => {
  const code = req.params.code;
  const product = store.libraryProducts.find(
    (p) => (p.code === code || String(p.id) === code) && visibleToUser(p, req.user)
  );
  if (!product) {
    return res.status(404).json({ detail: `Product '${code}' not found.` });
  }
  res.json({ status: "ok", product: formatProduct(product) });
});

router.post("/products", requireAuth, (req, res) => {
  if (!checkNotViewer(req.user, "save custom product presets", res)) return;
  const data = req.body || {};

  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name) {
    return res.status(400).json({ detail: "Product preset name is required." });
  }

  const width = Number(data.default_width ?? data.width);
  const height = Number(data.default_height ?? data.height);
  const depth = Number(data.default_depth ?? data.depth);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0 || !Number.isFinite(depth) || depth <= 0) {
    return res.status(400).json({ detail: "Width, height, and depth must be positive numbers (mm)." });
  }

  const rawCode = typeof data.code === "string" ? data.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "") : "";
  const code = rawCode || generateCustomCode(req.user.company_id);

  if (store.libraryProducts.some((p) => p.is_active && p.code === code && (p.company_id === null || p.company_id === req.user.company_id))) {
    return res.status(409).json({ detail: `Product code '${code}' already exists.` });
  }

  const category = (typeof data.category === "string" && data.category.trim()) || "Custom Presets";
  const subcategory = (typeof data.subcategory === "string" && data.subcategory.trim()) || "Saved by Team";
  const svgType = ALLOWED_SVG_TYPES.has(data.svg_type) ? data.svg_type : "base_door";
  const coreCode = typeof data.default_core_code === "string" ? data.default_core_code.trim() : (typeof data.core_code === "string" ? data.core_code.trim() : "");
  const coreObj = coreCode ? store.libraryCores.find((c) => c.code === coreCode) : null;

  const newProduct = {
    id: getNextId("libraryProducts"),
    category: category.slice(0, 60),
    subcategory: subcategory.slice(0, 60),
    name: name.slice(0, 100),
    code: code.slice(0, 32),
    description: (typeof data.description === "string" ? data.description.trim() : "").slice(0, 300),
    svg_type: svgType,
    default_width: toPosNum(width, 900),
    default_height: toPosNum(height, 870),
    default_depth: toPosNum(depth, 600),
    default_doors: toNonNegInt(data.default_doors ?? data.doors, 0),
    default_drawers: toNonNegInt(data.default_drawers ?? data.drawers, 0),
    default_shelves: toNonNegInt(data.default_shelves ?? data.shelves, 0),
    default_hinge_side: data.default_hinge_side || data.hinge_side || "",
    default_core_code: coreCode,
    default_laminate_code: typeof data.default_laminate_code === "string" ? data.default_laminate_code.trim() : "",
    compliance_leed: data.compliance_leed !== undefined ? Boolean(data.compliance_leed) : Boolean(coreObj?.leed),
    compliance_fsc: data.compliance_fsc !== undefined ? Boolean(data.compliance_fsc) : Boolean(coreObj?.fsc),
    compliance_fr: data.compliance_fr !== undefined ? Boolean(data.compliance_fr) : Boolean(coreObj?.fr_rated),
    compliance_carb_p2: data.compliance_carb_p2 !== undefined ? Boolean(data.compliance_carb_p2) : Boolean(coreObj?.carb_p2 ?? true),
    is_custom: true,
    company_id: req.user.company_id,
    created_by: req.user.id,
    sort_order: 10,
    is_active: true,
    created_at: nowIso(),
  };

  store.libraryProducts.push(newProduct);
  res.status(201).json({ status: "ok", product: formatProduct(newProduct) });
});

router.put("/products/:id", requireAuth, (req, res) => {
  if (!checkNotViewer(req.user, "edit custom product presets", res)) return;
  const id = Number(req.params.id);
  const product = store.libraryProducts.find((p) => p.id === id && p.is_active);
  if (!product) {
    return res.status(404).json({ detail: "Product preset not found." });
  }
  if (!product.is_custom || product.company_id !== req.user.company_id) {
    return res.status(403).json({ detail: "Only custom presets belonging to your company can be modified." });
  }

  const data = req.body || {};
  if (typeof data.name === "string" && data.name.trim()) product.name = data.name.trim().slice(0, 100);
  if (typeof data.category === "string" && data.category.trim()) product.category = data.category.trim().slice(0, 60);
  if (typeof data.subcategory === "string" && data.subcategory.trim()) product.subcategory = data.subcategory.trim().slice(0, 60);
  if (typeof data.description === "string") product.description = data.description.trim().slice(0, 300);
  if (ALLOWED_SVG_TYPES.has(data.svg_type)) product.svg_type = data.svg_type;

  if (data.default_width !== undefined || data.width !== undefined) {
    product.default_width = toPosNum(data.default_width ?? data.width, product.default_width);
  }
  if (data.default_height !== undefined || data.height !== undefined) {
    product.default_height = toPosNum(data.default_height ?? data.height, product.default_height);
  }
  if (data.default_depth !== undefined || data.depth !== undefined) {
    product.default_depth = toPosNum(data.default_depth ?? data.depth, product.default_depth);
  }
  if (data.default_doors !== undefined || data.doors !== undefined) {
    product.default_doors = toNonNegInt(data.default_doors ?? data.doors, product.default_doors);
  }
  if (data.default_drawers !== undefined || data.drawers !== undefined) {
    product.default_drawers = toNonNegInt(data.default_drawers ?? data.drawers, product.default_drawers);
  }
  if (data.default_shelves !== undefined || data.shelves !== undefined) {
    product.default_shelves = toNonNegInt(data.default_shelves ?? data.shelves, product.default_shelves);
  }
  if (data.default_hinge_side !== undefined || data.hinge_side !== undefined) {
    product.default_hinge_side = String(data.default_hinge_side ?? data.hinge_side ?? "");
  }
  if (data.default_core_code !== undefined || data.core_code !== undefined) {
    product.default_core_code = String(data.default_core_code ?? data.core_code ?? "").trim();
  }
  if (data.default_laminate_code !== undefined) {
    product.default_laminate_code = String(data.default_laminate_code || "").trim();
  }
  if (data.compliance_leed !== undefined) product.compliance_leed = Boolean(data.compliance_leed);
  if (data.compliance_fsc !== undefined) product.compliance_fsc = Boolean(data.compliance_fsc);
  if (data.compliance_fr !== undefined) product.compliance_fr = Boolean(data.compliance_fr);
  if (data.compliance_carb_p2 !== undefined) product.compliance_carb_p2 = Boolean(data.compliance_carb_p2);

  res.json({ status: "ok", product: formatProduct(product) });
});

router.delete("/products/:id", requireAuth, (req, res) => {
  if (!checkNotViewer(req.user, "delete custom product presets", res)) return;
  const id = Number(req.params.id);
  const product = store.libraryProducts.find((p) => p.id === id && p.is_active);
  if (!product) {
    return res.status(404).json({ detail: "Product preset not found." });
  }
  if (!product.is_custom || product.company_id !== req.user.company_id) {
    return res.status(403).json({ detail: "Only custom presets belonging to your company can be deleted." });
  }
  product.is_active = false;
  res.json({ status: "ok", message: `Custom preset '${product.code}' deleted.` });
});

export default router;
