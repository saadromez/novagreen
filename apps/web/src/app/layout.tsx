import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/components/AppProvider';

export const metadata: Metadata = {
  title: 'Nova Green Zest (Pvt) Ltd. — Cultivation Investment & Portfolio Suite',
  description: 'Investment proposal workflow, KYC vault, commission engine, plantation deployment & LKAS 1 accounting.',
  manifest: '/manifest.json',
  icons: {
    icon: '/ngz-logo.png',
    apple: '/ngz-logo.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
