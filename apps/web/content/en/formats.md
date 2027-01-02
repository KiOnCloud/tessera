# 19 file formats

Tessera reads the files your app already has and writes them back the way their platform expects, up to 5 MB each.

| For | Formats |
|---|---|
| Web | Flat JSON, nested JSON, i18next JSON, YAML, flat YAML, Rails YAML |
| Apps | Flutter ARB, Android and Compose `strings.xml`, iOS `.strings` and `.stringsdict`, Xcode String Catalog, Xcode XLIFF export |
| Servers and desktop | .NET `.resx`, Java `.properties`, gettext PO |
| Translators and everyone else | XLIFF 1.2, CSV, Excel workbook |

## Plurals become one text

The plural forms of a format, such as `<plurals>` in Android, are one text with its forms in Tessera, and go back as the format writes them. Each language has the forms it needs.

```text
{count, plural, one {# file} other {# files}}
```

## Comments and order stay

`tessera pull` changes the file in your repository in place. Comments, the order of the keys and the indentation stay, so a pull request shows only what was translated.

## Nothing is lost in silence

A text that a format cannot hold is named with the reason before an import or an export. A broken file is refused with the line and the column of the mistake.

## Move between formats

A project can export any of these formats, so an Android file can become a `.strings` file for iOS. The [commands](/docs/cli) take several files of one app at once.
