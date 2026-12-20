// Role guards. Must be used AFTER auth.middleware's `protect`, since they rely on req.user.

// authorize("seller", "admin") -> only those roles may continue
const authorize = (...roles) => (req, res, next) => {
  if (req.user && roles.includes(req.user.role)) return next();
  return res
    .status(403)
    .json({ success: false, message: `Access denied. Allowed roles: ${roles.join(", ")}` });
};

const isAdmin = authorize("admin");
const isSeller = authorize("seller");
const isSellerOrAdmin = authorize("seller", "admin");

module.exports = { authorize, isAdmin, isSeller, isSellerOrAdmin };
