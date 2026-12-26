// ─────────────────────────────────────────────────────────────
// RequireAuth.jsx
//
// Route guard with optional dev/demo auto-login bypass.
// If no JWT exists and the user did not explicitly sign out,
// requests a quick Admin (owner) session from /api/users/quick-session.
// When DISABLE_DEMO_ACCESS=true on the server, redirects to /login.
// ─────────────────────────────────────────────────────────────

import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getToken, isExplicitlySignedOut, quickSignIn } from "../api/client.js";

function RequireAuth({ children }) {
  const hasToken = Boolean(getToken());
  const signedOut = isExplicitlySignedOut();
  const [status, setStatus] = useState(
    hasToken ? "authenticated" : signedOut ? "redirect" : "bootstrapping"
  );

  useEffect(() => {
    if (hasToken || signedOut) return;
    let active = true;
    quickSignIn("owner")
      .then((res) => {
        if (!active) return;
        setStatus(res.ok ? "authenticated" : "redirect");
      })
      .catch(() => {
        if (!active) return;
        setStatus("redirect");
      });
    return () => {
      active = false;
    };
  }, [hasToken, signedOut]);

  if (status === "redirect") return <Navigate to="/login" replace />;
  if (status === "bootstrapping") {
    return (
      <div className="pp-boot-screen">
        <span>Opening ScriptedLines Admin workspace...</span>
      </div>
    );
  }
  return children;
}

export default RequireAuth;
