const express = require("express");
const { scanImage } = require("./scan.controller");
const { protect } = require("../../middleware/auth.middleware");
const { authorize } = require("../../middleware/admin.middleware");
const { scanLimiter } = require("../../middleware/rateLimit.middleware");
const upload = require("../../middleware/upload.middleware"); // imageOnly: jpg/png/webp, max 5MB

const router = express.Router();
router.use(protect);

router.post("/", authorize("buyer"), scanLimiter, upload.imageOnly.single("image"), scanImage);

module.exports = router;
