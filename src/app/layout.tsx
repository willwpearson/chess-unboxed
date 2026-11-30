import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/providers';
import { EnvironmentBanner } from '@/components/ui/EnvironmentBanner';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = {
  title: 'Chess Unboxed',
  description: 'Play chess where pieces wrap around board edges. Play against bots or create an account.',
  keywords: ['chess', 'unboxed', 'wraparound', 'online', 'game', 'strategy'],
  authors: [{ name: 'Optim II' }],
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0ea5e9',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('chess-unboxed-theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})()`,
          }}
        />
      </head>
      <body className="font-sans antialiased bg-surface-base text-fg">
        <Providers>
          <div className="min-h-screen flex flex-col">
            <EnvironmentBanner />
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}
