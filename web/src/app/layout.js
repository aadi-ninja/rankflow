import "./globals.css";
import localFont from "next/font/local";

// Kept in the project, so an update never waits for Google. Free to use, see fonts/OFL.txt
const archivo = localFont({
  src: [{ path: "./fonts/archivo.woff2", style: "normal" }, { path: "./fonts/archivo-italic.woff2", style: "italic" }],
  weight: "100 900", declarations: [{ prop: "font-stretch", value: "62% 125%" }], display: "swap", variable: "--font-archivo",
});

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
