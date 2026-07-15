import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function test() {
  try {
    console.log('Testing embedding model gemini-embedding-001 with outputDimensionality=768...');
    const emb = genAI.getGenerativeModel({ model: 'gemini-embedding-001' });
    const r = await emb.embedContent({
      content: { parts: [{ text: 'Hello world' }], role: 'user' },
      outputDimensionality: 768,
    });
    console.log('Embedding dims:', r.embedding.values.length);
    console.log('First 5:', r.embedding.values.slice(0, 5));

    console.log('Testing chat gemini-2.0-flash streaming...');
    const chat = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
    const stream = await chat.generateContentStream('Say hi in 3 words');
    for await (const c of stream.stream) {
      process.stdout.write(c.text());
    }
    console.log('\nDone.');
  } catch (e) {
    console.error('ERR:', e.message);
  }
}

test();
