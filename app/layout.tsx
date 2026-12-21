import type { Metadata } from "next";
import { LanguageProvider } from "@/components/language-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Loqman Optique Enterprise",
  description: "Enterprise optical retail management platform",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" dir="ltr" className="h-full">
      <body className="min-h-full antialiased"><LanguageProvider>{children}</LanguageProvider></body>
    </html>
  );
}
