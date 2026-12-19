import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in · Senselet CDADMS",
};

export default function LoginLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
