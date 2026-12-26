// ─────────────────────────────────────────────────────────────
// WALLS PANEL
// Displays wall types available to place on the drawing.
// Currently a placeholder — data will come from the database.
// Built with the same pattern as ProductsPanel so the swap
// to real data requires zero structural changes.
// ─────────────────────────────────────────────────────────────

function WallsPanel({ searchText, onActivateWallTool, isReadOnly }) {
  const presets = [
    { id: "w_ext", name: "Standard Interior Wall", desc: "Click & drag on paper space" },
  ].filter((w) => !searchText || w.name.toLowerCase().includes(searchText.toLowerCase()));

  return (
    <div>
      <div className="ws-lib-hint">
        Use the Wall tool to sketch room backdrop walls on the sheet.
      </div>
      {presets.map((w) => (
        <div key={w.id} className="library-item ws-lib-item">
          <div className="ws-lib-item-main">
            <div className="library-item-name">{w.name}</div>
            <div className="library-item-code">{w.desc}</div>
          </div>
          {!isReadOnly && (
            <button
              type="button"
              className="ws-lib-add-btn"
              onClick={() => onActivateWallTool && onActivateWallTool()}
              title="Activate Draw Wall tool"
            >
              Draw
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export default WallsPanel;