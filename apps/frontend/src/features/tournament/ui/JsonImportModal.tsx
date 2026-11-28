import FormModal from '@/shared/components/ui/FormModal';
import { useJsonImport } from '@/features/tournament/model/useJsonImport';

type Props = {
    open: boolean;
    onClose: () => void;
    tournamentId?: number;
    tournamentName?: string;
    onImported?: (result: { tournamentId: number; divisionId: number | null }) => Promise<void> | void;
};

export default function JsonImportModal({ open, onClose, tournamentId, tournamentName, onImported }: Props) {
    const { fileName, plan, readError, divisions, readFile, confirm, validate } = useJsonImport({ open, tournamentId, onImported });

    return (
        <FormModal
            open={open}
            onClose={onClose}
            title="Import from JSON"
            confirmText="Confirm import"
            validate={validate}
            onConfirm={confirm}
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
                            onChange={(event) => void readFile(event.target.files?.[0])}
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
                                        {division.playerCount} players · {division.matchCount} matches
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
