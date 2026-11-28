import { useEffect, useMemo, useState } from 'react';
import type { StructurePlan } from '@tournament-hub/contracts';

import { importStructurePlan } from '@/features/structure/api/structure-plan.api';
import { firstImportedDivision, importProblems, parseStructurePlan, planDivisionSummaries } from '@/features/tournament/model/structurePlanImport';

type Options = {
    open: boolean;
    tournamentId?: number;
    onImported?: (result: { tournamentId: number; divisionId: number | null }) => Promise<void> | void;
};

export function useJsonImport({ open, tournamentId, onImported }: Options) {
    const [fileName, setFileName] = useState('');
    const [plan, setPlan] = useState<StructurePlan | null>(null);
    const [readError, setReadError] = useState<string | null>(null);
    const divisions = useMemo(() => (plan ? planDivisionSummaries(plan) : []), [plan]);

    useEffect(() => {
        if (!open) {
            setFileName('');
            setPlan(null);
            setReadError(null);
        }
    }, [open]);

    async function readFile(file: File | undefined) {
        setPlan(null);
        setReadError(null);
        setFileName(file?.name ?? '');
        if (!file) {
            return;
        }
        try {
            setPlan(parseStructurePlan(await file.text()));
        } catch (error) {
            setReadError((error as Error).message);
        }
    }

    async function confirm() {
        const applied = await importStructurePlan(tournamentId!, plan!);
        await onImported?.({ tournamentId: applied.tournamentId, divisionId: firstImportedDivision(plan!, applied) });
    }

    return { fileName, plan, readError, divisions, readFile, confirm, validate: () => importProblems(tournamentId, plan) };
}
