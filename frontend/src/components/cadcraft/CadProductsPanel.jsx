// ─────────────────────────────────────────────────────────────
// cadcraft/CadProductsPanel.jsx
// Unified Product & Compliance Preset Library inside CADCraft
// Studio — lets users place cabinets/presets onto BOTH the CAD
// canvas and the linked ScriptedLines Paper Space sheet, and
// save customized configurations back to the shared library.
// ─────────────────────────────────────────────────────────────

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../api/client.js";

const FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "leed", label: "LEED" },
  { id: "fsc", label: "FSC" },
  { id: "fr", label: "FR" },
  { id: "custom", label: "Custom" },
];

export default function CadProductsPanel({
  projectDrawings = [],
  activeDrawingId = null,
  isReadOnly = false,
  onPlaceProduct,
  onLog,
}) {
  const [products, setProducts] = useState([]);
  const [cores, setCores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [refreshTick, setRefreshTick] = useState(0);
  const [linkedDrawingId, setLinkedDrawingId] = useState(
    activeDrawingId ? String(activeDrawingId) : ""
  );
  const [selectedPreset, setSelectedPreset] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ text: "", tone: "" });
  const [confirmDelId, setConfirmDelId] = useState(null);

  useEffect(() => {
    const onUpdated = () => setRefreshTick((n) => n + 1);
    window.addEventListener("sl:products-updated", onUpdated);
    return () => window.removeEventListener("sl:products-updated", onUpdated);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [pRes, cRes] = await Promise.all([
          apiFetch("/products"),
          apiFetch("/cores").catch(() => null),
        ]);
        const pJson = await pRes.json();
        if (active && pRes.ok) {
          setProducts(Array.isArray(pJson.products) ? pJson.products : []);
        }
        if (active && cRes && cRes.ok) {
          const cJson = await cRes.json();
          setCores(Array.isArray(cJson.cores) ? cJson.cores : []);
        }
      } catch {
        if (active) setStatus({ text: "Could not load products.", tone: "err" });
      }
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [refreshTick]);

  // Default linked drawing to first available project drawing if none selected
  const effectiveDrawingId =
    linkedDrawingId ||
    (activeDrawingId ? String(activeDrawingId) : projectDrawings[0] ? String(projectDrawings[0].id) : "");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filter === "leed" && !p.compliance_leed) return false;
      if (filter === "fsc" && !p.compliance_fsc) return false;
      if (filter === "fr" && !p.compliance_fr) return false;
      if (filter === "custom" && !p.is_custom) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.default_core_code || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q) ||
        (p.subcategory || "").toLowerCase().includes(q)
      );
    });
  }, [products, filter, search]);

  function openCustomize(item) {
    setSelectedPreset(item);
    setStatus({ text: "", tone: "" });
    setForm({
      label: item.name,
      presetCode: "",
      width: item.default_width,
      height: item.default_height,
      depth: item.default_depth,
      doors: item.default_doors ?? 0,
      drawers: item.default_drawers ?? 0,
      shelves: item.default_shelves ?? 0,
      hinge_side: item.default_hinge_side || "L",
      core_code: item.default_core_code || "MDF-19-STD",
      exterior_finish: item.default_laminate_code || "PL-1",
      compliance_leed: Boolean(item.compliance_leed),
      compliance_fsc: Boolean(item.compliance_fsc),
      compliance_fr: Boolean(item.compliance_fr),
      compliance_carb_p2: item.compliance_carb_p2 !== undefined ? Boolean(item.compliance_carb_p2) : true,
      svg_type: item.svg_type || "base_door",
    });
  }

  async function handlePlace() {
    if (!selectedPreset || !form || isReadOnly || busy) return;
    setBusy(true);
    setStatus({ text: "", tone: "" });
    try {
      let instanceCode = selectedPreset.code;
      let syncedDrawingName = "";

      // If linked to a ScriptedLines drawing, persist to Paper Space as well!
      if (effectiveDrawingId) {
        const drwObj = projectDrawings.find((d) => String(d.id) === String(effectiveDrawingId));
        let nextX = 40;
        let nextY = 120;
        try {
          const exRes = await apiFetch(`/drawings/${effectiveDrawingId}/products`);
          const exJson = await exRes.json().catch(() => ({}));
          if (exRes.ok && Array.isArray(exJson.products) && exJson.products.length > 0) {
            const scaleMatch = String(drwObj?.scale || "1:20").match(/1\s*:\s*([0-9.]+)/);
            const ratio = scaleMatch ? Number(scaleMatch[1]) || 20 : 20;
            let maxRight = 40;
            for (const p of exJson.products) {
              const r = (Number(p.x) || 40) + (Number(p.width) || 600) / ratio;
              if (r > maxRight) maxRight = r;
              nextY = Number(p.y) || nextY;
            }
            nextX = Math.round((maxRight + 4) * 10) / 10;
            if (nextX > 760) {
              nextX = 40;
              nextY = Math.min(440, nextY + 70);
            }
          }
        } catch {
          /* fallback to default coords */
        }

        const res = await apiFetch(`/drawings/${effectiveDrawingId}/products`, {
          method: "POST",
          body: JSON.stringify({
            product_id: selectedPreset.id,
            x: nextX,
            y: nextY,
            width: Number(form.width),
            height: Number(form.height),
            depth: Number(form.depth),
            doors: Number(form.doors) || 0,
            drawers: Number(form.drawers) || 0,
            shelves: Number(form.shelves) || 0,
            hinge_side: form.hinge_side || "L",
            label: form.label || selectedPreset.name,
            core_code: form.core_code || "",
            exterior_finish: form.exterior_finish || "",
            compliance_leed: Boolean(form.compliance_leed),
            compliance_fsc: Boolean(form.compliance_fsc),
            compliance_fr: Boolean(form.compliance_fr),
            compliance_carb_p2: Boolean(form.compliance_carb_p2),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.product) {
          instanceCode = data.product.instance_code;
          syncedDrawingName = drwObj ? drwObj.drawing_number : `#${effectiveDrawingId}`;
        }
      }

      if (onPlaceProduct) {
        onPlaceProduct(
          {
            ...form,
            product_id: selectedPreset.id,
            code: selectedPreset.code,
            name: form.label || selectedPreset.name,
          },
          instanceCode
        );
      }

      const msg = syncedDrawingName
        ? `Placed ${instanceCode} in CAD & synced to ${syncedDrawingName}.`
        : `Placed ${instanceCode} on CAD canvas.`;
      setStatus({ text: msg, tone: "ok" });
      if (onLog) onLog(msg, "ok");
    } catch {
      setStatus({ text: "Could not place product.", tone: "err" });
    }
    setBusy(false);
  }

  async function handleSavePreset() {
    if (!form || isReadOnly || busy) return;
    setBusy(true);
    setStatus({ text: "", tone: "" });
    try {
      const res = await apiFetch("/products", {
        method: "POST",
        body: JSON.stringify({
          name: (form.label || selectedPreset?.name || "Custom Product").trim(),
          code: form.presetCode?.trim() || undefined,
          category: "Custom Presets",
          subcategory: form.compliance_fr
            ? "Fire-Rated (FR)"
            : form.compliance_leed
              ? "LEED"
              : form.compliance_fsc
                ? "FSC"
                : "Saved by Team",
          svg_type: form.svg_type || "base_door",
          default_width: Number(form.width) || 900,
          default_height: Number(form.height) || 870,
          default_depth: Number(form.depth) || 600,
          default_doors: Number(form.doors) || 0,
          default_drawers: Number(form.drawers) || 0,
          default_shelves: Number(form.shelves) || 0,
          default_hinge_side: form.hinge_side || "L",
          default_core_code: form.core_code || "",
          default_laminate_code: form.exterior_finish || "",
          compliance_leed: Boolean(form.compliance_leed),
          compliance_fsc: Boolean(form.compliance_fsc),
          compliance_fr: Boolean(form.compliance_fr),
          compliance_carb_p2: Boolean(form.compliance_carb_p2),
          description: "Saved from CADCraft Studio",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus({ text: data.detail || "Could not save preset.", tone: "err" });
      } else {
        setStatus({ text: `Saved preset ${data.product.code}`, tone: "ok" });
        setForm((f) => ({ ...f, presetCode: "" }));
        window.dispatchEvent(new CustomEvent("sl:products-updated"));
        setRefreshTick((n) => n + 1);
        if (onLog) onLog(`Saved custom preset ${data.product.code} (${data.product.name})`, "ok");
      }
    } catch {
      setStatus({ text: "Network error saving preset.", tone: "err" });
    }
    setBusy(false);
  }

  async function handleDeletePreset(item) {
    try {
      const res = await apiFetch(`/products/${item.id}`, { method: "DELETE" });
      if (res.ok) {
        setConfirmDelId(null);
        if (selectedPreset?.id === item.id) {
          setSelectedPreset(null);
          setForm(null);
        }
        window.dispatchEvent(new CustomEvent("sl:products-updated"));
        setRefreshTick((n) => n + 1);
        if (onLog) onLog(`Deleted custom preset ${item.code}`, "info");
      }
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="cc-prod-panel">
      <div className="cc-prod-top">
        <input
          className="cc-input"
          placeholder="Search presets…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="cc-prod-filters">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`cc-prod-filter${filter === opt.id ? " is-active" : ""}`}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {projectDrawings.length > 0 && (
          <label className="cc-prod-link">
            <span>Sync Paper Sheet</span>
            <select
              className="cc-input"
              value={effectiveDrawingId}
              onChange={(e) => setLinkedDrawingId(e.target.value)}
            >
              {projectDrawings.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.drawing_number} — {d.title}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="cc-prod-list">
        {loading && <div className="cc-empty-side">Loading products…</div>}
        {!loading && filtered.length === 0 && (
          <div className="cc-empty-side">
            {filter === "custom" ? "No custom presets yet." : "No matching products."}
          </div>
        )}
        {filtered.map((item) => {
          const active = selectedPreset?.id === item.id;
          return (
            <div
              key={item.id}
              className={`cc-prod-item${active ? " is-active" : ""}`}
              onClick={() => openCustomize(item)}
            >
              <div className="cc-prod-item-hdr">
                <span className="cc-prod-item-name">{item.name}</span>
                {item.is_custom && !isReadOnly && (
                  confirmDelId === item.id ? (
                    <button
                      type="button"
                      className="cc-prod-del"
                      onClick={(e) => { e.stopPropagation(); handleDeletePreset(item); }}
                    >
                      Del?
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cc-prod-del"
                      onClick={(e) => { e.stopPropagation(); setConfirmDelId(item.id); }}
                      title="Delete custom preset"
                    >
                      ×
                    </button>
                  )
                )}
              </div>
              <div className="cc-prod-item-sub">
                {item.code} · {item.default_width}×{item.default_height}×{item.default_depth}
              </div>
              <div className="cc-prod-badges">
                {item.compliance_leed && <span className="cc-cb cc-cb--leed">LEED</span>}
                {item.compliance_fsc && <span className="cc-cb cc-cb--fsc">FSC</span>}
                {item.compliance_fr && <span className="cc-cb cc-cb--fr">FR</span>}
                {item.is_custom && <span className="cc-cb cc-cb--custom">CUSTOM</span>}
                {item.default_core_code && <span className="cc-cb-core">{item.default_core_code}</span>}
              </div>
            </div>
          );
        })}
      </div>

      {selectedPreset && form && (
        <div className="cc-prod-form">
          <div className="cc-prod-form-hdr">
            <span>{selectedPreset.code}</span>
            <button type="button" className="cc-mini-btn" onClick={() => { setSelectedPreset(null); setForm(null); }}>×</button>
          </div>
          <input
            className="cc-input"
            placeholder="Label / Preset name"
            value={form.label}
            disabled={isReadOnly}
            onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
          />
          <div className="cc-prod-grid-3">
            <label>W<input type="number" className="cc-input" value={form.width} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, width: e.target.value }))} /></label>
            <label>H<input type="number" className="cc-input" value={form.height} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, height: e.target.value }))} /></label>
            <label>D<input type="number" className="cc-input" value={form.depth} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, depth: e.target.value }))} /></label>
          </div>
          <div className="cc-prod-grid-3">
            <label>Doors<input type="number" min="0" className="cc-input" value={form.doors} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, doors: e.target.value }))} /></label>
            <label>Drawers<input type="number" min="0" className="cc-input" value={form.drawers} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, drawers: e.target.value }))} /></label>
            <label>Shelves<input type="number" min="0" className="cc-input" value={form.shelves} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, shelves: e.target.value }))} /></label>
          </div>
          <div className="cc-prod-grid-2">
            <label>
              Core
              <select
                className="cc-input"
                value={form.core_code}
                disabled={isReadOnly}
                onChange={(e) => {
                  const code = e.target.value;
                  const c = cores.find((x) => x.code === code);
                  setForm((f) => ({
                    ...f,
                    core_code: code,
                    ...(c
                      ? {
                          compliance_leed: Boolean(c.leed),
                          compliance_fsc: Boolean(c.fsc),
                          compliance_fr: Boolean(c.fr_rated),
                          compliance_carb_p2: Boolean(c.carb_p2),
                        }
                      : {}),
                  }));
                }}
              >
                <option value="">Default</option>
                {cores.map((c) => (
                  <option key={c.code} value={c.code}>{c.code}</option>
                ))}
              </select>
            </label>
            <label>
              Lam. Code
              <input
                className="cc-input"
                value={form.exterior_finish}
                disabled={isReadOnly}
                placeholder="PL-1"
                onChange={(e) => setForm((f) => ({ ...f, exterior_finish: e.target.value }))}
              />
            </label>
          </div>
          <div className="cc-prod-checks">
            <label><input type="checkbox" checked={form.compliance_leed} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, compliance_leed: e.target.checked }))} /> LEED</label>
            <label><input type="checkbox" checked={form.compliance_fsc} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, compliance_fsc: e.target.checked }))} /> FSC</label>
            <label><input type="checkbox" checked={form.compliance_fr} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, compliance_fr: e.target.checked }))} /> FR</label>
            <label><input type="checkbox" checked={form.compliance_carb_p2} disabled={isReadOnly} onChange={(e) => setForm((f) => ({ ...f, compliance_carb_p2: e.target.checked }))} /> CARB</label>
          </div>
          {status.text && (
            <div className={`cc-prod-status cc-prod-status--${status.tone}`}>{status.text}</div>
          )}
          <div className="cc-prod-btns">
            <button type="button" className="cc-btn cc-btn--primary" disabled={isReadOnly || busy} onClick={handlePlace}>
              {busy ? "Placing…" : "+ Place on CAD"}
            </button>
            <button type="button" className="cc-btn" disabled={isReadOnly || busy} onClick={handleSavePreset}>
              Save Preset
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
