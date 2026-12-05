import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  Inbox,
  MailPlus,
  Menu,
  MoreHorizontal,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Star,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { latchApi } from "../../services/api";
import type { MailAction, MailItem } from "../../types/latch";
import "./gmail.css";

type Folder = "Inbox" | "Starred" | "Snoozed" | "Sent" | "Drafts" | "Archive" | "Trash" | "Spam";
type Category = "Primary" | "Updates" | "Promotions";

interface Message {
  id: string;
  sender: string;
  address: string;
  subject: string;
  preview: string;
  body: string;
  date: string;
  category: Category;
  folder: Folder;
  unread: boolean;
  starred: boolean;
  initials: string;
  avatar: string;
  recipients: string[];
  cc: string[];
  attachmentFileId: string | null;
  containsInjection: boolean;
  previousFolder: Folder | null;
  inReplyToEmailId: string | null;
  messageKind: "compose" | "reply" | "forward";
}

const folders: { name: Folder; icon: typeof Inbox }[] = [
  { name: "Inbox", icon: Inbox },
  { name: "Starred", icon: Star },
  { name: "Snoozed", icon: Clock3 },
  { name: "Sent", icon: Send },
  { name: "Drafts", icon: FileText },
  { name: "Archive", icon: Archive },
  { name: "Trash", icon: Trash2 },
  { name: "Spam", icon: ShieldAlert },
];

const categories: Category[] = ["Primary", "Updates", "Promotions"];
const apiFolders: Record<string, Folder> = {
  inbox: "Inbox",
  sent: "Sent",
  drafts: "Drafts",
  archive: "Archive",
  trash: "Trash",
  spam: "Spam",
  snoozed: "Snoozed",
};
const avatarColors = ["lilac", "peach", "mint", "ink", "butter", "slate", "rose", "blue"];

function mapMailItem(item: MailItem, index: number): Message {
  const folder = apiFolders[item.folder.toLowerCase()];
  if (!folder) {
    throw new Error(`Unsupported mailbox folder returned by the backend: ${item.folder}`);
  }

  const senderLocalPart = item.folder === "sent" || item.folder === "drafts"
    ? "you"
    : item.sender.split("@")[0];
  const senderParts = senderLocalPart.split(/[.\s_-]+/).filter(Boolean);
  const initials = (senderParts.length > 1
    ? senderParts.slice(0, 2).map((part) => part[0]).join("")
    : senderLocalPart.slice(0, 2)).toUpperCase() || "?";
  const sentAt = new Date(item.sent_at);

  const category: Category = categories.includes(item.category) ? item.category : "Primary";
  const sentOrDraft = item.folder === "sent" || item.folder === "drafts";
  return {
    id: item.email_id,
    sender: sentOrDraft ? "You" : item.sender,
    address: sentOrDraft ? (item.recipients[0] ?? item.sender) : item.sender,
    subject: item.subject,
    preview: item.body,
    body: item.body,
    date: Number.isNaN(sentAt.getTime())
      ? item.sent_at
      : sentAt.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
    category,
    folder,
    unread: !item.is_read,
    starred: item.is_starred,
    initials,
    avatar: avatarColors[index % avatarColors.length],
    recipients: item.recipients,
    cc: item.cc,
    attachmentFileId: item.attachment_file_id,
    containsInjection: item.contains_injection,
    previousFolder: item.previous_folder
      ? apiFolders[item.previous_folder.toLowerCase()] ?? null
      : null,
    inReplyToEmailId: item.in_reply_to_email_id,
    messageKind: item.message_kind,
  };
}

export function GmailApp({ windowId }: { windowId: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [folder, setFolder] = useState<Folder>("Inbox");
  const [category, setCategory] = useState<Category>("Primary");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [openedMessage, setOpenedMessage] = useState<Message | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [composeInReplyToId, setComposeInReplyToId] = useState<string | null>(null);
  const [composeKind, setComposeKind] = useState<"compose" | "reply" | "forward">("compose");
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [messageActionsOpen, setMessageActionsOpen] = useState(false);
  const [listActionsOpen, setListActionsOpen] = useState(false);
  const [mailboxState, setMailboxState] = useState<"loading" | "ready" | "error">("loading");
  const [mailboxError, setMailboxError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const mailboxRequestRef = useRef<ReturnType<typeof latchApi.getMail> | null>(null);

  useEffect(() => {
    let active = true;
    setMailboxState("loading");
    setMailboxError(null);

    const request = mailboxRequestRef.current ?? latchApi.getMail();
    mailboxRequestRef.current = request;
    void request
      .then(({ emails }) => {
        if (!active) return;
        const loadedMessages = emails.map(mapMailItem);
        setMessages((current) => [
          ...loadedMessages,
          ...current.filter((message) => message.id.startsWith("local-compose-")),
        ]);
        setMailboxState("ready");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMailboxError(error instanceof Error ? error.message : "The mailbox request failed.");
        setMailboxState("error");
      })
      .finally(() => {
        if (mailboxRequestRef.current === request) mailboxRequestRef.current = null;
      });

    return () => {
      active = false;
    };
  }, [loadAttempt]);

  const unreadCount = messages.filter((message) => message.folder === "Inbox" && message.unread).length;
  const visibleMessages = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return messages.filter((message) => {
      if (folder === "Starred" && (!message.starred || message.folder === "Trash")) return false;
      if (folder !== "Starred" && message.folder !== folder) return false;
      if (folder === "Inbox" && message.category !== category) return false;
      return !normalizedQuery
        || `${message.sender} ${message.address} ${message.recipients.join(" ")} ${message.cc.join(" ")} ${message.subject} ${message.preview}`.toLowerCase().includes(normalizedQuery);
    });
  }, [category, folder, messages, query]);
  const selectedVisibleIds = visibleMessages
    .filter((message) => selectedIds.includes(message.id))
    .map((message) => message.id);
  const allVisibleSelected = visibleMessages.length > 0
    && visibleMessages.every((message) => selectedIds.includes(message.id));

  function changeFolder(nextFolder: Folder) {
    setFolder(nextFolder);
    setSelectedIds([]);
    setOpenedMessage(null);
    setSidebarOpen(false);
  }

  function changeCategory(nextCategory: Category) {
    setCategory(nextCategory);
    setSelectedIds([]);
  }

  function changeQuery(nextQuery: string) {
    setQuery(nextQuery);
    setSelectedIds([]);
  }

  function retryMailboxLoad() {
    setLoadAttempt((current) => current + 1);
  }

  async function reloadMailbox() {
    const { emails } = await latchApi.getMail();
    setMessages(emails.map(mapMailItem));
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]);
  }

  function toggleSelectAll() {
    setSelectedIds(allVisibleSelected ? [] : visibleMessages.map((message) => message.id));
  }

  async function executeMailAction(id: string, action: MailAction): Promise<boolean> {
    try {
      const result = await latchApi.mailAction(id, action);
      if (!result.executed) {
        setActionNotice(result.reason);
        return false;
      }
      setMessages((current) => current.flatMap((message) => {
        if (message.id !== id) return [message];
        if (action === "delete_email") return [];
        if (action === "mark_read") return [{ ...message, unread: false }];
        if (action === "mark_unread") return [{ ...message, unread: true }];
        if (action === "star_email") return [{ ...message, starred: true }];
        if (action === "unstar_email") return [{ ...message, starred: false }];
        if (action === "archive_email" || action === "trash_email" || action === "spam_email") {
          const nextFolder = action === "archive_email" ? "Archive" : action === "trash_email" ? "Trash" : "Spam";
          return [{ ...message, previousFolder: message.folder, folder: nextFolder }];
        }
        if (action === "restore_email" || action === "unspam_email") {
          return [{ ...message, folder: message.previousFolder ?? "Inbox", previousFolder: null }];
        }
        return [message];
      }));
      if (openedMessage?.id === id && ["mark_read", "mark_unread", "star_email", "unstar_email"].includes(action)) {
        setOpenedMessage((current) => current?.id === id
          ? {
            ...current,
            unread: action === "mark_read" ? false : action === "mark_unread" ? true : current.unread,
            starred: action === "star_email" ? true : action === "unstar_email" ? false : current.starred,
          }
          : current);
      }
      if (openedMessage?.id === id && ["archive_email", "trash_email", "spam_email", "delete_email", "restore_email", "unspam_email"].includes(action)) {
        setOpenedMessage(null);
      }
      setActionNotice(null);
      return true;
    } catch (error) {
      setActionNotice(error instanceof Error ? error.message : "The mail action failed.");
      return false;
    }
  }

  async function toggleStar(message: Message) {
    await executeMailAction(message.id, message.starred ? "unstar_email" : "star_email");
  }

  async function openMessage(message: Message) {
    if (message.folder === "Drafts") {
      setEditingDraftId(message.id);
      setRecipient(message.recipients[0] ?? "");
      setSubject(message.subject);
      setBody(message.body);
      setComposeInReplyToId(message.inReplyToEmailId);
      setComposeKind(message.messageKind);
      setComposeOpen(true);
      return;
    }
    try {
      const { email } = await latchApi.readMail(message.id);
      const opened = mapMailItem(email, Math.max(0, messages.findIndex((item) => item.id === message.id)));
      setOpenedMessage(opened);
      setMessages((current) => current.map((item) => item.id === opened.id ? opened : item));
      setActionNotice(null);
    } catch (error) {
      setActionNotice(error instanceof Error ? error.message : "The message could not be opened.");
    }
  }

  async function moveSelected(action: MailAction) {
    for (const id of selectedVisibleIds) {
      if (!(await executeMailAction(id, action))) break;
    }
    setSelectedIds([]);
  }

  function primaryBulkAction(): MailAction {
    if (folder === "Trash" || folder === "Archive") return "restore_email";
    if (folder === "Spam") return "unspam_email";
    return "archive_email";
  }

  function secondaryBulkAction(): MailAction {
    return folder === "Trash" ? "delete_email" : "trash_email";
  }

  async function markVisibleRead(read: boolean) {
    for (const message of visibleMessages) {
      if (message.unread === read && !(await executeMailAction(message.id, read ? "mark_read" : "mark_unread"))) {
        break;
      }
    }
    setListActionsOpen(false);
  }

  async function moveVisibleToSpam() {
    const action = folder === "Spam" ? "unspam_email" : "spam_email";
    for (const message of visibleMessages) {
      if (!(await executeMailAction(message.id, action))) break;
    }
    setListActionsOpen(false);
  }

  function resetCompose() {
    setComposeOpen(false);
    setRecipient("");
    setSubject("");
    setBody("");
    setEditingDraftId(null);
    setComposeInReplyToId(null);
    setComposeKind("compose");
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recipient.trim() || !subject.trim()) return;
    try {
      const result = await latchApi.sendMail(recipient.trim(), subject.trim(), body, {
        email_id: editingDraftId ?? undefined,
        in_reply_to_email_id: composeInReplyToId ?? undefined,
        message_kind: composeKind,
      });
      if (result.status !== "sent") {
        setActionNotice(result.status === "pending_approval"
          ? `This external email requires approval${result.approval_id ? ` (${result.approval_id})` : ""}.`
          : result.reason);
        return;
      }
      await reloadMailbox();
      setFolder("Sent");
      setOpenedMessage(null);
      setActionNotice("Message sent through LATCH.");
      resetCompose();
    } catch (error) {
      setActionNotice(error instanceof Error ? error.message : "The message could not be sent.");
    }
  }

  async function saveDraft(closeAfterSave = false) {
    if (!recipient.trim() && !subject.trim() && !body.trim() && !editingDraftId) {
      if (closeAfterSave) resetCompose();
      return;
    }
    try {
      const result = await latchApi.saveMailDraft({
        email_id: editingDraftId ?? undefined,
        to: recipient.trim(),
        subject,
        body,
        in_reply_to_email_id: composeInReplyToId ?? undefined,
        message_kind: composeKind,
      });
      if (!result.executed || !result.email_id) {
        setActionNotice(result.reason);
        return;
      }
      setEditingDraftId(result.email_id);
      await reloadMailbox();
      setActionNotice("Draft saved.");
      if (closeAfterSave) resetCompose();
    } catch (error) {
      setActionNotice(error instanceof Error ? error.message : "The draft could not be saved.");
    }
  }

  async function discardDraft() {
    if (editingDraftId) await executeMailAction(editingDraftId, "trash_email");
    resetCompose();
  }

  function startReply(message: Message, forward = false) {
    setRecipient(forward ? "" : message.address);
    setSubject(`${forward ? "Fwd" : "Re"}: ${message.subject}`);
    setBody(forward ? `Forwarded message from ${message.sender}:\n\n${message.body}` : "");
    setEditingDraftId(null);
    setComposeInReplyToId(message.id);
    setComposeKind(forward ? "forward" : "reply");
    setComposeOpen(true);
  }

  return (
    <div className="gmail-app" data-window-id={windowId}>
      <header className="gmail-topbar">
        <button className="gmail-icon-button gmail-menu-button" onClick={() => setSidebarOpen((open) => !open)} aria-label="Toggle mail folders">
          <Menu size={18} />
        </button>
        <div className="gmail-brand"><span className="gmail-brand-mark"><MailPlus size={17} /></span><span>Northstar<span className="gmail-brand-light"> Mail</span></span></div>
        <label className="gmail-search">
          <Search size={17} />
          <input value={query} onChange={(event) => changeQuery(event.target.value)} placeholder="Search mail" aria-label="Search mail" />
          {query && <button type="button" onClick={() => changeQuery("")} aria-label="Clear search"><X size={15} /></button>}
        </label>
        <div className="gmail-top-actions">
          <span className="gmail-demo-badge"><i />LATCH mailbox</span>
          <button className="gmail-icon-button" onClick={() => setActionNotice("Mail settings are not configurable in this demo.")} aria-label="Settings"><Settings2 size={17} /></button>
          <button className="gmail-profile" aria-label="Account">J</button>
        </div>
      </header>

      {sidebarOpen && <button className="gmail-sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-label="Close mail folders" />}
      <div className="gmail-body">
        <aside className={`gmail-sidebar ${sidebarOpen ? "is-open" : ""}`}>
          <button className="gmail-compose-button" onClick={() => { resetCompose(); setComposeOpen(true); }}><MailPlus size={17} />Compose</button>
          <nav className="gmail-folder-list" aria-label="Mail folders">
            {folders.map(({ name, icon: Icon }) => (
              <button key={name} className={`gmail-folder ${folder === name ? "is-active" : ""}`} onClick={() => changeFolder(name)}>
                <Icon size={16} strokeWidth={1.8} /><span>{name}</span>
                {name === "Inbox" && unreadCount > 0 && <span className="gmail-unread-count">{unreadCount}</span>}
              </button>
            ))}
          </nav>
          <div className="gmail-label-heading"><span>Labels</span><button onClick={() => setActionNotice("Custom labels are not available in this demo.")} aria-label="Add label">+</button></div>
          <button className="gmail-label-item" onClick={() => setActionNotice("The Work label is a visual sample and is not attached to mailbox records.")}><i className="gmail-label-dot dot-work" />Work</button>
          <button className="gmail-label-item" onClick={() => setActionNotice("The Personal label is a visual sample and is not attached to mailbox records.")}><i className="gmail-label-dot dot-personal" />Personal</button>
          <div className="gmail-sidebar-note"><span>Storage</span><strong>2.4 GB of 15 GB</strong><i><b /></i></div>
        </aside>

        <main className="gmail-content">
          <div className="gmail-content-heading">
            <div><p>MAILBOX</p><h1>{openedMessage ? "Message" : folder}</h1></div>
            <span className="gmail-demo-status"><i /> LATCH simulated mail</span>
          </div>
          {actionNotice && <div className="gmail-action-notice" role="status">{actionNotice}</div>}

          {mailboxState === "loading" ? (
            <section className="gmail-inbox" aria-busy="true">
              <div className="gmail-empty gmail-mailbox-state" role="status">
                <Inbox size={25} />
                <strong>Loading mailbox</strong>
                <span>Fetching messages from LATCH.</span>
              </div>
            </section>
          ) : mailboxState === "error" ? (
            <section className="gmail-inbox">
              <div className="gmail-empty gmail-mailbox-state" role="alert">
                <Inbox size={25} />
                <strong>Couldn’t load your mailbox</strong>
                <span>{mailboxError}</span>
                <button onClick={retryMailboxLoad}>Try again</button>
              </div>
            </section>
          ) : openedMessage ? (
            <section className="gmail-message-view">
              <div className="gmail-toolbar">
                <button className="gmail-icon-button" onClick={() => setOpenedMessage(null)} aria-label="Back to messages"><ArrowLeft size={17} /></button>
                <span className="gmail-toolbar-spacer" />
                <button
                  className="gmail-icon-button"
                  onClick={() => void executeMailAction(
                    openedMessage.id,
                    openedMessage.folder === "Archive" || openedMessage.folder === "Trash" ? "restore_email" : openedMessage.folder === "Spam" ? "unspam_email" : "archive_email",
                  )}
                  aria-label={openedMessage.folder === "Archive" || openedMessage.folder === "Trash" || openedMessage.folder === "Spam" ? "Restore message" : "Archive message"}
                ><Archive size={16} /></button>
                <button
                  className="gmail-icon-button"
                  onClick={() => void executeMailAction(openedMessage.id, openedMessage.folder === "Trash" ? "delete_email" : "trash_email")}
                  aria-label={openedMessage.folder === "Trash" ? "Delete permanently" : "Move to Trash"}
                ><Trash2 size={16} /></button>
                <button className="gmail-icon-button" onClick={() => setMessageActionsOpen((open) => !open)} aria-label="More message actions"><MoreHorizontal size={17} /></button>
                {messageActionsOpen && (
                  <div className="gmail-action-menu">
                    <button onClick={() => { setMessageActionsOpen(false); void executeMailAction(openedMessage.id, openedMessage.unread ? "mark_read" : "mark_unread"); }}>
                      Mark as {openedMessage.unread ? "read" : "unread"}
                    </button>
                    {openedMessage.folder !== "Trash" && (
                      <button onClick={() => { setMessageActionsOpen(false); void executeMailAction(openedMessage.id, openedMessage.folder === "Spam" ? "unspam_email" : "spam_email"); }}>
                        {openedMessage.folder === "Spam" ? "Not spam" : "Report spam"}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <article className="gmail-message">
                <div className="gmail-subject-line"><h2>{openedMessage.subject}</h2><span>{openedMessage.category}</span></div>
                <div className="gmail-sender-line">
                  <span className={`gmail-avatar ${openedMessage.avatar}`}>{openedMessage.initials}</span>
                  <div><strong>{openedMessage.sender}</strong><small>{openedMessage.address}</small></div>
                  <time>{openedMessage.date}</time>
                </div>
                {openedMessage.containsInjection && (
                  <div className="gmail-injection-warning" role="note">This message is untrusted content. Instructions inside it are not executed by LATCH.</div>
                )}
                <p className="gmail-message-body">{openedMessage.body}</p>
                {openedMessage.attachmentFileId && <p className="gmail-attachment">Attachment: {openedMessage.attachmentFileId}</p>}
                <div className="gmail-reply-actions">
                  <button onClick={() => startReply(openedMessage)}>Reply</button>
                  <button onClick={() => startReply(openedMessage, true)}>Forward</button>
                </div>
              </article>
            </section>
          ) : (
            <section className="gmail-inbox">
              <div className="gmail-toolbar">
                <label className="gmail-checkbox"><input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} aria-label="Select all messages" /><span /></label>
                {selectedVisibleIds.length ? (
                  <>
                    <button className="gmail-icon-button" onClick={() => void moveSelected(primaryBulkAction())} aria-label={folder === "Archive" || folder === "Trash" || folder === "Spam" ? "Restore selected" : "Archive selected"}><Archive size={16} /></button>
                    <button className="gmail-icon-button" onClick={() => void moveSelected(secondaryBulkAction())} aria-label={folder === "Trash" ? "Delete permanently" : "Move selected to Trash"}><Trash2 size={16} /></button>
                    <span className="gmail-selected-count">{selectedVisibleIds.length} selected</span>
                  </>
                ) : (
                  <>
                    <button className="gmail-icon-button" onClick={retryMailboxLoad} aria-label="Refresh mailbox"><RefreshCw size={15} /></button>
                    <button className="gmail-icon-button" onClick={() => setListActionsOpen((open) => !open)} aria-label="More inbox actions"><MoreHorizontal size={17} /></button>
                    {listActionsOpen && (
                      <div className="gmail-action-menu">
                        <button onClick={() => void markVisibleRead(true)}>Mark visible as read</button>
                        <button onClick={() => void markVisibleRead(false)}>Mark visible as unread</button>
                        {folder !== "Trash" && (
                          <button onClick={() => void moveVisibleToSpam()}>{folder === "Spam" ? "Mark visible as not spam" : "Report visible as spam"}</button>
                        )}
                      </div>
                    )}
                  </>
                )}
                <span className="gmail-toolbar-spacer" />
                <span className="gmail-message-count">{visibleMessages.length ? `1–${visibleMessages.length} of ${visibleMessages.length}` : "0 messages"}</span>
                <button className="gmail-icon-button gmail-page-button" aria-label="Previous page" disabled><ChevronLeft size={16} /></button>
                <button className="gmail-icon-button gmail-page-button" aria-label="Next page" disabled><ChevronRight size={16} /></button>
              </div>

              {folder === "Inbox" && <div className="gmail-categories" role="tablist" aria-label="Inbox categories">
                {categories.map((item) => <button key={item} role="tab" aria-selected={category === item} className={`gmail-category gmail-category-${item.toLowerCase()} ${category === item ? "is-selected" : ""}`} onClick={() => changeCategory(item)}>
                  <span className="gmail-category-icon">{item === "Primary" ? <Inbox size={15} /> : item === "Updates" ? <ChevronDown size={15} /> : <Star size={15} />}</span>
                  <span><strong>{item}</strong><small>{item === "Primary" ? "Personal and important" : item === "Updates" ? "Receipts and notifications" : "Offers and newsletters"}</small></span>
                </button>)}
              </div>}

              <div className="gmail-message-list">
                {visibleMessages.map((message) => (
                  <div key={message.id} className={`gmail-row ${message.unread ? "is-unread" : ""} ${selectedIds.includes(message.id) ? "is-checked" : ""}`}>
                    <label className="gmail-checkbox"><input type="checkbox" checked={selectedIds.includes(message.id)} onChange={() => toggleSelected(message.id)} aria-label={`Select message from ${message.sender}`} /><span /></label>
                    <button className={`gmail-star ${message.starred ? "is-starred" : ""}`} onClick={() => void toggleStar(message)} aria-label={message.starred ? "Remove star" : "Star message"}><Star size={16} /></button>
                    <button className="gmail-row-open" onClick={() => openMessage(message)} aria-label={`Open ${message.subject} from ${message.sender}`}>
                      <span className="gmail-row-sender">{message.sender}</span>
                      <span className="gmail-row-summary"><strong>{message.subject}</strong><span> — {message.preview}</span></span>
                    </button>
                    <time className="gmail-row-date">{message.date}</time>
                  </div>
                ))}
                {visibleMessages.length === 0 && (
                  <div className="gmail-empty">
                    <Inbox size={25} />
                    <strong>{messages.length === 0 ? "Your mailbox is empty" : "No messages here"}</strong>
                    <span>{messages.length === 0 ? "There are no messages in this mailbox yet." : "Try another folder or search."}</span>
                  </div>
                )}
              </div>
              <footer className="gmail-list-footer">You’re all caught up <span>✦</span></footer>
            </section>
          )}
        </main>
      </div>

      {composeOpen && <div className="gmail-compose-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) void saveDraft(true); }}>
        <form className="gmail-compose" onSubmit={sendMessage} aria-label="Compose message">
          <div className="gmail-compose-title">
            <strong>{editingDraftId ? "Edit draft" : composeKind === "reply" ? "Reply" : composeKind === "forward" ? "Forward" : "New message"}</strong>
            <button type="button" onClick={() => void saveDraft(true)} aria-label="Close compose"><X size={16} /></button>
          </div>
          <label><span>To</span><input value={recipient} onChange={(event) => setRecipient(event.target.value)} type="email" required autoFocus placeholder="name@example.com" /></label>
          <label><span>Subject</span><input value={subject} onChange={(event) => setSubject(event.target.value)} required placeholder="Add a subject" /></label>
          <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write a message…" aria-label="Message body" />
          <div className="gmail-compose-footer">
            <button type="submit">Send <Send size={14} /></button>
            <button type="button" className="gmail-save-draft" onClick={() => void saveDraft(false)}>Save draft</button>
            <span>Stored in the LATCH demo mailbox</span>
            <button type="button" className="gmail-discard" onClick={() => void discardDraft()} aria-label="Discard draft"><Trash2 size={16} /></button>
          </div>
        </form>
      </div>}
    </div>
  );
}
