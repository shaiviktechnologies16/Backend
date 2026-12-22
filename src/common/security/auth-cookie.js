export const ACCESS_TOKEN_COOKIE = "shaivik_access_token";
export const REFRESH_TOKEN_COOKIE = "shaivik_refresh_token";
export const TWO_FACTOR_CHALLENGE_COOKIE = "shaivik_2fa_challenge";

const authCookieSameSite = () =>
  process.env.AUTH_COOKIE_SAMESITE ||
  (process.env.NODE_ENV === "production" ? "none" : "lax");

const cookieOptions = (maxAge) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: authCookieSameSite(),
  path: "/",
  maxAge,
});

export const setTwoFactorChallengeCookie = (res, challengeToken) => {
  res.cookie(
    TWO_FACTOR_CHALLENGE_COOKIE,
    challengeToken,
    cookieOptions(5 * 60 * 1000),
  );
};

export const clearTwoFactorChallengeCookie = (res) => {
  res.clearCookie(TWO_FACTOR_CHALLENGE_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: authCookieSameSite(),
    path: "/",
  });
};

export const setAuthCookies = (res, accessToken, refreshToken) => {
  res.cookie(
    ACCESS_TOKEN_COOKIE,
    accessToken,
    cookieOptions(Number(process.env.AUTH_ACCESS_COOKIE_MAX_AGE_MS || 60 * 60 * 1000)),
  );
  res.cookie(
    REFRESH_TOKEN_COOKIE,
    refreshToken,
    cookieOptions(Number(process.env.AUTH_REFRESH_COOKIE_MAX_AGE_MS || 7 * 24 * 60 * 60 * 1000)),
  );
};

export const clearAuthCookies = (res) => {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: authCookieSameSite(),
    path: "/",
  };

  res.clearCookie(ACCESS_TOKEN_COOKIE, options);
  res.clearCookie(REFRESH_TOKEN_COOKIE, options);
};

export const parseCookieHeader = (header = "") =>
  header.split(";").reduce((cookies, part) => {
    const separator = part.indexOf("=");
    if (separator < 0) return cookies;

    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (!name) return cookies;

    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
    return cookies;
  }, {});

export const getCookie = (req, name) => {
  const cookieHeader =
    req.headers?.cookie || req.headers?.Cookie || req.get?.("cookie") || "";

  return parseCookieHeader(cookieHeader)[name];
};
