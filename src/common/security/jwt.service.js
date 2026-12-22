import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import envConfig from "../../config/env.config.js";

export class JwtService {
  generateAccessToken(payloadData) {
    if (!payloadData || typeof payloadData !== "object") {
      throw new Error("INVALID_JWT_PAYLOAD_STRUCTURE");
    }

    return jwt.sign({ ...payloadData, tokenType: "access" }, envConfig.jwt.secret, {
      algorithm: "HS256",
      expiresIn: envConfig.jwt.accessExpiresIn,
    });
  }

  generateRefreshToken(payloadData) {
    if (!payloadData || typeof payloadData !== "object") {
      throw new Error("INVALID_JWT_PAYLOAD_STRUCTURE");
    }

    return jwt.sign({ ...payloadData, tokenType: "refresh" }, envConfig.jwt.secret, {
      algorithm: "HS256",
      expiresIn: envConfig.jwt.refreshExpiresIn,
    });
  }

  verifyAccessToken(accessTokenString) {
    if (!accessTokenString || typeof accessTokenString !== "string") {
      throw new Error("INVALID_ACCESS_TOKEN_STRING");
    }

    const decodedAccessTokenPayload = jwt.verify(
      accessTokenString,
      envConfig.jwt.secret,
      {
        algorithms: ["HS256"],
      },
    );

    if (
      !decodedAccessTokenPayload ||
      typeof decodedAccessTokenPayload !== "object" ||
      Array.isArray(decodedAccessTokenPayload)
    ) {
      throw new Error("MALFORMED_JWT_PAYLOAD_STRUCTURE");
    }

    if (decodedAccessTokenPayload.tokenType && decodedAccessTokenPayload.tokenType !== "access") {
      if (decodedAccessTokenPayload.tokenType === "refresh") {
        throw new Error("REFRESH_TOKEN_NOT_ALLOWED_AS_ACCESS_TOKEN");
      }
      throw new Error("INVALID_ACCESS_TOKEN_TYPE");
    }

    return decodedAccessTokenPayload;
  }

  verifyRefreshToken(refreshTokenString) {
    if (!refreshTokenString || typeof refreshTokenString !== "string") {
      throw new Error("INVALID_REFRESH_TOKEN_STRING");
    }

    const decodedRefreshTokenPayload = jwt.verify(
      refreshTokenString,
      envConfig.jwt.secret,
      {
        algorithms: ["HS256"],
      },
    );

    if (
      !decodedRefreshTokenPayload ||
      typeof decodedRefreshTokenPayload !== "object" ||
      Array.isArray(decodedRefreshTokenPayload)
    ) {
      throw new Error("MALFORMED_JWT_PAYLOAD_STRUCTURE");
    }

    if (decodedRefreshTokenPayload.tokenType && decodedRefreshTokenPayload.tokenType !== "refresh") {
      if (decodedRefreshTokenPayload.tokenType === "access") {
        throw new Error("ACCESS_TOKEN_NOT_ALLOWED_AS_REFRESH_TOKEN");
      }
      throw new Error("INVALID_REFRESH_TOKEN_TYPE");
    }

    return decodedRefreshTokenPayload;
  }

  generateTwoFactorChallengeToken({ userId, email, portal = "PLATFORM", authTime = null }) {
    if (!userId) {
      throw new Error("INVALID_2FA_CHALLENGE_PAYLOAD");
    }
    return jwt.sign(
      {
        userId,
        email: email || undefined,
        portal,
        tokenType: "2fa_challenge",
        purpose: "admin_2fa_login",
        jti: crypto.randomUUID(),
        authTime: authTime ?? Math.floor(Date.now() / 1000),
      },
      envConfig.jwt.secret,
      {
        algorithm: "HS256",
        expiresIn: "5m",
      },
    );
  }

  verifyTwoFactorChallengeToken(challengeTokenString) {
    if (!challengeTokenString || typeof challengeTokenString !== "string") {
      throw new Error("INVALID_2FA_CHALLENGE_TOKEN");
    }
    const decoded = jwt.verify(challengeTokenString, envConfig.jwt.secret, {
      algorithms: ["HS256"],
    });
    if (
      !decoded ||
      typeof decoded !== "object" ||
      Array.isArray(decoded) ||
      decoded.tokenType !== "2fa_challenge" ||
      decoded.purpose !== "admin_2fa_login" ||
      !decoded.jti ||
      !decoded.userId
    ) {
      throw new Error("INVALID_2FA_CHALLENGE_TOKEN");
    }
    return decoded;
  }
}
