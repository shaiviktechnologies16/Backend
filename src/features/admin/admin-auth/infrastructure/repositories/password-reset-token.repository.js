import { IsNull } from "typeorm";

export class PasswordResetTokenRepository {
  constructor(dataSource) {
    this.repository = dataSource.getRepository("PasswordResetToken");
  }

  async invalidateForUser(userId) {
    await this.repository.update(
      { user: { id: userId }, usedAt: IsNull() },
      { usedAt: new Date() },
    );
  }

  async create({ userId, tokenHash, portal, expiresAt }) {
    return this.repository.save(
      this.repository.create({
        user: { id: userId },
        tokenHash,
        portal,
        expiresAt,
      }),
    );
  }

  async findValid(tokenHash) {
    return this.repository.findOne({
      where: { tokenHash, usedAt: IsNull() },
      relations: { user: true },
    });
  }

  async consume(id) {
    const result = await this.repository.update(
      { id, usedAt: IsNull() },
      { usedAt: new Date() },
    );
    return result.affected === 1;
  }
}
