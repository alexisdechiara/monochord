/**
 * Two voices: the owner reads "Your year", a visitor reads "Their year"
 * about the same page. `messages/<locale>.json` speaks to the owner;
 * `messages/<locale>.visitor.json` holds only the messages that change
 * for everyone else. Pure.
 */
export type MessageTree = { [key: string]: string | MessageTree };

export function withVisitorVoice<T extends MessageTree>(base: T, visitor: MessageTree): T {
  const out: MessageTree = { ...base };
  for (const [key, value] of Object.entries(visitor)) {
    const current = out[key];
    out[key] =
      typeof value === "object" && typeof current === "object" ? withVisitorVoice(current, value) : value;
  }
  return out as T;
}
