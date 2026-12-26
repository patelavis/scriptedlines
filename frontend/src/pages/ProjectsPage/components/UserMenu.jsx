// ─────────────────────────────────────────────────────────────
// UserMenu.jsx
//
// Top-bar avatar button + dropdown + Account Settings + Company
// Admin Settings (Details, Join Code, Team & Roles) + Dev Role
// Switcher + Documentation link.
// ─────────────────────────────────────────────────────────────

import { useState, useRef, useEffect } from "react";
import { useOutsideClick } from "../../../shared/useOutsideClick.js";
import {
  apiFetch,
  getToken,
  setSession,
  fetchDemoStatus,
  quickSignIn,
} from "../../../api/client.js";

const AVATARS    = ["🏛", "📐", "📏", "🔩", "🪚", "⚙️", "🔧", "🏗", "✏️", "📋"];
const AVATAR_KEY = "sl_avatar";
const COMPANY_ROLES = ["owner", "admin", "draftsman", "viewer"];

function UserMenu({ user, onSignOut }) {
  const [userAvatar,       setUserAvatar]       = useState(localStorage.getItem(AVATAR_KEY) || "🏛");
  const [showUserMenu,     setShowUserMenu]     = useState(false);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [showRoleModal,    setShowRoleModal]    = useState(false);
  const [demoAccounts,     setDemoAccounts]     = useState([]);
  const userMenuRef = useRef(null);

  useOutsideClick(userMenuRef, () => setShowUserMenu(false));

  useEffect(() => {
    fetchDemoStatus().then((d) => {
      if (d.quick_login_enabled && Array.isArray(d.accounts)) {
        setDemoAccounts(d.accounts);
      }
    });
  }, []);

  function pickAvatar(a) {
    setUserAvatar(a);
    localStorage.setItem(AVATAR_KEY, a);
    setShowAvatarPicker(false);
  }

  async function switchRole(role) {
    const res = await quickSignIn(role);
    if (res.ok) window.location.reload();
  }

  const isCompanyAdmin = user.role === "owner" || user.role === "admin";

  return (
    <>
      <div className="pp-rel" ref={userMenuRef}>
        <button className="pp-avatar-btn" onClick={() => { setShowUserMenu(!showUserMenu); setShowAvatarPicker(false); }}>
          <span className="pp-avatar-emoji">{userAvatar}</span>
        </button>
        {showUserMenu && (
          <div className="pp-user-menu">
            <div className="pp-user-menu-header">
              <div className="pp-user-menu-avatar">{userAvatar}</div>
              <div>
                <div className="pp-user-menu-name">{user.first_name} {user.last_name}</div>
                {user.role !== "scriptedlines_admin" && (
                  <div className="pp-user-menu-role">{user.role}</div>
                )}
                {user.role === "scriptedlines_admin" && (
                  <span className="pp-spec-badge pp-spec-badge--blue pp-user-menu-badge">
                    ScriptedLines Admin
                  </span>
                )}
              </div>
            </div>
            <div className="pp-menu-divider" />
            <button className="pp-menu-item" onClick={() => { setShowAvatarPicker(true); setShowUserMenu(false); }}>
              <span className="pp-menu-icon">🖼</span><span className="pp-menu-label">Change Avatar</span>
            </button>
            <button className="pp-menu-item" onClick={() => { setShowAccountModal(true); setShowUserMenu(false); }}>
              <span className="pp-menu-icon">👤</span><span className="pp-menu-label">Account Settings</span>
            </button>
            <button className="pp-menu-item" onClick={() => { setShowCompanyModal(true); setShowUserMenu(false); }}>
              <span className="pp-menu-icon">⚙️</span>
              <span className="pp-menu-label">{isCompanyAdmin ? "Company Admin" : "Company Info"}</span>
            </button>
            {demoAccounts.length > 0 && (
              <button className="pp-menu-item" onClick={() => { setShowRoleModal(true); setShowUserMenu(false); }}>
                <span className="pp-menu-icon">⇄</span><span className="pp-menu-label">Switch Role (Demo)</span>
              </button>
            )}
            <a
              className="pp-menu-item pp-menu-link"
              href="/docs/index.html"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setShowUserMenu(false)}
            >
              <span className="pp-menu-icon">📘</span><span className="pp-menu-label">Documentation</span>
            </a>
            <div className="pp-menu-divider" />
            <button className="pp-menu-item pp-menu-item--danger" onClick={onSignOut}>
              <span className="pp-menu-icon">→</span><span className="pp-menu-label">Sign Out</span>
            </button>
          </div>
        )}
      </div>

      {showAvatarPicker && (
        <div className="pp-overlay">
          <div className="pp-modal pp-modal--avatar">
            <div className="pp-modal-header">
              <div className="pp-modal-title">Choose Avatar</div>
              <button className="pp-modal-close" onClick={() => setShowAvatarPicker(false)}>✕</button>
            </div>
            <div className="pp-avatar-grid">
              {AVATARS.map(a => (
                <button key={a} className={`pp-avatar-option${userAvatar === a ? " pp-avatar-option--selected" : ""}`}
                  onClick={() => pickAvatar(a)}>{a}</button>
              ))}
            </div>
            <div className="pp-avatar-hint">Photo upload — coming soon</div>
          </div>
        </div>
      )}

      {showAccountModal && (
        <AccountSettingsModal user={user} onClose={() => setShowAccountModal(false)} />
      )}

      {showCompanyModal && (
        <CompanyAdminModal
          user={user}
          isAdmin={isCompanyAdmin}
          onClose={() => setShowCompanyModal(false)}
        />
      )}

      {showRoleModal && (
        <div className="pp-overlay">
          <div className="pp-modal pp-modal--drawing">
            <div className="pp-modal-header">
              <div className="pp-modal-title">Switch Active Role (Demo)</div>
              <button className="pp-modal-close" onClick={() => setShowRoleModal(false)}>✕</button>
            </div>
            <div className="pp-modal-body pp-role-list">
              {demoAccounts.map(acc => {
                const isCurrent = user.role === acc.role;
                return (
                  <button
                    key={acc.role}
                    type="button"
                    className={`pp-role-card${isCurrent ? " pp-role-card--active" : ""}`}
                    onClick={() => switchRole(acc.role)}
                  >
                    <div className="pp-role-card-top">
                      <span className="pp-role-card-label">{acc.label}</span>
                      {isCurrent && <span className="pp-spec-badge pp-spec-badge--blue">Current</span>}
                    </div>
                    <div className="pp-role-card-email">{acc.email}</div>
                    <div className="pp-role-card-desc">{acc.description}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function AccountSettingsModal({ user, onClose }) {
  const [form, setForm] = useState({
    first_name: user.first_name || "",
    last_name:  user.last_name || "",
    initials:   user.initials || "",
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    setError("");
    try {
      const res = await apiFetch(`/users/${user.id}`, {
        method: "PUT",
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Could not update profile.");
      } else {
        setSession(data.user, getToken());
        setMsg("Profile updated.");
        setTimeout(() => window.location.reload(), 500);
      }
    } catch {
      setError("Could not connect to server.");
    }
    setSaving(false);
  }

  return (
    <div className="pp-overlay">
      <div className="pp-modal pp-modal--drawing">
        <div className="pp-modal-header">
          <div className="pp-modal-title">Account Settings</div>
          <button className="pp-modal-close" onClick={onClose}>✕</button>
        </div>
        {error && <div className="pp-form-error">{error}</div>}
        {msg && <div className="pp-form-success">{msg}</div>}
        <form onSubmit={handleSave}>
          <div className="pp-modal-body">
            <div className="pp-form-grid">
              <div className="pp-form-field">
                <label className="pp-form-label">FIRST NAME</label>
                <input className="pp-form-input" value={form.first_name}
                  onChange={e => setForm({ ...form, first_name: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">LAST NAME</label>
                <input className="pp-form-input" value={form.last_name}
                  onChange={e => setForm({ ...form, last_name: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">INITIALS</label>
                <input className="pp-form-input" maxLength={4} value={form.initials}
                  onChange={e => setForm({ ...form, initials: e.target.value.toUpperCase() })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">ROLE</label>
                <input className="pp-form-input" value={user.role || ""} disabled />
              </div>
              <div className="pp-form-field pp-form-full">
                <label className="pp-form-label">EMAIL</label>
                <input className="pp-form-input" value={user.email || ""} disabled />
              </div>
            </div>
          </div>
          <div className="pp-modal-footer">
            <div />
            <div className="pp-footer-group">
              <button type="button" className="pp-btn-discard" onClick={onClose}>Close</button>
              <button type="submit" className="pp-btn-add" disabled={saving}>
                {saving ? "Saving..." : "Save Profile"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function CompanyAdminModal({ user, isAdmin, onClose }) {
  const [tab, setTab] = useState("details");
  const [company, setCompany] = useState(null);
  const [joinCode, setJoinCode] = useState("");
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const cRes = await apiFetch(`/companies/${user.company_id}`);
        const cData = await cRes.json();
        if (active && cRes.ok) setCompany(cData.company);

        if (isAdmin) {
          const [jRes, uRes] = await Promise.all([
            apiFetch(`/companies/${user.company_id}/join-code`),
            apiFetch(`/companies/${user.company_id}/users`),
          ]);
          const jData = await jRes.json();
          const uData = await uRes.json();
          if (active && jRes.ok) setJoinCode(jData.join_code || "");
          if (active && uRes.ok) setMembers(uData.users || []);
        }
      } catch {
        if (active) setError("Could not load company information.");
      }
      if (active) setLoading(false);
    }
    load();
    return () => { active = false; };
  }, [user.company_id, isAdmin]);

  async function saveCompany(e) {
    e.preventDefault();
    if (!company || !isAdmin) return;
    setSaving(true);
    setMsg("");
    setError("");
    try {
      const res = await apiFetch(`/companies/${user.company_id}`, {
        method: "PUT",
        body: JSON.stringify({
          company_name: company.company_name,
          company_address: company.company_address,
          company_city: company.company_city,
          company_province: company.company_province,
          company_postal_code: company.company_postal_code,
          company_phone: company.company_phone,
          company_email: company.company_email,
          company_website: company.company_website,
        }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.detail || "Could not update company.");
      else { setCompany(data.company); setMsg("Company details saved."); }
    } catch {
      setError("Could not connect to server.");
    }
    setSaving(false);
  }

  async function regenerateCode() {
    setError("");
    setMsg("");
    const res = await apiFetch(`/companies/${user.company_id}/join-code/regenerate`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) setError(data.detail || "Could not regenerate join code.");
    else { setJoinCode(data.join_code); setMsg("New join code generated."); }
  }

  async function changeMemberRole(memberId, newRole) {
    setError("");
    setMsg("");
    const res = await apiFetch(`/users/${memberId}`, {
      method: "PUT",
      body: JSON.stringify({ role: newRole }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.detail || "Could not update role.");
    } else {
      setMembers(prev => prev.map(m => (m.id === memberId ? { ...m, role: data.user.role } : m)));
      setMsg(`Updated role to ${data.user.role}.`);
    }
  }

  function copyCode() {
    if (!joinCode || !navigator.clipboard) return;
    navigator.clipboard.writeText(joinCode).then(() => {
      setMsg("Join code copied to clipboard.");
    });
  }

  return (
    <div className="pp-overlay">
      <div className="pp-modal">
        <div className="pp-modal-header">
          <div className="pp-modal-title">{isAdmin ? "Company Admin Settings" : "Company Info"}</div>
          <button className="pp-modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="pp-section-tabs">
          <button type="button" className={`pp-section-tab${tab === "details" ? " pp-section-tab--active" : ""}`} onClick={() => setTab("details")}>Details</button>
          {isAdmin && (
            <>
              <button type="button" className={`pp-section-tab${tab === "join" ? " pp-section-tab--active" : ""}`} onClick={() => setTab("join")}>Join Code</button>
              <button type="button" className={`pp-section-tab${tab === "team" ? " pp-section-tab--active" : ""}`} onClick={() => setTab("team")}>Team &amp; Roles</button>
            </>
          )}
        </div>

        {error && <div className="pp-form-error">{error}</div>}
        {msg && <div className="pp-form-success">{msg}</div>}

        <div className="pp-modal-body">
          {loading || !company ? (
            <div className="pp-placeholder">Loading company details...</div>
          ) : tab === "details" ? (
            <form id="sl-company-form" onSubmit={saveCompany} className="pp-form-grid">
              <div className="pp-form-field pp-form-full">
                <label className="pp-form-label">COMPANY NAME</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_name || ""}
                  onChange={e => setCompany({ ...company, company_name: e.target.value })} />
              </div>
              <div className="pp-form-field pp-form-full">
                <label className="pp-form-label">ADDRESS</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_address || ""}
                  onChange={e => setCompany({ ...company, company_address: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">CITY</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_city || ""}
                  onChange={e => setCompany({ ...company, company_city: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">PROVINCE / STATE</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_province || ""}
                  onChange={e => setCompany({ ...company, company_province: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">POSTAL CODE</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_postal_code || ""}
                  onChange={e => setCompany({ ...company, company_postal_code: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">PHONE</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_phone || ""}
                  onChange={e => setCompany({ ...company, company_phone: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">EMAIL</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_email || ""}
                  onChange={e => setCompany({ ...company, company_email: e.target.value })} />
              </div>
              <div className="pp-form-field">
                <label className="pp-form-label">WEBSITE</label>
                <input className="pp-form-input" disabled={!isAdmin} value={company.company_website || ""}
                  onChange={e => setCompany({ ...company, company_website: e.target.value })} />
              </div>
            </form>
          ) : tab === "join" ? (
            <div className="pp-admin-section">
              <p className="pp-admin-hint">
                Share this join code with new team members so they can register directly under{" "}
                <strong>{company.company_name}</strong> as Draftsmen.
              </p>
              <div className="pp-joincode-row">
                <span className="pp-joincode-box">{joinCode || "—"}</span>
                <button type="button" className="pp-btn-next" onClick={copyCode}>Copy</button>
                <button type="button" className="pp-btn-discard" onClick={regenerateCode}>Regenerate</button>
              </div>
            </div>
          ) : (
            <div className="pp-admin-section">
              <p className="pp-admin-hint">
                Manage roles for members of <strong>{company.company_name}</strong>. Platform Admin access cannot be assigned here.
              </p>
              <div className="pp-team-list">
                {members.map(m => (
                  <div key={m.id} className="pp-team-row">
                    <div>
                      <div className="pp-team-name">{m.first_name} {m.last_name} ({m.initials || "—"})</div>
                      <div className="pp-team-email">{m.email}</div>
                    </div>
                    <select
                      className="pp-sort-select"
                      value={m.role}
                      onChange={e => changeMemberRole(m.id, e.target.value)}
                      disabled={m.role === "scriptedlines_admin"}
                    >
                      {COMPANY_ROLES.map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="pp-modal-footer">
          <div />
          <div className="pp-footer-group">
            <button type="button" className="pp-btn-discard" onClick={onClose}>Close</button>
            {tab === "details" && isAdmin && (
              <button type="submit" form="sl-company-form" className="pp-btn-add" disabled={saving}>
                {saving ? "Saving..." : "Save Company"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default UserMenu;
