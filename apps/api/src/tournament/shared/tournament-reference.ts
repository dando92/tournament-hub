import { BadRequestException, NotFoundException, SetMetadata } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';

export type TournamentEntityReference =
  | 'tournament'
  | 'division'
  | 'phase'
  | 'phase-group'
  | 'match'
  | 'round'
  | 'song'
  | 'schedule'
  | 'advancement-source';

export interface TournamentMutationReference {
  entity: TournamentEntityReference;
  location: 'params' | 'body';
  field: string;
  // Resolved only when the request carries the field.
  optional?: boolean;
}

const TOURNAMENT_MUTATION_REFERENCE = 'tournamentMutationReference';

export type TournamentRow = { id: number; status: string };

const TOURNAMENT_OF: Record<
  Exclude<TournamentEntityReference, 'advancement-source'>,
  string
> = {
  tournament: `SELECT t."id" AS id, t."status" AS status FROM "tournament" t WHERE t."id" = $1`,
  division: `SELECT t."id" AS id, t."status" AS status FROM "division" d JOIN "tournament" t ON t."id" = d."tournamentId" WHERE d."id" = $1`,
  phase: `SELECT t."id" AS id, t."status" AS status FROM "phase" p JOIN "division" d ON d."id" = p."divisionId" JOIN "tournament" t ON t."id" = d."tournamentId" WHERE p."id" = $1`,
  'phase-group': `SELECT t."id" AS id, t."status" AS status FROM "competition_address" ca JOIN "tournament" t ON t."id" = ca."tournamentId" WHERE ca."phaseGroupId" = $1 LIMIT 1`,
  match: `SELECT t."id" AS id, t."status" AS status FROM "competition_address" ca JOIN "tournament" t ON t."id" = ca."tournamentId" WHERE ca."matchId" = $1`,
  round: `SELECT t."id" AS id, t."status" AS status FROM "round" r JOIN "competition_address" ca ON ca."matchId" = r."matchId" JOIN "tournament" t ON t."id" = ca."tournamentId" WHERE r."id" = $1`,
  song: `SELECT t."id" AS id, t."status" AS status FROM "song" s JOIN "tournament" t ON t."id" = s."tournamentId" WHERE s."id" = $1`,
  'schedule': `SELECT t."id" AS id, t."status" AS status FROM "schedule" s JOIN "tournament" t ON t."id" = s."tournamentId" WHERE s."id" = $1`,
};

// Every tournament the write reaches: a move names where it comes from and where it goes.
export const RequireOpenTournament = (...references: TournamentMutationReference[]) =>
  SetMetadata(TOURNAMENT_MUTATION_REFERENCE, references);

export function referencesOf(reflector: Reflector, handler: Parameters<Reflector['get']>[1]): TournamentMutationReference[] {
  return reflector.get<TournamentMutationReference[]>(TOURNAMENT_MUTATION_REFERENCE, handler) ?? [];
}

type ReferencedRequest = {
  params: Record<string, string>;
  body?: Record<string, unknown>;
};

export async function resolveTournament(
  dataSource: DataSource,
  reference: TournamentMutationReference,
  request: ReferencedRequest,
): Promise<TournamentRow | null> {
  const rawId = request[reference.location]?.[reference.field];
  if (reference.optional && (rawId === undefined || rawId === null)) {
    return null;
  }
  const entityId = Number(rawId);
  if (!Number.isInteger(entityId)) {
    throw new BadRequestException(
      `Cannot resolve tournament from ${reference.location}.${reference.field}`,
    );
  }

  const rows: TournamentRow[] = await dataSource.query(queryOf(reference.entity, request.params), [entityId]);
  if (!rows[0]) {
    throw new NotFoundException(
      reference.entity === 'tournament'
        ? `Tournament with id ${entityId} not found`
        : `Cannot resolve a tournament for ${reference.entity} ${entityId}`,
    );
  }

  return rows[0];
}

export async function resolveTournamentId(
  dataSource: DataSource,
  reference: TournamentMutationReference,
  request: ReferencedRequest,
): Promise<number | null> {
  return (await resolveTournament(dataSource, reference, request))?.id ?? null;
}

function queryOf(entity: TournamentEntityReference, params: Record<string, string>): string {
  if (entity !== 'advancement-source') {
    return TOURNAMENT_OF[entity];
  }
  if (params.sourceKind === 'match') {
    return TOURNAMENT_OF.match;
  }
  if (params.sourceKind === 'phase_group') {
    return TOURNAMENT_OF['phase-group'];
  }
  throw new BadRequestException(`Unsupported advancement source ${params.sourceKind}`);
}
