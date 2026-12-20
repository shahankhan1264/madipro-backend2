const cloudinary = require("../config/cloudinary");

// Private files (prescriptions, seller licences) are uploaded to Cloudinary as type "authenticated":
// their plain URL gives "401 Unauthorized". Only a URL SIGNED with our API secret can open them, and such a
// URL is created here, at the moment an owner / admin API response is built, so it never sits in the database.
const signedUrl = ({ publicId, resourceType, format }) =>
  cloudinary.url(publicId, {
    resource_type: resourceType || "image",
    type: "authenticated",
    sign_url: true,
    secure: true,
    ...(format ? { format } : {}),
  });

// Mongoose plugin. `field` = the schema field that holds the URL (e.g. "file").
// When a document has private-file data, toJSON() replaces the stored URL with a fresh signed URL.
// Older documents without it keep the URL they already have.
const signPrivateFile = (schema, { field }) => {
  schema.add({
    privateFile: { publicId: String, resourceType: String, format: String },
  });
  const previous = schema.options.toJSON || {};
  schema.set("toJSON", {
    ...previous,
    transform(doc, ret) {
      const pf = doc.get ? doc.get("privateFile") : ret.privateFile;
      if (pf && pf.publicId) ret[field] = signedUrl(pf);
      delete ret.privateFile;
      return ret;
    },
  });
};

module.exports = { signedUrl, signPrivateFile };
