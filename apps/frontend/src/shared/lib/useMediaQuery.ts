import { useEffect, useState } from 'react';

export function useMediaQuery(media: string): boolean {
    const [matches, setMatches] = useState(() => window.matchMedia(media).matches);

    useEffect(() => {
        const query = window.matchMedia(media);
        const update = () => setMatches(query.matches);
        query.addEventListener('change', update);
        update();
        return () => query.removeEventListener('change', update);
    }, [media]);

    return matches;
}
