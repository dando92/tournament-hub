import {
  CanActivate,
  ConflictException,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';

import { referencesOf, resolveTournament } from '@tournament/shared/tournament-reference';

export { RequireOpenTournament } from '@tournament/shared/tournament-reference';

@Injectable()
export class TournamentOpenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    for (const reference of referencesOf(this.reflector, context.getHandler())) {
      const tournament = await resolveTournament(this.dataSource, reference, request);
      if (tournament?.status === 'closed') {
        throw new ConflictException(
          `Tournament with id ${tournament.id} is closed and must be reopened before it can be modified`,
        );
      }
      request.tournamentId ??= tournament?.id;
    }

    return true;
  }
}
