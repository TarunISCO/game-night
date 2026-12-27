import { useEffect, useRef, type ReactNode } from 'react';

/** Small dropdown built on <details>; closes on outside click, Escape, or picking an item. */
export default function Menu({
  label,
  title,
  className,
  buttonClassName = 'btn secondary',
  children,
}: {
  label: ReactNode;
  title: string;
  className?: string;
  buttonClassName?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function close(event: Event) {
      const menu = ref.current;
      if (!menu?.open) return;
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !menu.contains(event.target as Node)
      )
        menu.open = false;
    }
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <details className={`menu ${className ?? ''}`} ref={ref}>
      <summary className={buttonClassName} title={title} aria-label={title}>
        {label}
      </summary>
      <div
        className="menu-pop"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button') && ref.current)
            ref.current.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}
