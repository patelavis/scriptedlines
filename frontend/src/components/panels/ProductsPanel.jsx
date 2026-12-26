import { useState, useEffect, useMemo } from "react";
import { apiFetch } from "../../api/client.js";

const FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "leed", label: "LEED" },
  { id: "fsc", label: "FSC" },
  { id: "fr", label: "FR" },
  { id: "custom", label: "Custom" },
];

function toPayload(item) {
  return {
    id:                   item.id,
    code:                 item.code,
    name:                 item.name,
    type:                 "product",
    svg_type:             item.svg_type,
    category:             item.category,
    subcategory:          item.subcategory,
    defaultWidth:         item.default_width,
    defaultHeight:        item.default_height,
    defaultDepth:         item.default_depth,
    defaultDoors:         item.default_doors,
    defaultDrawers:       item.default_drawers,
    defaultShelves:       item.default_shelves,
    default_core_code:    item.default_core_code || "",
    default_laminate_code: item.default_laminate_code || "",
    default_hinge_side:   item.default_hinge_side || "",
    compliance_leed:      Boolean(item.compliance_leed),
    compliance_fsc:       Boolean(item.compliance_fsc),
    compliance_fr:        Boolean(item.compliance_fr),
    compliance_carb_p2:   Boolean(item.compliance_carb_p2),
    is_custom:            Boolean(item.is_custom),
  };
}

function ProductsPanel({ searchText, onQuickAdd, isReadOnly }) {
  const [categories,     setCategories]     = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [error,          setError]          = useState(null);
  const [openCategories, setOpenCategories] = useState({});
  const [openSubs,       setOpenSubs]       = useState({});
  const [filter,         setFilter]         = useState("all");
  const [refreshTick,    setRefreshTick]    = useState(0);
  const [confirmDelId,   setConfirmDelId]   = useState(null);

  useEffect(() => {
    const onUpdated = () => setRefreshTick((n) => n + 1);
    window.addEventListener("sl:products-updated", onUpdated);
    return () => window.removeEventListener("sl:products-updated", onUpdated);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch("/products");
        const data = await res.json();
        if (cancelled) return;
        const cats = data.categories || [];
        setCategories(cats);
        setOpenCategories((prev) => {
          if (Object.keys(prev).length > 0) return prev;
          const init = {};
          const presetsCat = cats.find((c) => c.id === "compliance_presets");
          if (cats[0]) init[cats[0].id] = true;
          if (presetsCat) init[presetsCat.id] = true;
          return init;
        });
        setOpenSubs((prev) => {
          if (Object.keys(prev).length > 0) return prev;
          const init = {};
          cats.forEach((c) => {
            (c.subcategories || []).forEach((s) => { init[s.id] = true; });
          });
          return init;
        });
        setError(null);
      } catch {
        if (!cancelled) setError("Could not load products.");
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [refreshTick]);

  async function handleDeleteCustom(item) {
    try {
      const res = await apiFetch(`/products/${item.id}`, { method: "DELETE" });
      if (res.ok) {
        setConfirmDelId(null);
        setRefreshTick((n) => n + 1);
        window.dispatchEvent(new CustomEvent("sl:products-updated"));
      }
    } catch {
      /* ignore transient error */
    }
  }

  function handleDragStart(event, item) {
    event.dataTransfer.setData("application/json", JSON.stringify(toPayload(item)));
    event.dataTransfer.effectAllowed = "copy";
  }

  function handleQuickAdd(item) {
    if (isReadOnly || !onQuickAdd) return;
    onQuickAdd(toPayload(item));
  }

  function toggleCategory(category) {
    setOpenCategories((prev) => {
      const nextOpen = !prev[category.id];
      if (nextOpen) {
        setOpenSubs((subPrev) => {
          const merged = { ...subPrev };
          (category.subcategories || []).forEach((s) => {
            if (merged[s.id] === undefined) merged[s.id] = true;
          });
          return merged;
        });
      }
      return { ...prev, [category.id]: nextOpen };
    });
  }

  function toggleSubcategory(subcategoryId) {
    setOpenSubs((prev) => ({ ...prev, [subcategoryId]: !prev[subcategoryId] }));
  }

  const matchesFilter = (item) => {
    if (filter === "leed") return Boolean(item.compliance_leed);
    if (filter === "fsc") return Boolean(item.compliance_fsc);
    if (filter === "fr") return Boolean(item.compliance_fr);
    if (filter === "custom") return Boolean(item.is_custom);
    return true;
  };

  const search = (searchText || "").toLowerCase().trim();

  const filteredCategories = useMemo(() => {
    return categories
      .map((cat) => ({
        ...cat,
        subcategories: (cat.subcategories || [])
          .map((sub) => ({
            ...sub,
            items: (sub.items || []).filter(matchesFilter),
          }))
          .filter((sub) => sub.items.length > 0),
      }))
      .filter((cat) => cat.subcategories.length > 0);
  }, [categories, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="panel-placeholder">Loading products...</div>;
  if (error)   return <div className="panel-placeholder">{error}</div>;

  function renderBadges(item) {
    const badges = [];
    if (item.compliance_leed) badges.push({ label: "LEED", cls: "ws-comp-badge--leed" });
    if (item.compliance_fsc)  badges.push({ label: "FSC",  cls: "ws-comp-badge--fsc" });
    if (item.compliance_fr)   badges.push({ label: "FR",   cls: "ws-comp-badge--fr" });
    if (item.is_custom)       badges.push({ label: "CUSTOM", cls: "ws-comp-badge--custom" });
    if (badges.length === 0 && !item.default_core_code) return null;
    return (
      <div className="ws-comp-badge-row">
        {badges.map((b) => (
          <span key={b.label} className={`ws-comp-badge ${b.cls}`}>{b.label}</span>
        ))}
        {item.default_core_code && (
          <span className="ws-comp-core">{item.default_core_code}</span>
        )}
      </div>
    );
  }

  function renderItem(item) {
    return (
      <div
        key={item.id}
        className="library-item ws-lib-item"
        draggable={!isReadOnly}
        onDragStart={(e) => handleDragStart(e, item)}
        onDoubleClick={() => handleQuickAdd(item)}
        title={isReadOnly ? "Read-only drawing" : "Drag onto paper space, or click + to place"}
      >
        <div className="ws-lib-item-main">
          <div className="library-item-name">{item.name}</div>
          <div className="library-item-code">
            {item.code} · {item.default_width}×{item.default_height}×{item.default_depth}
          </div>
          {renderBadges(item)}
        </div>
        <div className="ws-lib-item-actions">
          {!isReadOnly && item.is_custom && (
            confirmDelId === item.id ? (
              <button
                type="button"
                className="ws-lib-del-confirm"
                onClick={(e) => { e.stopPropagation(); handleDeleteCustom(item); }}
                title="Confirm delete custom preset"
              >
                Del?
              </button>
            ) : (
              <button
                type="button"
                className="ws-lib-del-btn"
                onClick={(e) => { e.stopPropagation(); setConfirmDelId(item.id); }}
                title={`Delete custom preset ${item.name}`}
                aria-label={`Delete ${item.name}`}
              >
                ×
              </button>
            )
          )}
          {!isReadOnly && (
            <button
              type="button"
              className="ws-lib-add-btn"
              onClick={(e) => { e.stopPropagation(); handleQuickAdd(item); }}
              title={`Add ${item.name} to paper space`}
              aria-label={`Add ${item.name}`}
            >
              +
            </button>
          )}
        </div>
      </div>
    );
  }

  const filterBar = (
    <div className="ws-lib-filters">
      {FILTER_OPTIONS.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`ws-lib-filter-btn${filter === opt.id ? " active" : ""}`}
          onClick={() => setFilter(opt.id)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );

  if (search || filter !== "all") {
    const matchingItems = filteredCategories.flatMap((category) =>
      category.subcategories.flatMap((sub) =>
        sub.items.filter((item) => {
          if (!search) return true;
          return (
            item.name.toLowerCase().includes(search) ||
            item.code.toLowerCase().includes(search) ||
            (item.default_core_code || "").toLowerCase().includes(search) ||
            category.name.toLowerCase().includes(search) ||
            sub.name.toLowerCase().includes(search)
          );
        })
      )
    );
    return (
      <div>
        {filterBar}
        {matchingItems.length === 0 ? (
          <div className="panel-placeholder">
            {filter === "custom"
              ? "No custom presets saved yet. Modify any placed cabinet and click Save as Preset."
              : "No matching products found."}
          </div>
        ) : (
          <div>{matchingItems.map(renderItem)}</div>
        )}
      </div>
    );
  }

  return (
    <div>
      {filterBar}
      <div className="ws-lib-hint">
        Drag a preset onto paper or click <strong>+</strong> to place.
      </div>
      {filteredCategories.map((category) => {
        const isCategoryOpen = Boolean(openCategories[category.id]);
        return (
          <div key={category.id} className="library-category">
            <button
              className="category-header"
              onClick={() => toggleCategory(category)}
            >
              <span>{category.name}</span>
              <span>{isCategoryOpen ? "−" : "+"}</span>
            </button>

            {isCategoryOpen && (
              <div className="category-items">
                {category.subcategories.map((sub) => {
                  const isSubOpen = Boolean(openSubs[sub.id]);
                  return (
                    <div key={sub.id} className="library-subcategory">
                      <button
                        className="subcategory-header"
                        onClick={() => toggleSubcategory(sub.id)}
                      >
                        <span>{sub.name}</span>
                        <span>{isSubOpen ? "−" : "+"}</span>
                      </button>

                      {isSubOpen && (
                        <div className="subcategory-items">
                          {sub.items.map(renderItem)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default ProductsPanel;