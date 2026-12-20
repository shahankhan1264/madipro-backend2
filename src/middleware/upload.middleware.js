const multer = require("multer");
const path = require("path");

// Store files temporarily on disk in /uploads before pushing to Cloudinary
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, "../../uploads"));
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, `${uniqueSuffix}${path.extname(file.originalname)}`);
  },
});

// a rejected file is the user's mistake: answer 400, not 500
const badFile = (msg) => Object.assign(new Error(msg), { statusCode: 400 });

const fileFilter = (req, file, cb) => {
  const allowedTypes = ["image/jpeg", "image/png", "image/jpg", "image/webp", "application/pdf"];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(badFile("Only image (jpg/png/webp) or PDF files are allowed"), false);
  }
};

// Product images are images only (no PDFs)
const imageFilter = (req, file, cb) => {
  if (["image/jpeg", "image/png", "image/jpg", "image/webp"].includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(badFile("Only jpg/png/webp images are allowed"), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

upload.imageOnly = multer({ storage, fileFilter: imageFilter, limits: { fileSize: 5 * 1024 * 1024 } });

module.exports = upload;
