# 0037: Flags that come with the app, as pictures with random names

Status: accepted when merged (2027-01-01)

## Context

The flags of the map's 197 countries come with the app. Their shape must be right, and no address may tell the country.

## Decision

**Source:** [country-flags](https://github.com/hampusborgos/country-flags) at `c09927e637` (2026-03-10), with four files from Wikimedia Commons in place of its own. All 197 files were compared with Commons on 2027-01-01, as pictures and by proportions.

| From Commons | Why |
|---|---|
| [Kyrgyzstan](https://commons.wikimedia.org/wiki/File:Flag_of_Kyrgyzstan.svg) | straight rays since 2023-12-26 |
| [North Korea](https://commons.wikimedia.org/wiki/File:Flag_of_North_Korea_(2026–present).svg) | 20:33 since 2026-03-23, was 1:2 |
| [Oman](https://commons.wikimedia.org/wiki/File:Flag_of_Oman.svg) | 4:7 since 2004, was 1:2 |
| [Cape Verde](https://commons.wikimedia.org/wiki/File:Flag_of_Cape_Verde_(3-2).svg) | 2:3 in the government's guide of 2009 |

Dates and proportions are from Wikipedia's articles on these flags. Right already: Syria (2025), Mauritania (2017), and Honduras, dark blue again since 2026-01-27.

**Licence:** country-flags says public domain, and has no licence file. So are three of the four; Oman's asks for attribution ([OGL-om](https://www.oman.om/en/home-footer-level/faq/open-government-licence-oman)), which `hosting/NOTICE` gives.

**Afghanistan** has the flag of 2013, as the Taliban's government is mostly unrecognised (the user agreed, 2027-01-02).

**Form:** a script makes each a lossless WebP, 1600 pixels on the longer side: 3.3 MB in all, at most 130 kB each. For the host it is a block of its own; stored, it is a `media` block of the `kind` `flag`, whose `file` is a random UUID, made once for each country and then kept. nginx serves it beside the uploads.

## Alternatives

- **flag-icons 7.10.0** (MIT) is newer, but every flag is redrawn to 4:3 or 1:1: Switzerland, Qatar and Belgium are wrong.
- **All from Commons:** files change daily. Somalia's blue was changed the day before.
- **SVG:** 1 MB compressed and always sharp, but titles inside name countries, and [Safari draws some wrongly](https://github.com/lipis/flag-icons/issues/1326).
- **Stored as a `flag` block with the country's id:** every way out of the server would have to hide it.
- **New addresses for each game:** whoever can look up an address can as well look up the picture.

## Consequences

- Who reads the repository, or logs in, can tell which address is whose.
- A changed flag keeps its address: it reaches all questions and the history within a day.
- Someone must notice that a flag has changed.
