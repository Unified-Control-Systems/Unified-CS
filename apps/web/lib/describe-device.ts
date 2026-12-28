/** Order matters: Edge and Opera also claim to be Chrome, Chrome to be Safari. */
const BROWSERS: Array<[RegExp, string]> = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/(Firefox|FxiOS)\//, "Firefox"],
  [/(Chrome|CriOS)\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: Array<[RegExp, string]> = [
  [/iPhone|iPad/, "iOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
];

/** A short label such as "Firefox on Linux" for a session list. */
export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";

  const find = (entries: Array<[RegExp, string]>) =>
    entries.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = find(BROWSERS);
  const system = find(SYSTEMS);

  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}
