const express = require("express");
const { getStats, getUsers, createSeller, setBan, deleteUser } = require("./admin.controller");
const { protect } = require("../../middleware/auth.middleware");
const { isAdmin } = require("../../middleware/admin.middleware");
const { getDashboard, listProducts, getOrders } = require("./adminExtra.controller");

const router = express.Router();

// Everything under /api/admin is admin-only
router.use(protect, isAdmin);

router.get("/stats", getStats);
router.get("/users", getUsers);
router.post("/sellers", createSeller);
router.patch("/users/:id/ban", setBan);
router.delete("/users/:id", deleteUser);
router.get("/dashboard", getDashboard);
router.get("/products", listProducts);
router.get("/orders", getOrders);

module.exports = router;
