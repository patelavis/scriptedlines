// ─────────────────────────────────────────────────────────────
// cadcraft/CadIcons.jsx
// Crisp vector CAD icons modeled on the steel-blue drafting
// icon language of CADCraft Online (stroke #5da9ff / #d8e1ec
// with amber #f5a65b geometric snap nodes).
// ─────────────────────────────────────────────────────────────

const B = "#6bb5ff";
const A = "#f5a65b";
const W = "#dce3ec";

export function CadIcon({ name, size = 18, className = "" }) {
  const s = { width: size, height: size, flexShrink: 0 };

  switch (name) {
    /* ── Quick Access & Navigation ── */
    case "back":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M12.5 4.5L7 10l5.5 5.5" />
        </svg>
      );
    case "newDoc":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M5 3h6l4 4v10H5z" />
          <path d="M11 3v4h4" />
        </svg>
      );
    case "open":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M2.5 5.5h5l1.5 2h8.5v8.5H2.5z" />
        </svg>
      );
    case "save":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M3.5 3.5h10l3 3v10h-13z" />
          <path d="M6.5 3.5v4h6v-4" />
          <rect x="6.5" y="11" width="7" height="5.5" />
        </svg>
      );
    case "exportDxf":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M10 3.5v9" />
          <path d="M6.5 9l3.5 3.5L13.5 9" />
          <path d="M4 15.5h12" />
        </svg>
      );
    case "exportSvg":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <rect x="3" y="4" width="14" height="12" rx="1.5" />
          <circle cx="7.5" cy="8.5" r="1.5" />
          <path d="M4 14.5l4-3.5 3 2.5 3-3 2 2" />
        </svg>
      );
    case "print":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M5.5 7V3.5h9V7" />
          <rect x="3" y="7" width="14" height="6.5" rx="1" />
          <rect x="5.5" y="11.5" width="9" height="5" fill="#2d3540" />
        </svg>
      );
    case "undo":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M7.5 6H4v3.5" />
          <path d="M4.5 9.2A5.8 5.8 0 1 1 6 14" />
        </svg>
      );
    case "redo":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M12.5 6H16v3.5" />
          <path d="M15.5 9.2A5.8 5.8 0 1 0 14 14" />
        </svg>
      );
    case "zoomExtents":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <circle cx="9" cy="9" r="5" />
          <path d="M12.8 12.8L17 17" />
          <path d="M9 6.8v4.4M6.8 9h4.4" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M10 3L2.5 7l7.5 4 7.5-4z" />
          <path d="M2.5 10.5L10 14.5l7.5-4" />
          <path d="M2.5 13.8L10 17.8l7.5-4" />
        </svg>
      );
    case "products":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <rect x="3" y="3.5" width="14" height="13" rx="1" />
          <path d="M10 3.5v13M3 13.5h14" />
          <path d="M8 7.5v2M12 7.5v2" />
        </svg>
      );
    case "ai":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M10 2.5l1.8 4.9 4.9 1.8-4.9 1.8L10 15.9l-1.8-4.9-4.9-1.8 4.9-1.8z" />
        </svg>
      );
    case "fullscreen":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M3.5 8V3.5H8M12 3.5h4.5V8M16.5 12v4.5H12M8 16.5H3.5V12" />
        </svg>
      );
    case "importDrawing":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M3 4.5h9l3 3v8H3z" />
          <path d="M9.5 10.5H17M14.5 8l2.5 2.5-2.5 2.5" />
        </svg>
      );
    case "help":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <circle cx="10" cy="10" r="7" />
          <path d="M7.8 7.8a2.3 2.3 0 1 1 3.3 2.1c-.7.3-1.1.7-1.1 1.4v.4" />
          <circle cx="10" cy="14.2" r="0.6" fill="currentColor" />
        </svg>
      );
    case "home":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M3.5 9.5L10 4l6.5 5.5" />
          <path d="M5.5 8.8V16h9V8.8" />
        </svg>
      );
    case "plus":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" style={s} className={className}>
          <path d="M10 4.5v11M4.5 10h11" />
        </svg>
      );
    case "list":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" style={s} className={className}>
          <path d="M4 5.5h12M4 10h12M4 14.5h12" />
        </svg>
      );

    /* ── Drafting Tool Palette Icons (CADCraft Blue + Amber Nodes) ── */
    case "select":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={W} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M6 3.5l12 8.2-5.4 1 3.1 6-2.2 1.1-3.1-6-4.4 3.5z" fill={B} fillOpacity="0.25" stroke={B} />
        </svg>
      );
    case "pan":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M8 11V6.5a1.2 1.2 0 1 1 2.4 0V10M10.4 10V5a1.2 1.2 0 1 1 2.4 0v5M12.8 10V6a1.2 1.2 0 1 1 2.4 0v5M15.2 11V8.5a1.2 1.2 0 1 1 2.4 0v5.5a5 5 0 0 1-5 5H11a4.5 4.5 0 0 1-3.8-2.1l-2.6-4.1a1.2 1.2 0 0 1 1.9-1.4L8 13" />
        </svg>
      );
    case "line":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <line x1="5" y1="19" x2="19" y2="5" stroke={B} strokeWidth="2" strokeLinecap="round" />
          <circle cx="5" cy="19" r="2.2" fill={A} />
          <circle cx="19" cy="5" r="2.2" fill={A} />
        </svg>
      );
    case "polyline":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <polyline points="4,17 9,7 15,15 20,6" stroke={B} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="4" cy="17" r="2" fill={A} />
          <circle cx="9" cy="7" r="2" fill={A} />
          <circle cx="15" cy="15" r="2" fill={A} />
          <circle cx="20" cy="6" r="2" fill={A} />
        </svg>
      );
    case "circle":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <circle cx="12" cy="12" r="7.5" stroke={B} strokeWidth="1.9" />
          <circle cx="12" cy="12" r="2" fill={A} />
          <circle cx="17.3" cy="6.7" r="1.8" fill={A} />
        </svg>
      );
    case "arc":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <path d="M5 17a9.5 9.5 0 0 1 14-10" stroke={B} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="5" cy="17" r="2" fill={A} />
          <circle cx="11.2" cy="7.6" r="1.7" fill={A} />
          <circle cx="19" cy="7" r="2" fill={A} />
        </svg>
      );
    case "rect":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <rect x="4.5" y="6.5" width="15" height="11" stroke={B} strokeWidth="1.9" />
          <circle cx="4.5" cy="6.5" r="1.8" fill={A} />
          <circle cx="19.5" cy="17.5" r="1.8" fill={A} />
        </svg>
      );
    case "ellipse":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <ellipse cx="12" cy="12" rx="8.5" ry="5" stroke={B} strokeWidth="1.8" />
          <circle cx="12" cy="12" r="1.6" fill={A} />
        </svg>
      );
    case "hatch":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <rect x="4" y="4" width="16" height="16" stroke={W} strokeWidth="1.4" fill="#2c4969" fillOpacity="0.45" />
          <path d="M4 10L10 4M4 16L16 4M6 20L20 6M12 20L20 12" stroke={B} strokeWidth="1.3" />
        </svg>
      );
    case "point":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <path d="M12 5v14M5 12h14" stroke={B} strokeWidth="1.5" />
          <circle cx="12" cy="12" r="2.6" fill={A} />
        </svg>
      );
    case "block":
      return (
        <svg viewBox="0 0 24 24" fill="none" style={s} className={className}>
          <path d="M12 3.5l7.5 4v9l-7.5 4-7.5-4v-9z" stroke={W} strokeWidth="1.4" fill={B} fillOpacity="0.18" />
          <path d="M4.5 7.5L12 11.5l7.5-4M12 11.5v9" stroke={B} strokeWidth="1.4" />
          <circle cx="17.5" cy="5.5" r="2" fill={A} />
        </svg>
      );
    case "move":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={B} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M12 3v18M3 12h18" />
          <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
        </svg>
      );
    case "copy":
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.6" style={s} className={className}>
          <rect x="4" y="4" width="10" height="10" stroke={W} />
          <rect x="10" y="10" width="10" height="10" stroke={B} fill="#253548" fillOpacity="0.7" />
        </svg>
      );
    case "rotate":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={B} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M18.5 11A6.5 6.5 0 1 1 12 5.5c2 0 3.7.9 4.9 2.3" />
          <path d="M17.2 4.5v3.6h-3.6" />
        </svg>
      );
    case "scale":
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" style={s} className={className}>
          <rect x="4" y="11" width="9" height="9" stroke={W} />
          <rect x="4" y="4" width="16" height="16" stroke={B} strokeDasharray="2.5 2" />
          <path d="M13 11l6-6M15.5 5H19v3.5" stroke={A} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "mirror":
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" style={s} className={className}>
          <line x1="12" y1="3" x2="12" y2="21" stroke={A} strokeDasharray="2.5 2" />
          <polygon points="9.5,6 3.5,17 9.5,17" stroke={W} />
          <polygon points="14.5,6 20.5,17 14.5,17" stroke={B} fill={B} fillOpacity="0.2" />
        </svg>
      );
    case "offset":
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.6" style={s} className={className}>
          <path d="M5 19V7a2 2 0 0 1 2-2h12" stroke={W} />
          <path d="M10 19v-7a2 2 0 0 1 2-2h7" stroke={B} />
        </svg>
      );
    case "array":
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" style={s} className={className}>
          <rect x="4" y="4" width="6" height="6" stroke={A} />
          <rect x="14" y="4" width="6" height="6" stroke={B} />
          <rect x="4" y="14" width="6" height="6" stroke={B} />
          <rect x="14" y="14" width="6" height="6" stroke={B} />
        </svg>
      );
    case "erase":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={W} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M4.5 14.5L13 6l6.5 6.5-5.5 5.5H8z" fill={B} fillOpacity="0.16" />
          <path d="M4 19h16" stroke={A} />
        </svg>
      );
    case "text":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={W} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M6 19l6-14 6 14" />
          <path d="M8.5 14h7" stroke={B} />
        </svg>
      );
    case "dim":
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.5" strokeLinecap="round" style={s} className={className}>
          <line x1="5" y1="6" x2="5" y2="18" stroke={W} />
          <line x1="19" y1="6" x2="19" y2="18" stroke={W} />
          <line x1="5" y1="12" x2="19" y2="12" stroke={B} />
          <path d="M8 10l-3 2 3 2M16 10l3 2-3 2" stroke={B} strokeLinejoin="round" />
        </svg>
      );

    /* ── Status Bar Toggle Icons ── */
    case "grid":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" style={s} className={className}>
          <path d="M2.5 6h13M2.5 12h13M6 2.5v13M12 2.5v13" />
        </svg>
      );
    case "snap":
      return (
        <svg viewBox="0 0 18 18" fill="currentColor" style={s} className={className}>
          <circle cx="4.5" cy="4.5" r="1.4" />
          <circle cx="9" cy="4.5" r="1.4" />
          <circle cx="13.5" cy="4.5" r="1.4" />
          <circle cx="4.5" cy="9" r="1.4" />
          <circle cx="9" cy="9" r="1.4" />
          <circle cx="13.5" cy="9" r="1.4" />
          <circle cx="4.5" cy="13.5" r="1.4" />
          <circle cx="9" cy="13.5" r="1.4" />
          <circle cx="13.5" cy="13.5" r="1.4" />
        </svg>
      );
    case "ortho":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" style={s} className={className}>
          <path d="M4 3v11h11" />
          <path d="M4 10h4v4" strokeWidth="1.1" />
        </svg>
      );
    case "osnap":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" style={s} className={className}>
          <rect x="4" y="4" width="10" height="10" />
          <circle cx="4" cy="4" r="1.4" fill="currentColor" />
          <circle cx="14" cy="14" r="1.4" fill="currentColor" />
        </svg>
      );
    case "eye":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" style={s} className={className}>
          <path d="M1.8 9S4.5 4.2 9 4.2 16.2 9 16.2 9s-2.7 4.8-7.2 4.8S1.8 9 1.8 9z" />
          <circle cx="9" cy="9" r="2.2" />
        </svg>
      );
    case "eyeOff":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" style={s} className={className}>
          <path d="M3 3l12 12" />
          <path d="M6.2 5.2A7 7 0 0 1 9 4.6c4.5 0 7.2 4.4 7.2 4.4a12 12 0 0 1-2.5 2.9" />
          <path d="M11.6 13.4A6.8 6.8 0 0 1 9 13.9C4.5 13.9 1.8 9 1.8 9a12.5 12.5 0 0 1 2.7-3.2" />
        </svg>
      );
    case "lock":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" style={s} className={className}>
          <rect x="4" y="8" width="10" height="7" rx="1" />
          <path d="M6.5 8V6a2.5 2.5 0 0 1 5 0v2" />
        </svg>
      );
    case "unlock":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" style={s} className={className}>
          <rect x="4" y="8" width="10" height="7" rx="1" />
          <path d="M6.5 8V6a2.5 2.5 0 0 1 4.6-1.3" />
        </svg>
      );
    case "trash":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" style={s} className={className}>
          <path d="M3.5 5h11M7 5V3.2h4V5M5 5l.7 9.8h6.6L13 5" />
        </svg>
      );
    case "panelLeft":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" style={s} className={className}>
          <rect x="2.5" y="3" width="13" height="12" rx="1" />
          <line x1="6.8" y1="3" x2="6.8" y2="15" />
        </svg>
      );
    case "panelRight":
      return (
        <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" style={s} className={className}>
          <rect x="2.5" y="3" width="13" height="12" rx="1" />
          <line x1="11.2" y1="3" x2="11.2" y2="15" />
        </svg>
      );
    case "chevronDown":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M4 6l4 4 4-4" />
        </svg>
      );
    case "chevronUp":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M4 10l4-4 4 4" />
        </svg>
      );
    case "chevronRight":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M6 4l4 4-4 4" />
        </svg>
      );
    case "check":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={s} className={className}>
          <path d="M3.5 8.5l3 3 6-6.5" />
        </svg>
      );
    case "close":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" style={s} className={className}>
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      );
    default:
      return null;
  }
}
