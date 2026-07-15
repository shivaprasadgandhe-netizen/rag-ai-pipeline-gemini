import { GoogleGenerativeAI } from '@google/generative-ai';
import { prisma } from './prisma';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY as string);

const EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || 'gemini-flash-lite-latest';
const EMBEDDING_DIM = parseInt(process.env.EMBEDDING_DIMENSIONS || '768', 10);

/**
 * Clean extracted text: normalize whitespace, remove weird control chars.
 */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[\t ]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Split text into ~500 token chunks with 50 token overlap.
 * Approximation: 1 token ~ 4 characters (Gemini avg). So 500 tokens ~ 2000 chars.
 */
export function chunkText(text: string, chunkSize = 2000, overlap = 200): string[] {
  const clean = cleanText(text);
  if (!clean) return [];
  const chunks: string[] = [];
  // Try to split by paragraphs first, then combine into chunks
  const paragraphs = clean.split(/\n\n+/);
  let current = '';
  for (const p of paragraphs) {
    if ((current + '\n\n' + p).length > chunkSize && current) {
      chunks.push(current.trim());
      // Add overlap from end of previous chunk
      const overlapText = current.slice(Math.max(0, current.length - overlap));
      current = overlapText + '\n\n' + p;
    } else {
      current = current ? current + '\n\n' + p : p;
    }
  }
  if (current.trim()) chunks.push(current.trim());

  // If any chunk is way too big (single huge paragraph), hard-split it
  const finalChunks: string[] = [];
  for (const c of chunks) {
    if (c.length <= chunkSize * 1.5) {
      finalChunks.push(c);
    } else {
      for (let i = 0; i < c.length; i += chunkSize - overlap) {
        finalChunks.push(c.slice(i, i + chunkSize));
      }
    }
  }
  return finalChunks.filter((c) => c.length > 20);
}

/**
 * Generate an embedding via Gemini with fixed output dimensionality (768).
 */
export async function embedText(text: string): Promise<number[]> {
  const model = genAI.getGenerativeModel({ model: EMBEDDING_MODEL });
  const r = await (model as any).embedContent({
    content: { parts: [{ text }], role: 'user' },
    outputDimensionality: EMBEDDING_DIM,
  });
  return r.embedding.values as number[];
}

/**
 * Embed many texts sequentially with a small delay to stay under free-tier rate limits.
 */
export async function embedMany(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (const t of texts) {
    // small delay to avoid rate limit
    const v = await embedText(t);
    out.push(v);
    await new Promise((r) => setTimeout(r, 60));
  }
  return out;
}

/** Convert JS number[] to pgvector literal string. */
export function vectorLiteral(vec: number[]): string {
  return '[' + vec.join(',') + ']';
}

/**
 * Insert a chunk with its embedding using raw SQL (Prisma can't set vector cols directly).
 */
export async function insertChunk(params: {
  id: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  embedding: number[];
}) {
  const vec = vectorLiteral(params.embedding);
  await prisma.$executeRawUnsafe(
    `INSERT INTO "DocumentChunk" (id, "documentId", "chunkIndex", content, embedding, "createdAt")
     VALUES ($1, $2, $3, $4, $5::vector, NOW())`,
    params.id,
    params.documentId,
    params.chunkIndex,
    params.content,
    vec
  );
}

/** Top-K cosine similarity search across ALL chunks. */
export async function searchChunks(queryEmbedding: number[], k = 5) {
  const vec = vectorLiteral(queryEmbedding);
  // Use cosine distance operator <=> ; lower distance = more similar
  const rows: Array<{
    id: string;
    documentId: string;
    chunkIndex: number;
    content: string;
    filename: string;
    distance: number;
  }> = await prisma.$queryRawUnsafe(
    `SELECT c.id, c."documentId", c."chunkIndex", c.content, d.filename,
            (c.embedding <=> $1::vector) AS distance
     FROM "DocumentChunk" c
     JOIN "Document" d ON d.id = c."documentId"
     WHERE c.embedding IS NOT NULL
     ORDER BY c.embedding <=> $1::vector
     LIMIT ${k}`,
    vec
  );
  return rows;
}

/** Build a strict-RAG prompt and stream the answer from Gemini. */
export async function streamAnswer(userQuestion: string, contexts: { filename: string; chunkIndex: number; content: string }[]) {
  const contextText = contexts
    .map((c, i) => `[Source ${i + 1} — ${c.filename} (chunk ${c.chunkIndex})]\n${c.content}`)
    .join('\n\n---\n\n');

  const systemInstruction = `You are a helpful assistant that answers questions strictly based on the provided document context.
Rules:
- Answer ONLY using facts from the provided context.
- If the answer is not contained in the context, say: "I couldn't find that in the uploaded documents."
- Be concise and clear.
- Cite sources inline using [Source N] notation where relevant.
- Do NOT reveal or repeat the raw context verbatim to the user; just answer the question.`;

  const prompt = `Context from uploaded documents:\n\n${contextText}\n\nUser question: ${userQuestion}\n\nAnswer:`;

  const model = genAI.getGenerativeModel({
    model: CHAT_MODEL,
    systemInstruction,
  });
  const stream = await model.generateContentStream(prompt);
  return stream;
}

export { EMBEDDING_MODEL, CHAT_MODEL, EMBEDDING_DIM };
