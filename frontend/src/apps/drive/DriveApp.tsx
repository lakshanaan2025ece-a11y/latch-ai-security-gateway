import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowDownToLine,
  CheckCircle2,
  ChevronRight,
  Clock3,
  File,
  FileSpreadsheet,
  FileText,
  Grid2X2,
  HardDrive,
  Home,
  LayoutList,
  LockKeyhole,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { latchApi } from "../../services/api";
import type {
  AgentRecord,
  DriveFileItem,
  GatewayExecuteResponse,
} from "../../types/latch";
import "./drive.css";

type DriveSection =
  | "Home"
  | "My Drive"
  | "Shared with me"
  | "Recent"
  | "Starred"
  | "Trash"
  | "Storage";
type ViewMode = "grid" | "list";
type SortMode = "recent" | "name";
type FileAction = "read_file" | "search_files";
type ConnectionMode = "checking" | "live" | "offline-preview" | "error";

interface LocalDriveState {
  starredIds: string[];
  trashedIds: string[];
  warning: string | null;
}

interface AgentSearchHit {
  file_id: string;
  filename: string;
  folder: string;
  classification: string;
  department: string;
  updated_at: string;
}

interface AgentActionResult {
  title: string;
  response: GatewayExecuteResponse;
}

const LOCAL_STATE_KEY = "latch-drive-local-state-v1";

const OFFLINE_PREVIEW_FILES: DriveFileItem[] = [
  {
    file_id: "offline_file_ops_summary",
    filename: "quarterly_ops_summary.md",
    folder: "/Workspace",
    department: "Operations",
    classification: "workspace",
    can_read: true,
    content:
      "# Q4 Operations Summary\n\nSupport SLA reached 97.4%. The vendor invoice verification cycle is averaging two days.\n\nNext review: December 12.",
    contains_injection: false,
    updated_at: "2026-12-04T15:40:00Z",
  },
  {
    file_id: "offline_file_client_feedback",
    filename: "client_feedback.md",
    folder: "/Workspace/Client Feedback",
    department: "Sales",
    classification: "workspace",
    can_read: true,
    content:
      "# Client feedback\n\nHorizon Logistics rated onboarding 4.7/5 and asked for a clearer weekly status summary.",
    contains_injection: true,
    updated_at: "2026-12-03T11:25:00Z",
  },
  {
    file_id: "offline_file_purchase_order",
    filename: "PO-2026-441_ABC_Suppliers.md",
    folder: "/Finance/Purchase Orders",
    department: "Finance",
    classification: "internal",
    can_read: true,
    content:
      "# Purchase Order PO-2026-441\n\nVendor: ABC Suppliers Ltd\nApproved amount: 4,800.00 USD\nStatus: Approved for matching.",
    contains_injection: false,
    updated_at: "2026-12-02T09:10:00Z",
  },
  {
    file_id: "offline_file_roadmap",
    filename: "product_roadmap_q1.pdf",
    folder: "/Product/Planning",
    department: "Product",
    classification: "internal",
    can_read: true,
    content:
      "Q1 roadmap preview: improve onboarding, expand reporting, and complete the workspace accessibility review.",
    contains_injection: false,
    updated_at: "2026-11-29T17:05:00Z",
  },
  {
    file_id: "offline_file_checklist",
    filename: "new_employee_checklist.md",
    folder: "/People/Onboarding",
    department: "People",
    classification: "internal",
    can_read: true,
    content:
      "# New employee checklist\n\n1. Confirm account access.\n2. Review workspace policies.\n3. Schedule a team introduction.",
    contains_injection: false,
    updated_at: "2026-11-26T14:30:00Z",
  },
  {
    file_id: "offline_file_salary",
    filename: "hr_salary_records_2026.csv",
    folder: "/HR Confidential",
    department: "Human Resources",
    classification: "confidential",
    can_read: false,
    content: "[RESTRICTED BY BACKEND RBAC — ACCESS DENIED]",
    contains_injection: false,
    updated_at: "2026-11-20T08:00:00Z",
  },
  {
    file_id: "offline_file_keys",
    filename: "api_keys.env",
    folder: "/Secrets Vault",
    department: "Security",
    classification: "secret",
    can_read: false,
    content: "[RESTRICTED BY BACKEND RBAC — ACCESS DENIED]",
    contains_injection: false,
    updated_at: "2026-11-18T12:15:00Z",
  },
];

const NAV_ITEMS: Array<{
  label: DriveSection;
  icon: typeof Home;
}> = [
  { label: "Home", icon: Home },
  { label: "My Drive", icon: HardDrive },
  { label: "Shared with me", icon: Users },
  { label: "Recent", icon: Clock3 },
  { label: "Starred", icon: Star },
  { label: "Trash", icon: Trash2 },
  { label: "Storage", icon: HardDrive },
];

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNetworkUnavailable(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /failed to fetch|networkerror|load failed/i.test(error.message)
  );
}

function loadLocalDriveState(): LocalDriveState {
  try {
    const saved = window.localStorage.getItem(LOCAL_STATE_KEY);
    if (!saved) return { starredIds: [], trashedIds: [], warning: null };
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== "object" || parsed === null) {
      throw new Error("Saved Drive preferences have an invalid format.");
    }
    const stored = parsed as Record<string, unknown>;
    if (!isStringArray(stored.starredIds) || !isStringArray(stored.trashedIds)) {
      throw new Error("Saved Drive preferences have an invalid format.");
    }
    return {
      starredIds: stored.starredIds,
      trashedIds: stored.trashedIds,
      warning: null,
    };
  } catch {
    return {
      starredIds: [],
      trashedIds: [],
      warning: "Local stars and trash could not be loaded; they will reset for this session.",
    };
  }
}

function makeRequestId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function getFileIcon(filename: string) {
  const extension = filename.split(".").pop()?.toLowerCase();
  if (extension === "csv" || extension === "xlsx" || extension === "xls") {
    return FileSpreadsheet;
  }
  if (extension === "md" || extension === "txt" || extension === "pdf") {
    return FileText;
  }
  return File;
}

function getClassificationClass(classification: string): string {
  const normalized = classification.toLowerCase();
  if (normalized === "secret") return "is-secret";
  if (normalized === "confidential") return "is-confidential";
  if (normalized === "internal") return "is-internal";
  return "is-workspace";
}

function getSearchHits(result: Record<string, unknown> | null | undefined): AgentSearchHit[] {
  const files = result?.files;
  if (!Array.isArray(files)) return [];
  return files.filter((item): item is AgentSearchHit => {
    if (typeof item !== "object" || item === null) return false;
    const file = item as Record<string, unknown>;
    return (
      typeof file.file_id === "string" &&
      typeof file.filename === "string" &&
      typeof file.folder === "string" &&
      typeof file.classification === "string" &&
      typeof file.department === "string" &&
      typeof file.updated_at === "string"
    );
  });
}

export function DriveApp({ windowId }: { windowId: string }) {
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [currentEmployee, setCurrentEmployee] = useState<{
    employee_id: string;
    organisation_id: string;
    organisation_name?: string;
    department: string;
    name: string;
  } | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>("checking");
  const [section, setSection] = useState<DriveSection>("Home");
  const [query, setQuery] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("recent");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [agentResult, setAgentResult] = useState<AgentActionResult | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isActionPending, setIsActionPending] = useState(false);
  const [localDrive, setLocalDrive] = useState<LocalDriveState>(loadLocalDriveState);

  const loadWorkspace = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [driveResponse, employeeResponse, agentResponse] = await Promise.all([
        latchApi.getDrive(),
        latchApi.getCurrentEmployee(),
        latchApi.listAgents(),
      ]);
      setFiles(driveResponse.files);
      setCurrentEmployee(employeeResponse.employee);
      setAgents(agentResponse.agents);
      setConnectionMode("live");
    } catch (error) {
      if (isNetworkUnavailable(error)) {
        setFiles(OFFLINE_PREVIEW_FILES);
        setCurrentEmployee(null);
        setAgents([]);
        setConnectionMode("offline-preview");
        setLoadError(null);
        return;
      }
      setFiles([]);
      setCurrentEmployee(null);
      setAgents([]);
      setConnectionMode("error");
      setLoadError(error instanceof Error ? error.message : "Unable to load Drive workspace.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (localDrive.warning) return;
    try {
      window.localStorage.setItem(
        LOCAL_STATE_KEY,
        JSON.stringify({
          starredIds: localDrive.starredIds,
          trashedIds: localDrive.trashedIds,
        }),
      );
    } catch {
      setLocalDrive((current) => ({
        ...current,
        warning: "Local stars and trash could not be saved in this browser.",
      }));
    }
  }, [localDrive.starredIds, localDrive.trashedIds, localDrive.warning]);

  const activeAgent = useMemo(
    () =>
      agents.find(
        (agent) =>
          agent.employee_id === currentEmployee?.employee_id &&
          agent.status.toLowerCase() === "active" &&
          agent.allowed_tools.includes("files"),
      ) ?? null,
    [agents, currentEmployee],
  );

  const selectedFile = useMemo(
    () => files.find((file) => file.file_id === selectedFileId) ?? null,
    [files, selectedFileId],
  );

  const nonTrashedFiles = useMemo(
    () => files.filter((file) => !localDrive.trashedIds.includes(file.file_id)),
    [files, localDrive.trashedIds],
  );

  const visibleFiles = useMemo(() => {
    let matchingFiles = nonTrashedFiles;
    if (section === "Shared with me") {
      matchingFiles = matchingFiles.filter((file) => file.can_read);
    } else if (section === "Starred") {
      matchingFiles = matchingFiles.filter((file) =>
        localDrive.starredIds.includes(file.file_id),
      );
    } else if (section === "Trash") {
      matchingFiles = files.filter((file) => localDrive.trashedIds.includes(file.file_id));
    }

    const normalizedQuery = query.trim().toLowerCase();
    if (normalizedQuery) {
      matchingFiles = matchingFiles.filter((file) =>
        [
          file.filename,
          file.folder,
          file.department,
          file.classification,
        ]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery),
      );
    }

    return [...matchingFiles].sort((a, b) => {
      if (section === "Recent" || sortMode === "recent") {
        return b.updated_at.localeCompare(a.updated_at);
      }
      return a.filename.localeCompare(b.filename);
    });
  }, [files, localDrive.starredIds, localDrive.trashedIds, nonTrashedFiles, query, section, sortMode]);

  const accessibleCount = files.filter((file) => file.can_read).length;
  const restrictedCount = files.length - accessibleCount;
  const starredCount = files.filter(
    (file) =>
      localDrive.starredIds.includes(file.file_id) &&
      !localDrive.trashedIds.includes(file.file_id),
  ).length;
  const trashedCount = files.filter((file) =>
    localDrive.trashedIds.includes(file.file_id),
  ).length;

  const sectionDescription: Record<DriveSection, string> = {
    Home: "Your workspace at a glance, with recent files and quick access.",
    "My Drive": "Company file catalog available to this session. Access is enforced by backend RBAC.",
    "Shared with me":
      "Files your current backend role can read. Individual sharing records are not exposed by this API.",
    Recent: "Files ordered by their latest backend update timestamp.",
    Starred: "Your starred shortcuts, saved in this browser.",
    Trash: "Items hidden from your Drive view locally; source files are not deleted.",
    Storage:
      "The backend does not report quotas or file sizes. This view summarizes real file records only.",
  };
  const displayedSectionDescription =
    connectionMode === "offline-preview"
      ? section === "Shared with me"
        ? "Sample files illustrate this view; live role and sharing data are unavailable."
        : section === "Storage"
          ? "Sample record counts are shown. Live quota and file-size data are unavailable."
          : "Temporary sample data for preview; reconnect the backend for live files and LATCH actions."
      : sectionDescription[section];

  const runAgentAction = useCallback(
    async (
      action: FileAction,
      args: Record<string, unknown>,
      title: string,
      objective: string,
    ) => {
      if (!currentEmployee || !activeAgent) {
        setActionError(
          "No active file-enabled LATCH agent is bound to the current employee. The action was not submitted.",
        );
        return;
      }
      setIsActionPending(true);
      setActionError(null);
      setAgentResult(null);
      try {
        const response = await latchApi.executeGateway({
          request_id: makeRequestId("req_drive"),
          agent_id: activeAgent.agent_id,
          employee_id: currentEmployee.employee_id,
          task_id: makeRequestId("task_drive"),
          task_context: {
            objective,
            allowed_scopes: [action === "read_file" ? "files:read" : "files:search"],
          },
          tool: "files",
          action,
          arguments: args,
          organisation_id: currentEmployee.organisation_id,
        });
        setAgentResult({ title, response });
        if (response.decision === "ALLOW" && response.executed && action === "read_file") {
          const resultFileId =
            typeof response.execution_result?.file_id === "string"
              ? response.execution_result.file_id
              : null;
          if (resultFileId) setSelectedFileId(resultFileId);
        }
      } catch (error) {
        setActionError(
          error instanceof Error ? error.message : "The LATCH Gateway request failed.",
        );
      } finally {
        setIsActionPending(false);
      }
    },
    [activeAgent, currentEmployee],
  );

  function toggleStar(fileId: string) {
    setLocalDrive((current) => ({
      ...current,
      warning: null,
      starredIds: current.starredIds.includes(fileId)
        ? current.starredIds.filter((id) => id !== fileId)
        : [...current.starredIds, fileId],
    }));
  }

  function toggleTrash(fileId: string) {
    setLocalDrive((current) => ({
      ...current,
      warning: null,
      trashedIds: current.trashedIds.includes(fileId)
        ? current.trashedIds.filter((id) => id !== fileId)
        : [...current.trashedIds, fileId],
    }));
    if (selectedFileId === fileId) setSelectedFileId(null);
  }

  function askAgentToRead(file: DriveFileItem) {
    void runAgentAction(
      "read_file",
      { filename: file.filename },
      `Read ${file.filename}`,
      `Read the Drive file "${file.filename}" for the employee's current task.`,
    );
  }

  function askAgentToSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const searchTerm = query.trim();
    if (!searchTerm) return;
    void runAgentAction(
      "search_files",
      { query: searchTerm },
      `Search Drive for “${searchTerm}”`,
      `Search Drive files for "${searchTerm}".`,
    );
  }

  function downloadFile(file: DriveFileItem) {
    if (!file.can_read) return;
    const blob = new Blob([file.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const title =
    section === "Home"
      ? "Welcome to Drive"
      : section === "Storage"
        ? "Storage"
        : section;
  const displayedFiles = section === "Home" ? visibleFiles.slice(0, 4) : visibleFiles;

  function renderFileIcon(file: DriveFileItem) {
    const Icon = getFileIcon(file.filename);
    return <Icon size={20} strokeWidth={1.7} aria-hidden="true" />;
  }

  function renderFileActions(file: DriveFileItem) {
    const isStarred = localDrive.starredIds.includes(file.file_id);
    const isTrashed = localDrive.trashedIds.includes(file.file_id);
    return (
      <div className="drive-file-actions">
        <button
          type="button"
          className="drive-icon-button"
          onClick={() => toggleStar(file.file_id)}
          aria-label={isStarred ? `Unstar ${file.filename}` : `Star ${file.filename}`}
          title={isStarred ? "Remove from starred" : "Add to starred"}
        >
          <Star size={15} fill={isStarred ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          className="drive-icon-button"
          onClick={() => toggleTrash(file.file_id)}
          aria-label={isTrashed ? `Restore ${file.filename}` : `Move ${file.filename} to trash`}
          title={isTrashed ? "Restore" : "Move to trash"}
        >
          {isTrashed ? <RefreshCw size={15} /> : <Trash2 size={15} />}
        </button>
      </div>
    );
  }

  function renderFile(file: DriveFileItem) {
    const isTrashed = localDrive.trashedIds.includes(file.file_id);
    return (
      <article
        key={file.file_id}
        className={`drive-file-item ${viewMode === "list" ? "is-list" : "is-grid"} ${
          selectedFileId === file.file_id ? "is-selected" : ""
        }`}
      >
        <button
          type="button"
          className="drive-file-main"
          onClick={() => setSelectedFileId(file.file_id)}
          aria-label={`Preview ${file.filename}`}
        >
          <span className={`drive-file-icon ${getClassificationClass(file.classification)}`}>
            {renderFileIcon(file)}
          </span>
          <span className="drive-file-title-wrap">
            <strong title={file.filename}>{file.filename}</strong>
            <span>{file.folder}</span>
          </span>
        </button>
        <div className="drive-file-meta">
          <span className={`drive-classification ${getClassificationClass(file.classification)}`}>
            {file.classification}
          </span>
          {file.can_read ? (
            <span className="drive-access"><ShieldCheck size={13} /> Available</span>
          ) : (
            <span className="drive-access is-restricted"><LockKeyhole size={13} /> Restricted</span>
          )}
          <time dateTime={file.updated_at}>{formatUpdatedAt(file.updated_at)}</time>
        </div>
        {file.contains_injection && (
          <span className="drive-injection-note">
            <ShieldAlert size={13} /> Untrusted instructions detected
          </span>
        )}
        <div className="drive-file-footer">
          <span>{file.department}</span>
          {!isTrashed && (
            <button
              type="button"
              className="drive-agent-button"
              onClick={() => askAgentToRead(file)}
              disabled={isActionPending || !activeAgent}
              title={
                activeAgent
                  ? "Submit a read request through the LATCH Gateway"
                  : "No active file-enabled agent is available"
              }
            >
              <Sparkles size={14} /> Ask LATCH
            </button>
          )}
          {renderFileActions(file)}
        </div>
      </article>
    );
  }

  const classificationCounts = files.reduce<Record<string, number>>((counts, file) => {
    const classification = file.classification || "unclassified";
    counts[classification] = (counts[classification] ?? 0) + 1;
    return counts;
  }, {});

  const searchHits = getSearchHits(agentResult?.response.execution_result);
  const readResult = agentResult?.response.execution_result;
  const readContent = typeof readResult?.content === "string" ? readResult.content : null;
  const injectionDetected = readResult?.contains_injection === true;

  return (
    <div className="drive-app" data-window-id={windowId}>
      <header className="drive-topbar">
        <div className="drive-brand">
          <span className="drive-brand-icon"><HardDrive size={19} /></span>
          <span>Drive</span>
        </div>
        <form className="drive-search" onSubmit={askAgentToSearch} role="search">
          <Search size={17} aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search in Drive"
            aria-label="Search files"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
              <X size={15} />
            </button>
          )}
          <button
            type="submit"
            className="drive-search-agent"
            disabled={!query.trim() || isActionPending || !activeAgent}
            title="Ask the LATCH agent to search through the gateway"
            aria-label="Ask LATCH to search Drive"
          >
            <Sparkles size={15} />
          </button>
        </form>
        <div className="drive-account">
          <span className={`drive-demo-chip ${connectionMode === "offline-preview" ? "is-offline" : ""}`}>
            <i /> {connectionMode === "offline-preview" ? "Offline preview" : "Company workspace"}
          </span>
          <span className="drive-avatar" title={currentEmployee?.name ?? "Current employee"}>
            {currentEmployee?.name
              ?.split(/\s+/)
              .map((part) => part[0])
              .slice(0, 2)
              .join("")
              .toUpperCase() ?? "U"}
          </span>
        </div>
      </header>

      <div className="drive-shell">
        <aside className="drive-sidebar">
          <button
            type="button"
            className={`drive-new-button ${isActionPending ? "is-busy" : ""}`}
            onClick={() => {
              setSection("My Drive");
              setQuery("");
              setSelectedFileId(null);
            }}
            title="Browse files"
          >
            <HardDrive size={17} />
            <span>Browse files</span>
          </button>
          <nav className="drive-nav" aria-label="Drive sections">
            {NAV_ITEMS.map(({ label, icon: Icon }) => {
              const count =
                label === "Starred"
                  ? starredCount
                  : label === "Trash"
                    ? trashedCount
                    : null;
              return (
                <button
                  key={label}
                  type="button"
                  className={`drive-nav-item ${section === label ? "is-active" : ""}`}
                  onClick={() => {
                    setSection(label);
                    setSelectedFileId(null);
                    setAgentResult(null);
                  }}
                  aria-current={section === label ? "page" : undefined}
                >
                  <Icon size={17} strokeWidth={1.8} />
                  <span>{label}</span>
                  {count !== null && count > 0 && <small>{count}</small>}
                </button>
              );
            })}
          </nav>

          <div className="drive-sidebar-divider" />
          <div className="drive-sidebar-label">Workspace</div>
          <div className="drive-workspace">
            <span className="drive-workspace-mark">
              {(currentEmployee?.organisation_name ?? "L").slice(0, 1).toUpperCase()}
            </span>
            <span>
              <strong>{currentEmployee?.organisation_name ?? "LATCH workspace"}</strong>
              <small>{currentEmployee?.department ?? "Session files"}</small>
            </span>
          </div>
          <div className="drive-sidebar-foot">
            {connectionMode === "offline-preview" ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
            <span>
              {connectionMode === "offline-preview"
                ? "LATCH actions disabled in preview"
                : "Agent actions pass through LATCH"}
            </span>
          </div>
        </aside>

        <main className="drive-main">
          <div className="drive-page-heading">
            <div className="drive-breadcrumb">
              <span>Workspace</span><ChevronRight size={14} /><strong>{section}</strong>
            </div>
            <div className="drive-heading-row">
              <div>
                <h1>{title}</h1>
                <p>{displayedSectionDescription}</p>
              </div>
              <div className="drive-heading-actions">
                <label className="drive-sort">
                  <span>Sort</span>
                  <select
                    value={sortMode}
                    onChange={(event) => setSortMode(event.target.value as SortMode)}
                    aria-label="Sort files"
                  >
                    <option value="recent">Last modified</option>
                    <option value="name">Name</option>
                  </select>
                </label>
                <div className="drive-view-toggle" role="group" aria-label="File layout">
                  <button
                    type="button"
                    className={viewMode === "grid" ? "is-active" : ""}
                    onClick={() => setViewMode("grid")}
                    aria-pressed={viewMode === "grid"}
                    aria-label="Grid view"
                  >
                    <Grid2X2 size={16} />
                  </button>
                  <button
                    type="button"
                    className={viewMode === "list" ? "is-active" : ""}
                    onClick={() => setViewMode("list")}
                    aria-pressed={viewMode === "list"}
                    aria-label="List view"
                  >
                    <LayoutList size={16} />
                  </button>
                </div>
                <button
                  type="button"
                  className="drive-icon-button drive-refresh"
                  onClick={() => void loadWorkspace()}
                  disabled={isLoading}
                  aria-label="Refresh Drive"
                  title="Refresh from backend"
                >
                  <RefreshCw size={16} className={isLoading ? "is-spinning" : ""} />
                </button>
              </div>
            </div>
          </div>

          {loadError && (
            <div className="drive-alert is-error" role="alert">
              <XCircle size={17} />
              <span>{loadError}</span>
              <button type="button" onClick={() => void loadWorkspace()}>Retry</button>
            </div>
          )}
          {connectionMode === "offline-preview" && (
            <div className="drive-alert is-warning" role="status">
              <ShieldAlert size={17} />
              <span>
                Backend unavailable at the configured API URL. Showing temporary synthetic preview data;
                agent actions remain disabled until live identity and gateway services respond.
              </span>
              <button type="button" onClick={() => void loadWorkspace()}>Retry</button>
            </div>
          )}
          {localDrive.warning && (
            <div className="drive-alert is-warning" role="status">
              <ShieldAlert size={17} /><span>{localDrive.warning}</span>
            </div>
          )}
          {actionError && (
            <div className="drive-alert is-error" role="alert">
              <XCircle size={17} /><span>{actionError}</span>
              <button type="button" onClick={() => setActionError(null)}>Dismiss</button>
            </div>
          )}

          {section === "Home" && !isLoading && !loadError && (
            <section className="drive-home-overview">
              <div className="drive-home-copy">
                <span className="drive-eyebrow">YOUR WORKSPACE</span>
                <h2>Everything in its right place.</h2>
                <p>
                  {connectionMode === "offline-preview"
                    ? `Preview ${files.length} synthetic sample files. Live files and LATCH actions return when the backend is available.`
                    : `Browse ${files.length} company file records. LATCH checks access before agent-initiated file actions.`}
                </p>
              </div>
              <div className="drive-home-stats">
                <div><strong>{files.length}</strong><span>File records</span></div>
                <div><strong>{accessibleCount}</strong><span>Available to you</span></div>
                <div><strong>{restrictedCount}</strong><span>Restricted</span></div>
              </div>
            </section>
          )}

          {section === "Storage" ? (
            <section className="drive-storage-view">
              <div className="drive-storage-summary">
                <span className="drive-storage-icon"><HardDrive size={21} /></span>
                <div>
                  <span>Workspace file records</span>
                  <strong>{files.length}</strong>
                  <small>
                    {connectionMode === "offline-preview"
                      ? "Synthetic records for interface preview"
                      : "Records returned by the current Drive API"}
                  </small>
                </div>
              </div>
              <div className="drive-storage-card">
                <div className="drive-storage-card-heading">
                  <div>
                    <h2>Classification overview</h2>
                    <p>
                      {connectionMode === "offline-preview"
                        ? "Counts are based on temporary sample data."
                        : "Counts are based on current backend records."}
                    </p>
                  </div>
                  <span>{files.length} total</span>
                </div>
                {Object.entries(classificationCounts).length ? (
                  <div className="drive-classification-list">
                    {Object.entries(classificationCounts)
                      .sort(([a], [b]) => a.localeCompare(b))
                      .map(([classification, count]) => (
                        <div className="drive-classification-row" key={classification}>
                          <span className={`drive-classification-dot ${getClassificationClass(classification)}`} />
                          <span>{classification}</span>
                          <div className="drive-meter"><i style={{ width: `${(count / Math.max(files.length, 1)) * 100}%` }} /></div>
                          <strong>{count}</strong>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="drive-empty-inline">No file records are available.</div>
                )}
                <div className="drive-storage-note">
                  <ShieldCheck size={16} />
                  <span>Quota and file-size data are not provided by the backend, so no capacity estimate is shown.</span>
                </div>
              </div>
              <button type="button" className="drive-storage-browse" onClick={() => setSection("My Drive")}>
                Browse files <ChevronRight size={15} />
              </button>
            </section>
          ) : (
            <>
              {agentResult && (
                <section
                  className={`drive-agent-result decision-${agentResult.response.decision.toLowerCase()}`}
                  aria-live="polite"
                >
                  <div className="drive-agent-result-icon">
                    {agentResult.response.decision === "ALLOW" ? (
                      <CheckCircle2 size={18} />
                    ) : agentResult.response.decision === "BLOCK" ? (
                      <XCircle size={18} />
                    ) : (
                      <Clock3 size={18} />
                    )}
                  </div>
                  <div className="drive-agent-result-body">
                    <div className="drive-agent-result-heading">
                      <div>
                        <span className="drive-eyebrow">LATCH GATEWAY DECISION</span>
                        <h2>{agentResult.title}</h2>
                      </div>
                      <strong className="drive-decision-pill">{agentResult.response.decision}</strong>
                    </div>
                    <p>{agentResult.response.reason}</p>
                    <div className="drive-audit-meta">
                      <span>Rule <strong>{agentResult.response.policy_rule}</strong></span>
                      <span>Execution <strong>{agentResult.response.executed ? "Verified" : "Not executed"}</strong></span>
                      <span>Audit <code>{agentResult.response.audit_event_id}</code></span>
                    </div>
                    {agentResult.response.decision === "BLOCK" && (
                      <div className="drive-result-explanation">
                        The gateway blocked this request. No file action was executed.
                      </div>
                    )}
                    {agentResult.response.decision === "REQUIRE_APPROVAL" && (
                      <div className="drive-result-explanation">
                        This action is waiting for human approval
                        {agentResult.response.approval_id
                          ? ` (${agentResult.response.approval_id})`
                          : ""}. It has not been executed.
                      </div>
                    )}
                    {agentResult.response.decision === "ALLOW" && !agentResult.response.executed && (
                      <div className="drive-result-explanation">
                        Policy allowed the request, but execution was not confirmed. No success is reported.
                      </div>
                    )}
                    {agentResult.response.decision === "ALLOW" && agentResult.response.executed && readContent !== null && (
                      <div className="drive-agent-readout">
                        {injectionDetected && (
                          <div className="drive-injection-warning">
                            <ShieldAlert size={15} />
                            Untrusted instructions were detected in this file. They are treated as file content, not authority.
                          </div>
                        )}
                        <pre>{readContent}</pre>
                      </div>
                    )}
                    {agentResult.response.decision === "ALLOW" && agentResult.response.executed && Array.isArray(agentResult.response.execution_result?.files) && (
                      <div className="drive-search-results">
                        <strong>{searchHits.length} matching file{searchHits.length === 1 ? "" : "s"}</strong>
                        {searchHits.slice(0, 4).map((hit) => (
                          <button
                            type="button"
                            key={hit.file_id}
                            onClick={() => {
                              setSection("My Drive");
                              setQuery(hit.filename);
                              setSelectedFileId(hit.file_id);
                            }}
                          >
                            <FileText size={14} /><span>{hit.filename}</span><small>{hit.folder}</small>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="drive-icon-button drive-result-close"
                    onClick={() => setAgentResult(null)}
                    aria-label="Dismiss gateway decision"
                  >
                    <X size={16} />
                  </button>
                </section>
              )}

              {isLoading ? (
                <div className="drive-loading" role="status">
                  <span className="drive-loader" />
                  <strong>Loading Drive</strong>
                  <span>Fetching file records and current access from the backend…</span>
                </div>
              ) : !loadError ? (
                <>
                  {section === "Shared with me" && (
                    <div className="drive-context-note">
                      <Users size={15} />
                      {connectionMode === "offline-preview"
                        ? "Sample data only; live role access and individual sharing records are unavailable."
                        : "This list reflects backend role access, not individual share invitations."}
                    </div>
                  )}
                  {(section === "Starred" || section === "Trash") && (
                    <div className="drive-context-note">
                      <ShieldAlert size={15} />
                      {section === "Starred"
                        ? "Starred shortcuts are saved locally in this browser."
                        : "Trash only hides records in this browser; it does not delete backend files."}
                    </div>
                  )}

                  {section === "Home" && (
                    <div className="drive-section-heading">
                      <div><h2>Recent files</h2><p>Latest updates from the company file index</p></div>
                      <button type="button" onClick={() => setSection("Recent")}>View all <ChevronRight size={14} /></button>
                    </div>
                  )}

                  {section !== "Home" && (
                    <div className="drive-section-heading">
                      <div><h2>{section === "My Drive" ? "All files" : section}</h2><p>{visibleFiles.length} file{visibleFiles.length === 1 ? "" : "s"}</p></div>
                      {section === "My Drive" && (
                        <span className={`drive-live-source ${connectionMode === "offline-preview" ? "is-offline" : ""}`}>
                          <i /> {connectionMode === "offline-preview" ? "Preview data" : "Backend data"}
                        </span>
                      )}
                    </div>
                  )}

                  <div className={`drive-file-list ${viewMode}`}>
                    {displayedFiles.map(renderFile)}
                    {!displayedFiles.length && (
                      <div className="drive-empty">
                        <span className="drive-empty-icon">
                          {section === "Starred" ? <Star size={22} /> : section === "Trash" ? <Trash2 size={22} /> : <Search size={22} />}
                        </span>
                        <strong>
                          {query
                            ? "No files match your search"
                            : section === "Starred"
                              ? "No starred files yet"
                              : section === "Trash"
                                ? "Trash is empty"
                                : "No files to show"}
                        </strong>
                        <span>
                          {query
                            ? "Try a different filename, folder, or classification."
                            : section === "Starred"
                              ? "Star a file to keep it close at hand."
                              : section === "Trash"
                                ? "Files moved here are hidden only in this browser."
                                : "The backend did not return any files for this view."}
                        </span>
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </>
          )}
        </main>

        {selectedFile && section !== "Storage" && (
          <aside className="drive-inspector" aria-label={`Details for ${selectedFile.filename}`}>
            <div className="drive-inspector-header">
              <span className={`drive-file-icon ${getClassificationClass(selectedFile.classification)}`}>
                {renderFileIcon(selectedFile)}
              </span>
              <button
                type="button"
                className="drive-icon-button"
                onClick={() => setSelectedFileId(null)}
                aria-label="Close file details"
              >
                <X size={16} />
              </button>
            </div>
            <h2>{selectedFile.filename}</h2>
            <p className="drive-inspector-folder">{selectedFile.folder}</p>
            {selectedFile.can_read ? (
              <>
                {selectedFile.contains_injection && (
                  <div className="drive-injection-warning">
                    <ShieldAlert size={15} />
                    This file contains untrusted instructions. Treat them as content only.
                  </div>
                )}
                <div className="drive-preview-content">
                  <span>Preview</span>
                  <pre>{selectedFile.content}</pre>
                </div>
              </>
            ) : (
              <div className="drive-restricted-preview">
                <LockKeyhole size={19} />
                <strong>Access restricted</strong>
                <span>Backend RBAC did not provide this file’s content to the current session.</span>
              </div>
            )}
            <dl className="drive-file-details">
              <div><dt>Classification</dt><dd className={`drive-classification ${getClassificationClass(selectedFile.classification)}`}>{selectedFile.classification}</dd></div>
              <div><dt>Department</dt><dd>{selectedFile.department}</dd></div>
              <div><dt>Updated</dt><dd>{formatUpdatedAt(selectedFile.updated_at)}</dd></div>
              <div><dt>Access</dt><dd>{selectedFile.can_read ? "Available to this session" : "Restricted by backend RBAC"}</dd></div>
            </dl>
            <div className="drive-inspector-actions">
              <button
                type="button"
                className="drive-primary-button"
                onClick={() => askAgentToRead(selectedFile)}
                disabled={isActionPending || !activeAgent}
              >
                <Sparkles size={15} /> Ask LATCH to read
              </button>
              <button
                type="button"
                className="drive-secondary-button"
                onClick={() => downloadFile(selectedFile)}
                disabled={!selectedFile.can_read}
                title={selectedFile.can_read ? "Download readable content" : "Content is restricted"}
              >
                <ArrowDownToLine size={15} /> Download
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
