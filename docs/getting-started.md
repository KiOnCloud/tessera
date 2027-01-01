# Getting started

From an empty account to translated texts in your app. You need an account on a
Tessera server: an invitation to the hosted service, or
[a server of your own](self-hosting.md).

## 1. Make a project

A workspace holds the data of one team, and a project the texts of one app. Under
**New project**, give the app a name, the language its texts are written in, the
languages you want, and the file format it uses.

## 2. Bring in your texts

On the **Files** page, drop the file with the source texts. The preview shows what
will be added before anything is saved. Have you translated before? Import those files
too: choose their language, and import them as approved when they are final.

With a terminal, the same is two commands in your repository:

```sh
npx tessera init
npx tessera push
```

[The tessera command](cli.md) explains how to install it, how to log in, and every option.

## 3. Translate

The **Strings** board shows each key with one tile for each language. Open a tile and
write the translation, or choose **Draft with AI** when your server has that on. The
checks say at once when a placeholder is missing.

Somebody else translates? Invite them on the **Team** page with the languages they
work in. They need a browser and nothing else.

## 4. Approve

Only approved texts are final. Approve a translation in the editor, or select many on
the board and approve them together.

## 5. Put them into your app

Choose one way, or both:

- **Files in the repository.** `npx tessera pull` writes the translations into the
  files of your app. [A pipeline](cli.md#github-actions) can do it every night.
- **An address.** Add one on the **Publishing** page, and the app reads its texts while
  it runs. [Texts in your web app](react.md) shows how for React, Next.js and other pages.
