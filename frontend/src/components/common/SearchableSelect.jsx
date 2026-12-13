import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';

function extractText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement(node)) return extractText(node.props?.children);
  return '';
}

function parseChildrenToOptions(children, groupLabel = null, acc = []) {
  React.Children.forEach(children, (child) => {
    if (!child || !React.isValidElement(child)) return;

    if (child.type === React.Fragment) {
      parseChildrenToOptions(child.props?.children, groupLabel, acc);
      return;
    }

    if (child.type === 'optgroup') {
      parseChildrenToOptions(child.props?.children, child.props?.label || null, acc);
      return;
    }

    if (child.type === 'option') {
      const label = extractText(child.props?.children).replace(/\s+/g, ' ').trim();
      const rawVal = child.props?.value !== undefined ? child.props.value : label;
      acc.push({
        value: String(rawVal ?? ''),
        label: label || String(rawVal ?? ''),
        disabled: Boolean(child.props?.disabled),
        group: groupLabel,
      });
    }
  });
  return acc;
}

/**
 * Drop-in pengganti <select> dengan pencarian langsung + scroll.
 * Mendukung children <option>/<optgroup> standar maupun prop `options`, serta
 * mengirim event { target: { value, name, id } } identik dengan <select>.
 */
export default function SearchableSelect({
  id,
  name,
  value,
  defaultValue,
  onChange,
  disabled = false,
  required = false,
  className = '',
  style,
  placeholder = 'Pilih...',
  searchPlaceholder = 'Cari...',
  options: optionsProp,
  children,
  'aria-label': ariaLabel,
  title,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIdx, setActiveIdx] = useState(-1);
  const [menuPos, setMenuPos] = useState(null);
  const [internalVal, setInternalVal] = useState(
    defaultValue !== undefined ? String(defaultValue ?? '') : ''
  );

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  const isControlled = value !== undefined;
  const currentValue = isControlled ? String(value ?? '') : internalVal;

  const allOptions = useMemo(() => {
    if (Array.isArray(optionsProp)) {
      return optionsProp.map((o) => ({
        value: String(o.value ?? ''),
        label: String(o.label ?? o.value ?? ''),
        disabled: Boolean(o.disabled),
        group: o.group || null,
      }));
    }
    return parseChildrenToOptions(children);
  }, [optionsProp, children]);

  const selectedOption = useMemo(() => {
    return allOptions.find((opt) => String(opt.value) === String(currentValue ?? '')) || null;
  }, [allOptions, currentValue]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allOptions;
    const tokens = q.split(/\s+/).filter(Boolean);
    return allOptions.filter((opt) => {
      const hay = `${opt.label} ${opt.value} ${opt.group || ''}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [allOptions, search]);

  const isChip = /\bchip-select\b/.test(className || '');

  const computeMenuPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const minMenuWidth = isChip ? 190 : 220;
    const menuWidth = Math.min(Math.max(rect.width, minMenuWidth), window.innerWidth - 16);
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUpward = spaceBelow < 230 && spaceAbove > spaceBelow;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    const maxListHeight = Math.max(120, Math.min(220, (openUpward ? spaceAbove : spaceBelow) - 56));

    return {
      left,
      width: menuWidth,
      top: openUpward ? undefined : rect.bottom + 4,
      bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined,
      maxListHeight,
    };
  }, [isChip]);

  const openDropdown = useCallback(
    (initialSearch = '') => {
      if (disabled) return;
      const pos = computeMenuPosition();
      setMenuPos(pos);
      setSearch(initialSearch);
      const selIdx = allOptions.findIndex(
        (o) => String(o.value) === String(currentValue ?? '') && !o.disabled
      );
      setActiveIdx(selIdx >= 0 ? selIdx : 0);
      setOpen(true);
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    },
    [disabled, computeMenuPosition, allOptions, currentValue]
  );

  const closeDropdown = useCallback((returnFocus = false) => {
    setOpen(false);
    setSearch('');
    setActiveIdx(-1);
    if (returnFocus) {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const handleSelectOption = useCallback(
    (opt) => {
      if (!opt || opt.disabled) return;
      if (!isControlled) {
        setInternalVal(opt.value);
      }
      if (onChange) {
        onChange({
          target: { value: opt.value, name: name || '', id: id || '' },
          currentTarget: { value: opt.value, name: name || '', id: id || '' },
        });
      }
      closeDropdown(true);
    },
    [isControlled, onChange, name, id, closeDropdown]
  );

  useEffect(() => {
    if (!open) return undefined;

    const handleDocMouseDown = (e) => {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) {
        return;
      }
      setOpen(false);
      setSearch('');
    };

    const handleWindowUpdate = (e) => {
      if (e?.type === 'scroll' && menuRef.current?.contains(e.target)) {
        return;
      }
      const nextPos = computeMenuPosition();
      setMenuPos(nextPos);
    };

    document.addEventListener('mousedown', handleDocMouseDown);
    window.addEventListener('resize', handleWindowUpdate);
    window.addEventListener('scroll', handleWindowUpdate, true);
    return () => {
      document.removeEventListener('mousedown', handleDocMouseDown);
      window.removeEventListener('resize', handleWindowUpdate);
      window.removeEventListener('scroll', handleWindowUpdate, true);
    };
  }, [open, computeMenuPosition]);

  const moveHighlight = (delta) => {
    if (filteredOptions.length === 0) return;
    let idx = activeIdx;
    for (let step = 0; step < filteredOptions.length; step++) {
      idx = (idx + delta + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[idx].disabled) {
        setActiveIdx(idx);
        const itemEl = listRef.current?.querySelector(`[data-ss-idx="${idx}"]`);
        itemEl?.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
  };

  const handleTriggerKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openDropdown('');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      openDropdown(e.key);
    }
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveHighlight(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target =
        filteredOptions[activeIdx] && !filteredOptions[activeIdx].disabled
          ? filteredOptions[activeIdx]
          : filteredOptions.find((o) => !o.disabled);
      if (target) handleSelectOption(target);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeDropdown(true);
    } else if (e.key === 'Tab') {
      closeDropdown(false);
    }
  };

  const displayLabel = selectedOption
    ? selectedOption.label
    : allOptions[0]?.label || placeholder;

  const extraClass = className ? className.replace(/\bchip-select\b/g, '').trim() : '';
  const triggerClass = [
    'ss-trigger',
    isChip ? 'chip-select' : '',
    open ? 'ss-open' : '',
    extraClass,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={`ss-root${isChip ? ' ss-root-chip' : ''}`} style={style}>
      <button
        ref={triggerRef}
        id={id}
        name={name}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        title={title || displayLabel}
        disabled={disabled}
        className={triggerClass}
        onClick={(e) => {
          e.preventDefault();
          if (open) closeDropdown(false);
          else openDropdown('');
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="ss-value">{displayLabel}</span>
        <span className="ss-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={currentValue}
          onChange={() => {}}
          className="ss-hidden-required"
        />
      )}

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            className="ss-menu"
            style={{
              position: 'fixed',
              left: menuPos.left,
              top: menuPos.top,
              bottom: menuPos.bottom,
              width: menuPos.width,
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="ss-search-wrap">
              <span className="ss-search-icon" aria-hidden="true">
                ⌕
              </span>
              <input
                ref={searchInputRef}
                type="text"
                className="ss-search-input"
                placeholder={searchPlaceholder}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={handleSearchKeyDown}
              />
              {search && (
                <button
                  type="button"
                  className="ss-clear-btn"
                  aria-label="Hapus pencarian"
                  onClick={() => {
                    setSearch('');
                    setActiveIdx(0);
                    searchInputRef.current?.focus();
                  }}
                >
                  ×
                </button>
              )}
            </div>

            <div
              ref={listRef}
              role="listbox"
              className="ss-list"
              style={{ maxHeight: menuPos.maxListHeight }}
            >
              {filteredOptions.length === 0 ? (
                <div className="ss-empty">Tidak ada pilihan yang cocok</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const prevGroup = idx > 0 ? filteredOptions[idx - 1].group : null;
                  const showGroupHeader = opt.group && opt.group !== prevGroup;
                  const isSelected = String(opt.value) === String(currentValue ?? '');
                  const isActive = idx === activeIdx;

                  return (
                    <React.Fragment key={`${opt.group || ''}_${opt.value}_${idx}`}>
                      {showGroupHeader && <div className="ss-group-label">{opt.group}</div>}
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-ss-idx={idx}
                        disabled={opt.disabled}
                        className={[
                          'ss-option',
                          isSelected ? 'ss-selected' : '',
                          isActive ? 'ss-active' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onMouseEnter={() => {
                          if (!opt.disabled) setActiveIdx(idx);
                        }}
                        onClick={() => handleSelectOption(opt)}
                      >
                        <span className="ss-option-label">{opt.label}</span>
                        {isSelected && (
                          <span className="ss-check" aria-hidden="true">
                            ✓
                          </span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </span>
  );
}
