export const htmlToText = (html: string) => html
  .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<(br|\/p|\/div|\/li|\/tr)[^>]*>/gi, "\n").replace(/<blockquote[\s\S]*$/i, "").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
export const bareAddress = (s: string) => (s.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] ?? s).trim();
