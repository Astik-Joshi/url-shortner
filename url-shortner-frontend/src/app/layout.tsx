import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Shorty — Fast URL Shortener & Click Analytics',
  description: 'Create short links with custom aliases and track real-time click analytics.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased bg-[var(--bg)] text-[var(--fg)] selection:bg-[var(--accent)]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
