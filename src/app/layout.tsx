import type { Metadata } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';
import './globals.css';
import { ScannerProvider } from '@/context/ScannerContext';
import { AppShell } from '@/components/AppShell';
import { THEME_KEY } from '@/lib/theme';

const barlow = Barlow({
  variable: '--font-barlow',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
});

const barlowCondensed = Barlow_Condensed({
  variable: '--font-barlow-condensed',
  subsets: ['latin'],
  weight: ['500', '600', '700'],
});

export const metadata: Metadata = {
  title: 'Web AI Scanner — Container Damage Detection',
  description:
    'Automated container exterior inspection: ISO 6346 OCR, damage markers, heat map, repair cost estimates and survey reports.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}
    >
      <head>
        {/* Applies the saved theme before the first paint, so light mode never flashes dark. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(localStorage.getItem("${THEME_KEY}")==="light")document.documentElement.dataset.theme="light"}catch(e){}})()`,
          }}
        />
      </head>
      <body className="min-h-full bg-yard text-ink">
        <ScannerProvider>
          <AppShell>{children}</AppShell>
        </ScannerProvider>
      </body>
    </html>
  );
}
