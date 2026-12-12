import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vapict · make every vape last longer",
  description: "Quit vaping gradually: make each vape last longer, from 4 days to 14+, with one-tap check-ins and craving alerts.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  // iPhone: "Add to Home Screen" opens Vapict as its own app, which can get lock-screen notifications.
  appleWebApp: { capable: true, title: "Vapict", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#08080a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
