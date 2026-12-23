const fs = require("fs");
const path = require("path");

const cloudinaryConfigured = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  return (
    CLOUDINARY_CLOUD_NAME &&
    CLOUDINARY_API_KEY &&
    CLOUDINARY_API_SECRET &&
    CLOUDINARY_CLOUD_NAME !== "your_cloud_name"
  );
};

// Returns a public URL for an uploaded multer file.
// Uses Cloudinary when credentials are set in .env, otherwise serves from /uploads.
const uploadImage = async (file, folder = "madipro") => {
  if (!file) return "";

  if (cloudinaryConfigured()) {
    const cloudinary = require("../config/cloudinary");
    const result = await cloudinary.uploader.upload(file.path, { folder, resource_type: "auto" });
    fs.unlink(file.path, () => {});
    return result.secure_url;
  }

  return `/uploads/${path.basename(file.path)}`;
};

// Same as uploadImage, but the file is PRIVATE (see utils/privateFile.js).
// Returns { url, privateFile } - save `url` in the normal field and `privateFile` in the model's privateFile field.
// Without Cloudinary (local development only) the file stays in /uploads and privateFile is null.
const uploadPrivate = async (file, folder = "madipro") => {
  if (!file) return { url: "", privateFile: null };

  if (cloudinaryConfigured()) {
    const cloudinary = require("../config/cloudinary");
    const result = await cloudinary.uploader.upload(file.path, {
      folder,
      // PDFs go up as "raw" files: Cloudinary blocks PDF delivery of "image" files by default (401 deny or ACL failure)
      resource_type: file.mimetype === "application/pdf" ? "raw" : "image",
      type: "authenticated",
    });
    fs.unlink(file.path, () => {});
    return {
      url: result.secure_url,
      privateFile: { publicId: result.public_id, resourceType: result.resource_type, format: result.format },
    };
  }

  return { url: `/uploads/${path.basename(file.path)}`, privateFile: null };
};

module.exports = uploadImage;
module.exports.uploadPrivate = uploadPrivate;
module.exports.cloudinaryConfigured = cloudinaryConfigured;
