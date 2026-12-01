import { useEffect, useId, useRef, useState } from 'react';
import { InfoIcon } from './Icons.tsx';

interface InfoTooltipProps {
  content: string;
  ariaLabel: string;
  title?: string;
  triggerText?: string;
  align?: 'left' | 'right' | 'center';
}

export function InfoTooltip({
  content,
  ariaLabel,
  title,
  triggerText,
  align = 'left',
}: InfoTooltipProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const tipId = useId();

  const open = hovered || focused || pinned;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPinned(false);
        setHovered(false);
        setFocused(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <span
      ref={wrapRef}
      className="info-popover-wrap"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <button
        type="button"
        className={triggerText ? 'info-trigger info-trigger-with-text' : 'info-trigger'}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((v) => !v);
        }}
      >
        {triggerText && <span>{triggerText}</span>}
        <InfoIcon />
      </button>
      {open && (
        <span id={tipId} className={`info-popover ${align}`} role="tooltip">
          {title && <strong className="info-popover-title">{title}</strong>}
          {content}
        </span>
      )}
    </span>
  );
}
