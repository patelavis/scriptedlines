// ─────────────────────────────────────────────────────────────
// pipeline/ProjectPipelineTab.jsx
// End-to-end millwork project delivery workflow:
//   1. Requirements & Standards (AI Generate + LEED/FSC/FR/CARB P2)
//   2. Version Control (Draft/Review snapshots, geometric Diff, Restore)
//   3. Compliance Audit (Live rule scorecard + evidence checklist)
//   4. Client Send & Share Link (/client-review/:token)
//   5. Client Feedback Loop (open -> in_progress -> resolved + Send to AI)
//   6. Approvals, Final Release Lock & Audit Trail
// ─────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from "react";
import { apiFetch, getUser } from "../../api/client.js";
import "./ProjectPipelineTab.css";

const STAGE_STEPS = [
  { id: "requirements", label: "1. Requirements" },
  { id: "drafting", label: "2. Draft & Versions" },
  { id: "compliance", label: "3. Compliance Audit" },
  { id: "client_review", label: "4. Client Send" },
  { id: "revisions", label: "5. Feedback & Revisions" },
  { id: "final_approved", label: "6. Approvals & Release" },
];

const STD_LABELS = [
  { key: "leed", label: "LEED v4.1", desc: "Low-emitting adhesives & VOC credits" },
  { key: "fsc", label: "FSC CoC", desc: "Chain-of-custody certified wood cores" },
  { key: "fr", label: "FR Class A", desc: "ASTM E84 / S102 fire-rated cores" },
  { key: "carb_p2", label: "CARB P2 / TSCA VI", desc: "Formaldehyde emission compliance" },
  { key: "exterior_grade", label: "Exterior Grade", desc: "Moisture-resistant substrates" },
];

function fmtDate(iso) {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString(); } catch { return iso; }
}

export default function ProjectPipelineTab({
  project,
  isReadOnly = false,
  onOpenCad = null,
  onOpenCadWithPrompt = null,
}) {
  const user = getUser() || {};
  const projectId = project?.id;
  const isOwnerOrAdmin = ["owner", "admin"].includes(user.role);

  const [activeSection, setActiveSection] = useState("requirements");
  const [loading, setLoading] = useState(true);
  const [pipe, setPipe] = useState(null);
  const [compliance, setCompliance] = useState(null);
  const [reviewPackages, setReviewPackages] = useState([]);
  const [notice, setNotice] = useState(null); // { tone, text }

  // Requirements form state
  const [reqSummary, setReqSummary] = useState("");
  const [reqDeliverables, setReqDeliverables] = useState("");
  const [reqStandards, setReqStandards] = useState({});
  const [reqTargetDate, setReqTargetDate] = useState("");
  const [aiBrief, setAiBrief] = useState("");
  const [aiBusy, setAiBusy] = useState(false);

  // Version control state
  const [verLabel, setVerLabel] = useState("");
  const [verSummary, setVerSummary] = useState("");
  const [verKind, setVerKind] = useState("draft");
  const [diffA, setDiffA] = useState("");
  const [diffB, setDiffB] = useState("");
  const [diffResult, setDiffResult] = useState(null);

  // Checklist add form
  const [chkStd, setChkStd] = useState("LEED");
  const [chkTitle, setChkTitle] = useState("");
  const [chkRef, setChkRef] = useState("");

  // Client Send form
  const [sendClientName, setSendClientName] = useState(project?.client_name || "");
  const [sendClientEmail, setSendClientEmail] = useState(project?.client_email || "");
  const [sendMessage, setSendMessage] = useState("Please review the shop drawing package and compliance summary.");
  const [sendVersionId, setSendVersionId] = useState("");
  const [latestShareUrl, setLatestShareUrl] = useState("");

  // Feedback add form
  const [fbAuthor, setFbAuthor] = useState(project?.client_name || "");
  const [fbComment, setFbComment] = useState("");
  const [fbPriority, setFbPriority] = useState("normal");

  // Approval note
  const [approvalNote, setApprovalNote] = useState("");

  const flash = useCallback((text, tone = "ok") => {
    setNotice({ text, tone });
    setTimeout(() => setNotice((curr) => (curr?.text === text ? null : curr)), 5000);
  }, []);

  const syncState = useCallback((json) => {
    const p = json.pipeline;
    setPipe(p);
    if (json.compliance) setCompliance(json.compliance);
    if (Array.isArray(json.reviewPackages)) setReviewPackages(json.reviewPackages);
    setReqSummary(p.requirements?.summary || "");
    setReqDeliverables((p.requirements?.deliverables || []).join("\n"));
    setReqStandards(p.requirements?.standards || {});
    setReqTargetDate(p.requirements?.target_date || "");
    if (p.versions?.length >= 2) {
      setDiffA((prev) => prev || p.versions[p.versions.length - 2].id);
      setDiffB((prev) => prev || p.versions[p.versions.length - 1].id);
    }
  }, []);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch(`/pipeline/${projectId}`);
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok) syncState(json);
        else flash(json.detail || "Could not load project pipeline.", "err");
      } catch {
        if (active) flash("Could not reach server.", "err");
      }
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [flash, projectId, syncState]);

  const locked = Boolean(pipe?.locked);
  const canEdit = !isReadOnly && !locked;

  // Handlers
  const saveRequirements = async () => {
    const res = await apiFetch(`/pipeline/${projectId}/requirements`, {
      method: "PUT",
      body: JSON.stringify({
        summary: reqSummary,
        deliverables: reqDeliverables.split("\n").map((s) => s.trim()).filter(Boolean),
        target_date: reqTargetDate,
        standards: reqStandards,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Save failed.", "err");
    syncState(json);
    flash("Requirements & compliance targets saved.");
  };

  const generateRequirementsWithAi = async () => {
    setAiBusy(true);
    try {
      const res = await apiFetch(`/pipeline/${projectId}/generate-requirements`, {
        method: "POST",
        body: JSON.stringify({ prompt: aiBrief || reqSummary || project.project_name }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) flash(json.detail || "AI generation failed.", "err");
      else {
        syncState(json);
        flash("AI generated requirements & compliance checklist items.");
      }
    } catch {
      flash("Network error contacting AI service.", "err");
    }
    setAiBusy(false);
  };

  const saveVersion = async () => {
    const res = await apiFetch(`/pipeline/${projectId}/versions`, {
      method: "POST",
      body: JSON.stringify({ kind: verKind, label: verLabel, summary: verSummary }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Snapshot failed.", "err");
    setVerLabel("");
    setVerSummary("");
    syncState(json);
    flash(`Saved snapshot ${json.version?.label}.`);
  };

  const compareVersions = async () => {
    if (!diffA || !diffB) return;
    const res = await apiFetch(`/pipeline/${projectId}/versions/${diffA}/diff/${diffB}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Diff failed.", "err");
    setDiffResult(json.diff);
  };

  const restoreVersion = async (versionId, label) => {
    const res = await apiFetch(`/pipeline/${projectId}/versions/${versionId}/restore`, { method: "POST" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Restore failed.", "err");
    syncState(json);
    flash(`CADCraft Studio restored to ${label}.`);
  };

  const addChecklistItem = async () => {
    if (!chkTitle.trim()) return;
    const res = await apiFetch(`/pipeline/${projectId}/compliance/checklist`, {
      method: "POST",
      body: JSON.stringify({ standard: chkStd, title: chkTitle.trim(), evidence_ref: chkRef.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Could not add item.", "err");
    setChkTitle("");
    setChkRef("");
    syncState(json);
    flash("Compliance item added.");
  };

  const updateChecklistItem = async (id, patch) => {
    const res = await apiFetch(`/pipeline/${projectId}/compliance/checklist/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Update failed.", "err");
    syncState(json);
  };

  const sendToClient = async () => {
    const res = await apiFetch(`/pipeline/${projectId}/send-to-client`, {
      method: "POST",
      body: JSON.stringify({
        client_name: sendClientName,
        client_email: sendClientEmail,
        message: sendMessage,
        version_id: sendVersionId || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Send failed.", "err");
    const fullUrl = `${window.location.origin}${json.shareUrl}`;
    setLatestShareUrl(fullUrl);
    syncState(json);
    flash("Client review package created! Share link is ready below.");
  };

  const addFeedback = async () => {
    if (!fbComment.trim()) return;
    const res = await apiFetch(`/pipeline/${projectId}/feedback`, {
      method: "POST",
      body: JSON.stringify({ author: fbAuthor, comment: fbComment, priority: fbPriority }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Could not log feedback.", "err");
    setFbComment("");
    syncState(json);
    flash("Feedback logged.");
  };

  const updateFeedback = async (id, patch) => {
    const res = await apiFetch(`/pipeline/${projectId}/feedback/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Update failed.", "err");
    syncState(json);
  };

  const triggerApproval = async (action) => {
    const res = await apiFetch(`/pipeline/${projectId}/approvals`, {
      method: "POST",
      body: JSON.stringify({ action, note: approvalNote }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return flash(json.detail || "Approval action blocked.", "err");
    setApprovalNote("");
    syncState(json);
    flash(`Updated approval gate: ${action.replace(/_/g, " ")}.`);
  };

  if (loading) return <div className="pl-wrap pl-center">Loading project pipeline…</div>;
  if (!pipe) return <div className="pl-wrap pl-center">Pipeline unavailable.</div>;

  const activeIdx = Math.max(0, STAGE_STEPS.findIndex((s) => s.id === pipe.stage));

  return (
    <div className="pl-wrap">
      {/* Top Stage Stepper */}
      <div className="pl-stepper">
        {STAGE_STEPS.map((step, i) => (
          <button
            key={step.id}
            type="button"
            className={`pl-step${activeSection === step.id ? " is-selected" : ""}${i < activeIdx ? " is-done" : ""}${step.id === pipe.stage ? " is-current" : ""}`}
            onClick={() => setActiveSection(step.id)}
          >
            <span className="pl-step-dot">{i < activeIdx || pipe.locked ? "✓" : i + 1}</span>
            <span>{step.label}</span>
          </button>
        ))}
        <div className="pl-score-chip">
          Compliance: <strong className={compliance?.failCount ? "is-fail" : "is-pass"}>{compliance?.score ?? 0}%</strong>
          {locked && <span className="pl-lock-badge">FINAL LOCKED</span>}
        </div>
      </div>

      {notice && <div className={`pl-notice pl-notice--${notice.tone}`}>{notice.text}</div>}

      <div className="pl-content">
        {/* ══ 1. REQUIREMENTS ═════════════════════════════════ */}
        {activeSection === "requirements" && (
          <div className="pl-grid">
            <section className="pl-card">
              <h3>Project Scope &amp; Deliverables</h3>
              <label className="pl-field">
                <span>AI Brief (describe millwork scope, rooms, finishes)</span>
                <div className="pl-row">
                  <input
                    className="pl-input"
                    disabled={!canEdit || aiBusy}
                    placeholder="e.g. Executive lobby reception counter + 2 pantry kitchens, LEED/FSC/FR required"
                    value={aiBrief}
                    onChange={(e) => setAiBrief(e.target.value)}
                  />
                  <button type="button" className="pl-btn pl-btn--primary" disabled={!canEdit || aiBusy} onClick={generateRequirementsWithAi}>
                    {aiBusy ? "Generating…" : "✦ Generate with AI"}
                  </button>
                </div>
              </label>

              <label className="pl-field">
                <span>Requirements Summary</span>
                <textarea className="pl-textarea" rows={4} disabled={!canEdit} value={reqSummary} onChange={(e) => setReqSummary(e.target.value)} />
              </label>

              <label className="pl-field">
                <span>Deliverables (one per line)</span>
                <textarea className="pl-textarea" rows={5} disabled={!canEdit} value={reqDeliverables} onChange={(e) => setReqDeliverables(e.target.value)} />
              </label>

              <label className="pl-field">
                <span>Target Completion / Issue Date</span>
                <input type="date" className="pl-input" disabled={!canEdit} value={reqTargetDate} onChange={(e) => setReqTargetDate(e.target.value)} />
              </label>

              {pipe.requirements?.rooms?.length > 0 && (
                <div className="pl-rooms">
                  <div className="pl-subhdr">Room Scopes</div>
                  {pipe.requirements.rooms.map((r, i) => (
                    <div key={i} className="pl-room-row">
                      <strong>{r.name}</strong>
                      <span>{r.scope}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="pl-actions">
                <button type="button" className="pl-btn pl-btn--primary" disabled={!canEdit} onClick={saveRequirements}>
                  Save Requirements
                </button>
                {onOpenCad && (
                  <button type="button" className="pl-btn" onClick={onOpenCad}>
                    Open CADCraft Studio →
                  </button>
                )}
              </div>
            </section>

            <section className="pl-card">
              <h3>Required Compliance Standards</h3>
              <p className="pl-muted">Select all mandatory standards. These automatically drive live audits in CADCraft Studio and the Compliance tab.</p>
              <div className="pl-std-list">
                {STD_LABELS.map((s) => (
                  <label key={s.key} className={`pl-std-item${reqStandards[s.key] ? " is-on" : ""}`}>
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={Boolean(reqStandards[s.key])}
                      onChange={(e) => setReqStandards((prev) => ({ ...prev, [s.key]: e.target.checked }))}
                    />
                    <div>
                      <strong>{s.label}</strong>
                      <div className="pl-muted">{s.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* ══ 2. DRAFT & VERSION CONTROL ══════════════════════ */}
        {activeSection === "drafting" && (
          <div className="pl-grid">
            <section className="pl-card">
              <h3>Save New CAD Snapshot</h3>
              <p className="pl-muted">Captures current CADCraft Studio geometry, layers, and compliance score into an immutable version.</p>
              <div className="pl-row">
                <select className="pl-input" style={{ maxWidth: 140 }} value={verKind} disabled={!canEdit} onChange={(e) => setVerKind(e.target.value)}>
                  <option value="draft">Draft</option>
                  <option value="review">Client Review</option>
                  <option value="final">Final</option>
                </select>
                <input className="pl-input" placeholder="Label (optional, e.g. v0.3 Kitchen Layout)" disabled={!canEdit} value={verLabel} onChange={(e) => setVerLabel(e.target.value)} />
              </div>
              <input className="pl-input" placeholder="Change summary (what changed in this version?)" disabled={!canEdit} value={verSummary} onChange={(e) => setVerSummary(e.target.value)} />
              <div className="pl-actions">
                <button type="button" className="pl-btn pl-btn--primary" disabled={!canEdit} onClick={saveVersion}>
                  + Save Version Snapshot
                </button>
                {onOpenCad && <button type="button" className="pl-btn" onClick={onOpenCad}>Edit in CADCraft →</button>}
              </div>

              <div className="pl-subhdr" style={{ marginTop: 12 }}>Version History ({pipe.versions.length})</div>
              {!pipe.versions.length ? (
                <div className="pl-muted">No snapshots saved yet. Draft in CADCraft Studio and save your first draft version.</div>
              ) : (
                <div className="pl-ver-list">
                  {[...pipe.versions].reverse().map((v) => (
                    <div key={v.id} className="pl-ver-row">
                      <div className="pl-ver-main">
                        <div className="pl-ver-top">
                          <span className={`pl-tag pl-tag--${v.kind}`}>{v.kind}</span>
                          <strong>{v.label}</strong>
                          <span className="pl-muted">{v.entity_count} entities · {v.compliance_score}% compliant</span>
                        </div>
                        <div className="pl-ver-sum">{v.summary}</div>
                        <div className="pl-muted">{v.author} · {fmtDate(v.created_at)}</div>
                      </div>
                      {canEdit && (
                        <button type="button" className="pl-btn" onClick={() => restoreVersion(v.id, v.label)}>
                          Restore
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="pl-card">
              <h3>Compare Version Diff</h3>
              <div className="pl-row">
                <select className="pl-input" value={diffA} onChange={(e) => setDiffA(e.target.value)}>
                  <option value="">From version…</option>
                  {pipe.versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
                <span>→</span>
                <select className="pl-input" value={diffB} onChange={(e) => setDiffB(e.target.value)}>
                  <option value="">To version…</option>
                  {pipe.versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
                <button type="button" className="pl-btn pl-btn--primary" disabled={!diffA || !diffB} onClick={compareVersions}>
                  Diff
                </button>
              </div>
              {diffResult && (
                <div className="pl-diff-box">
                  <div className="pl-diff-stats">
                    <span className="is-pass">+{diffResult.added.length} added</span>
                    <span className="is-fail">-{diffResult.removed.length} removed</span>
                    <span className="is-warn">~{diffResult.modified.length} modified</span>
                    <span>Compliance Δ: {diffResult.complianceDelta >= 0 ? "+" : ""}{diffResult.complianceDelta}%</span>
                  </div>
                  {diffResult.added.length > 0 && (
                    <div className="pl-muted">Added: {diffResult.added.slice(0, 8).map((a) => `${a.type}@${a.layer}`).join(", ")}</div>
                  )}
                  {diffResult.removed.length > 0 && (
                    <div className="pl-muted">Removed: {diffResult.removed.slice(0, 8).map((a) => `${a.type}@${a.layer}`).join(", ")}</div>
                  )}
                  {diffResult.modified.length > 0 && (
                    <div className="pl-muted">Modified: {diffResult.modified.slice(0, 8).map((m) => `${m.type}@${m.layer}`).join(", ")}</div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ══ 3. COMPLIANCE AUDIT ═════════════════════════════ */}
        {activeSection === "compliance" && (
          <div className="pl-grid">
            <section className="pl-card">
              <h3>Automated Standards Scorecard ({compliance?.score ?? 0}%)</h3>
              <p className="pl-muted">Live audit across Project Setup core substrates ({compliance?.coresEvaluated}), laminates ({compliance?.laminatesEvaluated}), CADCraft shop drawing checks, and verified evidence.</p>
              <div className="pl-check-list">
                {(compliance?.checks || []).map((c) => (
                  <div key={c.code} className={`pl-check-row pl-check--${c.status}`}>
                    <div className="pl-check-head">
                      <span className="pl-status-pill">{c.status.replace("_", " ")}</span>
                      <strong>{c.label}</strong>
                    </div>
                    <div className="pl-muted">{c.detail}</div>
                    {c.fixHint && c.status !== "pass" && c.status !== "not_required" && (
                      <div className="pl-fix-hint">Fix: {c.fixHint}</div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="pl-card">
              <h3>Evidence &amp; Submittal Checklist</h3>
              <div className="pl-chk-list">
                {pipe.checklist.map((item) => (
                  <div key={item.id} className="pl-chk-item">
                    <div className="pl-chk-top">
                      <span className="pl-tag">{item.standard}</span>
                      <strong>{item.title}</strong>
                      <select
                        className="pl-mini-select"
                        disabled={!canEdit}
                        value={item.status}
                        onChange={(e) => updateChecklistItem(item.id, { status: e.target.value })}
                      >
                        <option value="pending">Pending</option>
                        <option value="in_review">In Review</option>
                        <option value="verified">Verified</option>
                        <option value="waived">Waived</option>
                      </select>
                    </div>
                    <input
                      className="pl-input"
                      disabled={!canEdit}
                      placeholder="Certificate / Test Report # (e.g. FSC-C123456, ASTM-E84-2026)"
                      defaultValue={item.evidence_ref}
                      onBlur={(e) => {
                        if (e.target.value !== item.evidence_ref) {
                          updateChecklistItem(item.id, { evidence_ref: e.target.value });
                        }
                      }}
                    />
                  </div>
                ))}
              </div>
              {canEdit && (
                <div className="pl-add-chk">
                  <select className="pl-input" style={{ maxWidth: 100 }} value={chkStd} onChange={(e) => setChkStd(e.target.value)}>
                    <option value="LEED">LEED</option>
                    <option value="FSC">FSC</option>
                    <option value="FR">FR</option>
                    <option value="CARB_P2">CARB P2</option>
                    <option value="CAD">CAD</option>
                  </select>
                  <input className="pl-input" placeholder="New compliance item…" value={chkTitle} onChange={(e) => setChkTitle(e.target.value)} />
                  <input className="pl-input" style={{ maxWidth: 130 }} placeholder="Cert #" value={chkRef} onChange={(e) => setChkRef(e.target.value)} />
                  <button type="button" className="pl-btn pl-btn--primary" onClick={addChecklistItem}>+</button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ══ 4. CLIENT SEND ══════════════════════════════════ */}
        {activeSection === "client_review" && (
          <div className="pl-grid">
            <section className="pl-card">
              <h3>Send Review Package to Client</h3>
              <p className="pl-muted">Generates a shareable public link (no login required) showing the drawing preview, compliance badges, feedback box, and Approve / Request Changes buttons.</p>
              <label className="pl-field">
                <span>Client Name</span>
                <input className="pl-input" disabled={!canEdit} value={sendClientName} onChange={(e) => setSendClientName(e.target.value)} />
              </label>
              <label className="pl-field">
                <span>Client Email</span>
                <input className="pl-input" disabled={!canEdit} value={sendClientEmail} onChange={(e) => setSendClientEmail(e.target.value)} />
              </label>
              <label className="pl-field">
                <span>Version to Issue (blank = auto-snapshot current CADCraft sheet)</span>
                <select className="pl-input" disabled={!canEdit} value={sendVersionId} onChange={(e) => setSendVersionId(e.target.value)}>
                  <option value="">Auto-snapshot current CADCraft sheet</option>
                  {pipe.versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
              </label>
              <label className="pl-field">
                <span>Cover Note</span>
                <textarea className="pl-textarea" rows={3} disabled={!canEdit} value={sendMessage} onChange={(e) => setSendMessage(e.target.value)} />
              </label>
              <button type="button" className="pl-btn pl-btn--primary" disabled={!canEdit} onClick={sendToClient}>
                Generate Client Review Link
              </button>

              {latestShareUrl && (
                <div className="pl-share-box">
                  <div className="pl-subhdr">Shareable Client Link</div>
                  <div className="pl-row">
                    <input className="pl-input" readOnly value={latestShareUrl} />
                    <a className="pl-btn pl-btn--primary" href={latestShareUrl} target="_blank" rel="noopener noreferrer">
                      Open Portal ↗
                    </a>
                  </div>
                </div>
              )}
            </section>

            <section className="pl-card">
              <h3>Sent Packages ({reviewPackages.length})</h3>
              {!reviewPackages.length ? (
                <div className="pl-muted">Nothing sent to client yet.</div>
              ) : (
                <div className="pl-ver-list">
                  {reviewPackages.map((rp) => (
                    <div key={rp.id} className="pl-ver-row">
                      <div className="pl-ver-main">
                        <div className="pl-ver-top">
                          <span className={`pl-tag pl-tag--${rp.status}`}>{rp.status.replace("_", " ")}</span>
                          <strong>{rp.version_label}</strong>
                        </div>
                        <div className="pl-muted">To: {rp.client_name} · Sent {fmtDate(rp.sent_at)}</div>
                        {rp.decided_at && (
                          <div className="pl-muted">Decision by {rp.decided_by} on {fmtDate(rp.decided_at)}: {rp.decision_note}</div>
                        )}
                      </div>
                      <a className="pl-btn" href={`/client-review/${rp.token}`} target="_blank" rel="noopener noreferrer">
                        Open ↗
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ══ 5. FEEDBACK & REVISIONS ═════════════════════════ */}
        {activeSection === "revisions" && (
          <div className="pl-grid">
            <section className="pl-card">
              <h3>Log Client / Internal Feedback</h3>
              <div className="pl-row">
                <input className="pl-input" placeholder="Author (e.g. Client Architect)" value={fbAuthor} onChange={(e) => setFbAuthor(e.target.value)} disabled={!canEdit} />
                <select className="pl-input" style={{ maxWidth: 120 }} value={fbPriority} onChange={(e) => setFbPriority(e.target.value)} disabled={!canEdit}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </div>
              <textarea className="pl-textarea" rows={3} placeholder="Describe requested change…" value={fbComment} onChange={(e) => setFbComment(e.target.value)} disabled={!canEdit} />
              <button type="button" className="pl-btn pl-btn--primary" disabled={!canEdit || !fbComment.trim()} onClick={addFeedback}>
                + Add Feedback Item
              </button>
            </section>

            <section className="pl-card">
              <h3>Change Request Tracker ({pipe.feedback.length})</h3>
              {!pipe.feedback.length ? (
                <div className="pl-muted">No feedback yet. Comments submitted from the Client Review Portal appear here automatically.</div>
              ) : (
                <div className="pl-ver-list">
                  {pipe.feedback.map((f) => (
                    <div key={f.id} className="pl-ver-row">
                      <div className="pl-ver-main">
                        <div className="pl-ver-top">
                          <span className={`pl-tag pl-tag--${f.status}`}>{f.status.replace("_", " ")}</span>
                          <strong>{f.author}</strong>
                          <span className="pl-muted">{f.version_label} · {f.priority}</span>
                        </div>
                        <div className="pl-ver-sum">{f.comment}</div>
                        <div className="pl-actions" style={{ marginTop: 6 }}>
                          {onOpenCadWithPrompt && canEdit && (
                            <button
                              type="button"
                              className="pl-btn"
                              onClick={() => onOpenCadWithPrompt(`Apply client feedback: ${f.comment}`)}
                            >
                              ✦ Send to CADCraft AI
                            </button>
                          )}
                          {canEdit && f.status !== "resolved" && (
                            <button
                              type="button"
                              className="pl-btn"
                              onClick={() => updateFeedback(f.id, { status: "resolved" })}
                            >
                              ✓ Mark Resolved
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ══ 6. APPROVALS & FINAL RELEASE ════════════════════ */}
        {activeSection === "final_approved" && (
          <div className="pl-grid">
            <section className="pl-card">
              <h3>Approval Gates &amp; Sign-Off</h3>
              <label className="pl-field">
                <span>Sign-Off Note (recorded in audit trail)</span>
                <input className="pl-input" placeholder="e.g. Dimensions & FSC certificates verified." value={approvalNote} onChange={(e) => setApprovalNote(e.target.value)} disabled={isReadOnly} />
              </label>

              <div className="pl-gates">
                <div className="pl-gate-row">
                  <div>
                    <strong>1. Draftsman Ready</strong>
                    <div className="pl-muted">{pipe.approvals.draftsman_ready ? `${pipe.approvals.draftsman_ready.by} · ${fmtDate(pipe.approvals.draftsman_ready.at)}` : "Pending"}</div>
                  </div>
                  <button type="button" className="pl-btn" disabled={!canEdit} onClick={() => triggerApproval("draftsman_ready")}>Mark Ready</button>
                </div>

                <div className="pl-gate-row">
                  <div>
                    <strong>2. Compliance Verified ({compliance?.score}%)</strong>
                    <div className="pl-muted">{pipe.approvals.compliance_verified ? `${pipe.approvals.compliance_verified.by} · ${fmtDate(pipe.approvals.compliance_verified.at)}` : "Pending"}</div>
                  </div>
                  <button type="button" className="pl-btn" disabled={!canEdit} onClick={() => triggerApproval("verify_compliance")}>Verify</button>
                </div>

                <div className="pl-gate-row">
                  <div>
                    <strong>3. Internal QA / Admin Approval</strong>
                    <div className="pl-muted">{pipe.approvals.internal_qa ? `${pipe.approvals.internal_qa.by} · ${fmtDate(pipe.approvals.internal_qa.at)}` : "Owner/Admin required"}</div>
                  </div>
                  <button type="button" className="pl-btn" disabled={!canEdit || !isOwnerOrAdmin} onClick={() => triggerApproval("approve_internal")}>Approve QA</button>
                </div>

                <div className="pl-gate-row">
                  <div>
                    <strong>4. Client Sign-Off</strong>
                    <div className="pl-muted">{pipe.approvals.client_signoff ? `${pipe.approvals.client_signoff.by} · ${fmtDate(pipe.approvals.client_signoff.at)}` : "Completed via Client Review Portal"}</div>
                  </div>
                  <button type="button" className="pl-btn" onClick={() => setActiveSection("client_review")}>Review Link</button>
                </div>

                <div className="pl-gate-row pl-gate--final">
                  <div>
                    <strong>5. Final Release &amp; Lock</strong>
                    <div className="pl-muted">{pipe.approvals.final_release ? `RELEASED by ${pipe.approvals.final_release.by} · ${fmtDate(pipe.approvals.final_release.at)}` : "Locks drawings for production"}</div>
                  </div>
                  {!locked ? (
                    <button type="button" className="pl-btn pl-btn--primary" disabled={!canEdit || !isOwnerOrAdmin} onClick={() => triggerApproval("final_release")}>
                      Issue Final Release
                    </button>
                  ) : (
                    <button type="button" className="pl-btn" disabled={!isOwnerOrAdmin} onClick={() => triggerApproval("unlock_new_revision")}>
                      Unlock New Revision
                    </button>
                  )}
                </div>
              </div>
            </section>

            <section className="pl-card">
              <h3>Audit Trail ({pipe.audit_log.length})</h3>
              <div className="pl-audit-list">
                {pipe.audit_log.map((a) => (
                  <div key={a.id} className="pl-audit-row">
                    <div className="pl-audit-top">
                      <strong>{a.action}</strong>
                      <span className="pl-muted">{a.actor} ({a.role})</span>
                    </div>
                    {a.detail && <div className="pl-muted">{a.detail}</div>}
                    <div className="pl-audit-time">{fmtDate(a.at)}</div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
