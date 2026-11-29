import { useEffect, useState } from 'react';

const REFRESH_INTERVAL_MS = 60_000;

export function useNow(): Date {
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        const interval = window.setInterval(() => setNow(new Date()), REFRESH_INTERVAL_MS);
        return () => window.clearInterval(interval);
    }, []);

    return now;
}
