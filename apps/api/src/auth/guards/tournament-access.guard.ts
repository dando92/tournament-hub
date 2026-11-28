import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";

import { canEditTournament } from "@auth/tournament-role";

@Injectable()
export class TournamentAccessGuard implements CanActivate {
    constructor(private readonly dataSource: DataSource) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest();
        const tournamentId = Number(request.params.id ?? request.params.tournamentId);

        return Number.isInteger(tournamentId) && canEditTournament(this.dataSource, request.user, tournamentId);
    }
}
