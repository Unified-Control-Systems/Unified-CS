/**
 * The websites that may call the API from a browser, from CORS_ORIGINS. The
 * web app itself does not need to be here: its server makes the calls.
 *
 * Throws on anything but exact origins, so that a typing mistake or a wildcard
 * stops the start instead of being noticed later.
 */
export function readCorsOrigins(
  value = process.env.CORS_ORIGINS,
  isProduction = process.env.NODE_ENV === 'production',
): string[] {
  if (value === undefined) return isProduction ? [] : ['http://localhost:3000'];

  const origins = value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins) {
    if (!isWebOrigin(origin)) {
      throw new Error(
        `CORS_ORIGINS: "${origin}" is not an origin such as https://app.example.com`,
      );
    }
  }
  return origins;
}

function isWebOrigin(value: string): boolean {
  return (
    /^https?:\/\/[^*]+$/.test(value) &&
    URL.canParse(value) &&
    new URL(value).origin === value
  );
}
