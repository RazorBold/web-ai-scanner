'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, FileText, Image as ImageIcon, Paperclip, Search, Send, X } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { scanName } from '@/lib/pairing';
import {
  DOCUMENT_TYPES, PHOTO_TYPES, deleteMessage, fetchContacts, fetchConversation, fileProblem, markRead, sendFile, sendMessage,
  type Attachment, type Contact, type Message,
} from '@/lib/messages';
import { SaveError } from '@/lib/inspections';
import { Avatar, ChatBubble, Deleted, ImageViewer, Quote, Ticks, fileSize } from '@/components/ChatBubble';
import { ask } from '@/components/Dialog';
import { Empty, Loading, field, panel } from '@/components/ui';

const ROLE = { SUPERVISOR: 'Supervisor', OPERATOR: 'Operator' };
const MAX_FILES = 10;

/** "Today", "Yesterday", atau tanggalnya. */
function dayOf(iso: string) {
  const date = new Date(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === new Date().toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

const lastTime = (iso: string) =>
  dayOf(iso) === 'Today'
    ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : dayOf(iso) === 'Yesterday' ? 'Yesterday' : new Date(iso).toLocaleDateString('en-GB');

/** File yang sudah dipilih tetapi belum dikirim. */
interface Draft {
  key: string;
  file: File;
  /** Alamat pratinjau, hanya untuk gambar. */
  preview: string | null;
}

function Chat({ contact, scanId, onBack, onScanUsed, onChanged }: {
  contact: Contact;
  scanId: string | null;
  onBack: () => void;
  onScanUsed: () => void;
  /** Pesan baru saja dikirim atau dihapus, jadi urutan daftar orang ikut berubah. */
  onChanged: () => void;
}) {
  const router = useRouter();
  const { inspections, messagesVersion, setActiveInspectionId } = useScanner();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [menu, setMenu] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [viewing, setViewing] = useState<Attachment | null>(null);
  const [replying, setReplying] = useState<Message | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const documentInput = useRef<HTMLInputElement>(null);
  const closeViewer = useCallback(() => setViewing(null), []);
  const scan = inspections.find((i) => i.id === scanId);

  // Dimuat ulang setiap ada pesan baru, pesan dibaca, atau setelah mengirim
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await fetchConversation(contact.id);
        if (cancelled) return;
        setMessages(data);
        if (!document.hidden && data.some((m) => !m.mine && !m.read_at)) await markRead(contact.id);
      } catch (err) {
        console.error('Gagal memuat pesan:', err);
      }
    };
    void load();
    document.addEventListener('visibilitychange', load);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', load);
    };
  }, [contact.id, messagesVersion, sent]);

  const lastId = messages?.at(-1)?.id;
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [lastId]);

  const addFiles = (list: FileList | null) => {
    setMenu(false);
    if (!list?.length || sending) return;
    const problems: string[] = [];
    const added: Draft[] = [];
    for (const file of list) {
      const problem = fileProblem(file);
      if (problem) problems.push(problem);
      else if (drafts.length + added.length >= MAX_FILES) problems.push(`${file.name} was not added. You can send ${MAX_FILES} files at a time.`);
      else added.push({ key: crypto.getRandomValues(new Uint32Array(2)).join('-'), file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null });
    }
    setDrafts((prev) => [...prev, ...added]);
    setError(problems.join(' '));
  };

  const removeDraft = (draft: Draft) => {
    if (draft.preview) URL.revokeObjectURL(draft.preview);
    setDrafts((prev) => prev.filter((d) => d.key !== draft.key));
  };

  const send = async () => {
    if ((!text.trim() && drafts.length === 0) || sending) return;
    setSending(true);
    setError('');
    let about = { inspectionId: scan?.id ?? null, replyToId: replying?.id ?? null };
    let caption = text;
    const used = () => {
      // Keterangan, scan, dan balasan ikut pesan pertama saja
      caption = '';
      about = { inspectionId: null, replyToId: null };
      setReplying(null);
      setText('');
      setSent((n) => n + 1);
      onChanged();
      onScanUsed();
    };
    try {
      if (drafts.length === 0) {
        await sendMessage(contact.id, text, about);
        used();
      }
      for (const [i, draft] of drafts.entries()) {
        const label = drafts.length > 1 ? `Sending file ${i + 1} of ${drafts.length}` : 'Sending';
        setProgress(`${label}…`);
        await sendFile(contact.id, draft.file, caption, about, (percent) =>
          setProgress(percent < 100 ? `${label}, ${percent}%` : `${label}, checking the file…`));
        used();
        removeDraft(draft); // yang gagal tetap tinggal, jadi bisa dicoba lagi
      }
    } catch (err) {
      setError(`Not sent. ${err instanceof SaveError ? err.message : 'Something went wrong.'}`);
    } finally {
      setSending(false);
      setProgress(null);
    }
  };

  const reply = (message: Message) => {
    if (sending) return;
    window.getSelection()?.removeAllRanges(); // klik dua kali ikut memilih kata
    setReplying(message);
    textRef.current?.focus();
  };

  const remove = async (message: Message) => {
    const yes = await ask({
      title: 'Delete this message?',
      body: 'It disappears for both of you. This cannot be undone.',
      confirm: 'Delete message',
    });
    if (!yes) return;
    setError('');
    try {
      await deleteMessage(message.id);
      if (replying?.id === message.id) setReplying(null);
      setSent((n) => n + 1);
      onChanged();
    } catch (err) {
      setError(`Not deleted. ${err instanceof SaveError ? err.message : 'Something went wrong.'}`);
    }
  };

  const goToMessage = (id: string) => {
    const row = document.getElementById(`message-${id}`);
    row?.scrollIntoView({ block: 'center' });
    row?.animate([{ backgroundColor: 'color-mix(in srgb, var(--color-harbor) 35%, transparent)' }, { backgroundColor: 'transparent' }], 1600);
  };

  const openScan = (id: string) => {
    setActiveInspectionId(id);
    router.push('/inspection');
  };

  return (
    <section
      className="relative flex min-h-0 min-w-0 flex-col"
      aria-label={`Chat with ${contact.display_name}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-4">
        <button type="button" onClick={onBack} className="-ml-2 rounded-md p-2 text-ink-2 md:hidden" aria-label="Back to chats">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Avatar name={contact.display_name} />
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{contact.display_name}</h2>
          <p className="text-xs text-ink-3">{ROLE[contact.role_code]}</p>
        </div>
      </header>

      <div ref={listRef} className="flex-1 space-y-1.5 overflow-y-auto bg-yard p-4" role="log" aria-live="polite">
        {messages === null && <p className="text-sm text-ink-3">Loading messages…</p>}
        {messages?.length === 0 && <p className="py-10 text-center text-sm text-ink-2">No messages yet. Write the first one below.</p>}
        {messages?.map((m, i) => (
          <React.Fragment key={m.id}>
            {(i === 0 || dayOf(messages[i - 1].created_at) !== dayOf(m.created_at)) && (
              <p className="py-2 text-center">
                <span className="rounded-md bg-paper px-3 py-1 text-xs font-medium text-ink-2 shadow-sm">{dayOf(m.created_at)}</span>
              </p>
            )}
            <ChatBubble
              message={m}
              otherName={contact.display_name}
              onReply={reply}
              onDelete={remove}
              onOpenReplied={messages.some((x) => x.id === m.reply_to?.id) ? () => goToMessage(m.reply_to!.id) : undefined}
              onOpenScan={openScan}
              onOpenImage={setViewing}
            />
          </React.Fragment>
        ))}
      </div>

      <form
        className="shrink-0 space-y-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {error && <p role="alert" className="text-sm text-stop">{error}</p>}
        {progress && <p role="status" className="text-sm text-ink-2">{progress}</p>}
        {replying && (
          <div className="flex items-center gap-2 rounded-md border-l-4 border-harbor bg-yard py-1.5 pl-2.5 pr-1">
            <div className="min-w-0 flex-1">
              <Quote name={`Replying to ${replying.mine ? 'yourself' : contact.display_name}`} body={replying.body} mediaType={replying.attachment?.media_type ?? null} />
            </div>
            <button type="button" onClick={() => setReplying(null)} disabled={sending} className="shrink-0 rounded p-2 text-ink-3 hover:text-ink" aria-label="Cancel the reply">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {scan && (
          <div className="inline-flex h-8 items-center gap-2 rounded-md border border-line-strong pl-3 pr-1 text-sm">
            About scan {scanName(scan)}, {scan.stage.toLowerCase()}
            <button type="button" onClick={onScanUsed} className="rounded p-1 text-ink-3 hover:text-ink" aria-label="Remove the scan from this message">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {drafts.length > 0 && (
          <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Files to send">
            {drafts.map((d) => (
              <li key={d.key} className="relative w-32 shrink-0 overflow-hidden rounded-md border border-line-strong bg-yard">
                {d.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.preview} alt="" className="h-20 w-full object-cover" />
                ) : (
                  <FileText className="mx-auto my-5 h-10 w-10 text-harbor" />
                )}
                <p className="truncate px-2 pt-1 text-xs font-medium" title={d.file.name}>{d.file.name}</p>
                <p className="px-2 pb-1 text-xs text-ink-3">{fileSize(d.file.size)}</p>
                {!sending && (
                  <button type="button" onClick={() => removeDraft(d)} className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white" aria-label={`Remove ${d.file.name}`}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <div
            className="relative"
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMenu(false)}
            onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}
          >
            <button type="button" onClick={() => setMenu((v) => !v)} disabled={sending} aria-expanded={menu} aria-label="Attach a photo or document" className="icon-btn">
              <Paperclip className="h-5 w-5" />
            </button>
            {menu && (
              <div className="drop-in absolute bottom-full left-0 z-10 mb-2 w-60 rounded-lg border border-line-strong bg-paper p-1 shadow-2xl">
                <button type="button" onClick={() => photoInput.current?.click()} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-harbor-50">
                  <ImageIcon className="h-5 w-5 shrink-0 text-harbor" />
                  <span>Photo<span className="block text-xs text-ink-3">JPG, PNG or WEBP</span></span>
                </button>
                <button type="button" onClick={() => documentInput.current?.click()} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-harbor-50">
                  <FileText className="h-5 w-5 shrink-0 text-harbor" />
                  <span>Document<span className="block text-xs text-ink-3">PDF, DOCX, XLSX, PPTX, TXT or CSV</span></span>
                </button>
              </div>
            )}
          </div>
          {[{ ref: photoInput, accept: PHOTO_TYPES, label: 'Photos' }, { ref: documentInput, accept: DOCUMENT_TYPES, label: 'Documents' }].map((input) => (
            <input
              key={input.label}
              ref={input.ref}
              type="file"
              multiple
              hidden
              accept={input.accept}
              aria-label={input.label}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = ''; // supaya file yang sama bisa dipilih lagi
              }}
            />
          ))}
          <textarea
            ref={textRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              if (!e.clipboardData.files.length) return;
              e.preventDefault();
              addFiles(e.clipboardData.files);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setReplying(null);
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            maxLength={2000}
            aria-label="Message"
            placeholder={drafts.length > 0 ? 'Add a caption' : 'Write a message'}
            className={`${field} field-sizing-content !h-auto max-h-32 min-h-10 resize-none py-2`}
          />
          <button type="submit" disabled={sending || (!text.trim() && drafts.length === 0)} aria-label="Send" className="btn-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-60">
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>

      {dragging && (
        <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-lg border-2 border-dashed border-harbor bg-paper/90 font-semibold">
          Drop the files to add them
        </div>
      )}
      {viewing && <ImageViewer file={viewing} onClose={closeViewer} />}
    </section>
  );
}

function LastMessage({ contact: c }: { contact: Contact }) {
  if (c.last_deleted) return <Deleted />;
  if (!c.last_body) return <>{ROLE[c.role_code]}</>;
  const Icon = c.last_file?.startsWith('image/') ? ImageIcon : FileText;
  return (
    <>
      {c.last_mine && <Ticks read={Boolean(c.last_read)} />}
      {c.last_file && <Icon className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{c.last_body}</span>
    </>
  );
}

function MessagesContent() {
  const params = useSearchParams();
  const router = useRouter();
  const { messagesVersion } = useScanner();
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [search, setSearch] = useState('');
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchContacts()
      .then((data) => !cancelled && setContacts(data))
      .catch((err) => console.error('Gagal memuat daftar orang:', err));
    return () => {
      cancelled = true;
    };
  }, [messagesVersion, changes]);

  const to = params.get('to');
  const scanId = params.get('scan');
  const selected = contacts?.find((c) => c.id === to);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  // Tanpa pencarian hanya percakapan yang sudah ada. Orang lain muncul setelah namanya dicari.
  const shown = contacts?.filter((c) => (words.length > 0 ? words.every((w) => c.display_name.toLowerCase().includes(w)) : c.last_at));
  const go = (contactId: string | null, scan: string | null) => {
    const query = new URLSearchParams();
    if (contactId) query.set('to', contactId);
    if (scan) query.set('scan', scan);
    router.replace(`/messages?${query}`, { scroll: false });
  };

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold">Messages</h1>
      {contacts?.length === 0 ? (
        <Empty title="Nobody to message yet">People show up here once your site has both an operator and a supervisor account.</Empty>
      ) : (
        <div className={`${panel} grid h-[calc(100dvh-12.5rem)] min-h-96 grid-cols-1 overflow-hidden md:grid-cols-[20rem_1fr]`}>
          <div className={`${selected ? 'hidden md:flex' : 'flex'} min-h-0 flex-col border-r border-line`}>
            <label className="relative m-3 block shrink-0">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name"
                aria-label="Search people by name"
                className={`${field} !pl-9`}
              />
            </label>
            <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto" aria-label={words.length > 0 ? "People found" : "Chats"}>
              {contacts === null && <li className="p-4 text-sm text-ink-3">Loading people…</li>}
              {contacts && shown?.length === 0 && (
                <li className="p-4 text-sm text-ink-2">
                  {words.length > 0 ? 'Nobody you can message has that name.' : 'No chats yet. Search for a name to start one.'}
                </li>
              )}
              {shown?.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      go(c.id, scanId);
                    }}
                    aria-current={c.id === selected?.id ? 'true' : undefined}
                    className={`flex w-full items-center gap-3 px-3 py-3 text-left transition-colors ${c.id === selected?.id ? 'bg-harbor-50' : 'hover:bg-yard'}`}
                  >
                    <Avatar name={c.display_name} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold">{c.display_name}</span>
                        {c.last_at && <span className={`shrink-0 text-xs ${c.unread > 0 ? 'font-semibold text-harbor' : 'text-ink-3'}`}>{lastTime(c.last_at)}</span>}
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className={`flex min-w-0 items-center gap-1 text-sm ${c.unread > 0 ? 'font-semibold text-ink' : 'text-ink-3'}`}><LastMessage contact={c} /></span>
                        {c.unread > 0 && (
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-white" aria-label={`${c.unread} unread`}>
                            {c.unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {selected ? (
            <Chat
              key={selected.id}
              contact={selected}
              scanId={scanId}
              onBack={() => go(null, null)}
              onScanUsed={() => scanId && go(selected.id, null)}
              onChanged={() => setChanges((n) => n + 1)}
            />
          ) : (
            <p className="hidden items-center justify-center bg-yard text-sm text-ink-3 md:flex">Choose a chat, or search for a name to start one.</p>
          )}
        </div>
      )}
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<Loading label="Loading messages" />}>
      <MessagesContent />
    </Suspense>
  );
}
