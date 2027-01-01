import { Tessera } from "@tessera/react";
import { getStrings } from "@tessera/react/server";
import type { ReactNode } from "react";
import { tessera } from "../tessera";

export const revalidate = 1;

export default async function Layout({ children }: { children: ReactNode }) {
  const strings = await getStrings({ ...tessera, revalidate });
  return (
    <html lang={tessera.language}>
      <body>
        <Tessera {...tessera} strings={strings} editing={process.env.TESSERA_URL}>
          {children}
        </Tessera>
      </body>
    </html>
  );
}
