// ─────────────────────────────────────────────────────────────
// ProductGraphic.jsx
// Architectural CAD SVG linework renderer for millwork products
// Supports Elevation, Plan, and Section views at paper mm scale.
// ─────────────────────────────────────────────────────────────

import { getProductPaperBounds } from "../utils/drawingScale.js";

const STROKE = "#1f2937";
const STROKE_FINE = "#64748b";
const STROKE_DASH = "#94a3b8";

function renderElevationBody(product, w, h) {
  const type = product.svg_type || "base_door";
  const doors = Number(product.doors) || 0;
  const drawers = Number(product.drawers) || 0;
  const shelves = Number(product.shelves) || 0;
  const isBase = type === "base_door" || type === "base_drawer" || type === "sink_base" || type === "tall_door";
  const isCounter = type === "countertop";

  const toeKickH = isBase ? Math.min(h * 0.115, 5.2) : 0;
  const bodyH = Math.max(h - toeKickH, 1);
  const pad = Math.min(w, bodyH) * 0.06;
  const innerW = Math.max(w - pad * 2, 0.5);
  const innerH = Math.max(bodyH - pad * 2, 0.5);

  const elements = [];

  if (isCounter) {
    elements.push(
      <rect key="ct-fill" x={0} y={0} width={w} height={h} fill="#e2e8f0" stroke={STROKE} strokeWidth="0.35" />,
      <line key="ct-mid" x1={0} y1={h * 0.35} x2={w} y2={h * 0.35} stroke={STROKE_FINE} strokeWidth="0.18" />
    );
    return elements;
  }

  // Main carcass outline
  elements.push(
    <rect
      key="carcass"
      x={0}
      y={0}
      width={w}
      height={bodyH}
      fill={type === "upper_door" ? "#f8fafc" : "#f1f5f9"}
      stroke={STROKE}
      strokeWidth="0.35"
    />
  );

  // Toe-kick base
  if (toeKickH > 0) {
    elements.push(
      <rect
        key="toekick"
        x={0}
        y={bodyH}
        width={w}
        height={toeKickH}
        fill="#cbd5e1"
        stroke={STROKE}
        strokeWidth="0.3"
      />
    );
  }

  // Sink base apron
  if (type === "sink_base") {
    const apronH = bodyH * 0.18;
    elements.push(
      <rect
        key="apron"
        x={pad}
        y={pad}
        width={innerW}
        height={apronH}
        fill="none"
        stroke={STROKE_FINE}
        strokeWidth="0.22"
      />
    );
    const dCount = Math.max(doors, 2);
    const dw = innerW / dCount;
    const dh = Math.max(bodyH - pad * 2.5 - apronH, 1);
    const dy = pad * 1.5 + apronH;
    for (let i = 0; i < dCount; i++) {
      const dx = pad + i * dw;
      const hingeRight = i === dCount - 1 && dCount > 1;
      elements.push(
        <g key={`sd-${i}`}>
          <rect x={dx} y={dy} width={dw - 0.25} height={dh} fill="#ffffff" stroke={STROKE} strokeWidth="0.25" />
          <line
            x1={hingeRight ? dx + dw - 0.25 : dx}
            y1={dy}
            x2={hingeRight ? dx : dx + dw - 0.25}
            y2={dy + dh / 2}
            stroke={STROKE_DASH}
            strokeWidth="0.16"
            strokeDasharray="1.2 0.8"
          />
          <line
            x1={hingeRight ? dx : dx + dw - 0.25}
            y1={dy + dh / 2}
            x2={hingeRight ? dx + dw - 0.25 : dx}
            y2={dy + dh}
            stroke={STROKE_DASH}
            strokeWidth="0.16"
            strokeDasharray="1.2 0.8"
          />
          {/* Pull */}
          <line
            x1={hingeRight ? dx + Math.min(1.4, dw * 0.2) : dx + dw - 0.25 - Math.min(1.4, dw * 0.2)}
            y1={dy + 1.5}
            x2={hingeRight ? dx + Math.min(1.4, dw * 0.2) : dx + dw - 0.25 - Math.min(1.4, dw * 0.2)}
            y2={dy + Math.min(6, dh * 0.28)}
            stroke={STROKE}
            strokeWidth="0.32"
            strokeLinecap="round"
          />
        </g>
      );
    }
    return elements;
  }

  // Drawer stack
  if (drawers > 0 && doors === 0) {
    const gap = 0.45;
    const drH = (innerH - gap * (drawers - 1)) / drawers;
    for (let i = 0; i < drawers; i++) {
      const y = pad + i * (drH + gap);
      elements.push(
        <g key={`dr-${i}`}>
          <rect x={pad} y={y} width={innerW} height={drH} fill="#ffffff" stroke={STROKE} strokeWidth="0.25" />
          <line
            x1={w * 0.5 - Math.min(4, innerW * 0.22)}
            y1={y + Math.min(drH * 0.4, 3)}
            x2={w * 0.5 + Math.min(4, innerW * 0.22)}
            y2={y + Math.min(drH * 0.4, 3)}
            stroke={STROKE}
            strokeWidth="0.34"
            strokeLinecap="round"
          />
        </g>
      );
    }
    return elements;
  }

  // Adjustable shelf dashed lines behind doors
  if (shelves > 0) {
    for (let i = 1; i <= shelves; i++) {
      const sy = pad + (innerH / (shelves + 1)) * i;
      elements.push(
        <line
          key={`sh-${i}`}
          x1={pad}
          y1={sy}
          x2={w - pad}
          y2={sy}
          stroke={STROKE_DASH}
          strokeWidth="0.16"
          strokeDasharray="1.4 1"
        />
      );
    }
  }

  // Hinged doors
  if (doors > 0) {
    const gap = 0.4;
    const dw = (innerW - gap * (doors - 1)) / doors;
    const pullTop = type === "upper_door" ? pad + innerH - Math.min(6, innerH * 0.28) : pad + Math.min(2, innerH * 0.08);
    const pullBot = type === "upper_door" ? pad + innerH - 1.5 : pad + Math.min(7, innerH * 0.24);
    for (let i = 0; i < doors; i++) {
      const dx = pad + i * (dw + gap);
      const hingeRight = doors === 1 ? product.hinge_side === "R" : i % 2 === 1;
      const pullX = hingeRight ? dx + Math.min(1.5, dw * 0.2) : dx + dw - Math.min(1.5, dw * 0.2);
      elements.push(
        <g key={`d-${i}`}>
          <rect x={dx} y={pad} width={dw} height={innerH} fill="rgba(255,255,255,0.72)" stroke={STROKE} strokeWidth="0.25" />
          <line
            x1={hingeRight ? dx + dw : dx}
            y1={pad}
            x2={hingeRight ? dx : dx + dw}
            y2={pad + innerH / 2}
            stroke={STROKE_DASH}
            strokeWidth="0.16"
            strokeDasharray="1.4 1"
          />
          <line
            x1={hingeRight ? dx : dx + dw}
            y1={pad + innerH / 2}
            x2={hingeRight ? dx + dw : dx}
            y2={pad + innerH}
            stroke={STROKE_DASH}
            strokeWidth="0.16"
            strokeDasharray="1.4 1"
          />
          <line x1={pullX} y1={pullTop} x2={pullX} y2={pullBot} stroke={STROKE} strokeWidth="0.34" strokeLinecap="round" />
        </g>
      );
    }
  }

  return elements;
}

function renderPlanBody(product, w, d) {
  const type = product.svg_type || "base_door";
  const doors = Number(product.doors) || 0;
  const isCounter = type === "countertop";
  const isUpper = type === "upper_door";
  const elements = [
    <rect
      key="plan-box"
      x={0}
      y={0}
      width={w}
      height={d}
      fill={isCounter ? "#e2e8f0" : isUpper ? "rgba(241,245,249,0.5)" : "#f8fafc"}
      stroke={STROKE}
      strokeWidth={isUpper ? "0.28" : "0.35"}
      strokeDasharray={isUpper ? "1.6 1" : undefined}
    />,
    <line key="plan-front" x1={0} y1={d - 1} x2={w} y2={d - 1} stroke={STROKE_FINE} strokeWidth="0.22" />,
  ];

  // Subtle door swing arcs on plan view
  if (doors > 0 && !isCounter && !isUpper) {
    const dw = w / doors;
    const arcR = Math.min(dw * 0.65, d * 0.55);
    for (let i = 0; i < doors; i++) {
      const hingeX = doors === 1 ? (product.hinge_side === "R" ? w : 0) : i % 2 === 1 ? (i + 1) * dw : i * dw;
      const dir = doors === 1 ? (product.hinge_side === "R" ? -1 : 1) : i % 2 === 1 ? -1 : 1;
      elements.push(
        <line
          key={`pdoor-${i}`}
          x1={hingeX}
          y1={d}
          x2={hingeX + dir * arcR * 0.35}
          y2={d + arcR * 0.7}
          stroke={STROKE_DASH}
          strokeWidth="0.18"
        />
      );
    }
  }
  return elements;
}

function renderSectionBody(product, d, h) {
  const type = product.svg_type || "base_door";
  const isBase = type === "base_door" || type === "base_drawer" || type === "sink_base" || type === "tall_door";
  const toeKickH = isBase ? Math.min(h * 0.115, 5.2) : 0;
  const bodyH = Math.max(h - toeKickH, 1);
  const t = 1; // panel thickness visual in paper mm
  const shelves = Number(product.shelves) || 0;
  const elements = [
    <rect key="sec-shell" x={0} y={0} width={d} height={bodyH} fill="#f1f5f9" stroke={STROKE} strokeWidth="0.35" />,
    <rect key="sec-back" x={0.4} y={0} width={0.4} height={bodyH} fill="#94a3b8" />,
    <rect key="sec-top" x={0} y={0} width={d} height={t} fill="#cbd5e1" stroke={STROKE} strokeWidth="0.18" />,
    <rect key="sec-bot" x={0} y={bodyH - t} width={d} height={t} fill="#cbd5e1" stroke={STROKE} strokeWidth="0.18" />,
    <rect key="sec-front" x={d - t} y={0.3} width={t} height={Math.max(bodyH - 0.6, 1)} fill="#ffffff" stroke={STROKE} strokeWidth="0.24" />,
  ];

  if (toeKickH > 0) {
    elements.push(
      <rect key="sec-tk" x={0} y={bodyH} width={Math.max(d - 3.5, d * 0.75)} height={toeKickH} fill="#cbd5e1" stroke={STROKE} strokeWidth="0.25" />
    );
  }

  for (let i = 1; i <= shelves; i++) {
    const sy = (bodyH / (shelves + 1)) * i;
    elements.push(
      <rect key={`sec-sh-${i}`} x={0.9} y={sy - 0.45} width={Math.max(d - 2.3, 1)} height={0.9} fill="#e2e8f0" stroke={STROKE} strokeWidth="0.16" />
    );
  }
  return elements;
}

export default function ProductGraphic({
  product,
  viewMode,
  scaleStr,
  isSelected,
  isReadOnly,
  onMouseDown,
  onResizeStart,
}) {
  const { widthMm, heightMm, realW, realH } = getProductPaperBounds(product, viewMode, scaleStr);
  const w = Math.max(widthMm, 6);
  const h = Math.max(heightMm, 4);
  const x = Number(product.x) || 40;
  const y = Number(product.y) || 40;
  const rotation = Number(product.rotation) || 0;
  const cx = w / 2;
  const cy = h / 2;

  const fontSize = Math.max(2.1, Math.min(3.4, w * 0.08));
  const codeText = product.instance_code || product.product_code || "";
  const labelText = product.label || product.product_name || product.name || "";
  const dimText = `${Math.round(realW)} × ${Math.round(realH)}`;
  const compTags = [
    product.compliance_leed ? "LEED" : null,
    product.compliance_fsc ? "FSC" : null,
    product.compliance_fr ? "FR" : null,
  ].filter(Boolean);
  const compText = compTags.join(" · ");
  const compColor = product.compliance_fr ? "#b91c1c" : product.compliance_leed ? "#047857" : "#1d4ed8";
  const compBg = product.compliance_fr ? "#fef2f2" : product.compliance_leed ? "#ecfdf5" : "#eff6ff";

  return (
    <g
      transform={`translate(${x} ${y}) rotate(${rotation} ${cx} ${cy})`}
      onMouseDown={onMouseDown}
      style={{ cursor: isReadOnly ? "pointer" : "move" }}
    >
      {viewMode === "plan"
        ? renderPlanBody(product, w, h)
        : viewMode === "section"
          ? renderSectionBody(product, w, h)
          : renderElevationBody(product, w, h)}

      {/* Compliance badge tag */}
      {compText && (
        <g style={{ pointerEvents: "none" }}>
          <rect
            x={1.2}
            y={h >= 12 ? 1.2 : -3.4}
            width={Math.min(w - 2.4, compText.length * 1.35 + 2.2)}
            height={2.8}
            rx={0.6}
            fill={compBg}
            stroke={compColor}
            strokeWidth="0.18"
          />
          <text
            x={1.2 + Math.min(w - 2.4, compText.length * 1.35 + 2.2) / 2}
            y={(h >= 12 ? 1.2 : -3.4) + 1.45}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={1.55}
            fontWeight="700"
            fill={compColor}
            style={{ userSelect: "none" }}
          >
            {compText}
          </text>
        </g>
      )}

      {/* Code & label inside product */}
      {product.show_product_code !== false && codeText && (
        <text
          x={w / 2}
          y={h / 2 - (product.show_label !== false ? fontSize * 0.45 : 0)}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={fontSize}
          fontWeight="700"
          fill="#0f172a"
          style={{ pointerEvents: "none", userSelect: "none" }}
        >
          {codeText}
        </text>
      )}
      {product.show_label !== false && labelText && h >= 10 && (
        <text
          x={w / 2}
          y={h / 2 + fontSize * 0.9}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={Math.max(1.7, fontSize * 0.72)}
          fill="#475569"
          style={{ pointerEvents: "none", userSelect: "none" }}
        >
          {labelText.length > 18 ? `${labelText.slice(0, 16)}…` : labelText}
        </text>
      )}

      {/* Overall dimension annotation below/right */}
      {product.show_dimensions !== false && (
        <text
          x={w / 2}
          y={h + 3.6}
          textAnchor="middle"
          fontSize={2.2}
          fill="#334155"
          style={{ pointerEvents: "none", userSelect: "none" }}
        >
          {dimText} mm
        </text>
      )}

      {/* Selection highlight & resize handle */}
      {isSelected && (
        <g>
          <rect
            x={-1.2}
            y={-1.2}
            width={w + 2.4}
            height={h + 2.4}
            fill="none"
            stroke="#2563eb"
            strokeWidth="0.55"
            strokeDasharray="1.8 1.2"
            style={{ pointerEvents: "none" }}
          />
          {!isReadOnly && (
            <rect
              x={w + 0.1}
              y={h + 0.1}
              width={3.2}
              height={3.2}
              rx={0.4}
              fill="#2563eb"
              stroke="#ffffff"
              strokeWidth="0.4"
              style={{ cursor: "nwse-resize" }}
              onMouseDown={(e) => {
                e.stopPropagation();
                if (onResizeStart) onResizeStart(e, product);
              }}
            />
          )}
        </g>
      )}
    </g>
  );
}
