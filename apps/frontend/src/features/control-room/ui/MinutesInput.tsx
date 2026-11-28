import { useEffect, useState } from 'react';

import { focusRing } from '@/styles/buttonStyles';

type Props = {
    value: number;
    label: string;
    onChange: (minutes: number) => void;
};

export default function MinutesInput({ value, label, onChange }: Props) {
    const [text, setText] = useState(String(value));

    useEffect(() => setText(String(value)), [value]);

    function settle() {
        const minutes = Math.min(1440, Math.max(1, Math.round(Number(text)) || value));
        setText(String(minutes));
        if (minutes !== value) {
            onChange(minutes);
        }
    }

    return (
        <input
            type="number"
            min={1}
            max={1440}
            aria-label={label}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onBlur={settle}
            onKeyDown={(event) => event.key === 'Enter' && settle()}
            className={`w-20 rounded border border-ui-border-strong bg-ui-canvas px-2 py-2 text-right font-normal text-ui-text ${focusRing}`}
        />
    );
}
