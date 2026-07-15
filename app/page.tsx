'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Upload,
  FileText,
  Send,
  Trash2,
  Plus,
  MessageSquare,
  Loader2,
  Sparkles,
  BookOpen,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type Doc = {
  id: string;
  filename: string;
  status: string;
  chunks: number;
  totalPages?: number;
  errorMsg?: string;
};
type Session = { id: string; title: string; messageCount: number; updatedAt: string };
type Citation = { idx: number; filename: string; chunkIndex: number; snippet: string; distance: number };
type Message = { id?: string; role: 'user' | 'assistant'; content: string; citations?: Citation[] };

export default function App() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Safe fetch: returns parsed JSON or {} on error/empty response
  const safeJson = async (url: string, init?: RequestInit) => {
    try {
      const res = await fetch(url, init);
      const text = await res.text();
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch {
        return {};
      }
    } catch (e) {
      console.error('fetch failed:', url, e);
      return {};
    }
  };

  const refreshDocs = async () => {
    const r = await safeJson('/api/documents');
    setDocs(r.documents || []);
  };
  const refreshSessions = async () => {
    const r = await safeJson('/api/sessions');
    setSessions(r.sessions || []);
  };

  useEffect(() => {
    refreshDocs();
    refreshSessions();
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const newChat = async () => {
    const r = await safeJson('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (r?.session?.id) {
      setActiveSession(r.session.id);
      setMessages([]);
      refreshSessions();
    }
  };

  const openSession = async (id: string) => {
    setActiveSession(id);
    const r = await safeJson(`/api/sessions/${id}`);
    const msgs: Message[] = (r.session?.messages || []).map((m: any) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      citations: m.citations || [],
    }));
    setMessages(msgs);
  };

  const deleteSession = async (id: string) => {
    await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
    if (activeSession === id) {
      setActiveSession(null);
      setMessages([]);
    }
    refreshSessions();
  };

  const deleteDoc = async (id: string) => {
    await fetch(`/api/documents/${id}`, { method: 'DELETE' });
    refreshDocs();
  };

  const handleUpload = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('files', f));
    setUploading(true);
    setUploadPct(10);

    // Fake progress ticker while server processes (embedding takes time)
    const tick = setInterval(() => setUploadPct((p) => (p < 90 ? p + 3 : p)), 400);
    try {
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const text = await res.text();
      let data: any = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
      clearInterval(tick);
      setUploadPct(100);
      await refreshDocs();
      // Show quick status
      const failed = (data.results || []).filter((r: any) => r.status !== 'ready');
      if (failed.length) {
        alert('Some files failed: ' + failed.map((f: any) => `${f.filename}: ${f.error}`).join('; '));
      }
    } catch (e: any) {
      clearInterval(tick);
      alert('Upload failed: ' + e.message);
    } finally {
      setTimeout(() => {
        setUploading(false);
        setUploadPct(0);
      }, 500);
    }
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || sending) return;

    let sessionId = activeSession;
    if (!sessionId) {
      const r = await safeJson('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      sessionId = r?.session?.id;
      if (!sessionId) {
        alert('Failed to create chat session');
        return;
      }
      setActiveSession(sessionId);
    }

    setInput('');
    setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: '', citations: [] }]);
    setSending(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, message: text }),
      });
      if (!res.ok || !res.body) throw new Error('Chat request failed');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const p of parts) {
          const eventMatch = p.match(/event: (\w+)/);
          const dataMatch = p.match(/data: (.*)/s);
          if (!eventMatch || !dataMatch) continue;
          const ev = eventMatch[1];
          let dat: any;
          try {
            dat = JSON.parse(dataMatch[1]);
          } catch {
            dat = dataMatch[1];
          }
          if (ev === 'citations') {
            setMessages((m) => {
              const copy = [...m];
              copy[copy.length - 1] = { ...copy[copy.length - 1], citations: dat };
              return copy;
            });
          } else if (ev === 'token') {
            setMessages((m) => {
              const copy = [...m];
              copy[copy.length - 1] = { ...copy[copy.length - 1], content: copy[copy.length - 1].content + dat };
              return copy;
            });
          } else if (ev === 'error') {
            setMessages((m) => {
              const copy = [...m];
              copy[copy.length - 1] = { ...copy[copy.length - 1], content: dat };
              return copy;
            });
          }
        }
      }
      refreshSessions();
    } catch (e: any) {
      setMessages((m) => {
        const copy = [...m];
        copy[copy.length - 1] = { role: 'assistant', content: 'Error: ' + e.message };
        return copy;
      });
    } finally {
      setSending(false);
    }
  };

  const readyDocs = docs.filter((d) => d.status === 'ready');

  return (
    <div className="flex h-screen w-screen bg-gradient-to-br from-slate-50 via-white to-slate-100 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 text-foreground">
      {/* Sidebar */}
      <aside className="w-80 border-r bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl flex flex-col">
        <div className="p-4 border-b">
          <div className="flex items-center gap-2 mb-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center">
              <Sparkles className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight">DocuChat AI</h1>
              <p className="text-xs text-muted-foreground">RAG over your PDFs</p>
            </div>
          </div>
          <Button onClick={newChat} className="w-full" size="sm">
            <Plus className="h-4 w-4 mr-1" /> New Chat
          </Button>
        </div>

        {/* Documents */}
        <div className="p-4 border-b">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Documents</h2>
            <Badge variant="secondary" className="text-xs">
              {readyDocs.length} ready
            </Badge>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            multiple
            className="hidden"
            onChange={(e) => handleUpload(e.target.files)}
          />
          <Button
            onClick={() => fileInputRef.current?.click()}
            variant="outline"
            size="sm"
            className="w-full border-dashed"
            disabled={uploading}
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 mr-1 animate-spin" /> Processing...
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 mr-1" /> Upload PDF(s)
              </>
            )}
          </Button>
          {uploading && <Progress value={uploadPct} className="mt-2 h-1.5" />}
          <div className="mt-3 space-y-1.5 max-h-48 overflow-y-auto">
            {docs.length === 0 && (
              <p className="text-xs text-muted-foreground italic">No documents yet. Upload a PDF to start.</p>
            )}
            {docs.map((d) => (
              <div
                key={d.id}
                className="group flex items-center gap-2 p-2 rounded-md bg-slate-50 dark:bg-slate-800/50 text-xs"
              >
                <FileText className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="truncate font-medium" title={d.filename}>
                    {d.filename}
                  </div>
                  <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                    {d.status === 'ready' && (
                      <>
                        <CheckCircle2 className="h-2.5 w-2.5 text-green-500" />
                        {d.chunks} chunks
                      </>
                    )}
                    {d.status === 'processing' && (
                      <>
                        <Loader2 className="h-2.5 w-2.5 animate-spin" /> Processing
                      </>
                    )}
                    {d.status === 'failed' && (
                      <>
                        <AlertCircle className="h-2.5 w-2.5 text-red-500" /> Failed
                      </>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => deleteDoc(d.id)}
                  className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Sessions */}
        <div className="flex-1 overflow-hidden flex flex-col">
          <div className="p-4 pb-2">
            <h2 className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Chats</h2>
          </div>
          <ScrollArea className="flex-1 px-2">
            <div className="space-y-1 pb-4">
              {sessions.length === 0 && (
                <p className="px-2 text-xs text-muted-foreground italic">No chats yet.</p>
              )}
              {sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => openSession(s.id)}
                  className={cn(
                    'group w-full text-left px-3 py-2 rounded-lg flex items-center gap-2 text-sm transition',
                    activeSession === s.id
                      ? 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-900 dark:text-indigo-100'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/50'
                  )}
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                  <span className="flex-1 truncate">{s.title}</span>
                  <Trash2
                    className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 hover:text-red-500"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSession(s.id);
                    }}
                  />
                </button>
              ))}
            </div>
          </ScrollArea>
        </div>
      </aside>

      {/* Main chat */}
      <main className="flex-1 flex flex-col">
        <header className="h-14 border-b bg-white/60 dark:bg-slate-900/60 backdrop-blur-xl px-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-indigo-500" />
            <span className="text-sm font-medium">
              {activeSession ? sessions.find((s) => s.id === activeSession)?.title || 'Chat' : 'Start a conversation'}
            </span>
          </div>
          <Badge variant="outline" className="text-xs font-mono">
            Gemini · pgvector · RAG
          </Badge>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-8">
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto text-center mt-16">
              <div className="inline-flex h-16 w-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 items-center justify-center mb-4">
                <Sparkles className="h-8 w-8 text-white" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Chat with your documents</h2>
              <p className="text-muted-foreground mb-8">
                Upload one or more PDF files and ask questions. Answers are grounded strictly in your document
                content with source citations.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                {[
                  ['📄 Multi-PDF', 'Upload multiple PDFs and search across all of them'],
                  ['🔎 Semantic search', 'pgvector cosine similarity retrieves top 5 chunks'],
                  ['⚡ Streaming', 'Real-time streamed answers with source citations'],
                ].map(([t, d]) => (
                  <Card key={t} className="p-4">
                    <div className="font-medium mb-1">{t}</div>
                    <div className="text-xs text-muted-foreground">{d}</div>
                  </Card>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-6">
              {messages.map((m, i) => (
                <div key={i} className={cn('flex gap-3', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                  {m.role === 'assistant' && (
                    <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shrink-0">
                      <Sparkles className="h-4 w-4 text-white" />
                    </div>
                  )}
                  <div className={cn('max-w-[80%]', m.role === 'user' ? 'order-1' : '')}>
                    <div
                      className={cn(
                        'rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed',
                        m.role === 'user'
                          ? 'bg-indigo-600 text-white rounded-br-sm'
                          : 'bg-white dark:bg-slate-800 border rounded-bl-sm'
                      )}
                    >
                      {m.content || (m.role === 'assistant' && sending && i === messages.length - 1 ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        ''
                      ))}
                    </div>
                    {m.role === 'assistant' && m.citations && m.citations.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.citations.map((c) => (
                          <div
                            key={c.idx}
                            className="group relative text-[11px] px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border cursor-help"
                            title={c.snippet}
                          >
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">[{c.idx}]</span>{' '}
                            <span className="text-muted-foreground">{c.filename}</span>
                            <span className="text-slate-400 ml-1">· chunk {c.chunkIndex}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {m.role === 'user' && (
                    <div className="h-8 w-8 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0 text-xs font-bold">
                      U
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Input */}
        <div className="border-t bg-white/60 dark:bg-slate-900/60 backdrop-blur-xl p-4">
          <div className="max-w-3xl mx-auto flex gap-2 items-end">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder={readyDocs.length === 0 ? 'Upload a PDF first, then ask...' : 'Ask anything about your documents...'}
              rows={1}
              className="resize-none min-h-[46px] max-h-40"
              disabled={sending}
            />
            <Button onClick={sendMessage} disabled={sending || !input.trim()} size="lg" className="h-[46px]">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </div>
          <p className="max-w-3xl mx-auto text-[10px] text-muted-foreground text-center mt-2">
            Answers are grounded in your uploaded documents. If information isn't in your PDFs, the assistant will say so.
          </p>
        </div>
      </main>
    </div>
  );
}
