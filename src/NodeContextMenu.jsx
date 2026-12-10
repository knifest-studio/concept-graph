import { track } from './analytics.mjs';
import React, { cloneElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { contextMenuShortcut } from './node-context-menu.mjs';
import { layerShortcut, matchShortcut, shortcutHint } from './shortcuts.mjs';
import { sectionPalette } from './sections.mjs';
import { plural, t } from './i18n.mjs';
import './node-context-menu.css';

const layers = [['front', 'Bring to front', 'layer.front'], ['forward', 'Bring forward', 'layer.forward'], ['backward', 'Send backward', 'layer.backward'], ['back', 'Send to back', 'layer.back']];
// The menu's groups in order, with a line between groups that have anything in them.
const menuSections = sections => sections.map(items => (items || []).filter(Boolean)).filter(items => items.length)
  .flatMap((items, index) => index ? [<hr key={`line-${index}`} role="separator"/>, ...items] : items);
// Drawn only while a menu is open, so reading the person's current shortcuts here costs closed menus nothing.
const Key = ({ id }) => { const label = shortcutHint(id); return label ? <kbd>{label}</kbd> : null; };
const menuNames = { text: 'Prompt options', image: 'image options', model: '3D model options', video: 'Video options', group: 'group options', section: 'section options', sticky: 'sticky options', shape: 'shape options', stamp: 'stamp options', arrow: 'arrow options', drawing: 'drawing options' };

// A row that opens more options beside the menu: on hover, on click, or with → (← or Escape goes back to the row). The list is
// drawn fixed beside its row, on the left when the window has no room on the right, so the menu itself stays short.
function Submenu({ label, children }) {
  const [open, setOpen] = useState(false), row = useRef(null), list = useRef(null), timer = useRef(null), focusFirst = useRef(false);
  const show = (focus = false) => { clearTimeout(timer.current); focusFirst.current = focus; setOpen(true); };
  // A short delay lets the pointer cross the gap to the list, or cut a corner on the way.
  const hide = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 150); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!open || !list.current) return;
    const box = row.current.getBoundingClientRect(), element = list.current, width = element.offsetWidth, height = element.offsetHeight;
    element.style.left = `${box.right + 2 + width <= window.innerWidth - 8 ? box.right + 2 : Math.max(8, box.left - 2 - width)}px`;
    element.style.top = `${Math.max(8, Math.min(box.top - 6, window.innerHeight - height - 8))}px`;
    if (focusFirst.current) element.querySelector('button')?.focus();
  }, [open]);
  const back = event => { event.preventDefault(); event.stopPropagation(); setOpen(false); row.current.querySelector('button').focus(); };
  return <div ref={row} className="menu-sub" onMouseEnter={() => show()} onMouseLeave={hide}>
    <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open} onClick={() => show(true)} onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); show(true); } }}>
      <span>{label}</span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
    {open && <div ref={list} className="node-context-menu node-context-submenu" role="menu" aria-label={label} onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'Escape') back(event); }}>{children}</div>}
  </div>;
}

export function NodeContextMenu({ children, id, type, actions, slideshow, skeleton, masked, resized, widened }) {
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
    // Up and down move within the list that has focus: the menu, or an open submenu.
    const list = document.activeElement?.closest('[role="menu"]') || menu.current;
    const buttons = [...list.querySelectorAll('button')].filter(button => button.closest('[role="menu"]') === list);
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
      {menuSections([
        [type === 'image' && <button key="copy" type="button" role="menuitem" onClick={() => choose(actions.copyImage)}><span>{t('Copy image')}</span><Key id="edit.copy"/></button>,
          type === 'image' && actions.hasNodeSvg?.(id) && <button key="svg" type="button" role="menuitem" onClick={() => choose(actions.downloadNodeSvg)}>{t('Download SVG')}</button>,
          downloads > 0 && <button key="download" type="button" role="menuitem" data-analytics-name={downloads > 1 ? 'Download images' : 'Download image'} onClick={() => choose(actions.downloadImages)}>{downloads > 1 ? plural(downloads, 'Download {count} image', 'Download {count} images') : t('Download image')}</button>],
        // New nodes made from this one.
        !readOnly && (type === 'image' ? [<button key="describe" type="button" role="menuitem" onClick={() => choose(actions.describeImage)}>{t('Describe image')}</button>,
          actions.upscale && <button key="upscale" type="button" role="menuitem" onClick={() => choose(actions.upscaleImage)}>{t('Upscale image')}</button>,
          actions.model3d && <button key="model3d" type="button" role="menuitem" onClick={() => choose(actions.model3dImage)}>{t('3D model')}</button>,
          actions.video && <button key="video" type="button" role="menuitem" onClick={() => choose(actions.videoImage)}>{t('Make a video')}</button>,
          <button key="split-grid" type="button" role="menuitem" onClick={() => choose(actions.splitGridImage)}>{t('Split grid')}</button>,
          actions.extract && <button key="extract" type="button" role="menuitem" onClick={() => choose(actions.extractImage)}>{t('Extract')}</button>,
          actions.extract && <button key="layers" type="button" role="menuitem" onClick={() => choose(actions.layersImage)}>{t('Layers')}</button>,
          actions.extract && <button key="vectorize" type="button" role="menuitem" onClick={() => choose(actions.vectorizeImage)}>{t('Vectorize image')}</button>,
          actions.extract && <button key="pose" type="button" role="menuitem" onClick={() => choose(actions.poseImage)}>{t('Preprocessor')}</button>,
          actions.extract && <button key="controlnet" type="button" role="menuitem" onClick={() => choose(actions.controlnetImage)}>{t('ControlNet')}</button>]
          : type === 'model' && actions.model3d ? [<button key="retopo" type="button" role="menuitem" onClick={() => choose(actions.retopoModel)}>{t('Retopology')}</button>,
            <button key="meshy-tools" type="button" role="menuitem" onClick={() => choose(actions.meshyToolModel)}>{t('Meshy tools')}</button>]
          : type === 'video' && actions.model3d ? [<button key="mocap" type="button" role="menuitem" onClick={() => choose(actions.mocapVideo)}>{t('Mocap')}</button>] : []),
        // This item itself and where it sits on the board.
        !readOnly && [type === 'image' && <Submenu key="edit" label={t('Edit')}>
            {skeleton && actions.imageEditing && <button type="button" role="menuitem" onClick={() => choose(actions.openSkeleton)}>{t('Edit skeleton')}</button>}
            {actions.imageEditing && !skeleton && <><button type="button" role="menuitem" onClick={() => choose(actions.cropImage)}>{t('Crop')}</button><button type="button" role="menuitem" onClick={() => choose(actions.resizeImage)}>{t('Resize…')}</button>{resized && <button type="button" role="menuitem" onClick={() => choose(actions.restoreImageSize)}>{t('Restore original size')}</button>}<button type="button" role="menuitem" onClick={() => choose(actions.maskImage)}>{masked ? t('Edit mask') : t('Mask')}</button>{masked && <button type="button" role="menuitem" onClick={() => choose(actions.removeMask)}>{t('Remove mask')}</button>}</>}
            {actions.imageEditing && actions.store?.get().canSelectObject && <button type="button" role="menuitem" onClick={() => choose(actions.selectObject)}>{t('Select object')}</button>}
            <button type="button" role="menuitem" onClick={() => choose(actions.splitImage)}>{t('Split into panels…')}</button>
            {widened && <button type="button" role="menuitem" onClick={() => choose(actions.resetImageWidth)}>{t('Default card size')}</button>}
          </Submenu>,
          ['model', 'video', 'text'].includes(type) && <button key="duplicate" type="button" role="menuitem" onClick={() => choose(actions.duplicateNode)}>{t('Duplicate')}</button>,
          type === 'text' && <button key="template" type="button" role="menuitem" onClick={() => choose(actions.saveTemplateFromNode)}>{t('Save as custom node')}</button>,
          ['group', 'section'].includes(type) && <button key="rename" type="button" role="menuitem" onClick={() => choose(type === 'group' ? actions.renameGroup : actions.renameSection)}>{t('Rename')}</button>,
          type === 'group' && slideshow !== undefined && <button key="slideshow" type="button" role="menuitem" onClick={() => choose(actions.toggleSlideshow)}>{slideshow ? t('Show as group') : t('Show as slideshow')}</button>,
          type === 'section' && <div key="colors" className="menu-colors" role="group" aria-label={t('Section color')}>{[undefined, ...sectionPalette].map(color => <button type="button" role="menuitem" key={color || 'default'} className="color-swatch" aria-label={color ? t('Section color {color}', { color }) : t('Default section color')} title={color || t('Default')} style={{ background: color || 'var(--card)' }} onClick={() => choose(sectionId => actions.editSection(sectionId, { color }))}/>)}</div>,
          // Where it sits on the board.
          type !== 'section' && <Submenu key="order" label={t('Order')}>{layers.map(([action, label, key]) => <button type="button" role="menuitem" key={action} onClick={() => choose(nodeId => actions.arrange(action, nodeId))}><span>{t(label)}</span><Key id={key}/></button>)}</Submenu>,
          <button key="wrap" type="button" role="menuitem" onClick={() => choose(actions.wrapInSection)}><span>{t('Wrap in section')}</span><Key id="section.wrap"/></button>,
          type === 'section' && <button key="unwrap" type="button" role="menuitem" onClick={() => choose(actions.unwrapSection)}>{t('Remove section; keep contents')}</button>],
        [actions.nodeLinks && !['group', 'section'].includes(type) && <button key="link" type="button" role="menuitem" onClick={() => choose(actions.copyNodeLink)}>{t('Copy link to node')}</button>,
          <button key="id" type="button" role="menuitem" onClick={() => choose(actions.copyNodeId)}><span>{type === 'group' ? t('Copy group ID') : type === 'section' ? t('Copy section ID') : t('Copy node ID')}</span><Key id="copy.ids"/></button>],
        !readOnly && [<button key="delete" type="button" role="menuitem" onClick={() => choose(actions.removeNode)}><span>{type === 'group' ? t('Delete group; keep nodes') : type === 'section' ? t('Delete section and contents') : t('Delete node')}</span><Key id={type === 'group' ? 'group.remove' : 'edit.delete'}/></button>]
      ])}
    </div>, document.body)}
  </>;
}
