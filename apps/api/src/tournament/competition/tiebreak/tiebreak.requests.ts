import { ApiProperty } from "@nestjs/swagger";
import { ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, Min } from "class-validator";

import { TIEBREAK_ALGORITHMS } from "@tournament/competition/placement/tiebreak-algorithms";

export class CreateTiebreakDto {
    @ApiProperty({ description: "The tied players participating in this attempt", type: [Number] })
    @IsArray()
    @ArrayMinSize(2)
    @IsInt({ each: true })
    playerIds: number[];

    @ApiProperty({ description: "Song used by a played attempt; omit for hand scoring or an algorithm", required: false })
    @IsOptional()
    @IsInt()
    @Min(1)
    songId?: number;

    @ApiProperty({ description: "Algorithm of an automatic attempt, settled on creation", enum: TIEBREAK_ALGORITHMS, required: false })
    @IsOptional()
    @IsIn(TIEBREAK_ALGORITHMS)
    algorithm?: string;
}
