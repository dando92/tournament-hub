import type { ReactNode } from 'react';

export default function ScheduleFold({ open, children }: { open: boolean; children: ReactNode }) {
    return (
        <div
            className={`grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,opacity,visibility] duration-300 ease-out motion-reduce:transition-none ${
                open ? 'grid-rows-[1fr]' : 'invisible grid-rows-[0fr] opacity-0'
            }`}
        >
            <div className="min-h-0 overflow-hidden">{children}</div>
        </div>
    );
}
