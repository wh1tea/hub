// Shared text, id and URL helpers.

// Source data is written in Markdown; show it as plain text without the markers.
export const plain = (value) => String(value ?? "").replace(/\*\*|`/g, "");

export const newId = () =>
  crypto.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export const slugify = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");

export const normalizeFieldText = (value) =>
  String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();

/** Format a local date as `HH:mm YYYY/MM/DD`, matching the Log source file. */
export const formatTimestamp = (date = new Date()) => {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())} ${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
};

export const isHttpUrl = (value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * A link may point at the web (http/https) or at a local file (file://).
 * Everything else (javascript:, data:, plain paths) stays rejected.
 */
export const isLinkUrl = (value) => {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "file:"
    );
  } catch {
    return false;
  }
};
