import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLSpanElement | null>(null);
  const tipId = useId();

  const open = hovered || focused || pinned;

  const positionPopover = useCallback(() => {
    const trig = triggerRef.current;
    const pop = popoverRef.current;
    if (!trig || !pop) return;

    const tr = trig.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 12;
    const gap = 8;

    let left = tr.left;
    if (align === 'right') {
      left = tr.right - pr.width;
    } else if (align === 'center') {
      left = tr.left + tr.width / 2 - pr.width / 2;
    }
    if (left + pr.width > vw - pad) {
      left = vw - pad - pr.width;
    }
    if (left < pad) {
      left = pad;
    }

    let top = tr.bottom + gap;
    if (top + pr.height > vh - pad && tr.top - gap - pr.height >= pad) {
      top = tr.top - gap - pr.height;
    }
    if (top < pad) {
      top = pad;
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    positionPopover();
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', positionPopover, true);
    return () => {
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover, true);
    };
  }, [open, positionPopover]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapRef.current &&
        !wrapRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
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

  const popoverNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <span
            ref={popoverRef}
            id={tipId}
            className="info-popover info-popover-portal"
            role="tooltip"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
          >
            {title && <strong className="info-popover-title">{title}</strong>}
            {content}
          </span>,
          document.body,
        )
      : null;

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
        ref={triggerRef}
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
      {popoverNode}
    </span>
  );
}
