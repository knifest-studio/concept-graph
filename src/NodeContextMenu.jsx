import { track } from './analytics.mjs';
import React, { cloneElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { contextMenuShortcut } from './node-context-menu.mjs';
import { layerShortcut, matchShortcut, shortcutHint } from './shortcuts.mjs';
import { sectionPalette } from './sections.mjs';
import { plural, t } from './i18n.mjs';
import './node-context-menu.css';

const layers = [['front', 'Bring to front', 'layer.front'], ['forward', 'Bring forward', 'layer.forward'], ['backward', 'Send backward', 'layer.backward'], ['back', 'Send to back', 'layer.back']];
// Drawn only while a menu is open, so reading the person's current shortcuts here costs closed menus nothing.
const Key = ({ id }) => { const label = shortcutHint(id); return label ? <kbd>{label}</kbd> : null; };
const menuNames = { text: 'Prompt options', image: 'image options', model: '3D model options', video: 'Video options', group: 'group options', section: 'section options', sticky: 'sticky options', shape: 'shape options', stamp: 'stamp options', arrow: 'arrow options', drawing: 'drawing options' };

export function NodeContextMenu({ children, id, type, actions, slideshow, masked, resized, widened }) {
  const [position, setPosition] = useState(null);
  const menu = useRef(null);

  useLayoutEffect(() => {
    if (!position || !menu.current) return;
    const element = menu.current;
    element.style.left = `${Math.max(8, Math.min(position.x, window.innerWidth - element.offsetWidth - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(position.y, window.innerHeight - element.offsetHeight - 8))}px`;
    element.querySelector('button')?.focus();
  }, [position]);

  useEffect(() => {
    if (!position) return;
    const closeOutside = event => { if (!menu.current?.contains(event.target)) setPosition(null); };
    const close = () => setPosition(null);
    document.addEventListener('pointerdown', closeOutside, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [position]);

  // A viewer's menu only copies. Read when the menu is open, so closed menus on every card cost nothing.
  const readOnly = !!position && !!actions.store?.get().readOnly;
  // How many images Download takes from here: this item's, or the selection's when it is part of it. Viewers may download.
  const downloads = position && ['image', 'group', 'section'].includes(type) ? actions.downloadCount?.(id) || 0 : 0;
  const open = event => {
    if (event.target.closest('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
    track('context_menu_opened', { nodeType: type, target: type }, 'context', 'context-menu');
    setPosition({ x: event.clientX, y: event.clientY });
  };
  const onKeyDown = event => {
    const shortcutAction = contextMenuShortcut(event, type);
    if (shortcutAction && (shortcutAction !== 'ungroup' || !readOnly)) {
      event.preventDefault(); event.stopPropagation();
      choose(shortcutAction === 'image' ? actions.copyImage : shortcutAction === 'ungroup' ? actions.removeNode : actions.copyNodeId);
      return;
    }
    const layer = !readOnly && !['group', 'section'].includes(type) && layerShortcut(event);
    if (layer) { event.preventDefault(); event.stopPropagation(); choose(nodeId => actions.arrange(layer, nodeId)); return; }
    if (!readOnly && matchShortcut(event, { editing: false, scopes: ['canvas'], ids: ['edit.delete'] })) { event.preventDefault(); event.stopPropagation(); choose(actions.removeNode); return; }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setPosition(null); return; }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const buttons = [...menu.current.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  };
  const choose = action => {
    action(id);
    setPosition(null);
  };
  return <>
    {typeof children === 'function' ? children(open) : cloneElement(children, { onContextMenu: open })}
    {position && createPortal(<div ref={menu} className="node-context-menu" data-analytics-area="context-menu" role="menu" aria-label={Object.hasOwn(menuNames, type) ? t(menuNames[type]) : t('{name} options', { name: type })} onContextMenu={event => event.preventDefault()} onKeyDown={onKeyDown}>
      {type === 'image' && <button type="button" role="menuitem" onClick={() => choose(actions.copyImage)}><span>{t('Copy image')}</span><Key id="edit.copy"/></button>}
      {downloads > 0 && <button type="button" role="menuitem" data-analytics-name={downloads > 1 ? 'Download images' : 'Download image'} onClick={() => choose(actions.downloadImages)}>{downloads > 1 ? plural(downloads, 'Download {count} image', 'Download {count} images') : t('Download image')}</button>}
      {!readOnly && <>{type === 'image' && <button type="button" role="menuitem" onClick={() => choose(actions.describeImage)}>{t('Describe image')}</button>}
      {type === 'image' && actions.video && <button type="button" role="menuitem" onClick={() => choose(actions.videoImage)}>{t('Make a video')}</button>}
      {type === 'image' && actions.model3d && <button type="button" role="menuitem" onClick={() => choose(actions.model3dImage)}>{t('3D model')}</button>}
      {type === 'image' && actions.upscale && <button type="button" role="menuitem" onClick={() => choose(actions.upscaleImage)}>{t('Upscale image')}</button>}
      {type === 'image' && actions.imageEditing && <><button type="button" role="menuitem" onClick={() => choose(actions.cropImage)}>{t('Crop')}</button><button type="button" role="menuitem" onClick={() => choose(actions.resizeImage)}>{t('Resize…')}</button>{resized && <button type="button" role="menuitem" onClick={() => choose(actions.restoreImageSize)}>{t('Restore original size')}</button>}<button type="button" role="menuitem" onClick={() => choose(actions.maskImage)}>{masked ? t('Edit mask') : t('Mask')}</button>{masked && <button type="button" role="menuitem" onClick={() => choose(actions.removeMask)}>{t('Remove mask')}</button>}</>}
      {type === 'image' && <button type="button" role="menuitem" onClick={() => choose(actions.splitImage)}>{t('Split into panels…')}</button>}
      {type === 'model' && actions.model3d && <button type="button" role="menuitem" onClick={() => choose(actions.retopoModel)}>{t('Retopology')}</button>}
      {type === 'image' && <button type="button" role="menuitem" onClick={() => choose(actions.splitGridImage)}>{t('Split grid')}</button>}
      {type === 'image' && actions.extract && <button type="button" role="menuitem" onClick={() => choose(actions.extractImage)}>{t('Extract')}</button>}
      {type === 'image' && widened && <button type="button" role="menuitem" onClick={() => choose(actions.resetImageWidth)}>{t('Default card size')}</button>}
      {['model', 'video'].includes(type) && <button type="button" role="menuitem" onClick={() => choose(actions.duplicateNode)}>{t('Duplicate')}</button>}
      {type === 'text' && <><button type="button" role="menuitem" onClick={() => choose(actions.duplicateNode)}>{t('Duplicate')}</button><button type="button" role="menuitem" onClick={() => choose(actions.saveTemplateFromNode)}>{t('Save as custom node')}</button></>}
      {type === 'group' && <button type="button" role="menuitem" onClick={() => choose(actions.renameGroup)}>{t('Rename')}</button>}
      {type === 'group' && slideshow !== undefined && <button type="button" role="menuitem" onClick={() => choose(actions.toggleSlideshow)}>{slideshow ? t('Show as group') : t('Show as slideshow')}</button>}
      {type === 'section' && <><button type="button" role="menuitem" onClick={() => choose(actions.renameSection)}>{t('Rename')}</button>
        <div className="menu-colors" role="group" aria-label={t('Section color')}>{[undefined, ...sectionPalette].map(color => <button type="button" role="menuitem" key={color || 'default'} className="color-swatch" aria-label={color ? t('Section color {color}', { color }) : t('Default section color')} title={color || t('Default')} style={{ background: color || 'var(--card)' }} onClick={() => choose(sectionId => actions.editSection(sectionId, { color }))}/>)}</div><hr role="separator"/></>}
      {type !== 'section' && <>{layers.map(([action, label, key]) => <button type="button" role="menuitem" key={action} onClick={() => choose(nodeId => actions.arrange(action, nodeId))}><span>{t(label)}</span><Key id={key}/></button>)}<hr role="separator"/></>}
      <button type="button" role="menuitem" onClick={() => choose(actions.wrapInSection)}><span>{t('Wrap in section')}</span><Key id="section.wrap"/></button>
      {type === 'section' && <button type="button" role="menuitem" onClick={() => choose(actions.unwrapSection)}>{t('Remove section; keep contents')}</button>}
      <button type="button" role="menuitem" onClick={() => choose(actions.removeNode)}><span>{type === 'group' ? t('Delete group; keep nodes') : type === 'section' ? t('Delete section and contents') : t('Delete node')}</span><Key id={type === 'group' ? 'group.remove' : 'edit.delete'}/></button></>}
      <button type="button" role="menuitem" onClick={() => choose(actions.copyNodeId)}><span>{type === 'group' ? t('Copy group ID') : type === 'section' ? t('Copy section ID') : t('Copy node ID')}</span><Key id="copy.ids"/></button>
      {actions.nodeLinks && !['group', 'section'].includes(type) && <button type="button" role="menuitem" onClick={() => choose(actions.copyNodeLink)}>{t('Copy link to node')}</button>}
    </div>, document.body)}
  </>;
}
