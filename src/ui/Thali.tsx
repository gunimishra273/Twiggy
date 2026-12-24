/* eslint-disable @next/next/no-img-element */
const BOWLS = [[50, 16.6], [73.1, 26.1], [82.8, 49.8], [73.2, 73.1], [50, 82.9], [26.9, 73.1], [17.2, 49.8], [26.7, 26.1]];

/** Put a photo at public/dishes/<slug>.webp and it replaces the plain fill, e.g. kadai-paneer.webp. */
const slug = (name: string) => name.split(' (')[0].toLowerCase().replace(/\s+/g, '-');

export function Thali({ names }: { names: string[] }) {
  return (
    <div className="thali">
      <img src="/thali.webp" alt={names.length ? `Thali with ${names.join(', ')}` : 'Empty steel thali'} />
      {names.slice(0, 8).map((name, i) => {
        const hue = [...name].reduce((h, c) => h + c.charCodeAt(0), 0) % 50;
        return (
          <div key={name + i} className="bowl" title={name}
            style={{ left: `${BOWLS[i][0]}%`, top: `${BOWLS[i][1]}%`, background: `radial-gradient(circle at 40% 35%,hsl(${hue} 85% 58%),hsl(${hue} 80% 24%))` }}>
            <img src={`/dishes/${slug(name)}.webp`} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} />
          </div>
        );
      })}
    </div>
  );
}
