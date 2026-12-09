import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsInt, IsString, Length, Min } from 'class-validator';
import { Trim } from '../../../common/utils/transform';
import { PatientIdentifierSystem } from '../../../generated/prisma/client';

export class CreateIdentifierDto {
  @ApiProperty({ enum: PatientIdentifierSystem, example: 'PAPER_FILE' })
  @IsEnum(PatientIdentifierSystem)
  system!: PatientIdentifierSystem;

  @ApiProperty({ example: 'PF-12345', description: 'Unique inside its system' })
  @Trim()
  @IsString()
  @Length(1, 100)
  value!: string;
}

/** Only the value can change. A different system means a different identifier: add a new one. */
export class UpdateIdentifierDto {
  @ApiProperty({ example: 'PF-12346' })
  @Trim()
  @IsString()
  @Length(1, 100)
  value!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class IdentifierResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() patientId!: string;
  @ApiProperty({ enum: PatientIdentifierSystem }) system!: PatientIdentifierSystem;
  @ApiProperty() value!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}
