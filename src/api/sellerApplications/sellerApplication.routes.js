const express = require("express");
const { apply, getMine, getAll, review } = require("./sellerApplication.controller");
const { protect } = require("../../middleware/auth.middleware");
const { authorize, isAdmin } = require("../../middleware/admin.middleware");
const upload = require("../../middleware/upload.middleware"); // jpg/png/webp + PDF, max 5MB
const { applyLimiter } = require("../../middleware/rateLimit.middleware");

const router = express.Router();
router.use(protect);

router.post("/", authorize("buyer"), applyLimiter, upload.single("document"), apply);
router.get("/mine", authorize("buyer"), getMine);

router.get("/", isAdmin, getAll);
router.patch("/:id/review", isAdmin, review);

module.exports = router;
