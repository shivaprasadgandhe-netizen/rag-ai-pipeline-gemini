# DocuChat AI — RAG over your PDFs

A production-ready **AI Chatbot with Document RAG** built with **Next.js 15**, **TypeScript**, **Prisma**, **PostgreSQL + pgvector**, and **Google Gemini** (Free Tier).

Upload PDF documents, ask questions, and get streamed answers grounded strictly in your document content — with inline source citations.

---

## Features

- **Multi-PDF upload** with progress and processing status
- **PDF text extraction** with `pdf-parse`
- **Smart chunking** (~500 tokens with 50 token overlap)
- **Gemini embeddings** (768-dim, stored in pgvector)
- **Cosine similarity search** — retrieves top 5 chunks per query
- **Streaming responses** via Server-Sent Events
- **Inline citations** [Source N] with hoverable snippets
- **Session-based chat history** stored in PostgreSQL
- **Answers grounded strictly** in retrieved context
- **Responsive UI** (desktop / tablet / mobile) with Tailwind + shadcn/ui
- **Provider-agnostic** — change the AI provider via env vars only

---

## Tech Stack

| Layer     | Technology                                       |
| --------- | ------------------------------------------------ |
| Framework | Next.js 15 (App Router) + React 18 + TypeScript  |
| Styling   | Tailwind CSS + shadcn/ui                         |
| Database  | PostgreSQL 15+ with `pgvector` extension (Neon)  |
| ORM       | Prisma 6                                         |
| PDF       | pdf-parse                                        |
| AI        | Google Gemini API (Free Tier)                    |
| Embedding | `gemini-embedding-001` (768 dimensions)          |
| Chat      | `gemini-flash-lite-latest`                       |

---

## Folder Structure

```
app/
├── app/                          # Next.js App Router
│   ├── api/
│   │   ├── upload/route.ts       # POST: multi-PDF upload + processing
│   │   ├── documents/route.ts    # GET: list documents
│   │   ├── documents/[id]/route.ts  # DELETE
│   │   ├── sessions/route.ts     # GET list / POST create
│   │   ├── sessions/[id]/route.ts   # GET (with messages) / DELETE
│   │   └── chat/route.ts         # POST streaming RAG chat
│   ├── page.tsx                  # Main chat UI
│   ├── layout.js                 # Root layout
│   └── globals.css               # Tailwind + design tokens
├── components/ui/                # shadcn components
├── lib/
│   ├── prisma.ts                 # Prisma client singleton
│   └── rag.ts                    # Chunker, embeddings, search, streaming
├── prisma/
│   └── schema.prisma             # DB schema (Document, DocumentChunk, ChatSession, ChatMessage)
├── scripts/
│   ├── enable-pgvector.mjs       # One-time: enable pgvector extension
│   └── test-gemini.mjs           # Quick Gemini API sanity check
├── .env.example
├── package.json
└── README.md
```

---

## Installation

### 1. Clone & install

```bash
git clone <this-repo>
cd <repo>
npm install     # or: yarn install
```

### 2. Environment setup

```bash
cp .env.example .env
# Edit .env and fill in:
#  - DATABASE_URL  (Neon Postgres URL)
#  - GEMINI_API_KEY (from https://aistudio.google.com/apikey)
```

### 3. Database setup

Create a free Postgres instance on [Neon](https://neon.tech) (already ships with pgvector), then:

```bash
node scripts/enable-pgvector.mjs   # Enable the vector extension
npx prisma generate
npx prisma db push                 # Sync schema to DB
```

### 4. Run locally

```bash
npm run dev
# Open http://localhost:3000
```

### 5. Deploy to Vercel

```bash
vercel --prod
```

Set the same env vars (`DATABASE_URL`, `GEMINI_API_KEY`, etc.) in your Vercel project settings.

---

## API Endpoints

| Method | Path                     | Description                              |
| ------ | ------------------------ | ---------------------------------------- |
| POST   | `/api/upload`            | Multi-PDF upload (form-data `files[]`)   |
| GET    | `/api/documents`         | List all documents                       |
| DELETE | `/api/documents/[id]`    | Delete a document + its chunks           |
| GET    | `/api/sessions`          | List chat sessions                       |
| POST   | `/api/sessions`          | Create a new session                     |
| GET    | `/api/sessions/[id]`     | Get session + full message history       |
| DELETE | `/api/sessions/[id]`     | Delete session and messages              |
| POST   | `/api/chat`              | Streaming RAG chat (SSE)                 |

### Chat request body

```json
{ "sessionId": "<uuid>", "message": "What is X?" }
```

### Chat SSE events

- `event: citations` — array of retrieved sources (idx, filename, chunkIndex, snippet)
- `event: token`     — streamed text token(s)
- `event: error`     — error message
- `event: done`      — stream complete

---

## RAG Workflow

```mermaid
sequenceDiagram
  User->>UI: Upload PDF(s)
  UI->>API /upload: files
  API->>pdf-parse: extract text
  API->>API: clean + chunk (~500 tok / 50 overlap)
  API->>Gemini: embed each chunk (768-dim)
  API->>Postgres/pgvector: INSERT vectors
  User->>UI: Ask question
  UI->>API /chat: {sessionId, message}
  API->>Gemini: embed query
  API->>Postgres: top-5 cosine similarity
  API->>Gemini: streamGenerateContent(context + Q)
  Gemini-->>UI: streamed tokens
```

---

## Database Schema

```mermaid
erDiagram
  Document ||--o{ DocumentChunk : has
  ChatSession ||--o{ ChatMessage : has

  Document {
    string id PK
    string filename
    int fileSize
    int totalPages
    string status
    datetime createdAt
  }
  DocumentChunk {
    string id PK
    string documentId FK
    int chunkIndex
    string content
    vector(768) embedding
  }
  ChatSession {
    string id PK
    string title
    datetime updatedAt
  }
  ChatMessage {
    string id PK
    string sessionId FK
    string role
    string content
    json citations
  }
```

---

## Troubleshooting

| Problem                                              | Fix                                                                                       |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `type "vector" does not exist`                       | Run `node scripts/enable-pgvector.mjs`                                                    |
| `Quota exceeded for gemini-2.0-flash`                | Free-tier limit reached. `GEMINI_CHAT_MODEL=gemini-flash-lite-latest` in `.env`.          |
| `Cannot access 'req' before initialization`          | Ensure `pdf-parse` is inside `serverExternalPackages` in `next.config.js`                 |
| PDF text is empty                                    | The PDF may be scanned/images. Only text-based PDFs are supported.                        |
| Very slow uploads                                    | Gemini free-tier embedding is rate-limited. Large PDFs may take 1–2s per chunk.          |

---

## License

MIT

## Author

Built with ❤️ using Next.js, Prisma, pgvector, and Google Gemini.
