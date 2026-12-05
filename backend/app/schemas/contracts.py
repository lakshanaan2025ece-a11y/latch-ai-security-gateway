"""Shared Pydantic v2 request and response schemas for LATCH."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

DecisionType = Literal["ALLOW", "BLOCK", "REQUIRE_APPROVAL"]
ApprovalActionType = Literal["APPROVE", "REJECT"]


class TaskContext(BaseModel):
    objective: str = Field(..., min_length=1)
    allowed_scopes: list[str] = Field(default_factory=list)


class GatewayExecuteRequest(BaseModel):
    request_id: str = Field(..., min_length=1)
    agent_id: str = Field(..., min_length=1)
    employee_id: str = Field(..., min_length=1)
    task_id: str = Field(..., min_length=1)
    task_context: TaskContext
    tool: str = Field(..., min_length=1)
    action: str = Field(..., min_length=1)
    arguments: dict[str, Any] = Field(default_factory=dict)
    organisation_id: str = "org_001"
    run_id: str | None = None


class GatewayExecuteResponse(BaseModel):
    request_id: str
    decision: DecisionType
    reason: str
    policy_rule: str
    executed: bool
    execution_result: dict[str, Any] | None = None
    approval_id: str | None = None
    audit_event_id: str
    security_signals: list[str] = Field(default_factory=list)


class ApprovalDecisionRequest(BaseModel):
    reviewer_id: str | None = None
    decision: ApprovalActionType
    comment: str = ""
    override_arguments: dict[str, Any] | None = None


class ApprovalTamperTestRequest(BaseModel):
    reviewer_id: str | None = None
    tampered_amount: float | None = None
    tampered_recipient: str | None = None
    comment: str = "Simulated parameter tampering after approval submission"


class SecurityInvestigateRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)


class PersonalSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, min_length=1, max_length=100)
    theme: Literal["dark-navy", "light", "high-contrast"] | None = None
    accent_color: Literal["blue", "indigo", "emerald", "slate"] | None = None
    density: Literal["comfortable", "compact"] | None = None
    notifications_enabled: bool | None = None
    notify_security_alerts: bool | None = None
    notify_approvals: bool | None = None
    notify_work_agent: bool | None = None
    notify_system: bool | None = None
    language: Literal["en-US", "en-GB"] | None = None
    date_format: Literal["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"] | None = None
    time_format: Literal["24h", "12h"] | None = None
    timezone: Literal["UTC", "Asia/Kolkata", "America/New_York", "Europe/London"] | None = None


class SystemSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    show_desktop_icons: bool | None = None
    show_taskbar_clock: bool | None = None


class AgentSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, min_length=1, max_length=300)
    response_verbosity: Literal["concise", "detailed"] | None = None
    require_confirmation_hints: bool | None = None
    status: Literal["active", "paused"] | None = None


class SecuritySettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approval_threshold_usd: float = Field(..., ge=50.0, le=50000.0)


class OrganizationSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=2, max_length=120)


class AiRuntimeSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kill_switch_enabled: bool | None = None
    daily_request_limit: int | None = Field(default=None, ge=1, le=100)
    monthly_request_limit: int | None = Field(default=None, ge=1, le=1000)
    max_input_tokens: int | None = Field(default=None, ge=256, le=16000)
    max_output_tokens: int | None = Field(default=None, ge=64, le=2000)


class DriveReadRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=255)
    objective: str = Field(default="Inspect document in Enterprise Drive", min_length=1, max_length=500)


class DatabaseSearchRequest(BaseModel):
    table: str = Field(default="employees", min_length=1, max_length=64)
    search: str = ""
    department: str = ""
    role: str = ""
    status: str = ""
    requested_fields: list[str] = Field(default_factory=list)
    objective: str = Field(default="Search records in Company Database", min_length=1, max_length=500)


class DatabaseReadRequest(BaseModel):
    table: str = Field(default="employees", min_length=1, max_length=64)
    record_id: str = Field(..., min_length=1, max_length=64)
    requested_fields: list[str] = Field(default_factory=list)
    objective: str = Field(default="Read record detail in Company Database", min_length=1, max_length=500)


class BrowserNavigateRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048)
    objective: str = Field(default="Navigate to page in LATCH Secure Browser", min_length=1, max_length=500)


class BrowserSearchRequest(BaseModel):
    query: str = Field(default="", max_length=300)
    objective: str = Field(default="Search pages in LATCH Secure Browser", min_length=1, max_length=500)


class AgentChatRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    employee_id: str | None = None
    scenario_hint: str | None = None


class SessionSwitchRequest(BaseModel):
    employee_id: str = Field(..., min_length=1)


class CreateTaskRequest(BaseModel):
    title: str = Field(..., min_length=1)
    due_date: str = "2026-12-20"


class PostChatMessageRequest(BaseModel):
    channel: str = "#operations"
    content: str = Field(..., min_length=1)


class ComposeEmailRequest(BaseModel):
    to: str = Field(..., min_length=1)
    subject: str = Field(..., min_length=1, max_length=255)
    body: str = Field(default="", max_length=10000)
    cc: list[str] = Field(default_factory=list)
    email_id: str | None = None
    in_reply_to_email_id: str | None = None
    message_kind: Literal["compose", "reply", "forward"] = "compose"


class DraftEmailRequest(BaseModel):
    email_id: str | None = None
    to: str = ""
    cc: list[str] = Field(default_factory=list)
    subject: str = Field(default="", max_length=255)
    body: str = Field(default="", max_length=10000)
    in_reply_to_email_id: str | None = None
    message_kind: Literal["compose", "reply", "forward"] = "compose"


class MailActionRequest(BaseModel):
    action: Literal[
        "mark_read",
        "mark_unread",
        "star_email",
        "unstar_email",
        "archive_email",
        "restore_email",
        "trash_email",
        "spam_email",
        "unspam_email",
        "delete_email",
    ]
