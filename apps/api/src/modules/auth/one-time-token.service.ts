import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/database/prisma.service.js';
import type {
  OneTimeTokenPurpose,
  Prisma,
} from '../../generated/prisma/client.js';

const MINUTE = 60 * 1000;

export const ONE_TIME_TOKEN_TTL_MS: Record<OneTimeTokenPurpose, number> = {
  EMAIL_VERIFICATION: 24 * 60 * MINUTE,
  PASSWORD_RESET: 30 * MINUTE,
  INVITATION: 7 * 24 * 60 * MINUTE,
};

/** 32 random bytes in base64url. */
export const ONE_TIME_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

@Injectable()
export class OneTimeTokenService {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns a new raw token. Any earlier one for this purpose stops working. */
  async issue(
    userId: string,
    purpose: OneTimeTokenPurpose,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const values = {
      tokenHash: this.hash(token),
      expiresAt: new Date(Date.now() + ONE_TIME_TOKEN_TTL_MS[purpose]),
      createdAt: new Date(),
    };

    await db.oneTimeToken.upsert({
      where: { userId_purpose: { userId, purpose } },
      create: { userId, purpose, ...values },
      update: values,
    });

    return token;
  }

  /** Finds a usable token without spending it. */
  async find(token: string, purpose: OneTimeTokenPurpose) {
    return this.prisma.oneTimeToken.findFirst({
      where: {
        tokenHash: this.hash(token),
        purpose,
        expiresAt: { gt: new Date() },
      },
      select: {
        userId: true,
        user: { select: { organizationId: true } },
      },
    });
  }

  /**
   * Spends the token. The conditional delete lets exactly one of several
   * concurrent callers through; the others get false.
   */
  async consume(
    tx: Prisma.TransactionClient,
    token: string,
    purpose: OneTimeTokenPurpose,
  ): Promise<boolean> {
    const { count } = await tx.oneTimeToken.deleteMany({
      where: {
        tokenHash: this.hash(token),
        purpose,
        expiresAt: { gt: new Date() },
      },
    });

    return count === 1;
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
