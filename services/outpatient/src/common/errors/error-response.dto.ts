import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Shape of every error body. Used only for Swagger documentation. */
export class ErrorResponseDto {
  @ApiProperty({ example: 422 })
  statusCode!: number;

  @ApiProperty({
    example: 'BUSINESS_RULE',
    enum: [
      'UNAUTHENTICATED',
      'FORBIDDEN',
      'VALIDATION_FAILED',
      'NOT_FOUND',
      'CONFLICT',
      'BUSINESS_RULE',
      'INTERNAL',
    ],
  })
  code!: string;

  @ApiPropertyOptional({ example: 'INSUFFICIENT_STOCK' })
  reason?: string;

  @ApiProperty({ example: 'Not enough stock to issue line 2' })
  message!: string;

  @ApiPropertyOptional({
    description: 'Extra information, for example the invalid fields',
  })
  details?: unknown;

  @ApiProperty({ description: 'Same value as the X-Request-Id header' })
  correlationId!: string;
}
