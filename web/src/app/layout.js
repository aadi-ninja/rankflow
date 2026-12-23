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
      <body>{children}</body>
    </html>
  );
}
