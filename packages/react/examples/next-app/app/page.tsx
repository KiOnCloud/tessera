import { getT } from "@tessera/react/server";
import { tessera } from "../tessera";
import { Checkout } from "./checkout";

export default async function Page() {
  const t = await getT({ ...tessera, revalidate: 1 });
  return (
    <main>
      <h1>{t("shop.title")}</h1>
      <p>{t("shop.seats", { count: 3 })}</p>
      <Checkout />
    </main>
  );
}
