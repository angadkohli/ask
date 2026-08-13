// Minimal dependency-free RSS/Atom item extractor. Handles the feeds ARJUNA
// consumes (Google News RSS, ET Markets RSS, PIB, RBI). Not a general parser.
export interface RssItem {
  title: string;
  link: string;
  pubDate: Date | null;
  description: string;
}

function unescapeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '') // strip embedded HTML tags from titles/descriptions
    .trim();
}

function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1].trim() : '';
}

export function parseRss(xml: string): RssItem[] {
  const items: RssItem[] = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  for (const block of blocks) {
    const title = unescapeXml(tag(block, 'title'));
    let link = unescapeXml(tag(block, 'link'));
    if (!link) {
      const href = block.match(/<link[^>]*href="([^"]+)"/i);
      link = href ? href[1] : '';
    }
    const dateRaw = tag(block, 'pubDate') || tag(block, 'published') || tag(block, 'updated') || tag(block, 'dc:date');
    const pubDate = dateRaw ? new Date(dateRaw) : null;
    const description = unescapeXml(tag(block, 'description') || tag(block, 'summary')).slice(0, 500);
    if (title && link) {
      items.push({ title, link, pubDate: pubDate && !Number.isNaN(pubDate.getTime()) ? pubDate : null, description });
    }
  }
  return items;
}
