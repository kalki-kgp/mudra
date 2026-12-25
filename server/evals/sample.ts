import { addDays, type Entry } from "../src/ledger.ts";

/** Seven weeks of an ordinary life in Hyderabad, always ending today. */
export function sample(today: string): Entry[] {
  const out: Entry[] = [];
  const add = (ago: number, title: string, amount: number, category: Entry["category"], over: Partial<Entry> = {}) =>
    out.push({ day: addDays(today, -ago), kind: "spent", title, amount, category, people: [], heads: null, my_share: null, ...over });
  const who = (name: string) => [{ name, share: null }];
  const date = Number(today.slice(8));
  add(date - 1, "Salary", 62000, "salary", { kind: "received" });
  add(date - 1 + 30, "Salary", 62000, "salary", { kind: "received" });
  add(date - 1, "Rent", 14000, "rent");
  add(date - 1 + 30, "Rent", 14000, "rent");
  for (let d = 0; d < 49; d++) {
    if (d % 2 === 0) add(d, "Auto", 60 + ((d * 7) % 5) * 15, "transport");
    if (d % 3 === 0) add(d, "Swiggy", (d < 21 ? 320 : 210) + ((d * 11) % 7) * 20, "food");
    if (d % 4 === 1) add(d, "Tea", 40, "food");
    if (d % 7 === 2) add(d, "Groceries", 780 + ((d * 13) % 5) * 60, "groceries");
    if (d % 10 === 5) add(d, "Petrol", 500, "transport");
  }
  add(3, "Dinner", 1800, "food", { kind: "split", people: [{ name: "Rahul", share: null }, { name: "Priya", share: null }] });
  add(8, "Loan", 2500, "other", { kind: "lent", people: who("Amit") });
  add(12, "Movie", 600, "entertainment", { kind: "they_paid", people: who("Sagar") });
  add(35, "Shoes", 2800, "shopping");
  return out.filter((e) => e.day <= today).sort((a, b) => (a.day < b.day ? -1 : 1));
}
