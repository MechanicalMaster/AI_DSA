const sensitiveHeaders = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
];
export default {
  ...(process.env.CREDITOS_ISOLATED_BUILD === "true" ? { distDir: ".private/replay-build" } : {}),
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"] } } },
  async headers() {
    return [
      "/invitations/:path*",
      "/borrower/:path*",
      "/api/invitations/:path*",
      "/api/borrower/:path*",
      "/applications/:id/invitation",
    ].map((source) => ({ source, headers: sensitiveHeaders }));
  },
};
