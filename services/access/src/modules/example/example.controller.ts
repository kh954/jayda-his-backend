import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '../../common/decorators/auth.decorators';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import type { AuthUser } from '../../common/guards/auth.types';
import { EchoRequestDto, EchoResponseDto } from './dto/echo.dto';
import { ExampleService } from './example.service';

/**
 * PATTERN ONLY: shows the controller style every endpoint must follow.
 * Copy the style, then delete this module in your real service.
 */
@ApiTags('Example (delete me)')
@ApiBearerAuth()
@Controller('example')
export class ExampleController {
  constructor(private readonly service: ExampleService) {}

  @Get('whoami')
  @ApiOperation({ summary: 'Show the claims of the current token', description: 'Needs a valid token, no special permission.' })
  @ApiOkResponse({ schema: { example: { sub: '9eb42ccf-428f-4de0-847d-0095bc557299', staffId: 'c23a7cf2-e172-462c-8556-f6261980e72b', roles: ['DEV'], permissions: ['example.read'] } } })
  @ApiStandardErrors(401, 500)
  whoami(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  @Post('echo')
  @RequirePermission('example.write')
  @ApiOperation({ summary: 'Echo a validated body', description: 'Permission: example.write. Shows validation, business rules and the version field.' })
  @ApiOkResponse({ type: EchoResponseDto })
  @ApiStandardErrors(400, 401, 403, 422, 500)
  echo(@Body() dto: EchoRequestDto): EchoResponseDto {
    return this.service.echo(dto);
  }
}
