// One place for the password rule (register, change password, reset password, admin creates a seller).
const MIN_PASSWORD_LENGTH = 8;

// returns an error message, or null when the password is fine
const passwordError = (password) => {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (password.length > 72) return "Password must be at most 72 characters"; // bcrypt ignores everything after 72 bytes
  return null;
};

module.exports = { MIN_PASSWORD_LENGTH, passwordError };
