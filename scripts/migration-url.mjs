/** Prisma's native migration engine and node-postgres use different TLS options.
 * Keep runtime URLs untouched; translate verified TLS explicitly for migrations.
 * @param {string | undefined} raw
 */
export function migrationUrl(raw) {
  if (!raw) return raw;
  const url = new URL(raw);
  if (url.searchParams.get("sslmode") === "verify-full") {
    url.searchParams.set("sslmode", "require");
    url.searchParams.set("sslaccept", "strict");
    const ca = url.searchParams.get("sslrootcert");
    if (ca) {
      url.searchParams.set("sslcert", ca);
      url.searchParams.delete("sslrootcert");
    }
    return url.href;
  }
  return raw;
}
