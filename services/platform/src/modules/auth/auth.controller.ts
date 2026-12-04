import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../../common/decorators/auth.decorators';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { type Actor, ClientIp, CurrentActor } from '../../common/utils/actor';
import { AuthService } from './auth.service';
import {
  ChangePasswordDto,
  LoginDto,
  LogoutDto,
  RefreshDto,
  SessionUserDto,
  TokenResponseDto,
} from './dto/auth.dto';

const device = (ua?: string) => (ua ? ua.slice(0, 200) : null);

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly service: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Log in with username and password',
    description:
      'Public. Returns an access token (accepted by every service) and a refresh token. Every attempt is recorded in login_attempt. ' +
      'After LOGIN_MAX_FAILED_ATTEMPTS wrong passwords in a row (default 5 within 15 minutes) the account is LOCKED until an admin unlocks it. ' +
      '401 reasons: BAD_CREDENTIALS, ACCOUNT_LOCKED, ACCOUNT_DISABLED, STAFF_INACTIVE.',
  })
  @ApiOkResponse({ type: TokenResponseDto })
  @ApiStandardErrors(400, 401)
  login(
    @Body() dto: LoginDto,
    @ClientIp() ip: string | null,
    @Headers('user-agent') ua?: string,
  ): Promise<TokenResponseDto> {
    return this.service.login(dto, ip, device(ua));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Get a new access token with a refresh token',
    description:
      'Public (the access token may already be expired). The refresh token is rotated: use the new one next time. ' +
      'Reusing an old refresh token ends ALL sessions of that user (theft protection). Roles and permissions are re-read. ' +
      '401 reasons: INVALID_REFRESH_TOKEN, REFRESH_TOKEN_REUSED, REFRESH_TOKEN_EXPIRED, ACCOUNT_LOCKED, ACCOUNT_DISABLED, STAFF_INACTIVE.',
  })
  @ApiOkResponse({ type: TokenResponseDto })
  @ApiStandardErrors(400, 401)
  refresh(
    @Body() dto: RefreshDto,
    @ClientIp() ip: string | null,
    @Headers('user-agent') ua?: string,
  ): Promise<TokenResponseDto> {
    return this.service.refresh(dto.refreshToken, ip, device(ua));
  }

  @Post('logout')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Log out',
    description:
      'Any logged-in user. Revokes the given refresh token, or every refresh token with allDevices=true. The access token stays valid until it expires (keep its lifetime short).',
  })
  @ApiNoContentResponse({ description: 'Logged out' })
  @ApiStandardErrors(400, 401, 422)
  logout(@Body() dto: LogoutDto, @CurrentActor() actor: Actor): Promise<void> {
    return this.service.logout(dto, actor);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Current user, roles and permissions',
    description:
      'Any logged-in user. Read fresh from the database (the token may be older).',
  })
  @ApiOkResponse({ type: SessionUserDto })
  @ApiStandardErrors(401, 404)
  me(@CurrentActor() actor: Actor): Promise<SessionUserDto> {
    return this.service.me(actor);
  }

  @Post('change-password')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Change my password',
    description:
      'Any logged-in user. Ends all refresh tokens (log in again on other devices). 422 reasons: WRONG_CURRENT_PASSWORD, PASSWORD_REUSED, WEAK_PASSWORD.',
  })
  @ApiNoContentResponse({ description: 'Password changed' })
  @ApiStandardErrors(400, 401, 404, 422)
  changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentActor() actor: Actor,
  ): Promise<void> {
    return this.service.changePassword(dto, actor);
  }
}
