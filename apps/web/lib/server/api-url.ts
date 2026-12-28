/**
 * Address of the API for code that runs on the web server.
 *
 * API_URL is read when the server runs, so one image works in every
 * environment. In Docker it is the API container's address. NEXT_PUBLIC_API_URL
 * is fixed when the app is built; it is the fallback for local development,
 * where both apps share localhost.
 */
export const API_URL = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL;
