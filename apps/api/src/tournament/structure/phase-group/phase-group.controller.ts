import { Body, Controller, Delete, Get, HttpCode, HttpStatus, NotFoundException, Param, Patch, Post, UseGuards, ValidationPipe } from '@nestjs/common';
import { CreatedResourceDto, PoolStandingsDto } from '@tournament-hub/contracts';
import { PhaseGroupQueries } from '@tournament/structure/phase-group/phase-group.queries';
import { CreatePhaseGroupDto, UpdatePhaseGroupDto } from '@tournament/structure/phase-group/phase-group.requests';
import { PhaseGroupCommands } from '@tournament/structure/phase-group/phase-group.commands';
import { RequireOpenTournament, TournamentOpenGuard } from '@tournament/shared/tournament-open.guard';
import { TournamentWriteGuard } from '@tournament/shared/tournament-write.guard';

@UseGuards(TournamentWriteGuard, TournamentOpenGuard)
@Controller()
export class PhaseGroupsController {
    constructor(
        private readonly commands: PhaseGroupCommands,
        private readonly queries: PhaseGroupQueries,
    ) {}

    @Get('phase-groups/:id/standings')
    async standings(@Param('id') id: number): Promise<PoolStandingsDto> {
        const standings = await this.queries.standings(Number(id));
        if (!standings) {
            throw new NotFoundException(`PhaseGroup with ID ${id} not found`);
        }

        return standings;
    }

    @Post('phases/:phaseId/phase-groups')
    @RequireOpenTournament({ entity: 'phase', location: 'params', field: 'phaseId' })
    async createForPhase(
        @Param('phaseId') phaseId: number,
        @Body(new ValidationPipe()) dto: CreatePhaseGroupDto,
    ): Promise<CreatedResourceDto> {
        return { id: await this.commands.create(Number(phaseId), dto) };
    }

    @Patch('phase-groups/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: 'phase-group', location: 'params', field: 'id' })
    async update(
        @Param('id') id: number,
        @Body(new ValidationPipe()) dto: UpdatePhaseGroupDto,
    ): Promise<void> {
        await this.commands.update(Number(id), dto);
    }

    @Delete('phase-groups/:id/result')
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: 'phase-group', location: 'params', field: 'id' })
    async reopenResult(@Param('id') id: number): Promise<void> {
        await this.commands.reopenResult(Number(id));
    }

    @Delete('phase-groups/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequireOpenTournament({ entity: 'phase-group', location: 'params', field: 'id' })
    async delete(@Param('id') id: number): Promise<void> {
        await this.commands.delete(Number(id));
    }
}
