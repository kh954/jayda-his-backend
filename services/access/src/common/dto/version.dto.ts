import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

/** Body of actions that only need the version (close, cancel, depart ...). */
export class VersionDto {
  @ApiProperty({ example: 1, description: 'The version you last read (409 VERSION_STALE if it changed)' })
  @IsInt()
  @Min(1)
  version!: number;
}
