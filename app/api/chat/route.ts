import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { embedText, searchChunks, streamAnswer } from '@/lib/rag';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const { sessionId, message } = await req.json();
  if (!sessionId || !message) {
    return new Response(JSON.stringify({ error: 'sessionId and message required' }), { status: 400 });
  }

  // Save user message
  await prisma.chatMessage.create({
    data: { sessionId, role: 'user', content: message },
  });

  // Update session title if it's the first message
  const msgCount = await prisma.chatMessage.count({ where: { sessionId } });
  if (msgCount <= 1) {
    const title = message.slice(0, 60);
    await prisma.chatSession.update({ where: { id: sessionId }, data: { title } });
  }

  // Retrieve top-5 chunks
  const queryEmb = await embedText(message);
  const chunks = await searchChunks(queryEmb, 5);

  const citations = chunks.map((c, i) => ({
    idx: i + 1,
    filename: c.filename,
    chunkIndex: c.chunkIndex,
    documentId: c.documentId,
    snippet: c.content.slice(0, 220),
    distance: Number(c.distance),
  }));

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      // First, send citations metadata
      controller.enqueue(encoder.encode(`event: citations\ndata: ${JSON.stringify(citations)}\n\n`));

      let full = '';
      try {
        if (chunks.length === 0) {
          const msg = "I couldn't find any uploaded documents to answer from. Please upload a PDF first.";
          full = msg;
          controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify(msg)}\n\n`));
        } else {
          const streamRes = await streamAnswer(message, chunks);
          for await (const c of streamRes.stream) {
            const t = c.text();
            if (t) {
              full += t;
              controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify(t)}\n\n`));
            }
          }
        }
      } catch (e: any) {
        const errMsg = 'Error: ' + (e?.message || 'AI generation failed');
        full = errMsg;
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify(errMsg)}\n\n`));
      }

      // Persist assistant message
      try {
        await prisma.chatMessage.create({
          data: {
            sessionId,
            role: 'assistant',
            content: full,
            citations: citations as any,
          },
        });
        await prisma.chatSession.update({ where: { id: sessionId }, data: { updatedAt: new Date() } });
      } catch (e) {
        console.error('Failed to save assistant msg', e);
      }

      controller.enqueue(encoder.encode(`event: done\ndata: {}\n\n`));
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
