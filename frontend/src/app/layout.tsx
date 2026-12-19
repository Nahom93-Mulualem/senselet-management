import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/noto-sans-ethiopic/400.css";
import "@fontsource/noto-sans-ethiopic/600.css";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";

export const metadata: Metadata = {
  title: "CDADMS — Company Digital Archive & Document Management",
  description: "Company Digital Archive and Document Management System (2001–2019+ E.C.)",
  icons: {
    icon: "/brand/favicon1.png",
    shortcut: "/brand/favicon1.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F4F6F8] text-[#16202E]">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
