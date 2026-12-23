"""Independent cross-check values (3.0): other people's codes and data compute the same quantities as ASTRA LAB, and tests/crosscheck.test.js compares them.

Nothing here reads or runs ASTRA LAB code. Used:
  pyerfa       the IAU's SOFA routines (Earth orientation, full IAU 2006/2000A model)
  ussa1976     U.S. Standard Atmosphere 1976
  pymsis       the original NRLMSISE-00 Fortran of the Naval Research Laboratory
  jplephem     JPL DE421 kernel (from skyfield-data), an older ephemeris than the DE440 inside ASTRA LAB
  scipy        DOP853 integrator (order 8, tolerance 1e-12) for the two orbits

usage: pip install pyerfa ussa1976 pymsis jplephem skyfield-data scipy && python3 scripts/crosscheck.py
"""
import json
import pathlib

import erfa
import numpy as np
import pymsis
import ussa1976
from jplephem.spk import SPK
from scipy.integrate import solve_ivp
from skyfield_data import get_skyfield_data_path

J2000, DAY = 2451545.0, 86400.0
MU_E, MU_M, MU_S = 3.986004418e14, 4.9028e12, 1.32712440018e20   # the constants under test are the same, the code is not
RE, J2, J3, J4 = 6378137.0, 1.08263e-3, -2.5327e-6, -1.6196e-6
kernel = SPK.open(str(pathlib.Path(get_skyfield_data_path()) / 'de421.bsp'))


def moon(t):   # m, equatorial J2000 axes, from the Earth's centre
    jd = J2000 + t / DAY
    return (kernel[3, 301].compute(jd) - kernel[3, 399].compute(jd))[:3] * 1e3


def sun(t):
    jd = J2000 + t / DAY
    return (kernel[0, 10].compute(jd) - kernel[0, 3].compute(jd) - kernel[3, 399].compute(jd))[:3] * 1e3


def third(r, rb, mu):
    d = rb - r
    return mu * (d / np.linalg.norm(d) ** 3 - rb / np.linalg.norm(rb) ** 3)




def zonal(r):   # gradient by complex step: no hand-derived formula to get wrong twice
    g = np.zeros(3)
    for i in range(3):
        c = r.astype(complex)
        c[i] += 1e-20j
        rr = np.sqrt((c * c).sum())
        s = c[2] / rr
        p2, p3, p4 = (3 * s**2 - 1) / 2, (5 * s**3 - 3 * s) / 2, (35 * s**4 - 30 * s**2 + 3) / 8
        g[i] = (-MU_E / rr * (J2 * (RE / rr) ** 2 * p2 + J3 * (RE / rr) ** 3 * p3 + J4 * (RE / rr) ** 4 * p4)).imag / 1e-20
    return g


def fly(r0, v0, epoch, seconds, oblate):
    def f(t, y):
        r = y[:3]
        a = -MU_E * r / np.linalg.norm(r) ** 3 + third(r, moon(epoch + t), MU_M) + third(r, sun(epoch + t), MU_S)
        return np.concatenate([y[3:], a + zonal(r) if oblate else a])
    s = solve_ivp(f, (0, seconds), np.concatenate([r0, v0]), method='DOP853', rtol=1e-12, atol=1e-6)
    return s.y[:, -1].tolist()


out = {'earthAxes': [], 'us76': [], 'msis': [], 'orbits': []}
for days in (-11125.5, 0.0, 4602.15, 9825.225):                 # UT1 days after J2000
    x, y, s = erfa.xys06a(J2000, days)
    m = erfa.c2tcio(erfa.c2ixys(x, y, s), erfa.era00(J2000, days), np.eye(3))
    out['earthAxes'].append({'ut1Days': days, 'axes': m.tolist()})
z = np.array([0, 5e3, 11e3, 20e3, 32e3, 47e3, 60e3, 71e3, 80e3])
ds = ussa1976.compute(z=z, variables=['t', 'p', 'rho'])
out['us76'] = [{'alt': float(a), 'T': float(t), 'p': float(p), 'rho': float(r)} for a, t, p, r in zip(z, ds.t.values, ds.p.values, ds.rho.values)]
for date, lon, lat, alt, f107, f107a, ap in (('2015-06-21T12:00', -80, 28, 150, 150, 150, 15), ('2009-01-10T00:00', 60, -45, 400, 70, 70, 4), ('2003-10-30T18:00', 0, 0, 700, 250, 180, 200)):
    d = pymsis.calculate(np.datetime64(date), lon, lat, alt, [f107], [f107a], [[ap] * 7], version=0)
    out['msis'].append({'date': date, 'lon': lon, 'lat': lat, 'altKm': alt, 'f107': f107, 'f107a': f107a, 'ap': ap, 'rho': float(np.ravel(d)[0])})
r, v = np.array([7578137.0, 0, 0]), 7252.6 * np.array([0, np.cos(1.1), np.sin(1.1)])
out['orbits'].append({'name': 'one day in a 1,200 km orbit', 'r': r.tolist(), 'v': v.tolist(), 'epoch': 4.0e8, 'seconds': DAY, 'j2': True, 'end': fly(r, v, 4.0e8, DAY, True)})
m0 = moon(-961280374.2 + 3 * DAY)
u = m0 / np.linalg.norm(m0)
r = -u * 8.0e6
w = np.cross([0, 0, 1], u)
v = 9930.0 * w / np.linalg.norm(w)
out['orbits'].append({'name': 'two days toward the Moon, July 1969', 'r': r.tolist(), 'v': v.tolist(), 'epoch': -961280374.2, 'seconds': 2 * DAY, 'j2': False, 'end': fly(r, v, -961280374.2, 2 * DAY, False)})
path = pathlib.Path(__file__).parent.parent / 'tests' / 'fixtures' / 'crosscheck.json'
path.write_text(json.dumps(out, indent=1) + '\n')
print('written', path)
