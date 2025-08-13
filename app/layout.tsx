import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "My Samsung Dex for MacOS",
  description: "Samsung DeX embedded",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-neutral-900 text-neutral-100">
        {children}
      </body>
    </html>
  );
}
