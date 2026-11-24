import { useEffect, useState } from 'react';
import FormModal from '@/shared/components/ui/FormModal';
import { importStructurePlan } from '@/features/structure/api/structure-plan.api';
import type { StructurePlan } from '@/features/tournament/model/types';
import { planNodesOfKind } from '@/features/tournament/model/structurePlan';

type Props = {
    open: boolean;
    onClose: () => void;
    tournamentId?: number;
    tournamentName?: string;
    onImported?: (result: { tournamentId: number; divisionId: number | null }) => Promise<void> | void;
};

function asPlan(text: string): StructurePlan {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed?.nodes) || !Array.isArray(parsed?.routes)) {
        throw new Error('The file is not a structure plan: it has no nodes and routes.');
    }

    return { source: { kind: 'manual' }, basedOn: [], ...parsed };
}

export default function JsonImportModal({ open, onClose, tournamentId, tournamentName, onImported }: Props) {
    const [fileName, setFileName] = useState('');
    const [plan, setPlan] = useState<StructurePlan | null>(null);
    const [readError, setReadError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) {
            setFileName('');
            setPlan(null);
            setReadError(null);
        }
    }, [open]);

    async function handleFile(file: File | undefined) {
        setPlan(null);
        setReadError(null);
        setFileName(file?.name ?? '');
        if (!file) {
            return;
        }
        try {
            setPlan(asPlan(await file.text()));
        } catch (error) {
            setReadError(error instanceof SyntaxError ? 'The file is not valid JSON.' : (error as Error).message);
        }
    }

    const validate = () => {
        if (!tournamentId) {
            return ['Open a tournament before importing into it.'];
        }

        return plan ? [] : ['Choose a structure plan file.'];
    };

    async function handleImport() {
        const applied = await importStructurePlan(tournamentId!, plan!);
        const division = planNodesOfKind(plan!, 'division')[0];
        await onImported?.({ tournamentId: applied.tournamentId, divisionId: division ? applied.rowIdByLocalId[division.localId] : null });
    }

    const divisions = plan ? planNodesOfKind(plan, 'division') : [];
    const countIn = (divisionLocalId: string, kind: 'entrant' | 'match') => {
        const phases = new Set(plan!.nodes.filter((node) => node.kind === 'phase' && node.parentLocalId === divisionLocalId).map((node) => node.localId));
        const pools = new Set(plan!.nodes.filter((node) => node.kind === 'phaseGroup' && phases.has(node.parentLocalId ?? '')).map((node) => node.localId));

        const belongs = (parentLocalId: string) => (kind === 'entrant' ? parentLocalId === divisionLocalId : pools.has(parentLocalId));

        return plan!.nodes.filter((node) => node.kind === kind && belongs(node.parentLocalId ?? '')).length;
    };

    return (
        <FormModal
            open={open}
            onClose={onClose}
            title="Import from JSON"
            confirmText="Confirm import"
            validate={validate}
            onConfirm={handleImport}
            failureFallback="The import did not complete."
            maxWidth="max-w-2xl"
        >
            <div className="flex flex-col gap-5">
                <div className="grid gap-4 md:grid-cols-2">
                    <div className="flex flex-col gap-2">
                        <label htmlFor="structure-plan-file" className="text-sm font-semibold text-ui-text">
                            Structure plan
                        </label>
                        <input
                            id="structure-plan-file"
                            type="file"
                            accept="application/json,.json"
                            onChange={(event) => void handleFile(event.target.files?.[0])}
                            className="text-sm text-ui-text-soft file:mr-3 file:rounded file:border file:border-ui-border-strong file:bg-ui-raised file:px-3 file:py-1.5 file:text-sm file:text-ui-text"
                        />
                        {readError && <p className="text-xs text-state-failed">{readError}</p>}
                    </div>

                    <div className="flex flex-col gap-2">
                        <span className="text-sm font-semibold text-ui-text">Target tournament</span>
                        <div className="rounded border border-ui-border bg-ui-raised px-3 py-2 text-sm text-ui-text-soft">{tournamentName ?? `Tournament #${tournamentId}`}</div>
                    </div>
                </div>

                {plan && (
                    <section className="rounded border border-ui-border p-4">
                        <div className="mb-3">
                            <h4 className="font-semibold text-ui-text">{fileName}</h4>
                            <p className="text-sm text-ui-text-mute">
                                Every division below is created new, with its players in seed order. A player whose name already exists is reused.
                            </p>
                        </div>
                        <div className="grid gap-2">
                            {divisions.map((division) => (
                                <div key={division.localId} className="flex items-center justify-between gap-3 rounded bg-ui-raised px-3 py-2 text-sm">
                                    <span className="font-medium text-ui-text">{division.name}</span>
                                    <span className="text-ui-text-mute">
                                        {countIn(division.localId, 'entrant')} players · {countIn(division.localId, 'match')} matches
                                    </span>
                                </div>
                            ))}
                        </div>
                        <p className="mt-3 text-xs text-ui-text-mute">{plan.routes.length} advancement rules.</p>
                    </section>
                )}
            </div>
        </FormModal>
    );
}
