import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as MatchesApi from "@/features/match/api/match.api";
import { matchKeys } from "@/features/match/api/match.keys";
import { TiebreakAlgorithm } from "@/features/match/model/types";
import { usePageNotices } from "@/shared/context/PageNoticeContext";

export function usePoolStandings(phaseGroupId: number | null, enabled = true) {
  const queryClient = useQueryClient();
  const { report, dismiss } = usePageNotices();
  const query = useQuery({
    queryKey: matchKeys.poolStandings(phaseGroupId ?? 0),
    enabled: enabled && phaseGroupId !== null,
    queryFn: () => MatchesApi.getPoolStandings(phaseGroupId!),
  });

  async function run(work: () => Promise<unknown>, failure: string): Promise<void> {
    try {
      await work();
      dismiss(failure);
      await queryClient.invalidateQueries({ queryKey: matchKeys.poolStandings(phaseGroupId!), exact: true });
    } catch (error) {
      console.error(failure, error);
      report(failure);
      throw error;
    }
  }

  return {
    standings: query.data ?? null,
    loading: query.isLoading,
    createTiebreak: (playerIds: number[], algorithm?: TiebreakAlgorithm) =>
      run(() => MatchesApi.createPoolTiebreak(phaseGroupId!, playerIds, algorithm), "Error breaking the pool tie."),
    deleteTiebreak: (tiebreakId: number) =>
      run(() => MatchesApi.deletePoolTiebreak(phaseGroupId!, tiebreakId), "Error removing the pool tiebreak."),
    saveTiebreakPoints: (tiebreakId: number, playerId: number, points: number) =>
      run(() => MatchesApi.upsertPoolTiebreakPoints(phaseGroupId!, tiebreakId, playerId, points), "Error saving the pool tiebreak points."),
    reopenResult: () =>
      run(async () => {
        try {
          await MatchesApi.reopenPoolResult(phaseGroupId!);
        } catch (error) {
          if (error instanceof MatchesApi.AdvancementRollbackBlockedError) {
            report(error.message);
            return;
          }
          throw error;
        }
      }, "Error re-opening the pool."),
  };
}
