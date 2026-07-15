import './globals.css'
import { Providers } from './providers'

export const metadata = {
  title: 'DocuChat AI — RAG over your PDFs',
  description: 'Chat with your PDF documents using Google Gemini + pgvector semantic search.',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head />
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
