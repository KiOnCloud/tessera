# Texts in your web app

An app can show the published texts of a project while it runs, and the people of
the project can change a text on the page where it stands. There is a package for
React and Next.js, and a script for any other page.

Both read a [publication](feature-map.md#publishing): add one on the Publishing
page and copy its address. The address is public, so neither of them needs a key.
The publication must use a JSON format, with texts in ICU MessageFormat.

`packages/react` is under the [MIT licence](../packages/react/LICENSE), so it can
go into any app. The rest of Tessera is for noncommercial use only, under the
[PolyForm Noncommercial License](../LICENSE).

The package is not on npm yet. Until then build it in this repository with
`pnpm --filter @tessera/react run build`, pack it with `npm pack` in
`packages/react`, and install the file.

## React

```tsx
import { T, Tessera, useLanguage, useT } from "@tessera/react";
import en from "./messages/en.json";
import vi from "./messages/vi.json";

export const App = () => (
  <Tessera
    from="https://tessera.example.org/live/…"
    language="vi"
    fallback="en"
    strings={{ en, vi }}
  >
    <Checkout />
  </Tessera>
);

function Checkout() {
  const t = useT();
  return (
    <>
      <button type="submit">{t("shop.pay", { amount: 12 })}</button>
      <T id="shop.terms" components={{ terms: <a href="/terms">terms</a> }} />
    </>
  );
}
```

`strings` holds the files that your app is built with, such as those that
`tessera pull` writes. They show first, and whenever the address does not answer.
Always pass them. A file of a namespace is named `"shop/vi"`.

| Option of `<Tessera>` | Meaning |
|---|---|
| `from` | The address of the publication. Without it only `strings` show |
| `language`, `fallback` | The language to show, and the ones to try after it. `vi-VN` also tries `vi` |
| `strings` | The files of your app |
| `keep` | `false` stops the browser from keeping the last texts for the next visit |
| `editing` | `false` turns editing off. An address says where Tessera is when `from` is another host |
| `timeZone` | The time zone of dates |
| `onError` | Hears about problems. Without it they are in the console once |

`useT("shop")` reads another namespace. `t.rich` and `<T>` turn tags of a text into
your elements. A value never becomes a tag. `useLanguage()` gives the language and
`setLanguage`, which changes it when its texts have arrived.

To have keys checked by TypeScript, name your source file once:

```ts
import type en from "./messages/en.json";

declare module "@tessera/react" {
  interface Keys {
    default: typeof en;
  }
}
```

## Next.js

`@tessera/react/server` has `getT` for server components and `getStrings` for the
layout, which passes the newest texts on to `<Tessera>`. Both ask again after
`revalidate` seconds, 60 unless you say otherwise. When the address is down, a
server keeps the last texts it got, and a new one shows `strings`. A build does not
need the address to answer.

[`packages/react/examples/next-app`](../packages/react/examples/next-app) is a
complete app.

## Any other page

```html
<script
  src="https://tessera.example.org/sdk/tessera.js"
  data-from="https://tessera.example.org/live/…"
  data-language="vi"
  data-fallback="en"
></script>

<h1 data-t="shop.title">Bus tickets</h1>
<p data-t="shop.seats" data-t-values='{"count": 3}'></p>
<input data-t-placeholder="shop.search" />
```

Without `data-language` the `lang` of the page counts. `data-t-namespace` names
another namespace, and `title`, `alt` and `aria-label` work like `placeholder`.
Elements that appear later are filled too. `Tessera.t`, `Tessera.setLanguage` and
`Tessera.onChange` are there for your own scripts.

## Changing a text on the page

1. A person who manages the project adds the website on the Publishing page,
   such as `https://www.example.com`. Every other website gets nothing.
2. Hold **Alt** and point at a text: it is marked with the name of its key. Click
   it. With the keyboard press **Alt+Shift+E**; on a phone hold two fingers.
3. A window of Tessera opens. Sign in there and change the text. The rules are the
   same as on the Strings board: languages, roles and checks.
4. The page shows an approved text at once, and everyone else gets it when it is
   published, a few seconds later. A draft waits for its approval.

The page itself never holds a key or a session. It can only say which text was
pressed. What is changed happens in the window, which shows the name of the website
that asked.

A site that sends `Cross-Origin-Opener-Policy: same-origin` cannot hear from the
window. Send `same-origin-allow-popups` instead. A site with a Content Security
Policy allows the address of Tessera in `connect-src`, and in `script-src` when it
uses the script.
