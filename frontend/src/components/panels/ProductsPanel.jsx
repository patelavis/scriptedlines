import { useState, useEffect } from "react";
import { apiFetch } from "../../api/client.js";

function toPayload(item) {
  return {
    id:             item.id,
    code:           item.code,
    name:           item.name,
    type:           "product",
    svg_type:       item.svg_type,
    category:       item.category,
    subcategory:    item.subcategory,
    defaultWidth:   item.default_width,
    defaultHeight:  item.default_height,
    defaultDepth:   item.default_depth,
    defaultDoors:   item.default_doors,
    defaultDrawers: item.default_drawers,
    defaultShelves: item.default_shelves,
  };
}

function ProductsPanel({ searchText, onQuickAdd, isReadOnly }) {
  const [categories,      setCategories]      = useState([]);
  const [loading,         setLoading]         = useState(true);
  const [error,           setError]           = useState(null);
  const [openCategories,  setOpenCategories]  = useState({});
  const [openSubs,        setOpenSubs]        = useState({});

  useEffect(() => {
    let cancelled = false;
    apiFetch("/products")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const cats = data.categories || [];
        setCategories(cats);
        // Auto-open the first category and its subcategories so presets are immediately ready
        if (cats.length > 0) {
          const first = cats[0];
          setOpenCategories({ [first.id]: true });
          const subState = {};
          (first.subcategories || []).forEach((s) => { subState[s.id] = true; });
          setOpenSubs(subState);
        }
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Could not load products.");
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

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

  if (loading) return <div className="panel-placeholder">Loading products...</div>;
  if (error)   return <div className="panel-placeholder">{error}</div>;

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
        </div>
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
    );
  }

  const search = searchText.toLowerCase().trim();
  if (search) {
    const matchingItems = categories.flatMap((category) =>
      category.subcategories.flatMap((sub) =>
        sub.items.filter((item) =>
          item.name.toLowerCase().includes(search) ||
          item.code.toLowerCase().includes(search) ||
          category.name.toLowerCase().includes(search)
        )
      )
    );
    if (matchingItems.length === 0) {
      return <div className="panel-placeholder">No products found.</div>;
    }
    return <div>{matchingItems.map(renderItem)}</div>;
  }

  return (
    <div>
      <div className="ws-lib-hint">
        Drag a preset onto paper or click <strong>+</strong> to place.
      </div>
      {categories.map((category) => {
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