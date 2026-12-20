require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("./config/db");

const User = require("./models/User");
const Category = require("./models/Category");
const Product = require("./models/Product");
const { hashPassword } = require("./utils/hashPassword");

const categoriesData = [
  { name: "Pain Relief", slug: "pain-relief", description: "Medicines for pain, fever and inflammation" },
  { name: "Vitamins & Supplements", slug: "vitamins-supplements", description: "Multivitamins, minerals and health supplements" },
  { name: "Skin Care", slug: "skin-care", description: "Creams, ointments and dermatology products" },
  { name: "Baby Care", slug: "baby-care", description: "Products for infants and toddlers" },
  { name: "Diabetes Care", slug: "diabetes-care", description: "Glucometers, strips and diabetes medication" },
  { name: "First Aid", slug: "first-aid", description: "Bandages, antiseptics and first aid essentials" },
];

// price/stock/unit/requiresPrescription per product; category matched by name below
const productsData = [
  { name: "Paracetamol 500mg", brand: "Crocin", category: "Pain Relief", price: 30, stock: 200, unit: "Strip of 10 tablets", description: "Effective relief from fever and mild to moderate pain.", requiresPrescription: false },
  { name: "Ibuprofen 400mg", brand: "Brufen", category: "Pain Relief", price: 45, stock: 150, unit: "Strip of 10 tablets", description: "Reduces pain, swelling and inflammation.", requiresPrescription: false },
  { name: "Diclofenac Gel", brand: "Voveran", category: "Pain Relief", price: 95, stock: 80, unit: "30g tube", description: "Topical gel for muscle and joint pain relief.", requiresPrescription: false },

  { name: "Vitamin C 500mg", brand: "Limcee", category: "Vitamins & Supplements", price: 60, stock: 300, unit: "Bottle of 30 tablets", description: "Boosts immunity and supports skin health.", requiresPrescription: false },
  { name: "Multivitamin Tablets", brand: "Revital H", category: "Vitamins & Supplements", price: 220, stock: 120, unit: "Bottle of 30 capsules", description: "Daily multivitamin for energy and overall wellness.", requiresPrescription: false },
  { name: "Vitamin D3 60K", brand: "Uprise D3", category: "Vitamins & Supplements", price: 130, stock: 90, unit: "4 sachets", description: "Weekly vitamin D3 supplement for bone health.", requiresPrescription: false },

  { name: "Moisturizing Lotion", brand: "Cetaphil", category: "Skin Care", price: 450, stock: 60, unit: "200ml bottle", description: "Gentle daily moisturizer for sensitive skin.", requiresPrescription: false },
  { name: "Sunscreen SPF 50", brand: "Neutrogena", category: "Skin Care", price: 550, stock: 70, unit: "50g tube", description: "Broad spectrum sun protection for daily use.", requiresPrescription: false },
  { name: "Acne Gel", brand: "Clindac A", category: "Skin Care", price: 180, stock: 40, unit: "15g tube", description: "Topical gel for treating acne breakouts.", requiresPrescription: true },

  { name: "Baby Diapers (M)", brand: "Pampers", category: "Baby Care", price: 499, stock: 100, unit: "Pack of 44", description: "Soft and absorbent diapers for babies 6-11kg.", requiresPrescription: false },
  { name: "Baby Lotion", brand: "Johnson's", category: "Baby Care", price: 210, stock: 85, unit: "200ml bottle", description: "Gentle moisturizing lotion for baby's skin.", requiresPrescription: false },

  { name: "Glucometer Device", brand: "Accu-Chek", category: "Diabetes Care", price: 1199, stock: 25, unit: "1 device", description: "Blood glucose monitoring device with digital display.", requiresPrescription: false },
  { name: "Glucose Test Strips", brand: "Accu-Chek", category: "Diabetes Care", price: 699, stock: 50, unit: "Pack of 50 strips", description: "Test strips compatible with Accu-Chek glucometers.", requiresPrescription: false },
  { name: "Metformin 500mg", brand: "Glycomet", category: "Diabetes Care", price: 40, stock: 100, unit: "Strip of 10 tablets", description: "Oral medication to control blood sugar levels.", requiresPrescription: true },

  { name: "Antiseptic Liquid", brand: "Dettol", category: "First Aid", price: 110, stock: 150, unit: "200ml bottle", description: "Multipurpose antiseptic for wound cleaning.", requiresPrescription: false },
  { name: "Adhesive Bandages", brand: "Band-Aid", category: "First Aid", price: 55, stock: 200, unit: "Box of 20", description: "Sterile adhesive bandages for minor cuts.", requiresPrescription: false },
];

const usersData = [
  { name: "Admin User", email: "admin@madipro.com", password: "admin123", role: "admin", phone: "9999900000" },
  { name: "Amit Seller", email: "seller@madipro.com", password: "seller123", role: "seller", storeName: "Amit Medical Store", phone: "9888800000" },
  { name: "Neha Seller", email: "seller2@madipro.com", password: "seller123", role: "seller", storeName: "Neha HealthMart", phone: "9888811111" },
  { name: "Rahul Sharma", email: "rahul@test.com", password: "test1234", role: "buyer", phone: "9876543210" },
  { name: "Priya Verma", email: "priya@test.com", password: "test1234", role: "buyer", phone: "9876500000" },
];

const seedData = async () => {
  try {
    await connectDB();

    console.log("Clearing existing demo collections...");
    await User.deleteMany({});
    await Category.deleteMany({});
    await Product.deleteMany({});

    console.log("Inserting categories...");
    const insertedCategories = await Category.insertMany(categoriesData);
    const categoryMap = {};
    insertedCategories.forEach((cat) => {
      categoryMap[cat.name] = cat._id;
    });

    console.log("Inserting products...");
    console.log("Inserting users...");
    const usersToInsert = await Promise.all(
      usersData.map(async (u) => ({
        ...u,
        password: await hashPassword(u.password),
      }))
    );
    const insertedUsers = await User.insertMany(usersToInsert);
    const sellers = insertedUsers.filter((u) => u.role === "seller");

    console.log("Inserting products...");
    // alternate demo products between the demo sellers
    const productsToInsert = productsData.map((p, i) => ({
      ...p,
      category: categoryMap[p.category],
      seller: sellers[i % sellers.length]._id,
    }));
    await Product.insertMany(productsToInsert);

    console.log("\n✅ Demo data seeded successfully!");
    console.log(`   - ${insertedCategories.length} categories`);
    console.log(`   - ${productsToInsert.length} products`);
    console.log(`   - ${usersToInsert.length} users`);
    console.log("\nDemo login credentials:");
    console.log("   Admin  -> admin@madipro.com / admin123");
    console.log("   Seller -> seller@madipro.com / seller123");
    console.log("   Seller -> seller2@madipro.com / seller123");
    console.log("   Buyer  -> rahul@test.com / test1234");
    console.log("   Buyer  -> priya@test.com / test1234");

    process.exit(0);
  } catch (error) {
    console.error("❌ Seeding failed:", error.message);
    process.exit(1);
  }
};

seedData();
