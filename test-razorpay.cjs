const Razorpay = require("razorpay");

const rzp = new Razorpay({
  key_id: "PASTE_KEY_ID_HERE",
  key_secret: "PASTE_KEY_SECRET_HERE",
});

rzp.orders
  .create({ amount: 100, currency: "INR", receipt: "test1" })
  .then((o) => console.log("KEYS OK, order id:", o.id))
  .catch((e) => console.log("KEYS FAILED:", e.error || e));