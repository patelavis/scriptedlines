// ─────────────────────────────────────────────────────────────
// ClientReviewPage.jsx — Public shareable portal /client-review/:token
// No login required. Renders safe React SVG preview of the frozen
// CADCraft snapshot, compliance badges (LEED/FSC/FR/CARB P2),
// client feedback form, and Approve / Request Changes actions.
// ─────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { API_BASE } from "../api/client.js";
import { getDrawingExtents, getEntityColor, getEntityLinetype } from "../components/cadcraft/geometry.js";
import "./ClientReviewPage.css";

function SafeSvgPreview({ entities = [], layers = [] }) {
  const { viewBox, visible } = useMemo(() => {
    const ext = getDrawingExtents(entities);
    const pad = Math.max(200, Math.max(ext.maxX - ext.minX, ext.maxY - ext.minY) * 0.1);
    const vx = ext.minX - pad;
    const vy = -(ext.maxY + pad);
    const vw = Math.max(400, ext.maxX - ext.minX + pad * 2);
    const vh = Math.max(300, ext.maxY - ext.minY + pad * 2);
    const vis = new Set(layers.filter((l) => l.visible !== false && !l.frozen).map((l) => l.name));
    return { viewBox: `${vx} ${vy} ${vw} ${vh}`, visible: vis };
  }, [entities, layers]);

  const strokeFor = (e) => {
    const c = getEntityColor(e, layers);
    return c === "#ffffff" || c === "#e5e7eb" ? "#0f172a" : c;
  };
  const dashFor = (e) => {
    const lt = getEntityLinetype(e, layers);
    if (lt === "dashed" || lt === "hidden") return "40 24";
    if (lt === "center") return "60 18 12 18";
    return undefined;
  };

  if (!entities.length) {
    return <div className="cr-empty-svg">No drafted geometry included in this revision snapshot.</div>;
  }

  return (
    <svg className="cr-svg" viewBox={viewBox} xmlns="http://www.w3.org/2000/svg">
      {entities.map((e) => {
        if (layers.length && !visible.has(e.layer)) return null;
        const stroke = strokeFor(e);
        const dash = dashFor(e);
        if (e.type === "line" || e.type === "dim") {
          const mx = (e.x1 + e.x2) / 2;
          const my = -(e.y1 + e.y2) / 2 - 28;
          const lbl = e.text || `${Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1))} mm`;
          return (
            <g key={e.id}>
              <line x1={e.x1} y1={-e.y1} x2={e.x2} y2={-e.y2} stroke={stroke} strokeWidth={12} strokeDasharray={dash} />
              {e.type === "dim" && (
                <text x={mx} y={my} fill={stroke} fontSize={72} fontFamily="monospace" textAnchor="middle">
                  {lbl}
                </text>
              )}
            </g>
          );
        }
        if (e.type === "rect" || e.type === "hatch") {
          return (
            <rect
              key={e.id}
              x={e.x}
              y={-(e.y + e.height)}
              width={e.width}
              height={e.height}
              fill={e.type === "hatch" ? "rgba(100,116,139,0.18)" : "none"}
              stroke={stroke}
              strokeWidth={12}
              strokeDasharray={dash}
            />
          );
        }
        if (e.type === "circle") {
          return <circle key={e.id} cx={e.cx} cy={-e.cy} r={e.r} fill="none" stroke={stroke} strokeWidth={12} strokeDasharray={dash} />;
        }
        if (e.type === "ellipse") {
          return <ellipse key={e.id} cx={e.cx} cy={-e.cy} rx={e.rx} ry={e.ry} fill="none" stroke={stroke} strokeWidth={12} strokeDasharray={dash} />;
        }
        if (e.type === "polyline" && e.points?.length) {
          const pts = e.points.map((p) => `${p.x},${-p.y}`).join(" ");
          return e.closed ? (
            <polygon key={e.id} points={pts} fill="none" stroke={stroke} strokeWidth={12} strokeDasharray={dash} />
          ) : (
            <polyline key={e.id} points={pts} fill="none" stroke={stroke} strokeWidth={12} strokeDasharray={dash} />
          );
        }
        if (e.type === "text") {
          return (
            <text key={e.id} x={e.x} y={-e.y} fill={stroke} fontSize={e.size || 80} fontFamily="monospace" textAnchor={e.align === "center" ? "middle" : "start"}>
              {e.text}
            </text>
          );
        }
        return null;
      })}
    </svg>
  );
}

export default function ClientReviewPage() {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pkg, setPkg] = useState(null);
  const [feedback, setFeedback] = useState([]);

  const [author, setAuthor] = useState("");
  const [comment, setComment] = useState("");
  const [signerName, setSignerName] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/client-review/${token}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.detail || "Review link is invalid or expired.");
      } else {
        setPkg(json.package);
        setFeedback(json.feedback || []);
        setAuthor((prev) => prev || json.package.client_name || "");
        setSignerName((prev) => prev || json.package.client_name || "");
      }
    } catch {
      setError("Could not load review package.");
    }
    setLoading(false);
  }, [token]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/client-review/${token}`);
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setError(json.detail || "Review link is invalid or expired.");
        } else {
          setPkg(json.package);
          setFeedback(json.feedback || []);
          setAuthor((prev) => prev || json.package.client_name || "");
          setSignerName((prev) => prev || json.package.client_name || "");
        }
      } catch {
        if (active) setError("Could not load review package.");
      }
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [token]);

  const submitFeedback = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    const res = await fetch(`${API_BASE}/client-review/${token}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ author: author.trim() || "Client", comment: comment.trim() }),
    });
    if (res.ok) {
      setComment("");
      setStatusMsg("Your feedback was sent to the drafting team.");
      load();
    }
  };

  const submitDecision = async (decision) => {
    const res = await fetch(`${API_BASE}/client-review/${token}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        signer_name: signerName.trim() || pkg?.client_name || "Client",
        note: decisionNote.trim(),
      }),
    });
    if (res.ok) {
      setStatusMsg(decision === "approved" ? "Drawing approved! Thank you." : "Change request sent to the team.");
      setDecisionNote("");
      load();
    }
  };

  if (loading) return <div className="cr-page cr-center">Loading review package…</div>;
  if (error || !pkg) {
    return (
      <div className="cr-page cr-center">
        <div className="cr-card" style={{ maxWidth: 420 }}>
          <h2>Review link unavailable</h2>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  const activeStds = Object.entries(pkg.standards || {})
    .filter(([, v]) => v)
    .map(([k]) => k.toUpperCase());

  return (
    <div className="cr-page">
      <header className="cr-header">
        <div>
          <div className="cr-brand">ScriptedLines · Client Review Portal</div>
          <h1>{pkg.project_name} — {pkg.version_label}</h1>
        </div>
        <div className={`cr-status cr-status--${pkg.status}`}>
          {pkg.status.replace(/_/g, " ")}
        </div>
      </header>

      {statusMsg && <div className="cr-banner">{statusMsg}</div>}

      <main className="cr-main">
        <section className="cr-card cr-drawing-card">
          <div className="cr-card-hdr">
            <strong>Shop Drawing Preview ({pkg.snapshot?.name})</strong>
            <span>Units: {(pkg.snapshot?.units || "mm").toUpperCase()}</span>
          </div>
          <div className="cr-svg-wrap">
            <SafeSvgPreview
              entities={pkg.snapshot?.entities || []}
              layers={pkg.snapshot?.layers || []}
            />
          </div>
          {pkg.message && <div className="cr-note"><strong>Cover Note from {pkg.sent_by}:</strong> {pkg.message}</div>}
          {pkg.requirements_summary && (
            <div className="cr-note"><strong>Scope Summary:</strong> {pkg.requirements_summary}</div>
          )}
        </section>

        <aside className="cr-side">
          <section className="cr-card">
            <h3>Compliance Summary ({pkg.compliance?.score ?? 0}%)</h3>
            <div className="cr-badges">
              {activeStds.length ? activeStds.map((s) => <span key={s} className="cr-badge">{s}</span>) : <span className="cr-muted">AWI Standard</span>}
            </div>
            <div className="cr-check-mini">
              {(pkg.compliance?.checks || [])
                .filter((c) => c.required)
                .map((c) => (
                  <div key={c.code} className="cr-check-line">
                    <span className={`cr-dot cr-dot--${c.status}`} />
                    <span>{c.label}</span>
                    <strong>{c.status}</strong>
                  </div>
                ))}
            </div>
          </section>

          <section className="cr-card">
            <h3>Approval Decision</h3>
            {pkg.decided_at ? (
              <div className="cr-note">
                Recorded: <strong>{pkg.status.replace(/_/g, " ")}</strong> by {pkg.decided_by} on {new Date(pkg.decided_at).toLocaleString()}.
                {pkg.decision_note && <div>“{pkg.decision_note}”</div>}
              </div>
            ) : (
              <>
                <input className="cr-input" placeholder="Your full name" value={signerName} onChange={(e) => setSignerName(e.target.value)} />
                <textarea className="cr-input" rows={2} placeholder="Optional approval note or required changes…" value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} />
                <div className="cr-btn-row">
                  <button type="button" className="cr-btn cr-btn--approve" onClick={() => submitDecision("approved")}>
                    ✓ Approve Drawing
                  </button>
                  <button type="button" className="cr-btn cr-btn--changes" onClick={() => submitDecision("changes_requested")}>
                    Request Changes
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="cr-card">
            <h3>Feedback &amp; Comments ({feedback.length})</h3>
            <form className="cr-form" onSubmit={submitFeedback}>
              <input className="cr-input" placeholder="Your name" value={author} onChange={(e) => setAuthor(e.target.value)} />
              <textarea className="cr-input" rows={2} placeholder="Leave a note or revision request…" value={comment} onChange={(e) => setComment(e.target.value)} />
              <button type="submit" className="cr-btn cr-btn--primary" disabled={!comment.trim()}>
                Send Feedback
              </button>
            </form>
            <div className="cr-fb-list">
              {feedback.map((f) => (
                <div key={f.id} className="cr-fb-item">
                  <div className="cr-fb-top">
                    <strong>{f.author}</strong>
                    <span>{f.status}</span>
                  </div>
                  <div>{f.comment}</div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </main>
    </div>
  );
}
