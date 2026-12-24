/** @type {import('next').NextConfig} */
const nextConfig = {
  // A test build goes to its own folder, so the open RankFlow is not disturbed
  distDir: process.env.RANKFLOW_BUILD || ".next",
  // RankFlow does not use the picture converter of Next.js, so nobody else may
  images: { unoptimized: true },
  // Other websites may not show RankFlow inside themselves or take files from it,
  // and a file is only ever what RankFlow says it is
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'none'" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ],
  }],
};

export default nextConfig;
