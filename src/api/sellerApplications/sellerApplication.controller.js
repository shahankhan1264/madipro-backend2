const fs = require("fs");
const mongoose = require("mongoose");
const SellerApplication = require("../../models/SellerApplication");
const User = require("../../models/User");
const { uploadPrivate } = require("../../utils/uploadImage");
const sendEmail = require("../../utils/sendEmail");
const { notify, notifyAdmins } = require("../../utils/notify");

const text = (v) => (typeof v === "string" ? v.trim() : "");

// an uploaded file is useless when the form is rejected: remove it from the disk
const discard = (file) => file && fs.unlink(file.path, () => {});

// @route POST /api/seller-applications   (buyer; multipart: "document" file + text fields)
const apply = async (req, res, next) => {
  try {
    const storeName = text(req.body.storeName);
    const phone = text(req.body.phone);
    const address = text(req.body.address);
    const drugLicenseNo = text(req.body.drugLicenseNo);
    const gstNo = text(req.body.gstNo).toUpperCase();
    const description = text(req.body.description);

    const fail = (message) => {
      discard(req.file);
      return res.status(400).json({ success: false, message });
    };

    if (storeName.length < 3 || storeName.length > 80) return fail("Store name must be 3 to 80 characters");
    if (!/^[0-9+\-\s]{8,15}$/.test(phone)) return fail("Please enter a valid phone number");
    if (address.length < 10) return fail("Please enter the full store address");
    if (drugLicenseNo.length < 5) return fail("Please enter your drug licence number");
    if (gstNo && !/^[0-9A-Z]{15}$/.test(gstNo)) return fail("GST number must be 15 letters/digits (or leave it empty)");
    if (description.length > 500) return fail("Description is too long (max 500 characters)");
    if (!req.file) return fail("Please attach a photo or PDF of your drug licence");

    if (await SellerApplication.exists({ user: req.user._id, status: "pending" })) {
      return fail("You already have an application under review");
    }

    const { url: document, privateFile } = await uploadPrivate(req.file, "madipro/seller-documents");

    let application;
    try {
      application = await SellerApplication.create({
        user: req.user._id,
        storeName,
        phone,
        address,
        drugLicenseNo,
        gstNo,
        description,
        document,
        privateFile,
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(400).json({ success: false, message: "You already have an application under review" });
      }
      throw err;
    }

    await notifyAdmins({
      type: "seller_application",
      title: "New seller application",
      message: `${req.user.name} wants to sell as "${storeName}"`,
      link: "/admin/seller-applications",
    });

    res.status(201).json({ success: true, application });
  } catch (error) {
    discard(req.file);
    next(error);
  }
};

// @route GET /api/seller-applications/mine   (buyer: own applications, newest first)
const getMine = async (req, res, next) => {
  try {
    const applications = await SellerApplication.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(10);
    res.status(200).json({ success: true, applications });
  } catch (error) {
    next(error);
  }
};

// @route GET /api/seller-applications?status=   (admin: all)
const getAll = async (req, res, next) => {
  try {
    const query = {};
    if (["pending", "approved", "rejected"].includes(req.query.status)) query.status = req.query.status;
    const applications = await SellerApplication.find(query)
      .populate("user", "name email phone role")
      .sort({ createdAt: -1 })
      .limit(200);
    res.status(200).json({ success: true, applications });
  } catch (error) {
    next(error);
  }
};

// @route PATCH /api/seller-applications/:id/review   body: { status: "approved"|"rejected", remark? }   (admin)
const review = async (req, res, next) => {
  try {
    const { id } = req.params;
    const status = text(req.body.status);
    const remark = text(req.body.remark).slice(0, 300);

    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid application" });
    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({ success: false, message: "Status must be approved or rejected" });
    }
    if (status === "rejected" && !remark) {
      return res.status(400).json({ success: false, message: "Please write the reason for rejection" });
    }

    const found = await SellerApplication.findById(id);
    if (!found) return res.status(404).json({ success: false, message: "Application not found" });
    if (found.status !== "pending") {
      return res.status(409).json({ success: false, message: `This application is already ${found.status}` });
    }

    const user = await User.findById(found.user);
    if (status === "approved") {
      if (!user) return res.status(400).json({ success: false, message: "This user no longer exists" });
      if (user.role !== "buyer") {
        return res.status(400).json({ success: false, message: `This user is already a ${user.role}` });
      }
      if (user.isBanned) return res.status(400).json({ success: false, message: "This user is banned" });
    }

    // claim the review first, so two admins can not decide the same application twice
    const application = await SellerApplication.findOneAndUpdate(
      { _id: id, status: "pending" },
      {
        status,
        adminRemark: status === "rejected" ? remark : "",
        reviewedBy: req.user._id,
        reviewedAt: new Date(),
      },
      { new: true }
    );
    if (!application) return res.status(409).json({ success: false, message: "Someone else just reviewed this application" });

    if (status === "approved") {
      try {
        user.role = "seller";
        user.storeName = application.storeName;
        if (!user.phone) user.phone = application.phone;
        if (application.description && !user.bio) user.bio = application.description;
        await user.save({ validateBeforeSave: false });
      } catch (err) {
        // could not upgrade the account: put the application back so it can be tried again
        await SellerApplication.updateOne({ _id: id }, { status: "pending", adminRemark: "", $unset: { reviewedBy: 1, reviewedAt: 1 } });
        throw err;
      }
    }

    // tell the applicant (never breaks the review)
    if (user) {
      await notify(user._id, {
        type: "seller_application",
        title: status === "approved" ? "Your store is approved 🎉" : "Your seller application needs changes",
        message: status === "approved" ? `${application.storeName} is now live as a seller. Log in again to open your dashboard and add products.` : `${remark} You can fix this and apply again.`,
        link: status === "approved" ? "/seller" : "/become-seller",
      });
      sendEmail({
        to: user.email,
        subject: status === "approved" ? "Your Madipro seller application is approved" : "Action needed on your Madipro seller application",
        text:
          status === "approved"
            ? `Hi ${user.name},\n\nGood news! Your application for "${application.storeName}" is approved. Log in again and open your seller dashboard to add products.`
            : `Hi ${user.name},\n\nWe could not approve your seller application.\nReason: ${remark}\n\nYou can fix this and apply again from your account.`,
      }).catch((err) => console.error("seller application email failed:", err.message));
    }

    res.status(200).json({ success: true, application });
  } catch (error) {
    next(error);
  }
};

module.exports = { apply, getMine, getAll, review };