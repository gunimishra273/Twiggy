/** Renders the little Markdown the model writes (bold and lists) as elements, never as raw HTML. */
const BULLET = /^\s*(?:[-*•]|\d+\.)\s+/;

const inline = (text: string) =>
  text.replace(/^#+\s*/, '').split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part.replace(/\*\*/g, '')));

/** A list item with a price is a dish on offer: it becomes a button when `onPick` is given. */
export function Rich({ text, onPick, disabled }: { text: string; onPick?: (item: string) => void; disabled?: boolean }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split('\n').filter((l) => l.trim())) {
    const list = BULLET.test(line);
    const last = blocks.at(-1);
    if (list && last?.list) last.lines.push(line.replace(BULLET, ''));
    else blocks.push({ list, lines: [list ? line.replace(BULLET, '') : line] });
  }
  return blocks.map((b, i) =>
    b.list ? (
      <ul key={i}>
        {b.lines.map((l, j) =>
          onPick && l.includes('₹') ? (
            <li key={j} className="pick">
              <button disabled={disabled} onClick={() => onPick(l.replace(/\*\*/g, ''))}>
                <span>{inline(l)}</span>
                <span className="add">Add</span>
              </button>
            </li>
          ) : (
            <li key={j}>{inline(l)}</li>
          ),
        )}
      </ul>
    ) : (
      <p key={i}>{inline(b.lines[0])}</p>
    ),
  );
}
