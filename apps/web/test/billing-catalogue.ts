export const PLANS = [
  { id: "free", name: "Free", words: 10, credits: 2, seats: 2 },
  {
    id: "pro",
    name: "Pro",
    words: 100,
    credits: 20,
    seats: 5,
    month: "pro-month",
    year: "pro-year",
  },
  { id: "team", name: "Team", words: null, credits: 50, seats: "bought", month: "team-month" },
];
export const PACKS = [{ product: "pack-10", credits: 10 }];
export const PRODUCTS = [
  { id: "pro-month", amount: 1900 },
  { id: "pro-year", amount: 19_000 },
  { id: "team-month", amount: 850, perSeat: true },
  { id: "pack-10", amount: 500 },
];
