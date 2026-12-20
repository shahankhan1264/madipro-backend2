const mongoose = require("mongoose");
const { signPrivateFile } = require("../utils/privateFile");

const prescriptionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    file: { type: String, required: true }, // Cloudinary URL or /uploads/... path
    fileType: { type: String, enum: ["image", "pdf"], default: "image" },
    originalName: { type: String },
    note: { type: String, trim: true, maxlength: 500 }, // buyer's note (patient name, medicines needed...)
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    adminRemark: { type: String, trim: true }, // reason when rejected
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },

    // ---- filled automatically by the AI reader (a helper only - admin still approves) ----
    ai: {
      status: { type: String, enum: ["done", "failed", "skipped"], default: "skipped" },
      isPrescription: { type: Boolean },
      legible: { type: Boolean },
      doctorName: String,
      patientName: String,
      hasDoctorSignatureOrStamp: Boolean,
      notes: String,
      medicines: [
        {
          _id: false,
          name: String,
          strength: String,
          form: String,
          dosage: String,
          confidence: { type: String, enum: ["high", "medium", "low"] },
        },
      ],
    },
    // for every medicine read from the image: our products that look like a match
    matches: [
      {
        _id: false,
        medicine: String,
        products: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
      },
    ],
  },
  { timestamps: true }
);

prescriptionSchema.plugin(signPrivateFile, { field: "file" });

module.exports = mongoose.model("Prescription", prescriptionSchema);
