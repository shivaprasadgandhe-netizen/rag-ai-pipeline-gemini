import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const docs = await prisma.document.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { chunks: true } } },
  });
  return NextResponse.json({
    documents: docs.map((d) => ({
      id: d.id,
      filename: d.filename,
      fileSize: d.fileSize,
      totalPages: d.totalPages,
      status: d.status,
      errorMsg: d.errorMsg,
      chunks: d._count.chunks,
      createdAt: d.createdAt,
    })),
  });
}
