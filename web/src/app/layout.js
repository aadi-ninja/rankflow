import "./globals.css";
import { Archivo } from "next/font/google";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], style: ["normal", "italic"], display: "swap", variable: "--font-archivo" });

export const metadata = {
  title: "RankFlow",
  description: "Find ranking topics, get the clips, and plan your Shorts.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={archivo.variable}>
      {/* YouTube's pictures come sooner when the connection is already open */}
      <head><link rel="preconnect" href="https://i.ytimg.com" /></head>
      <body>{children}</body>
    </html>
  );
}
