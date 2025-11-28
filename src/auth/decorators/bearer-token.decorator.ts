import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * Extract the Bearer token from the Authorization header
 */
export const BearerToken = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }

    return undefined;
  },
);
