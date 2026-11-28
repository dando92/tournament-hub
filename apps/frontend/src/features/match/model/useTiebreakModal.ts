import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import {
    contendersOf, previewAutomaticOrder, tiebreakProblems, tiebreakRequest, tiedContenders, tiesOfOwner,
    type TiebreakMode, type TiebreakOwner,
} from '@/features/match/model/tiebreakProposal';
import type { TiebreakAlgorithm } from '@/features/match/model/types';
import { listSongs } from '@/features/song/api/song.api';
import { songKeys } from '@/features/song/api/song.keys';
import type { Song } from '@/features/song/model/types';
import { useSongRoll } from '@/features/song/model/useSongRoll';

type Options = {
    open: boolean;
    owner: TiebreakOwner;
    tournamentId?: number;
    divisionId?: number;
    onCreate: (playerIds: number[], songId?: number, algorithm?: TiebreakAlgorithm) => Promise<void>;
};

const NO_SONGS: Song[] = [];

export function useTiebreakModal({ open, owner, tournamentId, divisionId, onCreate }: Options) {
    const isPool = owner.kind === 'phase_group';
    const [tieIndex, setTieIndex] = useState(0);
    const [mode, setMode] = useState<TiebreakMode>(isPool ? 'automatic' : 'song');
    const [algorithm, setAlgorithm] = useState<TiebreakAlgorithm>(isPool ? 'DivisionSeed' : 'MatchAveragePercentage');
    const [chosenSongId, setSongId] = useState<number | null>(null);
    const catalog = useQuery({ queryKey: songKeys.forTournament(tournamentId), queryFn: () => listSongs(tournamentId), enabled: open && !isPool });
    const songs = catalog.data ?? NO_SONGS;
    const songGroups = useMemo(() => [...new Set(songs.map((song) => song.group))], [songs]);
    const roll = useSongRoll({ open: open && !isPool, divisionId, matchId: owner.kind === 'match' ? owner.match.id : undefined, tournamentId, songGroups });
    const contenders = useMemo(() => contendersOf(owner), [owner]);

    useEffect(() => {
        if (!open) {
            return;
        }
        setTieIndex(0);
        setMode(isPool ? 'automatic' : 'song');
        setAlgorithm(isPool ? 'DivisionSeed' : 'MatchAveragePercentage');
        setSongId(null);
    }, [open, tournamentId, isPool]);

    const ties = tiesOfOwner(owner);
    const tie = ties[tieIndex] ?? null;
    const tied = tiedContenders(tie, contenders);
    const songId = chosenSongId ?? songs[0]?.id ?? null;
    const choice = { mode, algorithm, songId, drawnSongIds: roll.drawnSongIds };

    return {
        isPool, ties, tie, tied, tieIndex, setTieIndex, mode, setMode, algorithm, setAlgorithm, songs, songGroups, songId, setSongId, roll,
        preview: previewAutomaticOrder(tied, algorithm),
        validate: () => tiebreakProblems(tie, choice),
        confirm: () => {
            const request = tiebreakRequest(choice);
            return onCreate(tie!.playerIds, request.songId, request.algorithm);
        },
    };
}
