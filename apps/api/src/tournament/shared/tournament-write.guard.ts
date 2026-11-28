import { ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { DataSource } from 'typeorm';

import { canEditTournament } from '@auth/tournament-role';
import { referencesOf, resolveTournamentId, type TournamentMutationReference } from '@tournament/shared/tournament-reference';

const PUBLIC_QUESTION = 'publicQuestion';
const ACCESS_REFERENCE = 'tournamentAccessReference';

// A question asked over a method that is not GET: it writes nothing.
export const PublicQuestion = () => SetMetadata(PUBLIC_QUESTION, true);

// For a write a closed tournament still accepts, which therefore carries no RequireOpenTournament.
export const RequireTournamentAccess = (reference: TournamentMutationReference) => SetMetadata(ACCESS_REFERENCE, reference);

// Reads are public. A write needs the administrator, or the owner or staff of
// every tournament it reaches, and one that does not say what it reaches is refused.
@Injectable()
export class TournamentWriteGuard extends AuthGuard('jwt') {
    constructor(
        private readonly reflector: Reflector,
        private readonly dataSource: DataSource,
    ) {
        super();
    }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest();
        const handler = context.getHandler();
        if (['GET', 'HEAD'].includes(request.method) || this.reflector.get<boolean>(PUBLIC_QUESTION, handler)) {
            return true;
        }

        await super.canActivate(context);

        const access = this.reflector.get<TournamentMutationReference>(ACCESS_REFERENCE, handler);
        const references = [...referencesOf(this.reflector, handler), ...(access ? [access] : [])];
        if (references.length === 0) {
            throw new ForbiddenException('This operation names no tournament to be allowed on');
        }
        for (const tournamentId of await this.tournamentsOf(references, request)) {
            if (!(await canEditTournament(this.dataSource, request.user, tournamentId))) {
                throw new ForbiddenException('Only the owner and the staff of a tournament can change it');
            }
        }

        return true;
    }

    private async tournamentsOf(references: TournamentMutationReference[], request: Parameters<typeof resolveTournamentId>[2]): Promise<Set<number>> {
        const ids = await Promise.all(references.map((reference) => resolveTournamentId(this.dataSource, reference, request)));

        return new Set(ids.filter((id): id is number => id !== null));
    }
}
