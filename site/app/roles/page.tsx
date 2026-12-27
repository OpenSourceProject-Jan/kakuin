"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AgentSprite from "@/components/ui/AgentSprite";
import BackendOfflineCard from "@/components/ui/BackendOfflineCard";
import {
  KakuinSelect,
  type SelectOption,
} from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import { ALL_ROLES } from "@/lib/engine/kakuin";
import {
  kakuinApi,
  type ApiRoleItem,
  type CustomSubagent,
  type SubagentOverride,
} from "@/lib/kakuinApi";
import { ROLES_COPY } from "@/lib/content/subpages";

const USER_STORAGE_KEY = "kakuin_user_id";
const MODEL_OPTIONS: SelectOption[] = [
  { value: "pro", label: "pro", hint: "Deep reasoning" },
  { value: "flash", label: "flash", hint: "Balanced speed" },
  { value: "flash_lite", label: "flash_lite", hint: "Fast & light" },
];

export default function RolesPage() {
  const { locale, textures } = useSite();
  const c = ROLES_COPY[locale];

  const [online, setOnline] = useState<boolean | null>(null);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [apiRoles, setApiRoles] = useState<ApiRoleItem[]>([]);
  const [maxRework, setMaxRework] = useState(2);

  // Per-user profile state
  const [activeUser, setActiveUser] = useState("default");
  const [users, setUsers] = useState<string[]>(["default"]);
  const [overrides, setOverrides] = useState<Record<string, SubagentOverride>>(
    {}
  );
  const [customRoles, setCustomRoles] = useState<CustomSubagent[]>([]);
  const [newUserInput, setNewUserInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  // Selected role draft editor
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftModel, setDraftModel] = useState<"pro" | "flash" | "flash_lite">(
    "flash"
  );
  const [draftVeto, setDraftVeto] = useState(false);
  const [draftInstructions, setDraftInstructions] = useState("");

  // Add custom sub-agent form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customId, setCustomId] = useState("");
  const [customName, setCustomName] = useState("");
  const [customModel, setCustomModel] = useState<
    "pro" | "flash" | "flash_lite"
  >("flash");
  const [customVeto, setCustomVeto] = useState(false);
  const [customDesc, setCustomDesc] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");

  const [filter, setFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"cards" | "table">("table");
  const [selectedId, setSelectedId] = useState("reviewer");
  const [maker, setMaker] = useState("implementer");
  const [checker, setChecker] = useState("reviewer");
  const [pairMsg, setPairMsg] = useState<{
    status: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(USER_STORAGE_KEY)?.trim();
      if (saved && /^[a-zA-Z0-9_-]{1,32}$/.test(saved)) setActiveUser(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  const loadRoles = useCallback(
    async (targetUser?: string) => {
      const uid = targetUser ?? activeUser;
      const [rolesRes, cfgRes] = await Promise.all([
        kakuinApi.getRoles(uid),
        kakuinApi.getSubagentConfig(uid),
      ]);
      if (!rolesRes.ok || !rolesRes.data) {
        setOnline(false);
        setOfflineErr(rolesRes.error ?? null);
        return;
      }
      setOnline(true);
      setOfflineErr(null);
      setApiRoles([
        ...rolesRes.data.core,
        ...rolesRes.data.experimental,
        ...(rolesRes.data.custom ?? []),
      ]);
      setMaxRework(rolesRes.data.max_rework);
      setUsers(rolesRes.data.users ?? ["default"]);
      if (cfgRes.ok && cfgRes.data) {
        setOverrides(cfgRes.data.overrides ?? {});
        setCustomRoles(cfgRes.data.custom_roles ?? []);
      }
    },
    [activeUser]
  );

  useEffect(() => {
    loadRoles(activeUser);
  }, [activeUser, loadRoles]);

  useEffect(() => {
    if (online !== true) return;
    kakuinApi.checkRolePair(maker, checker).then((res) => {
      if (res.ok && res.data) {
        setPairMsg({ status: res.data.status, message: res.data.message });
      }
    });
  }, [maker, checker, online]);

  const mergedRoles = useMemo(() => {
    return apiRoles.map((ar) => {
      const meta = ALL_ROLES.find((m) => m.id === ar.id);
      const displayName = ar.display_name || meta?.name[locale] || ar.id;
      return {
        ...ar,
        short: meta?.short ?? ar.id.slice(0, 3).toUpperCase(),
        tiers: meta?.tiers ?? ["high"],
        name: {
          en: ar.display_name || meta?.name.en || ar.id,
          vi: ar.display_name || meta?.name.vi || ar.id,
        },
        displayLabel: displayName,
        mission: ar.custom
          ? { en: ar.description || ar.id, vi: ar.description || ar.id }
          : (meta?.mission ?? { en: ar.prompt, vi: ar.prompt }),
        inputs: meta?.inputs ?? { en: "SPEC.md", vi: "SPEC.md" },
        outputs: meta?.outputs ?? { en: "verdict.json", vi: "verdict.json" },
        boundary: meta?.boundary ?? {
          en: "Role boundary",
          vi: "Giới hạn vai trò",
        },
        roomOrder: meta?.roomOrder ?? 0,
        enabled: ar.enabled ?? !ar.experimental,
      };
    });
  }, [apiRoles, locale]);

  const filtered = useMemo(() => {
    return mergedRoles.filter((r) => {
      if (filter === "all") return true;
      if (filter === "core") return !r.experimental && !r.custom;
      if (filter === "experimental") return r.experimental;
      if (filter === "veto") return r.veto;
      if (filter === "low" || filter === "standard" || filter === "high") {
        return r.tiers.includes(filter);
      }
      return true;
    });
  }, [mergedRoles, filter]);

  const role = mergedRoles.find((r) => r.id === selectedId) ?? mergedRoles[0];

  useEffect(() => {
    if (!role) return;
    setDraftEnabled(Boolean(role.enabled));
    setDraftModel(role.model);
    setDraftVeto(Boolean(role.veto));
    setDraftInstructions(role.custom_instructions ?? "");
  }, [role]);

  const switchUser = (uid: string) => {
    const clean = uid.trim();
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(clean)) {
      setStatusMsg({
        tone: "err",
        text:
          locale === "vi"
            ? "Tên user chỉ dùng a-z, A-Z, 0-9, -, _."
            : "User ID allows a-z, A-Z, 0-9, -, _ only.",
      });
      return;
    }
    setActiveUser(clean);
    setStatusMsg(null);
    if (!users.includes(clean)) setUsers((prev) => [...prev, clean].sort());
    try {
      window.localStorage.setItem(USER_STORAGE_KEY, clean);
    } catch {
      // ignore storage errors
    }
  };

  const handleSaveRoleConfig = async () => {
    if (!role) return;
    setSaving(true);
    setStatusMsg(null);
    const nextOverrides = { ...overrides };
    const nextCustom = [...customRoles];

    if (role.custom) {
      const idx = nextCustom.findIndex((x) => x.id === role.id);
      if (idx >= 0) {
        nextCustom[idx] = {
          ...nextCustom[idx],
          enabled: draftEnabled,
          model: draftModel,
          veto: draftVeto,
          custom_instructions: draftInstructions.trim(),
        };
      }
    } else {
      nextOverrides[role.id] = {
        ...nextOverrides[role.id],
        enabled: draftEnabled,
        model: draftModel,
        veto: draftVeto,
        custom_instructions: draftInstructions.trim(),
      };
    }

    const res = await kakuinApi.saveSubagentConfig({
      user: activeUser,
      overrides: nextOverrides,
      custom_roles: nextCustom,
    });
    setSaving(false);
    if (!res.ok) {
      setStatusMsg({ tone: "err", text: res.error ?? "Save failed" });
      return;
    }
    setStatusMsg({
      tone: "ok",
      text:
        locale === "vi"
          ? `Đã lưu cấu hình @${role.id} cho user @${activeUser}.`
          : `Saved @${role.id} config for @${activeUser}.`,
    });
    await loadRoles(activeUser);
  };

  const handleDeleteCustomRole = async () => {
    if (!role?.custom) return;
    setSaving(true);
    const nextCustom = customRoles.filter((x) => x.id !== role.id);
    const res = await kakuinApi.saveSubagentConfig({
      user: activeUser,
      overrides,
      custom_roles: nextCustom,
    });
    setSaving(false);
    if (!res.ok) {
      setStatusMsg({ tone: "err", text: res.error ?? "Delete failed" });
      return;
    }
    setSelectedId("reviewer");
    setStatusMsg({
      tone: "ok",
      text:
        locale === "vi"
          ? `Đã xóa custom role @${role.id}.`
          : `Deleted custom role @${role.id}.`,
    });
    await loadRoles(activeUser);
  };

  const handleAddCustomRole = async () => {
    const rid = customId.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(rid)) {
      setStatusMsg({
        tone: "err",
        text:
          locale === "vi"
            ? "ID custom role: 2-32 ký tự a-z, 0-9, -, _."
            : "Custom ID: 2-32 chars a-z, 0-9, -, _.",
      });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    const nextCustom: CustomSubagent[] = [
      ...customRoles,
      {
        id: rid,
        display_name: customName.trim() || rid,
        model: customModel,
        veto: customVeto,
        enabled: true,
        description: customDesc.trim(),
        custom_instructions: customPrompt.trim(),
      },
    ];
    const res = await kakuinApi.saveSubagentConfig({
      user: activeUser,
      overrides,
      custom_roles: nextCustom,
    });
    setSaving(false);
    if (!res.ok) {
      setStatusMsg({
        tone: "err",
        text: res.error ?? "Could not add custom sub-agent",
      });
      return;
    }
    setCustomId("");
    setCustomName("");
    setCustomDesc("");
    setCustomPrompt("");
    setCustomVeto(false);
    setShowCustomForm(false);
    setSelectedId(rid);
    setStatusMsg({
      tone: "ok",
      text:
        locale === "vi"
          ? `Đã thêm custom sub-agent @${rid} cho @${activeUser}.`
          : `Added @${rid} for @${activeUser}.`,
    });
    await loadRoles(activeUser);
  };

  const handleResetProfile = async () => {
    setSaving(true);
    setStatusMsg(null);
    const res = await kakuinApi.resetSubagentConfig(activeUser);
    setSaving(false);
    if (!res.ok) {
      setStatusMsg({ tone: "err", text: res.error ?? "Reset failed" });
      return;
    }
    setStatusMsg({
      tone: "ok",
      text:
        locale === "vi"
          ? `Đã reset cấu hình user @${activeUser} về mặc định.`
          : `Reset @${activeUser} to defaults.`,
    });
    await loadRoles(activeUser);
  };

  const userOptions: SelectOption[] = useMemo(
    () =>
      users.map((u) => ({
        value: u,
        label: `@${u}`,
        hint: u === "default" ? "base" : "profile",
      })),
    [users]
  );

  const roleOptions: SelectOption[] = useMemo(
    () =>
      mergedRoles
        .filter((r) => !r.experimental && r.enabled)
        .map((r) => ({
          value: r.id,
          label: r.id,
          hint: r.name[locale],
          dotColor: r.veto ? "#d8412f" : "#5a9f4a",
          badge: r.veto ? "VETO" : r.model,
          badgeTone: r.veto ? "veto" : "neutral",
        })),
    [mergedRoles, locale]
  );

  return (
    <main className="subpage-main">
      <SubpageHeader
        kanji={c.kanji}
        eyebrow={c.eyebrow}
        title={c.title}
        brush={c.brush}
        subtitle={c.sub}
      />

      <section className="workbench-section">
        <div className="wrap">
          {online === false ? (
            <BackendOfflineCard
              locale={locale}
              error={offlineErr}
              onRetry={() => loadRoles(activeUser)}
            />
          ) : (
            <>
              {/* Per-user Sub-Agent Profile Bar */}
              <div
                className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                style={{
                  marginBottom: 20,
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 12,
                  alignItems: "center",
                  justifyContent: "space-between",
                  ...(textures.tornLight
                    ? { backgroundImage: `url("${textures.tornLight}")` }
                    : {}),
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 10,
                    alignItems: "center",
                  }}
                >
                  <span
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 11.5,
                      color: "var(--ink-mute)",
                    }}
                  >
                    {locale === "vi" ? "Hồ sơ user:" : "User profile:"}
                  </span>
                  <div style={{ minWidth: 165 }}>
                    <KakuinSelect
                      id="user-profile-sel"
                      value={activeUser}
                      options={userOptions}
                      onChange={switchUser}
                    />
                  </div>
                  <input
                    type="text"
                    value={newUserInput}
                    onChange={(e) => setNewUserInput(e.target.value)}
                    placeholder={
                      locale === "vi"
                        ? "vd: alice, lead-be"
                        : "e.g. alice, lead-be"
                    }
                    style={{
                      padding: "6px 10px",
                      fontSize: 12,
                      fontFamily: "var(--mono)",
                      borderRadius: 7,
                      border: "1px solid var(--line)",
                      background: "#fff",
                      width: 150,
                    }}
                  />
                  <button
                    type="button"
                    className="preset-chip"
                    onClick={() => {
                      if (newUserInput.trim()) {
                        switchUser(newUserInput);
                        setNewUserInput("");
                      }
                    }}
                  >
                    {locale === "vi" ? "+ Tạo / Chuyển" : "+ Switch / New"}
                  </button>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 8,
                    alignItems: "center",
                  }}
                >
                  <button
                    type="button"
                    className="preset-chip"
                    onClick={() => setShowCustomForm((v) => !v)}
                  >
                    {showCustomForm
                      ? locale === "vi"
                        ? "Đóng form"
                        : "Close form"
                      : locale === "vi"
                        ? "+ Sub-Agent riêng"
                        : "+ Custom Sub-Agent"}
                  </button>
                  <button
                    type="button"
                    className="preset-chip"
                    disabled={saving}
                    onClick={handleResetProfile}
                  >
                    {locale === "vi" ? "Reset về mặc định" : "Reset profile"}
                  </button>
                </div>

                {statusMsg && (
                  <div
                    style={{
                      width: "100%",
                      fontFamily: "var(--mono)",
                      fontSize: 11.5,
                      color: statusMsg.tone === "ok" ? "#09665b" : "#b8293d",
                    }}
                  >
                    {statusMsg.text}
                  </div>
                )}
              </div>

              {showCustomForm && (
                <div
                  className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                  style={{
                    marginBottom: 20,
                    ...(textures.tornLight
                      ? { backgroundImage: `url("${textures.tornLight}")` }
                      : {}),
                  }}
                >
                  <div
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 12,
                      fontWeight: 600,
                      marginBottom: 12,
                    }}
                  >
                    {locale === "vi"
                      ? `Tạo custom sub-agent cho @${activeUser}`
                      : `Create custom sub-agent for @${activeUser}`}
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(180px, 1fr))",
                      gap: 10,
                    }}
                  >
                    <input
                      type="text"
                      value={customId}
                      onChange={(e) => setCustomId(e.target.value)}
                      placeholder="id (e.g. frontend-ux)"
                      style={{
                        padding: "7px 10px",
                        fontFamily: "var(--mono)",
                        fontSize: 12,
                        borderRadius: 7,
                        border: "1px solid var(--line)",
                        background: "#fff",
                      }}
                    />
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="Display name"
                      style={{
                        padding: "7px 10px",
                        fontSize: 12,
                        borderRadius: 7,
                        border: "1px solid var(--line)",
                        background: "#fff",
                      }}
                    />
                    <KakuinSelect
                      id="custom-model-sel"
                      value={customModel}
                      options={MODEL_OPTIONS}
                      fullWidth
                      onChange={(v) =>
                        setCustomModel(v as "pro" | "flash" | "flash_lite")
                      }
                    />
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 12,
                        fontFamily: "var(--mono)",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={customVeto}
                        onChange={(e) => setCustomVeto(e.target.checked)}
                      />
                      VETO authority
                    </label>
                  </div>
                  <input
                    type="text"
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    placeholder={
                      locale === "vi"
                        ? "Mô tả ngắn nhiệm vụ..."
                        : "Short mission description..."
                    }
                    style={{
                      width: "100%",
                      marginTop: 10,
                      padding: "7px 10px",
                      fontSize: 12,
                      borderRadius: 7,
                      border: "1px solid var(--line)",
                      background: "#fff",
                    }}
                  />
                  <textarea
                    rows={3}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder={
                      locale === "vi"
                        ? "Hướng dẫn riêng (custom instructions)..."
                        : "Custom instructions..."
                    }
                    style={{
                      width: "100%",
                      marginTop: 8,
                      padding: "7px 10px",
                      fontSize: 12,
                      fontFamily: "var(--mono)",
                      borderRadius: 7,
                      border: "1px solid var(--line)",
                      background: "#fff",
                    }}
                  />
                  <div
                    style={{
                      marginTop: 10,
                      display: "flex",
                      justifyContent: "flex-end",
                    }}
                  >
                    <button
                      type="button"
                      className="preset-chip active"
                      disabled={saving}
                      onClick={handleAddCustomRole}
                    >
                      {saving
                        ? "..."
                        : locale === "vi"
                          ? `Lưu @${customId || "role"} vào @${activeUser}`
                          : `Save to @${activeUser}`}
                    </button>
                  </div>
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                  marginBottom: 20,
                }}
              >
                <div className="preset-row" style={{ marginTop: 0 }}>
                  {c.filters.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`preset-chip${filter === f.id ? " active" : ""}`}
                      onClick={() => setFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span
                    className="k-status-pill"
                    style={{
                      background: "rgba(14,159,142,0.14)",
                      color: "#09665b",
                    }}
                  >
                    <span
                      className="k-dot"
                      style={{ backgroundColor: "#0e9f8e" }}
                    />
                    @{activeUser} · GET /api/roles
                  </span>
                  <div className="k-seg">
                    <button
                      type="button"
                      className={`k-seg-btn${viewMode === "table" ? " active-fail" : ""}`}
                      style={
                        viewMode === "table"
                          ? { background: "#181a1f" }
                          : undefined
                      }
                      onClick={() => setViewMode("table")}
                    >
                      Table
                    </button>
                    <button
                      type="button"
                      className={`k-seg-btn${viewMode === "cards" ? " active-fail" : ""}`}
                      style={
                        viewMode === "cards"
                          ? { background: "#181a1f" }
                          : undefined
                      }
                      onClick={() => setViewMode("cards")}
                    >
                      Cards
                    </button>
                  </div>
                </div>
              </div>

              {role && (
                <div
                  className="workbench-grid"
                  style={{
                    gridTemplateColumns: "minmax(0, 1.32fr) minmax(0, 0.88fr)",
                  }}
                  data-pxr=""
                >
                  {viewMode === "table" ? (
                    <div className="k-table-wrap">
                      <table className="k-table clickable">
                        <thead>
                          <tr>
                            <th>Role</th>
                            <th>Model</th>
                            <th>DB Stats</th>
                            <th className="num">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((r) => (
                            <tr
                              key={r.id}
                              className={
                                r.id === selectedId ? "selected" : undefined
                              }
                              style={r.enabled ? undefined : { opacity: 0.58 }}
                              onClick={() => setSelectedId(r.id)}
                            >
                              <td>
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 10,
                                  }}
                                >
                                  <span
                                    className={`agent-avatar-frame sm${r.veto ? " veto" : ""}`}
                                  >
                                    <AgentSprite
                                      roleId={r.custom ? "implementer" : r.id}
                                      alt={r.name[locale]}
                                      size="sm"
                                      speed={
                                        r.stats.working > 0
                                          ? "fast"
                                          : r.id === selectedId
                                            ? "normal"
                                            : "calm"
                                      }
                                      phaseIndex={r.roomOrder}
                                    />
                                  </span>
                                  <div>
                                    <div
                                      style={{
                                        fontWeight: 500,
                                        color: "var(--ink-head)",
                                      }}
                                    >
                                      {r.name[locale]}
                                      {r.customized && (
                                        <span
                                          style={{
                                            marginLeft: 6,
                                            fontSize: 9.5,
                                            fontFamily: "var(--mono)",
                                            color: "#0e9f8e",
                                          }}
                                        >
                                          {r.custom ? "CUSTOM" : "MODIFIED"}
                                        </span>
                                      )}
                                    </div>
                                    <div
                                      style={{
                                        fontFamily: "var(--mono)",
                                        fontSize: 10.5,
                                        color: "var(--ink-mute)",
                                      }}
                                    >
                                      @{r.id}
                                      {r.experimental ? " · exp" : ""}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <span className="k-status-pill info">
                                  {r.model}
                                </span>
                              </td>
                              <td
                                style={{
                                  fontFamily: "var(--mono)",
                                  fontSize: 11,
                                  color: "var(--ink-soft)",
                                }}
                              >
                                {r.stats.total_tasks} tasks · {r.stats.passed}{" "}
                                pass
                                {r.stats.vetoes > 0
                                  ? ` · ${r.stats.vetoes} veto`
                                  : ""}
                              </td>
                              <td className="num">
                                <div
                                  style={{
                                    display: "inline-flex",
                                    gap: 4,
                                    alignItems: "center",
                                  }}
                                >
                                  {!r.enabled && (
                                    <span className="k-status-pill">OFF</span>
                                  )}
                                  {r.veto ? (
                                    <span className="k-status-pill veto">
                                      <span
                                        className="k-dot"
                                        style={{ backgroundColor: "#c026d3" }}
                                      />
                                      VETO
                                    </span>
                                  ) : (
                                    r.enabled && (
                                      <span className="k-status-pill">
                                        standard
                                      </span>
                                    )
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="role-grid">
                      {filtered.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className={`role-card${r.id === selectedId ? " active" : ""}${r.veto ? " veto" : ""}`}
                          style={r.enabled ? undefined : { opacity: 0.58 }}
                          onClick={() => setSelectedId(r.id)}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 6,
                              marginBottom: 4,
                            }}
                          >
                            <span
                              style={{
                                fontFamily: "var(--mono)",
                                fontSize: 10,
                                letterSpacing: "0.04em",
                                opacity: 0.65,
                              }}
                            >
                              {r.short}
                            </span>
                            <div style={{ display: "flex", gap: 4 }}>
                              {!r.enabled && (
                                <span className="badge-dark">OFF</span>
                              )}
                              {r.veto && (
                                <span className="badge-dark veto">VETO</span>
                              )}
                              <span className="badge-dark">{r.model}</span>
                            </div>
                          </div>
                          <div className="role-card-hero">
                            <span
                              className={`agent-avatar-frame md${r.id === selectedId ? " dark" : ""}${r.veto ? " veto" : ""}`}
                            >
                              <AgentSprite
                                roleId={r.custom ? "implementer" : r.id}
                                alt={r.name[locale]}
                                size="md"
                                speed={
                                  r.stats.working > 0 || r.id === selectedId
                                    ? "fast"
                                    : "normal"
                                }
                                phaseIndex={r.roomOrder}
                              />
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontFamily: "var(--mono)",
                                  fontSize: 12.5,
                                  fontWeight: 500,
                                }}
                              >
                                {r.name[locale]}
                              </div>
                              <div
                                style={{
                                  fontFamily: "var(--mono)",
                                  fontSize: 10.5,
                                  opacity: 0.65,
                                  marginTop: 2,
                                }}
                              >
                                {r.stats.total_tasks} tasks · {r.stats.passed}{" "}
                                pass
                              </div>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Sticky Dark OS Role Dossier + Per-User Config Editor */}
                  <div
                    className={`dossier-panel paper-dark${textures.tornDark ? "" : " fallback"}`}
                    style={
                      textures.tornDark
                        ? { backgroundImage: `url("${textures.tornDark}")` }
                        : undefined
                    }
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        marginBottom: 14,
                      }}
                    >
                      <span
                        className={`agent-avatar-frame dark lg${role.veto ? " veto" : ""}`}
                      >
                        <AgentSprite
                          roleId={role.custom ? "implementer" : role.id}
                          alt={role.name[locale]}
                          size="lg"
                          speed="normal"
                        />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="eyebrow" style={{ color: "var(--dm)" }}>
                          @{role.id}
                        </div>
                        <h2
                          style={{
                            margin: "4px 0 6px",
                            fontFamily: "var(--sans)",
                            fontSize: 22,
                            fontWeight: 500,
                            color: "#fff",
                          }}
                        >
                          {role.name[locale]}
                        </h2>
                        <span
                          className={`k-status-pill ${role.veto ? "dark-veto" : "dark-ok"}`}
                        >
                          {role.veto ? c.dossier.vetoYes : c.dossier.vetoNo}
                        </span>
                      </div>
                    </div>

                    <div
                      className="dossier-row"
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(4, 1fr)",
                        gap: 8,
                      }}
                    >
                      <div>
                        <div className="dossier-k">Tasks</div>
                        <div
                          className="dossier-v"
                          style={{ fontFamily: "var(--mono)" }}
                        >
                          {role.stats.total_tasks}
                        </div>
                      </div>
                      <div>
                        <div className="dossier-k">Passed</div>
                        <div
                          className="dossier-v"
                          style={{
                            fontFamily: "var(--mono)",
                            color: "#96e086",
                          }}
                        >
                          {role.stats.passed}
                        </div>
                      </div>
                      <div>
                        <div className="dossier-k">Working</div>
                        <div
                          className="dossier-v"
                          style={{
                            fontFamily: "var(--mono)",
                            color: "#ffd98a",
                          }}
                        >
                          {role.stats.working}
                        </div>
                      </div>
                      <div>
                        <div className="dossier-k">Vetoes</div>
                        <div
                          className="dossier-v"
                          style={{
                            fontFamily: "var(--mono)",
                            color: "#ff9080",
                          }}
                        >
                          {role.stats.vetoes}
                        </div>
                      </div>
                    </div>

                    <div className="dossier-row">
                      <div className="dossier-k">{c.dossier.mission}</div>
                      <div className="dossier-v">{role.mission[locale]}</div>
                    </div>

                    {/* Interactive per-user override controls */}
                    <div
                      className="dossier-row"
                      style={{
                        borderTop: "1px solid rgba(255,255,255,0.12)",
                        paddingTop: 12,
                        marginTop: 4,
                      }}
                    >
                      <div
                        className="dossier-k"
                        style={{ color: "#96e086", marginBottom: 8 }}
                      >
                        {locale === "vi"
                          ? `Cấu hình riêng cho @${activeUser}`
                          : `Per-user config for @${activeUser}`}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          gap: 16,
                          flexWrap: "wrap",
                          marginBottom: 10,
                        }}
                      >
                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 12,
                            color: "#fff",
                            fontFamily: "var(--mono)",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={draftEnabled}
                            onChange={(e) => setDraftEnabled(e.target.checked)}
                          />
                          {locale === "vi" ? "Bật role" : "Enabled"}
                        </label>
                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 12,
                            color:
                              role.id === "implementer" ? "#999" : "#ffb0a6",
                            fontFamily: "var(--mono)",
                          }}
                          title={
                            role.id === "implementer"
                              ? "Maker ≠ Checker lock"
                              : undefined
                          }
                        >
                          <input
                            type="checkbox"
                            checked={draftVeto}
                            disabled={role.id === "implementer"}
                            onChange={(e) => setDraftVeto(e.target.checked)}
                          />
                          VETO
                        </label>
                      </div>
                      <div style={{ marginBottom: 10 }}>
                        <KakuinSelect
                          id="draft-model-sel"
                          value={draftModel}
                          options={MODEL_OPTIONS}
                          fullWidth
                          onChange={(v) =>
                            setDraftModel(v as "pro" | "flash" | "flash_lite")
                          }
                        />
                      </div>
                      <textarea
                        rows={3}
                        value={draftInstructions}
                        onChange={(e) => setDraftInstructions(e.target.value)}
                        placeholder={
                          locale === "vi"
                            ? "Hướng dẫn bổ sung cho sub-agent này theo user..."
                            : "User-specific instructions for this sub-agent..."
                        }
                        style={{
                          width: "100%",
                          padding: "7px 9px",
                          borderRadius: 7,
                          border: "1px solid rgba(255,255,255,0.2)",
                          background: "rgba(0,0,0,0.28)",
                          color: "#f4f0e7",
                          fontFamily: "var(--mono)",
                          fontSize: 11.5,
                        }}
                      />
                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          marginTop: 10,
                          justifyContent: "flex-end",
                        }}
                      >
                        {role.custom && (
                          <button
                            type="button"
                            className="preset-chip"
                            disabled={saving}
                            onClick={handleDeleteCustomRole}
                          >
                            {locale === "vi" ? "Xóa" : "Delete"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="preset-chip active"
                          disabled={saving}
                          onClick={handleSaveRoleConfig}
                        >
                          {saving
                            ? "..."
                            : locale === "vi"
                              ? `Lưu cho @${activeUser}`
                              : `Save for @${activeUser}`}
                        </button>
                      </div>
                    </div>

                    <div
                      className="dossier-row"
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 8,
                      }}
                    >
                      <div>
                        <div className="dossier-k">{c.dossier.model}</div>
                        <div
                          className="dossier-v"
                          style={{ fontFamily: "var(--mono)", fontSize: 12 }}
                        >
                          {role.model}
                        </div>
                      </div>
                      <div>
                        <div className="dossier-k">{c.dossier.rework}</div>
                        <div
                          className="dossier-v"
                          style={{ fontFamily: "var(--mono)", fontSize: 12 }}
                        >
                          {maxRework}
                        </div>
                      </div>
                    </div>
                    <div className="dossier-row">
                      <div className="dossier-k">{c.dossier.prompt}</div>
                      <code
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11.5,
                          color: "#96e086",
                        }}
                      >
                        {role.prompt}
                      </code>
                    </div>
                  </div>
                </div>
              )}

              {/* Maker != Checker validated by POST /api/roles/check-pair */}
              <div
                className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                style={{
                  marginTop: 32,
                  ...(textures.tornLight
                    ? { backgroundImage: `url("${textures.tornLight}")` }
                    : {}),
                }}
                data-pxr=""
              >
                <h2 className="h3" style={{ fontSize: 22 }}>
                  {c.simTitle}
                </h2>
                <p
                  className="pillar-lead"
                  style={{ marginTop: 6, marginBottom: 16 }}
                >
                  {locale === "vi"
                    ? "Kiểm tra trực tiếp qua POST /api/roles/check-pair."
                    : "Validated live by POST /api/roles/check-pair."}
                </p>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                    gap: 14,
                    alignItems: "end",
                  }}
                >
                  <div>
                    <label htmlFor="maker-sel" className="wb-label">
                      {c.makerLabel}
                    </label>
                    <KakuinSelect
                      id="maker-sel"
                      value={maker}
                      options={roleOptions}
                      fullWidth
                      onChange={setMaker}
                    />
                  </div>
                  <div>
                    <label htmlFor="checker-sel" className="wb-label">
                      {c.checkerLabel}
                    </label>
                    <KakuinSelect
                      id="checker-sel"
                      value={checker}
                      options={roleOptions}
                      fullWidth
                      onChange={setChecker}
                    />
                  </div>
                  <div
                    style={{
                      padding: "10px 14px",
                      background:
                        pairMsg?.status === "blocked"
                          ? "#fdf4ff"
                          : pairMsg?.status === "ok"
                            ? "#f0fbf9"
                            : "#fffbeb",
                      border: `1.5px solid ${pairMsg?.status === "blocked" ? "var(--veto)" : pairMsg?.status === "ok" ? "#0e9f8e" : "#d99b00"}`,
                      borderRadius: 9,
                      fontFamily: "var(--mono)",
                      fontSize: 12,
                    }}
                  >
                    {pairMsg?.message ?? "..."}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
