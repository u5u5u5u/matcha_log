import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import Script from "next/script";
import "./globals.scss";
import ClientProviders from "@/components/ClientProviders";
const analyticsToken = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;

export const metadata: Metadata = {
  title: "まちゃろぐ",
  description: "抹茶の記録",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className={`${GeistSans.variable} ${GeistMono.variable}`}>
        <ClientProviders>{children}</ClientProviders>
        {analyticsToken && (
          <Script src="https://static.cloudflareinsights.com/beacon.min.js"
            strategy="afterInteractive" data-cf-beacon={JSON.stringify({ token: analyticsToken })} />
        )}
      </body>
    </html>
  );
}
