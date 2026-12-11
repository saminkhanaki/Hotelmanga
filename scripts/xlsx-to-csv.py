#!/usr/bin/env python3
"""Export one sheet of the filled data-bank workbook to a CSV that scripts/import-bank.mjs can read.

  pip install openpyxl
  python scripts/xlsx-to-csv.py hotelmanga-data-bank-templates.xlsx venue venue.csv

Sheets: venue | ticket_link | transport_route | hotel_additions
Row 1 is the header, row 2 (the REQUIRED / optional hints) is skipped, empty rows are skipped.
For hotel_additions the existing columns (name_en, city, ... home_clusters) are dropped; only hotel_id and the new columns are kept,
and only rows where at least one new column is filled are exported.
"""
import csv, sys
import openpyxl

EXISTING_HOTEL_COLS = {'name_en', 'city', 'neighbourhood', 'lat', 'lng', 'categories_now', 'price_band_now', 'home_clusters'}

def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    book, sheet, out = sys.argv[1:]
    wb = openpyxl.load_workbook(book, data_only=True)
    if sheet not in wb.sheetnames:
        sys.exit(f"No sheet '{sheet}'. Sheets: {', '.join(wb.sheetnames)}")
    ws = wb[sheet]
    rows = list(ws.iter_rows(values_only=True))
    header = [str(h).strip() if h is not None else '' for h in rows[0]]
    keep = [i for i, h in enumerate(header) if h and not (sheet == 'hotel_additions' and h in EXISTING_HOTEL_COLS)]
    n = 0
    with open(out, 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f, quoting=csv.QUOTE_ALL)
        w.writerow([header[i] for i in keep])
        for r in rows[2:]:
            cells = ['' if (r[i] is None) else (str(int(r[i])) if isinstance(r[i], float) and r[i].is_integer() else str(r[i]).strip()) for i in keep]
            if sheet == 'hotel_additions':
                if not any(c for h, c in zip([header[i] for i in keep], cells) if h not in ('hotel_id', 'status')):
                    continue
            elif not any(cells):
                continue
            w.writerow(cells); n += 1
    print(f'{n} row(s) written to {out}')

if __name__ == '__main__':
    main()
