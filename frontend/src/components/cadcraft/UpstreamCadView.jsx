// ─────────────────────────────────────────────────────────────
// cadcraft/UpstreamCadView.jsx
// Live Web View wrapper for storytold/cadcraft (apps/cadcraft-web)
// using the real ?host=parent postMessage bridge, plus live
// GitHub main-branch commit & release status tracker.
// ─────────────────────────────────────────────────────────────

import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../../api/client.js";

function withHostParent(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has("host")) u.searchParams.set("host", "parent");
    return u.toString();
  } catch {
    return "";
  }
}

function getOrigin(rawUrl) {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "";
  }
}

export default function UpstreamCadView({
  docName,
  onBuildDxf,
  onBridgeSave,
  onLog,
}) {
  const iframeRef = useRef(null);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [webUrl, setWebUrl] = useState("https://cadcraft.org/");
  const [draftUrl, setDraftUrl] = useState("https://cadcraft.org/");
  const [bridgeState, setBridgeState] = useState("Waiting for embedded CADCraft…");
  const [showGuide, setShowGuide] = useState(false);

  const iframeSrc = useMemo(() => withHostParent(webUrl), [webUrl]);
  const targetOrigin = useMemo(() => getOrigin(webUrl), [webUrl]);

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      setLoading(true);
      try {
        const res = await apiFetch("/cadcraft/upstream/status");
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok) {
          setStatus(json);
          if (json.configuredWebUrl) {
            setWebUrl(json.configuredWebUrl);
            setDraftUrl(json.configuredWebUrl);
          }
        }
      } catch {
        /* ignore */
      }
      if (active) setLoading(false);
    };
    loadStatus();
    return () => { active = false; };
  }, []);

  // Listen to storytold/cadcraft's ?host=parent postMessage bridge
  useEffect(() => {
    const onMessage = (e) => {
      if (!targetOrigin || e.origin !== targetOrigin) return;
      const msg = e.data;
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

      if (msg.type === "cadcraft:opened") {
        setBridgeState(`Loaded ${msg.name || docName} in upstream CADCraft.`);
        onLog?.(`Upstream CADCraft opened ${msg.name || docName}`, "ok");
      } else if (msg.type === "cadcraft:open-failed") {
        setBridgeState(`Upstream open failed: ${msg.error || "unsupported format"}`);
        onLog?.(`Upstream open failed: ${msg.error || "unknown"}`, "err");
      } else if (msg.type === "cadcraft:dirty") {
        setBridgeState(msg.dirty ? "Unsaved changes in upstream CADCraft." : "Synced / clean.");
      } else if (msg.type === "cadcraft:save" && msg.bytes) {
        onBridgeSave?.(msg);
        setBridgeState(`Received save from upstream (${msg.name || docName}).`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [docName, onBridgeSave, onLog, targetOrigin]);

  const sendActiveDxf = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !targetOrigin) return;
    const { filename, content } = onBuildDxf();
    const bytes = new TextEncoder().encode(content);
    win.postMessage({ type: "cadcraft:open", name: filename, bytes }, targetOrigin);
    setBridgeState(`Sent ${filename} (${bytes.length} bytes) via host bridge.`);
    onLog?.(`Sent ${filename} to Upstream CADCraft web view.`, "ok");
  };

  const refreshUpstream = async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/cadcraft/upstream/status");
      const json = await res.json().catch(() => ({}));
      if (res.ok) setStatus(json);
    } catch { /* ignore */ }
    setLoading(false);
  };

  return (
    <div className="cc-upstream-wrap">
      {/* Live GitHub Main Branch Sync Banner */}
      <div className="cc-upstream-bar">
        <div className="cc-upstream-info">
          <span className="cc-upstream-dot" />
          <strong>storytold/cadcraft (main)</strong>
          {loading ? (
            <span className="cc-upstream-muted">Checking GitHub…</span>
          ) : status?.latestCommit ? (
            <span className="cc-upstream-meta">
              <a href={status.latestCommit.url} target="_blank" rel="noopener noreferrer">
                {status.latestCommit.sha}
              </a>{" "}
              · {status.latestCommit.message.slice(0, 56)}
              {status.latestRelease?.tag && (
                <> · <strong>{status.latestRelease.tag}</strong></>
              )}
            </span>
          ) : (
            <span className="cc-upstream-muted">
              {status?.syncError || "GitHub status unavailable"}
            </span>
          )}
        </div>
        <div className="cc-upstream-actions">
          <button type="button" className="cc-btn" onClick={refreshUpstream}>
            ↻ Check Main
          </button>
          <button type="button" className="cc-btn" onClick={() => setShowGuide((v) => !v)}>
            {showGuide ? "Hide Setup" : "Self-Host Sync"}
          </button>
          <a className="cc-btn" href={webUrl} target="_blank" rel="noopener noreferrer">
            Open Tab ↗
          </a>
        </div>
      </div>

      {/* Host Bridge Controls */}
      <div className="cc-upstream-controls">
        <span className="cc-upstream-lbl">Web View URL:</span>
        <input
          className="cc-input cc-upstream-url"
          value={draftUrl}
          onChange={(e) => setDraftUrl(e.target.value)}
          placeholder="https://your-cadcraft-web-host/"
          onKeyDown={(e) => {
            if (e.key === "Enter" && /^https?:\/\//i.test(draftUrl.trim())) {
              setWebUrl(draftUrl.trim());
            }
          }}
        />
        <button
          type="button"
          className="cc-btn"
          onClick={() => {
            if (/^https?:\/\//i.test(draftUrl.trim())) setWebUrl(draftUrl.trim());
          }}
        >
          Load
        </button>
        <button type="button" className="cc-btn cc-btn--primary" onClick={sendActiveDxf}>
          Send Active DXF →
        </button>
        <span className="cc-upstream-bridge">{bridgeState}</span>
      </div>

      {showGuide && (
        <div className="cc-upstream-guide">
          <div>
            <strong>How to stay 100% synced with storytold/cadcraft main:</strong> Point{" "}
            <code>CADCRAFT_WEB_URL</code> to a hosted build of <code>apps/cadcraft-web</code>{" "}
            (rebuilt automatically on pushes to <code>main</code>). The iframe below uses its native{" "}
            <code>?host=parent</code> bridge to open and save DXF drawings directly inside this app.
          </div>
          <code>
            git clone https://github.com/storytold/cadcraft.git &amp;&amp; cd cadcraft/apps/cadcraft-web &amp;&amp; trunk serve
          </code>
          <div className="cc-upstream-muted">
            Note: Some public hosts block iframe embedding via browser security headers — if the
            frame stays blank, click <strong>Open Tab ↗</strong> or host your own{" "}
            <code>cadcraft-web</code> mirror. Use <strong>Built-in Studio</strong> for instant
            native drafting, AI Suggestions, and Pipeline snapshots.
          </div>
        </div>
      )}

      {/* Embedded Web View Frame */}
      <div className="cc-upstream-frame-box">
        {iframeSrc ? (
          <iframe
            ref={iframeRef}
            src={iframeSrc}
            title="CADCraft Upstream Web View"
            className="cc-upstream-iframe"
            allow="fullscreen; clipboard-read; clipboard-write"
            allowFullScreen
            onLoad={() => setBridgeState("Upstream frame loaded. Use Send Active DXF → to push drawing.")}
          />
        ) : (
          <div className="cc-upstream-empty">Enter a valid http(s) URL for your CADCraft web build.</div>
        )}
      </div>
    </div>
  );
}
