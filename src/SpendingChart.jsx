import React, { useEffect, useRef, useState } from 'react';
import { t } from './i18n.mjs';
import { axisTicks } from './spending-stats.mjs';

const height = 190, left = 44, right = 8, top = 16, bottom = 22;
const axisMoney = value => `$${Number(value.toFixed(2))}`;
const weekend = day => [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
// A bar standing on the baseline with only its top corners rounded.
const roundedTop = (x, y, width, size, radius) => {
  const r = Math.min(radius, width / 2, size);
  return `M${x},${y + size}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + size}Z`;
};

// The month's spending as one stacked bar a day. Faded bars spent less than the active-day threshold and are left out of
// the average, drawn as the dashed line; weekends sit on a tinted band. Hovering a day shows what it was made of.
export function SpendingChart({ days, series, label, money, dayName, threshold, average, today, selected = '', onSelect }) {
  const box = useRef(null), [width, setWidth] = useState(640), [hover, setHover] = useState(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const measure = () => setWidth(Math.max(260, Math.round(element.clientWidth)));
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => observer?.disconnect();
  }, []);
  const plot = width - left - right, band = plot / Math.max(1, days.length), bar = Math.max(3, Math.min(18, band * .62));
  const ticks = axisTicks(Math.max(average, ...days.map(day => day.usd))), scale = (height - top - bottom) / ticks.at(-1), base = height - bottom;
  const labelEvery = band >= 17 ? 1 : band >= 9 ? 2 : 5;
  const shown = hover === null ? null : days[hover];
  return <div className="spending-chart" ref={box} onMouseLeave={() => setHover(null)}>
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('Spending by day')}>
      {days.map((day, index) => weekend(day.day) && <rect key={`w${day.day}`} className="spending-weekend" x={left + band * index} y={top - 6} width={band} height={base - top + 6}/>)}
      {days.map((day, index) => day.day === selected && <rect key={`s${day.day}`} className="spending-selected" x={left + band * index} y={top - 6} width={band} height={base - top + 6}/>)}
      {hover !== null && <rect className="spending-hover" x={left + band * hover} y={top - 6} width={band} height={base - top + 6}/>}
      {ticks.map(tick => <g key={tick}>
        <line className={tick ? 'spending-grid' : 'spending-baseline'} x1={left} x2={width - right} y1={base - tick * scale} y2={base - tick * scale}/>
        <text className="spending-axis" x={left - 6} y={base - tick * scale} dy="0.32em" textAnchor="end">{axisMoney(tick)}</text>
      </g>)}
      {days.map((day, index) => {
        const keys = series.filter(key => day.parts[key] > 0), x = left + band * index + (band - bar) / 2;
        let cursor = base;
        return <g key={day.day} className={day.usd > 0 && day.usd < threshold ? 'spending-day quiet' : 'spending-day'}>
          {keys.map((key, position) => {
            const size = day.parts[key] * scale, gap = position ? Math.min(2, size / 2) : 0, y = cursor - size;
            cursor = y;
            const style = { fill: `var(--series-${key})` };
            return position === keys.length - 1 ? <path key={key} d={roundedTop(x, y, bar, size - gap, 4)} style={style}/>
              : <rect key={key} x={x} y={y} width={bar} height={Math.max(0, size - gap)} style={style}/>;
          })}
        </g>;
      })}
      {average > 0 && <g className="spending-average">
        <line x1={left} x2={width - right} y1={base - average * scale} y2={base - average * scale}/>
        <text x={width - right} y={base - average * scale - 5} textAnchor="end">{t('average {amount}', { amount: money(average) })}</text>
      </g>}
      {days.map((day, index) => (index % labelEvery === 0 || day.day === today) && <text key={`l${day.day}`} className={day.day === today ? 'spending-axis today' : 'spending-axis'} x={left + band * (index + .5)} y={height - 6} textAnchor="middle">{Number(day.day.slice(8))}</text>)}
      {days.map((day, index) => <rect key={`h${day.day}`} className="spending-hit" x={left + band * index} y={0} width={band} height={height} onMouseEnter={() => setHover(index)} onClick={() => onSelect?.(day.day === selected ? '' : day.day)}/>)}
    </svg>
    {shown && <div className={hover < days.length / 2 ? 'spending-tip right' : 'spending-tip left'} style={{ left: left + band * (hover + (hover < days.length / 2 ? 1 : 0)) }} role="status">
      <b>{dayName(shown.day)}</b>
      <strong>{money(shown.usd)}</strong>
      {series.filter(key => shown.parts[key] > 0).reverse().map(key => <span key={key}><i style={{ background: `var(--series-${key})` }}/>{label(key)}<em>{money(shown.parts[key])}</em></span>)}
      {shown.usd > 0 && shown.usd < threshold && <small>{t('Below {amount}: not counted in the average', { amount: money(threshold) })}</small>}
      {onSelect && shown.usd > 0 && <small>{shown.day === selected ? t('Click again for the whole month') : t('Click to see who spent it')}</small>}
    </div>}
    <div className="sr-only"><table>
      <caption>{t('Spending by day')}</caption>
      <thead><tr><th scope="col">{t('Day')}</th><th scope="col">{t('Total')}</th>{series.map(key => <th key={key} scope="col">{label(key)}</th>)}</tr></thead>
      <tbody>{days.filter(day => day.usd > 0).map(day => <tr key={day.day}><th scope="row">{dayName(day.day)}</th><td>{money(day.usd)}</td>{series.map(key => <td key={key}>{money(day.parts[key] || 0)}</td>)}</tr>)}</tbody>
    </table></div>
  </div>;
}
