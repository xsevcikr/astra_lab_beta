"""Build data/space-weather.js from the CelesTrak SW-All text file (daily observed F10.7 and Ap since 1957).

usage: python3 scripts/build-space-weather.py SW-All.txt
The file is at https://celestrak.org/SpaceData/SW-All.txt and also inside the PyPI package `spaceweather` (spaceweather/data/SW-All.txt).
"""
import datetime
import pathlib
import sys

DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz'


def base36(n):
    return DIGITS[n // 36] + DIGITS[n % 36]


rows, on = [], False
for line in open(sys.argv[1]):
    if line.startswith('END OBSERVED'):
        break
    if on:
        day = datetime.date(int(line[:4]), int(line[4:7]), int(line[7:10]))
        if rows and (day - rows[0][0]).days != len(rows):
            raise SystemExit(f'gap before {day}')
        rows.append((day, round(float(line[112:118])), int(line[78:82])))   # observed F10.7, daily mean Ap
    on = on or line.startswith('BEGIN OBSERVED')

out = pathlib.Path(__file__).parent.parent / 'data' / 'space-weather.js'
head = [ln for ln in out.read_text().splitlines() if ln.startswith('//')] if out.exists() else ['// Observed space weather (F10.7, Ap), four base-36 characters a day.']
data = ''.join(base36(f) + base36(a) for _, f, a in rows)
out.write_text('\n'.join(head) + f"\nexport const SPACE_WEATHER = {{ start: '{rows[0][0]}', days: {len(rows)}, data: '{data}' }};\n")
print(f'{len(rows)} days, {rows[0][0]} to {rows[-1][0]}')
