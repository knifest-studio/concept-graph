import React, { useLayoutEffect, useRef, useState } from 'react';
import { imageName } from '../graph.mjs';
import { canvasThumbnailCache, thumbnailWidths } from './canvas-thumbnails.mjs';
import { t } from './i18n.mjs';
import './compare-images.css';

function SidePicker({ label, images, selected, choose, assetUrl }) {
  return <div className="compare-picker" role="group" aria-label={label}>
    <strong>{label}</strong>
    <div className="compare-options">{images.map((image, index) => {
      const name = imageName(image), src = assetUrl(image.data.asset);
      const thumb = canvasThumbnailCache.shown(src, thumbnailWidths.small);
      return <button key={image.id} type="button" aria-pressed={selected.id === image.id} title={name} data-analytics-private onClick={() => choose(image)}>
        <img src={thumb?.src || src} alt="" loading="lazy" referrerPolicy="no-referrer"/>
        <span>{index + 1} · {name}</span>
      </button>;
    })}</div>
  </div>;
}

function Photo({ image, src, side, onLoad }) {
  const [failed, setFailed] = useState(false), name = imageName(image);
  return <div className={'compare-photo ' + side} data-analytics-private>
    {failed ? <span>{t('Could not load {name}', { name })}</span> :
      <img src={src} alt={name} draggable={false} referrerPolicy="no-referrer" onError={() => setFailed(true)} onLoad={onLoad}/>}
  </div>;
}

export function CompareImages({ images, assetUrl, onClose, Icon }) {
  const dialog = useRef(null), slider = useRef(null), backdropPress = useRef(false);
  const [pair, setPair] = useState(() => [images[0].id, images[1].id]);
  const [percent, setPercent] = useState(50), [natural, setNatural] = useState(null);
  const left = images.find(image => image.id === pair[0]) || images.find(image => image.id !== pair[1]);
  const right = images.find(image => image.id === pair[1] && image !== left) || images.find(image => image !== left);
  const { asset, pixels, aspect } = left.data;
  const storedRatio = pixels?.height ? pixels.width / pixels.height : 1 / (aspect || 1);
  const ratio = natural?.asset === asset ? natural.ratio : storedRatio;

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    slider.current.focus();
    return () => element.close();
  }, []);

  return <dialog ref={dialog} className="compare-dialog" aria-label={t('Compare images')}
    onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => event.stopPropagation()}
    onPointerDown={event => { backdropPress.current = event.target === dialog.current; }}
    onClick={event => { if (backdropPress.current && event.target === dialog.current) onClose(); }}>
    <header className="compare-header">
      <h2><Icon name="compare" size={20}/>{t('Compare images')}</h2>
      <button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><Icon name="close"/></button>
    </header>
    {images.length > 2 && <div className="compare-pickers">
      <SidePicker label={t('Left side')} images={images} selected={left} assetUrl={assetUrl}
        choose={image => setPair([image.id, image.id === right.id ? left.id : right.id])}/>
      <SidePicker label={t('Right side')} images={images} selected={right} assetUrl={assetUrl}
        choose={image => setPair([image.id === left.id ? right.id : left.id, image.id])}/>
    </div>}
    <div className="compare-viewport">
      <div className="compare-frame" style={{ '--compare-ratio': ratio, '--split': percent + '%' }}>
        <Photo key={'left-' + asset} image={left} side="left" src={assetUrl(asset)}
          onLoad={({ currentTarget: img }) => setNatural({ asset, ratio: img.naturalWidth / img.naturalHeight })}/>
        <Photo key={'right-' + right.data.asset} image={right} side="right" src={assetUrl(right.data.asset)}/>
        <div className="compare-line" aria-hidden="true"/>
        <div className="compare-handle" aria-hidden="true"><svg width="20" height="14" viewBox="0 0 20 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 3-4 4 4 4m8-8 4 4-4 4"/></svg></div>
        <input ref={slider} type="range" min="0" max="100" step="1" value={percent}
          aria-label={t('Comparison divider')} aria-valuetext={percent + '%'} onChange={event => setPercent(event.target.valueAsNumber)}/>
      </div>
    </div>
  </dialog>;
}
