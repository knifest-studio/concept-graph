import React, { useEffect, useRef, useState } from 'react';
import { keepDialogFocus } from './dialog-focus.mjs';
import { language, plural, t } from './i18n.mjs';
import { SpendingChart } from './SpendingChart.jsx';
import { activeDayStats, dayPeople, spendingDays, spendingGroups, spendingSeries } from './spending-stats.mjs';

// Cents always show, so small amounts such as $0.04 do not read as nothing.
const money = value => `$${(Math.round(value * 100) / 100).toFixed(2)}`;
const locale = () => language() === 'uk' ? 'uk-UA' : 'en-US';
const monthName = month => new Date(`${month}-01T12:00:00Z`).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayName = day => new Date(`${day}T12:00:00Z`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' });
// What a person's calls of one kind made this month (cloud/directory.mjs spendKinds), counted in what came out: images,
// videos, models. Descriptions make no image, so they count calls, as does `earlier`: calls from before the site
// recorded what each one was, which mix every kind.
const kindLabel = (item, splitSince) => {
  const count = item.outputs;
  if (item.kind === 'nano') return plural(count, 'Nano Banana: {count} image', 'Nano Banana: {count} images');
  if (item.kind === 'gpt') return plural(count, 'GPT Image: {count} image', 'GPT Image: {count} images');
  if (item.kind === 'describe') return plural(item.made, '{count} description', '{count} descriptions');
  if (item.kind === 'upscale') return plural(count, '{count} upscale', '{count} upscales');
  if (item.kind === 'model3d') return plural(count, '{count} 3D model', '{count} 3D models');
  if (item.kind === 'video') return plural(count, '{count} video', '{count} videos');
  if (item.kind === 'select') return t('Object selection');
  if (item.kind === 'vectorize') return plural(count, 'Vectorize: {count} image', 'Vectorize: {count} images');
  if (item.kind === 'extract') return plural(item.made, '{count} image cut up', '{count} images cut up');
  if (item.kind === 'pose') return plural(count, 'Pose: {count} image', 'Pose: {count} images');
  if (item.kind === 'controlnet') return plural(count, 'ControlNet: {count} image', 'ControlNet: {count} images');
  if (item.kind === 'mocap') return plural(count, 'Mocap: {count} clip', 'Mocap: {count} clips');
  if (item.kind === 'edit3d') return plural(count, '{count} 3D edit', '{count} 3D edits');
  if (item.kind === 'retexture') return plural(count, '{count} retexture', '{count} retextures');
  if (item.kind === 'rig') return plural(item.made, '{count} rig', '{count} rigs');
  if (item.kind === 'animate') return plural(count, '{count} animation', '{count} animations');
  if (item.kind === 'uvunwrap') return plural(count, '{count} UV unwrap', '{count} UV unwraps');
  if (item.kind === 'print3d') return plural(item.made, '{count} print preparation', '{count} print preparations');
  if (item.kind === 'relief') return plural(count, '{count} relief', '{count} reliefs');
  if (item.kind === 'convert3d') return plural(item.made, '{count} 3D conversion', '{count} 3D conversions');
  if (item.kind === 'earlier') return splitSince ? plural(item.made, '{count} generation before {date}', '{count} generations before {date}', { date: dayName(splitSince) })
    : plural(item.made, '{count} generation, not split by type', '{count} generations, not split by type');
  return item.kind;
};
const percent = share => `${share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%`;
// The chart's series names: what was made, or whose key paid for it (its bill is at that provider).
const seriesLabels = {
  nano: 'Nano Banana', gpt: 'GPT Image', describe: 'Descriptions', upscale: 'Upscales', model3d: '3D models', video: 'Videos', extract: 'Extract', vectorize: 'Vectorize', select: 'Object selection', layers: 'Layers', pose: 'Pose', controlnet: 'ControlNet', mocap: 'Mocap', edit3d: '3D edits', retexture: 'Retextures', rig: 'Rigs', animate: 'Animations', uvunwrap: 'UV unwraps', print3d: '3D print prep', relief: 'Reliefs', convert3d: '3D conversions', earlier: 'Not split by type',
  google: 'Google (Gemini)', openai: 'OpenAI', fal: 'fal.ai', tripo: 'Tripo', meshy: 'Meshy', aimocap: 'AIMoCap', unknown: 'Provider not recorded',
};
const seriesNotes = {
  earlier: 'Made before the site recorded what each generation was.',
  unknown: 'Older upscales and descriptions, which could run on either key, and generations from before the site recorded what each one was.',
};
const weekdayName = day => new Date(`${day}T12:00:00Z`).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
// The viewer's own choice of split and active-day threshold, remembered in this browser only.
const remembered = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const remember = (key, value) => { try { localStorage.setItem(key, String(value)); } catch {} };
const groupKey = 'concept-graph-spending-group', thresholdKey = 'concept-graph-spending-threshold';

// Only the site owner sees this: each person's share of the team's spending on the shared API keys, month by month (UTC).
export function SpendingDialog({ services, onClose }) {
  const [month, setMonth] = useState(''), [data, setData] = useState(null), [error, setError] = useState('');
  const [group, setGroup] = useState(() => remembered(groupKey, 'kind') === 'provider' ? 'provider' : 'kind'), [person, setPerson] = useState('');
  const [threshold, setThreshold] = useState(() => remembered(thresholdKey, '5')), [day, setDay] = useState('');
  const done = useRef(null);
  useEffect(() => { done.current?.focus(); }, []);
  useEffect(() => {
    let active = true;
    setError('');
    services.api(`/api/cloud/spending${month ? `?month=${encodeURIComponent(month)}` : ''}`).then(result => { if (active) setData(result.spending); }).catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [month]);
  const current = data && data.month === data.today.slice(0, 7);
  const chosen = data?.people.some(entry => entry.email === person) ? person : '', minimum = Math.max(0, Number(threshold) || 0);
  const days = data ? spendingDays(data.daily, { month: data.month, group, email: chosen }) : [], stats = activeDayStats(days, minimum, data?.today);
  const totals = Object.fromEntries(spendingGroups[group].map(key => [key, days.reduce((sum, day) => sum + (day.parts[key] || 0), 0)]));
  const series = spendingSeries(group, totals);
  // The People list is the month's, or one day's when a day is chosen (its bar on the chart, or the list's own picker).
  const spentDays = data ? spendingDays(data.daily, { month: data.month }).filter(entry => entry.usd > 0).reverse() : [];
  const picked = spentDays.find(entry => entry.day === day) || null, names = new Map((data?.people || []).map(entry => [entry.email, entry.name]));
  const listed = picked ? dayPeople(data.daily, picked.day).map(entry => ({ ...entry, name: names.get(entry.email) || null })) : data?.people || [], whole = picked ? picked.usd : data?.team.usd || 0;
  return <div className="board-modal" data-analytics-area="dialog:Spending" role="dialog" aria-modal="true" aria-labelledby="spending-title" onKeyDown={event => { keepDialogFocus(event); event.stopPropagation(); if (event.key === 'Escape') onClose(); }}>
    <div className="share-card team-card spending-card">
      <div className="spending-head">
        <h2 id="spending-title">{t('Spending')}</h2>
        {data && <select aria-label={t('Month')} value={data.month} onChange={event => { setMonth(event.target.value); setDay(''); }}>{data.months.map(item => <option key={item} value={item}>{monthName(item)}</option>)}</select>}
      </div>
      <p className="share-note">{t('Who spent what on the team’s API keys. Amounts are estimates from the providers’ prices; the actual bill is in Google, OpenAI and fal.ai.')}</p>
      {error && <p className="cloud-error share-error" role="alert">{error}</p>}
      {!data && !error && <p className="share-note" role="status">{t('Loading…')}</p>}
      {data && <>
        <div className="spending-team">
          {/* Spent, not left: the amount left gets its own figure, so neither reads as the other. */}
          <span><b>{money(data.team.usd)}</b><small>{current ? t('spent of {limit} this month', { limit: money(data.monthlyUsd) }) : t('spent of {limit} a month', { limit: money(data.monthlyUsd) })}</small></span>
          {current && <span><b>{money(Math.max(0, data.monthlyUsd - data.team.usd))}</b><small>{t('left')}</small></span>}
          {current && <span><b>{money(data.team.todayUsd)}</b><small>{t('spent today')}</small></span>}
          <div className="spending-meter" role="meter" aria-label={t('Team budget used')} aria-valuemin={0} aria-valuemax={data.monthlyUsd} aria-valuenow={Math.round(data.team.usd * 100) / 100}><i style={{ width: `${Math.min(100, data.monthlyUsd ? data.team.usd / data.monthlyUsd * 100 : 0)}%` }}/></div>
        </div>
        <h3>{t('By day')}</h3>
        <div className="spending-daily">
          <div className="spending-controls">
            <div className="spending-switch" role="group" aria-label={t('Split by')}>
              {['kind', 'provider'].map(value => <button key={value} type="button" aria-pressed={group === value} onClick={() => { setGroup(value); remember(groupKey, value); }}>{value === 'kind' ? t('By type') : t('By provider')}</button>)}
            </div>
            <select aria-label={t('Whose spending')} value={chosen} onChange={event => setPerson(event.target.value)}>
              <option value="">{t('Everyone')}</option>
              {data.people.map(entry => <option key={entry.email} value={entry.email}>{entry.name || entry.email}</option>)}
            </select>
            <label className="spending-threshold" title={t('Days that spent less are left out of the average, so weekends and quiet days do not pull it down.')}>{t('Active day from')}<span>$<input type="number" min="0" step="0.5" inputMode="decimal" aria-label={t('Active day from')} value={threshold} onChange={event => { setThreshold(event.target.value); remember(thresholdKey, event.target.value); }}/></span></label>
          </div>
          <div className="spending-stats">
            <span><small>{t('Average per active day')}</small><b>{stats.activeDays ? money(stats.average) : '—'}</b></span>
            <span><small>{t('Active days')}</small><b>{plural(stats.elapsedDays, '{active} of {count} day', '{active} of {count} days', { active: stats.activeDays })}</b></span>
            <span><small>{t('Busiest day')}</small><b>{stats.busiest ? money(stats.busiest.usd) : '—'}</b>{stats.busiest && <em>{dayName(stats.busiest.day)}</em>}</span>
            {chosen && <span><small>{t('Their month')}</small><b>{money(stats.total)}</b></span>}
          </div>
          {stats.total > 0 ? <>
            <SpendingChart days={days} series={series} label={key => t(seriesLabels[key])} money={money} dayName={weekdayName} threshold={minimum} average={stats.average} today={current ? data.today : null} selected={picked?.day || ''} onSelect={setDay}/>
            <ul className="spending-legend">
              {series.map(key => <li key={key} title={seriesNotes[key] ? t(seriesNotes[key]) : undefined}><i style={{ background: `var(--series-${key})` }}/>{t(seriesLabels[key])}<em>{money(totals[key])}</em></li>)}
            </ul>
          </> : <p className="share-muted spending-empty">{t('No spending in this month.')}</p>}
        </div>
        <div className="spending-people-head">
          <h3>{t('People')}</h3>
          <select aria-label={t('Which day')} value={picked?.day || ''} onChange={event => setDay(event.target.value)}>
            <option value="">{t('Whole month')}</option>
            {spentDays.map(entry => <option key={entry.day} value={entry.day}>{t('{day}: {amount}', { day: weekdayName(entry.day), amount: money(entry.usd) })}</option>)}
          </select>
        </div>
        <ul className="share-people spending-people">
          {listed.map(person => {
            const share = whole ? person.usd / whole : 0;
            return <li key={person.email}>
              <div className="spending-person">
                <span><b>{person.name || person.email}</b>{person.name && <small>{person.email}</small>}</span>
                <span className="spending-amount"><b>{money(person.usd)}</b><small>{picked ? t('{percent} of the day', { percent: percent(share) }) : t('{percent} of the team', { percent: percent(share) })}</small></span>
              </div>
              <div className="spending-share" aria-hidden="true"><i style={{ width: `${share * 100}%` }}/></div>
              <div className="spending-kinds">{person.kinds.map(item => <span key={item.kind} title={item.kind === 'earlier' ? t('Made before the site recorded what each generation was.') : undefined}>{kindLabel(item, data.splitSince)}<em>{money(item.usd)}</em></span>)}</div>
              {!picked && current && (person.todayImages > 0 || person.todayUsd > 0) && <small className="spending-today">{t('Today: {spent} of {limit}, images: {images}', { images: person.todayImages, limit: money(data.dailyUsd), spent: money(person.todayUsd) })}</small>}
            </li>;
          })}
          {!listed.length && <li className="share-muted">{t('No spending in this month.')}</li>}
        </ul>
      </>}
      <div className="share-actions"><span/><button ref={done} className="primary-button" type="button" aria-label={t('Done')} onClick={onClose}>{t('Done')}</button></div>
    </div>
  </div>;
}
