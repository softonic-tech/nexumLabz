import type { Metadata } from "next";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo" });
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: {
    default: "Nexum Labs — Suplementos de Precisión",
    template: "%s | Nexum Labs",
  },
  description:
    "Suplementos de precisión con fórmulas transparentes y análisis de terceros por lote.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${archivo.variable} ${plexMono.variable}`}>
      <body className="bg-base font-sans text-zinc-200 antialiased">
        <main className="min-h-screen">{children}</main>
      </body>
    </html>
  );
}
