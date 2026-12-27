'use client';

import { useEffect } from 'react';
import { Ban, Check, CheckCheck, Download, FileText, Image as ImageIcon, Reply, Trash2, X } from 'lucide-react';
import { attachmentUrl, type Attachment, type Message } from '@/lib/messages';

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const fileSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Satu centang: terkirim. Dua centang biru: sudah dibaca. */
export function Ticks({ read }: { read: boolean }) {
  return read
    ? <CheckCheck className="inline h-4 w-4 shrink-0 text-sky-500" aria-label="Read" />
    : <Check className="inline h-4 w-4 shrink-0 text-ink-3" aria-label="Sent" />;
}

export function Avatar({ name }: { name: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return (
    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
      {initials}
    </span>
  );
}

function FileCard({ file }: { file: Attachment }) {
  return (
    <a
      href={attachmentUrl(file.id)}
      download={file.name}
      className="flex w-64 max-w-full items-center gap-3 rounded-md border border-line-strong bg-paper p-2.5 text-ink hover:border-harbor"
    >
      <FileText className="h-8 w-8 shrink-0 text-harbor" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-sm font-semibold">{file.name}</span>
        <span className="text-xs text-ink-3">{file.name.split('.').pop()?.toUpperCase()}, {fileSize(file.size)}</span>
      </span>
      <Download className="h-4 w-4 shrink-0 text-ink-3" aria-label="Download" />
    </a>
  );
}

export function Deleted() {
  return (
    <span className="inline-flex items-center gap-1.5 italic text-ink-3">
      <Ban className="h-3.5 w-3.5 shrink-0" />Message deleted
    </span>
  );
}

/** Kutipan pesan yang dibalas, di gelembung dan di atas kotak tulis. Tanpa isi berarti sudah dihapus. */
export function Quote({ name, body, mediaType }: { name: string; body: string; mediaType: string | null }) {
  const Icon = mediaType?.startsWith('image/') ? ImageIcon : FileText;
  return (
    <>
      <span className="block truncate text-sm font-semibold text-harbor">{name}</span>
      <span className="flex items-center gap-1 text-sm text-ink-2">
        {mediaType && <Icon className="h-3.5 w-3.5 shrink-0" />}
        {body ? <span className="line-clamp-2 break-words">{body}</span> : <Deleted />}
      </span>
    </>
  );
}

export function ChatBubble({ message: m, otherName, onReply, onDelete, onOpenReplied, onOpenScan, onOpenImage }: {
  message: Message;
  otherName: string;
  onReply: (message: Message) => void;
  onDelete: (message: Message) => void;
  /** Kosong kalau pesan yang dibalas sudah terlalu lama untuk ditampilkan. */
  onOpenReplied?: () => void;
  onOpenScan: (id: string) => void;
  onOpenImage: (file: Attachment) => void;
}) {
  const file = m.attachment;
  return (
    <div id={`message-${m.id}`} onDoubleClick={() => !m.deleted && onReply(m)} className={`group flex items-center gap-1 rounded-lg ${m.mine ? 'flex-row-reverse' : ''}`}>
      <div className={`min-w-0 max-w-[calc(100%-5rem)] rounded-lg p-1.5 text-[15px] shadow-sm sm:max-w-[70%] ${m.mine ? 'rounded-tr-none bg-harbor-50 text-ink' : 'rounded-tl-none border border-line bg-paper text-ink'}`}>
        {m.reply_to && (
          <button
            type="button"
            onClick={onOpenReplied}
            disabled={!onOpenReplied}
            title={onOpenReplied && 'Go to this message'}
            className="mb-1.5 block w-full min-w-0 rounded border-l-4 border-harbor bg-yard px-2.5 py-1.5 text-left"
          >
            <Quote name={m.reply_to.mine ? 'You' : otherName} body={m.reply_to.body} mediaType={m.reply_to.media_type} />
          </button>
        )}
        {m.inspection_id && (
          <button
            type="button"
            onClick={() => onOpenScan(m.inspection_id!)}
            className="mb-1.5 block w-full rounded border-l-4 border-harbor bg-yard px-2.5 py-1.5 text-left text-sm font-semibold hover:underline"
          >
            Scan {m.container_number ?? 'without number'}
          </button>
        )}
        {file?.width && file.height && (
          <button type="button" onClick={() => onOpenImage(file)} className="block overflow-hidden rounded-md" aria-label={`Open ${file.name}`}>
            {/* Ukurannya sudah diketahui, jadi daftar pesan tidak melompat saat gambarnya selesai dimuat */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={attachmentUrl(file.id)}
              alt={file.name}
              width={file.width}
              height={file.height}
              loading="lazy"
              className="h-auto max-h-80 w-auto max-w-full bg-yard object-cover"
              style={{ aspectRatio: `${file.width} / ${file.height}` }}
            />
          </button>
        )}
        {file && !file.width && <FileCard file={file} />}
        <div className="flex flex-wrap items-end justify-end gap-x-2 px-1.5 pt-1">
          {m.deleted && <span className="mr-auto"><Deleted /></span>}
          {!m.deleted && (!file || file.has_caption) && <p className="mr-auto min-w-0 whitespace-pre-wrap break-words">{m.body}</p>}
          <span className="flex items-center gap-1 text-xs text-ink-3">
            {clock(m.created_at)}
            {m.mine && !m.deleted && <Ticks read={m.read_at !== null} />}
          </span>
        </div>
      </div>
      {/* Di layar sentuh selalu terlihat, karena tidak ada kursor untuk memunculkannya */}
      {!m.deleted && (
        <div className="flex shrink-0 text-ink-3 focus-within:opacity-100 group-hover:opacity-100 pointer-fine:opacity-0">
          <button type="button" onClick={() => onReply(m)} aria-label="Reply to this message" title="Reply" className="rounded-full p-2 hover:text-ink">
            <Reply className="h-4 w-4" />
          </button>
          {m.mine && (
            <button type="button" onClick={() => onDelete(m)} aria-label="Delete this message" title="Delete" className="rounded-full p-2 hover:text-stop">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function ImageViewer({ file, onClose }: { file: Attachment; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={file.name} onClick={onClose} className="fade-in fixed inset-0 z-50 flex flex-col bg-black/90 text-white">
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 px-4" onClick={(e) => e.stopPropagation()}>
        <span className="truncate text-sm">{file.name}, {fileSize(file.size)}</span>
        <span className="flex gap-1">
          <a href={attachmentUrl(file.id)} download={file.name} className="rounded p-2 hover:bg-white/15" aria-label="Download"><Download className="h-5 w-5" /></a>
          <button type="button" autoFocus onClick={onClose} className="rounded p-2 hover:bg-white/15" aria-label="Close"><X className="h-5 w-5" /></button>
        </span>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={attachmentUrl(file.id)} alt={file.name} className="min-h-0 flex-1 object-contain p-4" />
    </div>
  );
}
