export interface Version {
  id: string;
  version: number;
  filename: string;
  sizeBytes: number;
  status: "queued" | "processing" | "ready" | "failed" | "superseded";
  error: string | null;
  pageCount: number | null;
  chunkCount: number | null;
  summary: string | null;
  suggestedQuestions: string[] | null;
  warnings: string[];
  /** Pipeline step while processing. */
  stage: "parsing" | "chunking" | "embedding" | "summarizing" | "indexing" | null;
  /** 0..1 within the stage (embedding only). */
  progress: number | null;
  createdAt: string;
  processedAt: string | null;
}

export interface DocumentInfo {
  id: string;
  name: string;
  currentVersionId: string | null;
  createdAt: string;
  updatedAt: string;
  current: Version | null;
  pending: Version | null;
  versions: Version[];
}

export interface Source {
  n: number;
  documentId: string;
  documentName: string;
  version: number;
  pageStart: number | null;
  pageEnd: number | null;
  citedText: string;
  outdated: boolean;
}

export interface Segment {
  text: string;
  cites: number[];
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  segments: Segment[] | null;
  status: "answered" | "not_found" | "error" | "redacted";
  createdAt: string;
  sources: Source[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ModelUsage {
  model: string;
  used: number;
  limit: number;
  limitConfirmed: boolean;
  remaining: number;
  exhausted: boolean;
}

export interface Usage {
  models: ModelUsage[];
  used: number;
  limit: number;
  remaining: number;
  limitReached: boolean;
  resetsAt: string;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { credentials: "same-origin", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`);
  return body as T;
}

const json = (data: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

export const api = {
  me: () => request<{ user: { id: string; email: string } }>("/auth/me"),
  login: (email: string, password: string) => request("/auth/login", json({ email, password })),
  signup: (email: string, password: string) => request("/auth/signup", json({ email, password })),
  logout: () => request("/auth/logout", { method: "POST" }),

  documents: () => request<{ documents: DocumentInfo[] }>("/documents"),
  upload: (file: File, replaceDocumentId?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (replaceDocumentId) form.append("replaceDocumentId", replaceDocumentId);
    return request<{ document: DocumentInfo }>("/documents", { method: "POST", body: form });
  },
  document: (id: string) => request<{ document: DocumentInfo }>(`/documents/${id}`),
  /** Upload with byte-level progress (fetch can't report upload progress). */
  uploadWithProgress: (file: File, onProgress: (fraction: number) => void, replaceDocumentId?: string) =>
    new Promise<{ document: DocumentInfo }>((resolve, reject) => {
      const form = new FormData();
      form.append("file", file);
      if (replaceDocumentId) form.append("replaceDocumentId", replaceDocumentId);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/documents");
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        let body: { error?: string } & Partial<{ document: DocumentInfo }> = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {}
        if (xhr.status >= 200 && xhr.status < 300 && body.document) resolve({ document: body.document });
        else reject(new ApiError(xhr.status, body.error ?? `Upload failed (${xhr.status})`));
      };
      xhr.onerror = () => reject(new ApiError(0, "Network error while uploading."));
      xhr.send(form);
    }),
  deleteDocument: (id: string) => request(`/documents/${id}`, { method: "DELETE" }),

  usage: () => request<{ usage: Usage }>("/usage"),

  conversations: () => request<{ conversations: Conversation[] }>("/conversations"),
  createConversation: () => request<{ conversation: Conversation }>("/conversations", { method: "POST" }),
  conversation: (id: string) => request<{ conversation: Conversation; messages: Message[] }>(`/conversations/${id}`),
  deleteConversation: (id: string) => request(`/conversations/${id}`, { method: "DELETE" }),
};

export type AskEvent =
  | { event: "meta"; data: { userMessageId: string } }
  | { event: "status"; data: AskStatus }
  | { event: "segment"; data: Record<string, never> }
  | { event: "delta"; data: { text: string } }
  | { event: "citation"; data: { source: Source; isNew: boolean } }
  | { event: "reset"; data: Record<string, never> }
  | { event: "done"; data: { message: Message } }
  | { event: "error"; data: { error: string } };

export type AskStatus =
  | { stage: "searching" }
  | { stage: "reading"; passages: number; documents: number }
  | { stage: "writing" };

/** POST a question and parse the server-sent event stream that comes back. */
export async function ask(
  conversationId: string,
  content: string,
  documentIds: string[] | undefined,
  onEvent: (e: AskEvent) => void,
  signal?: AbortSignal,
  /** Re-ask: replaces this earlier question and everything after it. */
  editMessageId?: string,
) {
  const res = await fetch(`/api/conversations/${conversationId}/messages`, {
    ...json({ content, documentIds, editMessageId }),
    credentials: "same-origin",
    signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error ?? "Could not send your question.");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const event = raw.match(/^event: (.*)$/m)?.[1];
      const data = raw.match(/^data: (.*)$/m)?.[1];
      if (event && data) onEvent({ event, data: JSON.parse(data) } as AskEvent);
    }
  }
}
