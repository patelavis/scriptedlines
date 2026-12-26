import { Router } from "express";
import { store } from "../store.js";
import { requireAuth } from "../auth.js";

const router = Router();

function formatProduct(p) {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    category: p.category,
    subcategory: p.subcategory,
    description: p.description,
    svg_type: p.svg_type,
    default_width: p.default_width,
    default_height: p.default_height,
    default_depth: p.default_depth,
    default_doors: p.default_doors,
    default_drawers: p.default_drawers,
    default_shelves: p.default_shelves,
  };
}

function slug(s) {
  return s.toLowerCase().replace(/ /g, "_").replace(/&/g, "and");
}

router.get("/products", requireAuth, (_req, res) => {
  const products = store.libraryProducts
    .filter((p) => p.is_active)
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        a.subcategory.localeCompare(b.subcategory) ||
        a.sort_order - b.sort_order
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

  res.json({ status: "ok", categories });
});

router.get("/products/:code", requireAuth, (req, res) => {
  const code = req.params.code;
  const product = store.libraryProducts.find(
    (p) => p.code === code && p.is_active
  );
  if (!product) {
    return res.status(404).json({ detail: `Product '${code}' not found.` });
  }
  res.json({ status: "ok", product: formatProduct(product) });
});

export default router;
