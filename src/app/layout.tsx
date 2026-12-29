import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "RightNow Projects", template: "%s · RightNow Projects" },
  description: "Projects and tasks for your team.",
};

// Everything depends on who is signed in, so nothing is rendered at build time.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        <ClerkProvider
          appearance={{ variables: { colorPrimary: "#156874", borderRadius: "0.5rem" } }}
        >
          {children}
          <Toaster position="bottom-left" />
        </ClerkProvider>
      </body>
    </html>
  );
}
