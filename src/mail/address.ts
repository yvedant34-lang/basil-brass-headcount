export const normEmail = (s: string) => s.trim().toLowerCase();
export function replyAddress(user: string, token: string): string {
  const [local, domain] = user.split("@");
  return `${local}+${token}@${domain}`;
}
export function tokenFrom(address: string, user: string): string | null {
  const [local, domain] = normEmail(user).split("@");
  const m = normEmail(address).match(/^([^+@]+)\+([a-z0-9]+)@(.+)$/);
  // Gmail ignores dots in the local part.
  return m && m[3] === domain && m[1]!.replace(/\./g, "") === local!.replace(/\./g, "") ? m[2]! : null;
}
/** One inbox, whatever plus tag or dots are used to write to it. */
export const inboxOf = (a: string) => { const [l, d] = normEmail(a).split("@"); return `${l!.split("+")[0]!.replace(/\./g, "")}@${d}`; };
export const isOwnInbox = (address: string, user: string) => inboxOf(address) === inboxOf(user);
