/** Night city with a rider. Windows come from a fixed formula so server and browser draw the same thing. */
function City({ cls, seed, min, range, fill, lit, base }: { cls: string; seed: number; min: number; range: number; fill: string; lit: string; base: number }) {
  const blocks = Array.from({ length: 15 }, (_, i) => ({ x: i * 96, h: min + ((i * seed) % range) }));
  return (
    <g className={cls}>
      {[0, 1440].map((off) =>
        blocks.map((b, i) => (
          <g key={`${off}-${i}`}>
            <rect x={off + b.x} y={base - b.h} width={90} height={b.h} fill={fill} />
            {Array.from({ length: 4 }, (_, k) => (
              <rect key={k} x={off + b.x + 12 + ((i * 7 + k * 23) % 66)} y={base - b.h + 14 + k * 28} width={7} height={10} fill={lit} />
            ))}
          </g>
        )),
      )}
    </g>
  );
}

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x},200)`}>
      <g className="wheel" stroke="#d9cfc0" fill="none">
        <circle r="38" stroke="#0b0709" strokeWidth="14" />
        <circle r="27" strokeWidth="3" />
        <path d="M-27 0H27M0-27V27M-19-19 19 19M-19 19 19-19" strokeWidth="2" />
      </g>
    </g>
  );
}

/** progress: 0 (just placed) to 1 (delivered). */
export function RiderScene({ progress, moving }: { progress: number; moving: boolean }) {
  return (
    <svg viewBox="0 250 1440 560" width="100%" className={moving ? undefined : 'still'} role="img" aria-label="Delivery rider crossing the city">
      <circle cx="1180" cy="430" r="62" fill="#ff9a3c" />
      <City cls="far" seed={67} min={150} range={180} fill="#1e1433" lit="#8a6a52" base={700} />
      <City cls="mid" seed={53} min={60} range={140} fill="#120b1c" lit="#ffb347" base={712} />
      <rect y="706" width="1440" height="104" fill="#1a1216" />
      <g className="road">{Array.from({ length: 19 }, (_, i) => <rect key={i} x={i * 160} y="772" width="70" height="6" fill="#b9a58c" />)}</g>
      <g className="ride" style={{ transform: `translate(${190 + progress * 760}px, 455px)` }}>
        <g transform="scale(1.2)">
          <path d="M300 150 620 100V240Z" fill="#ffd58a" opacity=".13" />
          <g className="bob">
            <path d="M70 196Q70 150 120 146H170L196 190H262L292 92L310 96L296 196Q290 208 270 208H130Z" fill="#e8741e" />
            <rect x="36" y="56" width="104" height="92" rx="10" fill="#f5e9d3" />
            <rect x="36" y="56" width="104" height="18" rx="8" fill="#ffa62b" />
            <text x="88" y="120" textAnchor="middle" fontFamily="Anton,Impact" fontSize="26" fill="#b4500c">TWIGGY</text>
            <path d="M168 146L196 84Q206 68 224 76L236 90L282 106L278 118L228 108L214 140L252 146L262 190L244 192L232 162L176 164Z" fill="#2e4a7d" />
            <path d="M196 84Q206 68 224 76L236 90L220 132L176 146Z" fill="#f5e9d3" />
            <circle cx="226" cy="52" r="23" fill="#b97a55" />
            <path d="M201 52Q202 22 232 25Q254 30 252 54Z" fill="#ffa62b" />
            <path d="M284 92h26" stroke="#0b0709" strokeWidth="9" />
          </g>
          <Wheel x={96} />
          <Wheel x={286} />
        </g>
      </g>
    </svg>
  );
}
