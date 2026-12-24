/** @type {import('next').NextConfig} */
const nextConfig = {
  // A test build goes to its own folder, so the open RankFlow is not disturbed
  distDir: process.env.RANKFLOW_BUILD || ".next",
};

export default nextConfig;
