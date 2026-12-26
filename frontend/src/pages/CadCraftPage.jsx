// ─────────────────────────────────────────────────────────────
// CadCraftPage.jsx — Fullscreen route /cadcraft/:projectId
// Supports optional ?drawingId=<id> to load/import a specific
// ScriptedLines drawing directly into CADCraft Studio.
// ─────────────────────────────────────────────────────────────

import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiFetch, getUser } from "../api/client.js";
import CadCraftStudio from "../components/cadcraft/CadCraftStudio.jsx";

export default function CadCraftPage() {
  const { projectId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const user = getUser() || {};

  const [project, setProject] = useState(null);
  const [error, setError] = useState("");
  const drawingId = searchParams.get("drawingId");

  useEffect(() => {
    let active = true;
    const loadProject = async () => {
      try {
        const res = await apiFetch(`/projects/${projectId}`);
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setError(json.detail || "Could not load project.");
          return;
        }
        setProject(json.project || json);
      } catch {
        if (active) setError("Could not connect to server.");
      }
    };
    loadProject();
    return () => { active = false; };
  }, [projectId]);

  if (error) {
    return (
      <div className="cc-shell cc-loading">
        <div className="cc-error-box">
          <div className="cc-error-title">Unable to open CADCraft Studio</div>
          <div className="cc-error-msg">{error}</div>
          <button type="button" className="cc-btn" onClick={() => navigate("/projects")}>
            ← Back to Projects
          </button>
        </div>
      </div>
    );
  }

  if (!project) {
    return <div className="cc-shell cc-loading">Loading project…</div>;
  }

  const isReadOnly =
    user.role === "viewer" ||
    project.status === "archived" ||
    (user.role === "scriptedlines_admin" && project.company_id !== user.company_id);

  return (
    <CadCraftStudio
      project={project}
      initialDrawingId={drawingId ? Number(drawingId) : null}
      isReadOnly={isReadOnly}
      fullscreen
      onBack={() => navigate("/projects")}
    />
  );
}
