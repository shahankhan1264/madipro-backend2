const jwt = require("jsonwebtoken");

// Cookie options in one place, so logout can clear the cookie with exactly the same settings.
// SAMESITE in .env:  "strict" (default, same domain)  or  "none" (frontend and backend on different domains)
const cookieOptions = () => {
  const sameSite = (process.env.COOKIE_SAMESITE || "strict").toLowerCase();
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction || sameSite === "none", // "none" is only allowed over https
    sameSite,
  };
};

// Creates a JWT for a given user id and sets it as an httpOnly cookie on the response
const generateToken = (res, userId) => {
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });

  const cookieExpiryDays = Number(process.env.COOKIE_EXPIRES_DAYS) || 7;

  res.cookie("token", token, {
    ...cookieOptions(),
    maxAge: cookieExpiryDays * 24 * 60 * 60 * 1000,
  });

  return token;
};

module.exports = generateToken;
module.exports.cookieOptions = cookieOptions;
