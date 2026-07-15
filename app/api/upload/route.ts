import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { chunkText, embedText, insertChunk } from '@/lib/rag';
import { v4 as uuidv4 } from 'uuid';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const files = formData.getAll('files') as File[];
    if (!files.length) {
      return NextResponse.json({ error: 'No files provided' }, { status: 400 });
    }

    const results: any[] = [];

    // Use eval('require') to bypass Next.js bundling and load CJS module directly
    const nodeRequire = eval('require');
    const { PDFParse } = nodeRequire('pdf-parse');

    for (const file of files) {
      if (!file.name?.toLowerCase().endsWith('.pdf')) {
        results.push({ filename: file.name, status: 'failed', error: 'Not a PDF' });
        continue;
      }

      // Create Document record with 'processing' status
      const doc = await prisma.document.create({
        data: {
          filename: file.name,
          fileSize: file.size,
          status: 'processing',
        },
      });

      try {
        const buf = Buffer.from(await file.arrayBuffer());
        const parser = new PDFParse({ data: buf });
        const parsed = await parser.getText();
        const text: string = parsed.text || '';
        const numPages: number = parsed.pages?.length || parsed.total || 0;

        const chunks = chunkText(text);
        if (chunks.length === 0) {
          throw new Error('No extractable text in PDF');
        }

        // Embed and insert chunks (sequential for rate limit safety)
        for (let i = 0; i < chunks.length; i++) {
          const emb = await embedText(chunks[i]);
          await insertChunk({
            id: uuidv4(),
            documentId: doc.id,
            chunkIndex: i,
            content: chunks[i],
            embedding: emb,
          });
        }

        await prisma.document.update({
          where: { id: doc.id },
          data: { status: 'ready', totalPages: numPages },
        });

        results.push({
          id: doc.id,
          filename: file.name,
          status: 'ready',
          chunks: chunks.length,
          totalPages: numPages,
        });
      } catch (err: any) {
        await prisma.document.update({
          where: { id: doc.id },
          data: { status: 'failed', errorMsg: err.message?.slice(0, 500) },
        });
        results.push({ id: doc.id, filename: file.name, status: 'failed', error: err.message });
      }
    }

    return NextResponse.json({ results });
  } catch (e: any) {
    console.error('Upload error:', e);
    return NextResponse.json({ error: e.message || 'Upload failed' }, { status: 500 });
  }
}
