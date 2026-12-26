# Offline place search

The bundled index is derived from the [GeoNames geographical database](https://www.geonames.org/), provided by GeoNames under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). The derived place data is distributed under the same license. GeoNames provides the data without a guarantee of accuracy, currency or completeness.

## Coverage and changes

The initial build used the [GeoNames daily extracts](https://download.geonames.org/export/dump/) downloaded on 2026-12-25. See the [GeoNames file descriptions](https://download.geonames.org/export/dump/readme.txt) for the source schema.

* `cities500.zip` provides worldwide coverage of populated places over 500 inhabitants and selected administrative seats. Small settlements outside Poland can be missing.
* `PL.zip` adds all Polish populated places without a population threshold, including neighbourhoods and hamlets. We exclude abandoned, historical and destroyed places (PPLQ, PPLH, PPLW) and deduplicate by GeoNames ID.
* `admin1CodesASCII.txt`, `admin2Codes.txt` and `countryInfo.txt` supply region and country labels. Polish provinces use local names. County names and, for repeated names in the same county, municipalities from `PL.zip` help distinguish villages. Where GeoNames has no matching region, the country is shown alone.
* We localize Warszawa and some Polish city spellings, keep ASCII variants, and include selected alternative names for capitals and cities of at least 100,000 people. Alternate names are search keys only. Coordinates are rounded to five decimal places.

The generator sorts normalized names into gzip-compressed prefix partitions with a shared region dictionary. The extension searches these files locally in a worker. It never sends queries to GeoNames. Type two characters in a place field and optionally narrow the search with a comma, for example `Nowa Wies, ostrolecki`. Select with the mouse or arrow keys and Enter. Escape leaves the name editable.

## Rebuild

Run from the repository root with Node.js 22 or later, curl and either Windows tar.exe or Unix unzip. No npm packages or API key are needed.

```sh
node scripts/build-geonames.js
node --test
```

Only the build script downloads source files. To reproduce a particular snapshot offline, pass a directory containing the five unmodified files listed above.

```sh
node scripts/build-geonames.js ./geonames-source
```

The generator replaces the compressed files in this directory. Keep them with the unpacked extension and reload it after regeneration.
