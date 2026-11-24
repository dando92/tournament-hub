export default function WarmUpChip({ className = '' }: { className?: string }) {
    return (
        <span
            title="Warm-up: played and recorded, but left out of points"
            className={`inline-block shrink-0 rounded border border-dashed border-ui-accent bg-ui-accent/15 px-1.5 text-[9px] font-bold uppercase tracking-wider text-ui-accent ${className}`}
        >
            Warm-up
        </span>
    );
}
