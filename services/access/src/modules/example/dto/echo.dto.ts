import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Length, Min } from 'class-validator';

export class EchoRequestDto {
  @ApiProperty({ example: 'hello', minLength: 1, maxLength: 50 })
  @IsString()
  @Length(1, 50)
  text!: string;

  @ApiProperty({ example: 1, minimum: 0, description: 'Optimistic-concurrency version (the "version" rule)' })
  @IsInt()
  @Min(0)
  version!: number;
}

export class EchoResponseDto {
  @ApiProperty() text!: string;
  @ApiProperty() version!: number;
  @ApiProperty({ description: 'ISO 8601 UTC' }) receivedAt!: string;
}
