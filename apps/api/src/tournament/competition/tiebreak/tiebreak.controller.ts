import { Body, Controller, Delete, HttpCode, HttpStatus, Param, Post, Put, UseGuards, ValidationPipe } from "@nestjs/common";
import { CreatedResourceDto } from "@tournament-hub/contracts";

import { UpsertPointsDto, UpsertScoreDto } from "@match/rounds.requests";
import { TiebreakCommands } from "@tournament/competition/tiebreak/tiebreak.commands";
import { CreateTiebreakDto } from "@tournament/competition/tiebreak/tiebreak.requests";
import { RequireOpenTournament, TournamentOpenGuard } from "@tournament/shared/tournament-open.guard";

@UseGuards(TournamentOpenGuard)
@Controller("matches/:matchId/tiebreaks")
export class TiebreakController {
    constructor(private readonly tiebreaks: TiebreakCommands) {}

    @Post()
    @RequireOpenTournament({ entity: "match", location: "params", field: "matchId" })
    async create(@Param("matchId") matchId: number, @Body(new ValidationPipe()) dto: CreateTiebreakDto): Promise<CreatedResourceDto> {
        return { id: await this.tiebreaks.create({ kind: "match", id: Number(matchId) }, dto) };
    }

    @Delete(":tiebreakId")
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: "match", location: "params", field: "matchId" })
    remove(@Param("matchId") matchId: number, @Param("tiebreakId") tiebreakId: number): Promise<void> {
        return this.tiebreaks.remove({ kind: "match", id: Number(matchId) }, Number(tiebreakId));
    }

    @Put(":tiebreakId/scores/:playerId")
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: "match", location: "params", field: "matchId" })
    upsertScore(
        @Param("matchId") matchId: number,
        @Param("tiebreakId") tiebreakId: number,
        @Param("playerId") playerId: number,
        @Body(new ValidationPipe()) dto: UpsertScoreDto,
    ): Promise<void> {
        return this.tiebreaks.upsertScore(Number(matchId), Number(tiebreakId), Number(playerId), dto);
    }

    @Put(":tiebreakId/points/:playerId")
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: "match", location: "params", field: "matchId" })
    upsertPoints(
        @Param("matchId") matchId: number,
        @Param("tiebreakId") tiebreakId: number,
        @Param("playerId") playerId: number,
        @Body(new ValidationPipe()) dto: UpsertPointsDto,
    ): Promise<void> {
        return this.tiebreaks.upsertPoints({ kind: "match", id: Number(matchId) }, Number(tiebreakId), Number(playerId), dto.points);
    }

    @Delete(":tiebreakId/standings/:playerId")
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: "match", location: "params", field: "matchId" })
    clearStanding(@Param("matchId") matchId: number, @Param("tiebreakId") tiebreakId: number, @Param("playerId") playerId: number): Promise<void> {
        return this.tiebreaks.clearStanding({ kind: "match", id: Number(matchId) }, Number(tiebreakId), Number(playerId));
    }
}

@UseGuards(TournamentOpenGuard)
@Controller("phase-groups/:phaseGroupId/tiebreaks")
export class PoolTiebreakController {
    constructor(private readonly tiebreaks: TiebreakCommands) {}

    @Post()
    @RequireOpenTournament({ entity: "phase-group", location: "params", field: "phaseGroupId" })
    async create(@Param("phaseGroupId") phaseGroupId: number, @Body(new ValidationPipe()) dto: CreateTiebreakDto): Promise<CreatedResourceDto> {
        return { id: await this.tiebreaks.create({ kind: "phase_group", id: Number(phaseGroupId) }, { playerIds: dto.playerIds, algorithm: dto.algorithm }) };
    }

    @Delete(":tiebreakId")
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: "phase-group", location: "params", field: "phaseGroupId" })
    remove(@Param("phaseGroupId") phaseGroupId: number, @Param("tiebreakId") tiebreakId: number): Promise<void> {
        return this.tiebreaks.remove({ kind: "phase_group", id: Number(phaseGroupId) }, Number(tiebreakId));
    }

    @Put(":tiebreakId/points/:playerId")
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: "phase-group", location: "params", field: "phaseGroupId" })
    upsertPoints(
        @Param("phaseGroupId") phaseGroupId: number,
        @Param("tiebreakId") tiebreakId: number,
        @Param("playerId") playerId: number,
        @Body(new ValidationPipe()) dto: UpsertPointsDto,
    ): Promise<void> {
        return this.tiebreaks.upsertPoints({ kind: "phase_group", id: Number(phaseGroupId) }, Number(tiebreakId), Number(playerId), dto.points);
    }

    @Delete(":tiebreakId/standings/:playerId")
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: "phase-group", location: "params", field: "phaseGroupId" })
    clearStanding(@Param("phaseGroupId") phaseGroupId: number, @Param("tiebreakId") tiebreakId: number, @Param("playerId") playerId: number): Promise<void> {
        return this.tiebreaks.clearStanding({ kind: "phase_group", id: Number(phaseGroupId) }, Number(tiebreakId), Number(playerId));
    }
}
