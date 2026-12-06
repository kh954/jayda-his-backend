import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Min } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PatientResponseDto } from '../../patients/dto/patients.dto';

export class MergePatientsDto {
  @ApiProperty({ description: 'The record to KEEP (the real one)' })
  @IsUUID()
  keptId!: string;

  @ApiProperty({ description: 'The duplicate record that will be marked MERGED' })
  @IsUUID()
  mergedId!: string;

  @ApiProperty({ example: 1, description: 'The `version` of the duplicate (mergedId) you last read' })
  @IsInt()
  @Min(1)
  mergedVersion!: number;
}

export class MergeMovedDto {
  @ApiProperty() identifiers!: number;
  @ApiProperty() relatedPersons!: number;
  @ApiProperty() visits!: number;
}

export class MergeResultDto {
  @ApiProperty({ description: 'Id of the merge log row' }) id!: string;
  @ApiProperty() keptId!: string;
  @ApiProperty() mergedId!: string;
  @ApiProperty() at!: string;
  @ApiProperty({ type: MergeMovedDto, description: 'How many rows were moved from the duplicate to the kept patient' }) moved!: MergeMovedDto;
  @ApiProperty({ type: PatientResponseDto, description: 'The kept patient' }) kept!: PatientResponseDto;
}

export class MergeLogQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  keptId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  mergedId?: string;
}

export class MergeLogResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() keptId!: string;
  @ApiProperty() mergedId!: string;
  @ApiProperty({ type: String, nullable: true }) mergedBy!: string | null;
  @ApiProperty() at!: string;
  @ApiProperty({ description: 'The duplicate patient as it was before the merge (with its identifiers and related persons)', type: 'object', additionalProperties: true }) snapshot!: Record<string, unknown>;
}

export class MergeLogPageDto {
  @ApiProperty({ type: [MergeLogResponseDto] }) items!: MergeLogResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
