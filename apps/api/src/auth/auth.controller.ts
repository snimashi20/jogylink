import { Body, Controller, Get, HttpCode, Inject, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  ChangeOwnPasswordSchema,
  LoginRequestSchema,
  UpdateOwnProfileSchema,
  type ChangeOwnPassword,
  type LoginRequest,
  type LoginResponse,
  type UpdateOwnProfile,
  type User,
} from '@jogylink/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService } from './auth.service';
import type { AuthUser } from './auth.types';
import { CurrentUser, Public } from './decorators';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  login(
    @Body(new ZodValidationPipe(LoginRequestSchema)) body: LoginRequest,
    @Req() req: Request,
  ): Promise<LoginResponse> {
    return this.auth.login(body.username, body.password, req.ip ?? 'unknown');
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<User> {
    return this.auth.getProfile(user.id);
  }

  /** Any signed-in user may rename themselves. */
  @Patch('me')
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(UpdateOwnProfileSchema)) body: UpdateOwnProfile,
  ): Promise<User> {
    return this.auth.updateOwnProfile(user.id, body);
  }

  /** Any signed-in user may change their own password, if they know the current one. */
  @Post('me/password')
  @HttpCode(204)
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(ChangeOwnPasswordSchema)) body: ChangeOwnPassword,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.changeOwnPassword(user.id, body, req.ip ?? 'unknown');
  }
}
