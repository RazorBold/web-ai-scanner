'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Send, X } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { fetchContacts, fetchConversation, markRead, sendMessage, type Contact, type Message } from '@/lib/messages';
import { SaveError } from '@/lib/inspections';
import { PageHeader, btn, field, panel } from '@/components/ui';

const ROLE = { SUPERVISOR: 'Supervisor', OPERATOR: 'Operator' };

function when(iso: string) {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString('id-ID', today ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' });
}

function Chat({ contact, scanId, onBack, onScanUsed }: {
  contact: Contact;
  scanId: string | null;
  onBack: () => void;
  onScanUsed: () => void;
}) {
  const router = useRouter();
  const { inspections, messagesVersion, setActiveInspectionId } = useScanner();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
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

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      await sendMessage(contact.id, text, scan?.id ?? null);
      setText('');
      setSent((n) => n + 1);
      onScanUsed();
    } catch (err) {
      setError(err instanceof SaveError ? err.message : 'Something went wrong.');
    } finally {
      setSending(false);
    }
  };

  const openScan = (id: string) => {
    setActiveInspectionId(id);
    router.push('/');
  };

  return (
    <section className="flex flex-col min-w-0 min-h-0" aria-label={`Chat with ${contact.display_name}`}>
      <header className="h-16 shrink-0 px-4 border-b border-line flex items-center gap-3">
        <button type="button" onClick={onBack} className="md:hidden p-2 -ml-2 rounded-md text-ink-2" aria-label="Back to people">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h2 className="font-semibold truncate">{contact.display_name}</h2>
          <p className="text-xs text-ink-3">{ROLE[contact.role_code]}</p>
        </div>
      </header>

      <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-3" role="log" aria-live="polite">
        {messages === null && <p className="text-sm text-ink-3">Loading messages…</p>}
        {messages?.length === 0 && (
          <p className="py-10 text-center text-sm text-ink-2">No messages yet. Write the first one below.</p>
        )}
        {messages?.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}>
            <div className={`max-w-[85%] rounded-lg px-3.5 py-2 text-[15px] whitespace-pre-wrap break-words ${m.mine ? 'bg-brand text-white' : 'bg-yard border border-line text-ink'}`}>
              {m.inspection_id && (
                <button
                  type="button"
                  onClick={() => openScan(m.inspection_id!)}
                  className={`block mb-1.5 px-2 py-1 rounded text-left text-sm font-semibold underline underline-offset-2 ${m.mine ? 'bg-black/20' : 'bg-paper'}`}
                >
                  Scan {m.container_number ?? 'without number'}
                </button>
              )}
              {m.body}
            </div>
            <span className="mt-1 text-xs text-ink-3">
              {when(m.created_at)}
              {m.mine && (m.read_at ? ', read' : ', sent')}
            </span>
          </div>
        ))}
      </div>

      <form
        className="shrink-0 border-t border-line p-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {error && <p role="alert" className="text-sm text-stop">Not sent. {error}</p>}
        {scan && (
          <div className="inline-flex items-center gap-2 rounded-md border border-line-strong pl-3 pr-1 h-8 text-sm">
            About scan {scan.containerId}, {scan.stage.toLowerCase()}
            <button type="button" onClick={onScanUsed} className="p-1 rounded text-ink-3 hover:text-ink" aria-label="Remove the scan from this message">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            rows={2}
            maxLength={2000}
            aria-label="Message"
            placeholder="Write a message"
            className={`${field} !h-auto py-2 resize-none`}
          />
          <button type="submit" disabled={sending || !text.trim()} className={btn.primary}>
            <Send className="w-4 h-4" />
            Send
          </button>
        </div>
      </form>
    </section>
  );
}

function MessagesContent() {
  const params = useSearchParams();
  const router = useRouter();
  const { messagesVersion } = useScanner();
  const [contacts, setContacts] = useState<Contact[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchContacts()
      .then((data) => !cancelled && setContacts(data))
      .catch((err) => console.error('Gagal memuat daftar orang:', err));
    return () => {
      cancelled = true;
    };
  }, [messagesVersion]);

  const to = params.get('to');
  const scanId = params.get('scan');
  // Dibuka sendiri hanya kalau cuma ada satu orang, supaya pesan tidak salah kirim
  const selected = contacts?.find((c) => c.id === to) ?? (contacts?.length === 1 ? contacts[0] : undefined);
  const go = (contactId: string | null, scan: string | null) => {
    const query = new URLSearchParams();
    if (contactId) query.set('to', contactId);
    if (scan) query.set('scan', scan);
    router.replace(`/messages?${query}`, { scroll: false });
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Messages" description="Talk with the supervisor who approves scans, or with the operators who make them." />
      {contacts?.length === 0 ? (
        <div className={`${panel} px-6 py-14 text-center`}>
          <p className="font-display text-xl font-semibold">Nobody to message yet</p>
          <p className="mt-1 text-sm text-ink-2">People show up here once your site has both an operator and a supervisor account.</p>
        </div>
      ) : (
        <div className={`${panel} h-[calc(100dvh-15rem)] min-h-96 overflow-hidden grid grid-cols-1 md:grid-cols-[18rem_1fr]`}>
          <ul className={`${selected ? 'hidden md:block' : ''} overflow-y-auto border-r border-line divide-y divide-line`} aria-label="People">
            {contacts === null && <li className="p-4 text-sm text-ink-3">Loading people…</li>}
            {contacts?.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => go(c.id, scanId)}
                  aria-current={c.id === selected?.id ? 'true' : undefined}
                  className={`w-full px-4 py-3 text-left transition-colors ${c.id === selected?.id ? 'bg-harbor-50' : 'hover:bg-yard'}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">{c.display_name}</span>
                    {c.unread > 0 && (
                      <span className="min-w-5 h-5 px-1.5 rounded-full bg-brand text-white text-xs font-bold flex items-center justify-center" aria-label={`${c.unread} unread`}>
                        {c.unread}
                      </span>
                    )}
                  </span>
                  <span className="block text-sm text-ink-3 truncate">
                    {c.last_body ? `${c.last_mine ? 'You: ' : ''}${c.last_body}` : ROLE[c.role_code]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {selected ? (
            <Chat
              key={selected.id}
              contact={selected}
              scanId={scanId}
              onBack={() => go(null, null)}
              onScanUsed={() => scanId && go(selected.id, null)}
            />
          ) : (
            <p className="hidden md:flex items-center justify-center text-sm text-ink-3">Choose a person to read or write messages.</p>
          )}
        </div>
      )}
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<p className="p-6 text-ink-3">Loading messages…</p>}>
      <MessagesContent />
    </Suspense>
  );
}
