import { useRef, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMagnifyingGlass, faXmark } from '@fortawesome/free-solid-svg-icons';

export default function MatchSearch({ query, onChange, resultCount, scopeName }: { query: string; onChange: (query: string) => void; resultCount: number; scopeName: string }) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [focused, setFocused] = useState(false);
    const searching = query.trim().length > 0;
    const open = focused || searching;

    return (
        <>
            <span className="h-9 w-9 shrink-0 sm:-order-1" aria-hidden="true" />
            {/* Absolute so it can grow over the rest of the toolbar while the spacer above keeps its square. */}
            <label
                className={`absolute left-0 top-0 z-20 flex h-9 cursor-text items-center gap-2 overflow-hidden rounded border bg-ui-surface px-[11px] transition-[width,border-color] duration-200 ease-out ${
                    open ? 'w-full border-ui-accent ring-2 ring-ui-accent/20' : 'w-9 border-ui-border-strong hover:border-ui-text-mute'
                }`}
            >
                <FontAwesomeIcon icon={faMagnifyingGlass} className="shrink-0 text-xs text-ui-text-mute" />
                <input
                    ref={inputRef}
                    type="search"
                    value={query}
                    onChange={(event) => onChange(event.target.value)}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                            onChange('');
                            inputRef.current?.blur();
                        }
                    }}
                    placeholder={`Search all of ${scopeName}…`}
                    aria-label="Search matches"
                    className="w-full min-w-0 bg-transparent text-sm text-ui-text outline-none placeholder:text-ui-text-mute [&::-webkit-search-cancel-button]:hidden"
                />
                {searching && (
                    <span className="shrink-0 rounded-full bg-ui-selected px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ui-text-soft">
                        {resultCount} result{resultCount !== 1 ? 's' : ''}
                    </span>
                )}
                {searching && (
                    <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onChange('')}
                        aria-label="Clear search"
                        className="shrink-0 rounded-full px-1.5 py-0.5 text-ui-text-mute transition-colors hover:bg-ui-border hover:text-ui-text"
                    >
                        <FontAwesomeIcon icon={faXmark} />
                    </button>
                )}
            </label>
        </>
    );
}
