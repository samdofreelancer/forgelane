import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ProviderModel } from '../../lib/api-client';

interface ModelComboboxProps {
  models: ProviderModel[];
  value: string;
  label: string;
  onChange: (value: string) => void;
  ariaLabel: string;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  placement: 'above' | 'below';
}

export function ModelCombobox({ models, value, label, onChange, ariaLabel }: ModelComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState<MenuPosition>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const bounds = triggerRef.current?.getBoundingClientRect();
    if (!bounds) return;

    const availableAbove = bounds.top - 12;
    const availableBelow = window.innerHeight - bounds.bottom - 12;
    const placement = availableAbove >= Math.min(260, availableBelow) ? 'above' : 'below';
    const width = Math.min(Math.max(bounds.width, 240), window.innerWidth - 24);
    const left = Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12));

    setPosition({
      top: placement === 'above' ? bounds.top - 6 : bounds.bottom + 6,
      left,
      width,
      placement,
    });
  }, []);

  function openMenu() {
    setSearch('');
    updatePosition();
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;

    const dismissOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setSearch('');
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      setSearch('');
      triggerRef.current?.focus();
    };

    updatePosition();
    document.addEventListener('pointerdown', dismissOnOutsidePointer);
    document.addEventListener('keydown', dismissOnEscape);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOnOutsidePointer);
      document.removeEventListener('keydown', dismissOnEscape);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const menu =
    open && position ? (
      <div
        className="model-combobox-menu task-model-combobox-portal"
        ref={menuRef}
        style={{
          position: 'fixed',
          top: position.top,
          left: position.left,
          width: position.width,
          maxHeight: 'min(360px, calc(100vh - 24px))',
          transform: position.placement === 'above' ? 'translateY(-100%)' : undefined,
        }}
      >
        <input
          aria-label={
            ariaLabel.startsWith('Model for follow-up')
              ? 'Search follow-up models'
              : 'Search models'
          }
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search models…"
        />
        <div className="model-combobox-options" role="listbox" aria-label="Available models">
          <button
            type="button"
            role="option"
            aria-selected={!value}
            onClick={() => {
              onChange('');
              setOpen(false);
              setSearch('');
            }}
          >
            Provider default
          </button>
          {models
            .filter(
              (model) =>
                model.enabled &&
                `${model.name} ${model.providerId} ${model.id}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
            )
            .map((model) => {
              const modelValue = `${model.providerId}/${model.id}`;
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={value === modelValue}
                  key={modelValue}
                  onClick={() => {
                    onChange(modelValue);
                    setOpen(false);
                    setSearch('');
                  }}
                >
                  {model.name} · {model.providerId}
                </button>
              );
            })}
        </div>
      </div>
    ) : null;

  return (
    <div className="model-combobox task-composer-model-combobox">
      <button
        type="button"
        className="model-combobox-trigger task-model-trigger"
        aria-label={ariaLabel}
        title={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => (open ? setOpen(false) : openMenu())}
        ref={triggerRef}
      >
        <span>{label}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {menu && createPortal(menu, document.body)}
    </div>
  );
}
