import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

/** Query parameters for every list endpoint: ?page=1&pageSize=20&sort=name,-createdAt */
export class PaginationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;

  @ApiPropertyOptional({
    description:
      'Comma separated fields, prefix - for descending. Example: name,-createdAt',
  })
  @IsOptional()
  @IsString()
  sort?: string;
}

/** Standard list response. Use it as the return type of list endpoints. */
export class PageDto<T> {
  items!: T[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export function toPage<T>(
  items: T[],
  total: number,
  q: PaginationQueryDto,
): PageDto<T> {
  return { items, page: q.page, pageSize: q.pageSize, total };
}

/** Converts page/pageSize to Prisma skip/take. */
export function skipTake(q: PaginationQueryDto): {
  skip: number;
  take: number;
} {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}
