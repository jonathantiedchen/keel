// The little Markdown AI models write in answers: paragraphs, headings, lists, tables, bold and code. Anything else stays
// as typed. Links are left as text on purpose: an answer can quote booking texts, which come from strangers.
export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'ul' | 'ol'; start: number; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] };

const BULLET = /^\s*[-*•]\s+(.*)$/, NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/, HEADING = /^#{1,6}\s+(.*)$/;
const RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/; // the line under a table's head
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.split(/\r?\n/);
  let open = false; // whether the last block may take another line
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!, last = open ? out.at(-1) : undefined;
    const bullet = BULLET.exec(line), number = NUMBER.exec(line), heading = HEADING.exec(line);
    if (!line.trim()) { open = false; continue; }
    if (line.includes('|') && lines[i + 1]?.includes('|') && RULE.test(lines[i + 1]!)) {
      const head = cells(line), rows: string[][] = [];
      for (i += 2; lines[i]?.includes('|'); i++) rows.push(cells(lines[i]!));
      i--;
      out.push({ kind: 'table', head, rows });
      open = false;
    } else if (heading) { out.push({ kind: 'h', text: heading[1]! }); open = false; }
    else if (bullet || number) {
      const kind = bullet ? 'ul' : 'ol', item = bullet ? bullet[1]! : number![2]!;
      const list = out.at(-1); // also after an empty line: models put one between items
      if (list?.kind === kind) list.items.push(item);
      else out.push({ kind, start: number ? Number(number[1]) : 1, items: [item] });
      open = false;
    } else if (last?.kind === 'p') last.text += `\n${line}`;
    else { out.push({ kind: 'p', text: line }); open = true; }
  }
  return out;
}

/** Bold, code and the numbers of web sources inside a line. */
export function inline(text: string): { text: string; as?: 'b' | 'code' | 'cite' }[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\])/).filter(Boolean).map((t) =>
    /^\*\*[^*]+\*\*$/.test(t) ? { text: t.slice(2, -2), as: 'b' } : /^`[^`]+`$/.test(t) ? { text: t.slice(1, -1), as: 'code' } : /^\[\d+\]$/.test(t) ? { text: t.slice(1, -1), as: 'cite' } : { text: t });
}
