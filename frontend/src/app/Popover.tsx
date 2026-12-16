import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A button with a panel. Closes on Escape, outside press or choosing a link. */
export function Popover({ label, button, children }: { label: string; button: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => !box.current!.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', press);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', press);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="popover" ref={box}>
      <button type="button" className="round" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && (
        <div className="panel" onClick={(e) => (e.target as Element).closest('a') && setOpen(false)}>{children}</div>
      )}
    </div>
  );
}
