import type { Bill } from "../src/split.ts";

/** What the example photo on the page says, web/public/bill.jpg. */
export const hotel: Bill = {
  shop: "Mudra Bhojanalay", category: "food", day: "2026-12-25", total: 1281, charges: 61,
  lines: [
    { name: "Paneer Tikka", count: 2, amount: 560 }, { name: "Veg Biryani", count: 1, amount: 260 }, { name: "Butter Roti", count: 4, amount: 160 },
    { name: "Puranpoli", count: 1, amount: 90 }, { name: "Masala Taak", count: 3, amount: 150 },
  ],
};
